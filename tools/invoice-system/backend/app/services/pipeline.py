"""发票处理流水线。

上传文件 → 文本层提取 → 必要时 OCR → 字段抽取 → 自动分类 → 归档 → 落库。
同一函数既被 Celery worker 调用，也能在 Redis 不可用时由后台线程直接跑。
"""

from __future__ import annotations

import difflib
import logging
import re
from datetime import datetime

from ..config import OCR_DPI, OCR_ENABLED, OCR_LOW_CONFIDENCE, OCR_MIN_TEXT_CHARS, SELF_SUBJECTS
from ..db import SessionLocal
from ..models import (
    STATUS_DONE,
    STATUS_DUPLICATE,
    STATUS_FAILED,
    STATUS_NEEDS_REVIEW,
    STATUS_PROCESSING,
    STATUS_RED_FLUSH,
    STATUS_RED_OFFSET,
    Invoice,
    InvoicePage,
)
from . import ocr
from .extract import extract_text_layer, extract_with_pdfplumber, render_page_png
from .parse import classify, extract_fields, normalize
from .storage import get_storage

log = logging.getLogger("invoice.pipeline")


def _clean_len(text: str) -> int:
    return len(re.sub(r"\s", "", text or ""))


def _fix_parties(fields: dict) -> None:
    """买卖方抽反时交换过来（只在我方主体名单非空时判断）。"""
    if not SELF_SUBJECTS:
        return
    buyer = fields.get("buyer_name") or ""
    seller = fields.get("seller_name") or ""
    if not buyer or not seller:
        return
    buyer_is_self = any(name in buyer for name in SELF_SUBJECTS)
    seller_is_self = any(name in seller for name in SELF_SUBJECTS)
    if buyer_is_self and not seller_is_self:
        fields["buyer_name"], fields["seller_name"] = seller, buyer
        fields["buyer_tax_id"], fields["seller_tax_id"] = (
            fields.get("seller_tax_id") or "",
            fields.get("buyer_tax_id") or "",
        )
        pending = [p for p in (fields.get("pending_fields") or "").split(",") if p]
        if "购买方/销售方" not in pending:
            pending.append("购买方/销售方")
        fields["pending_fields"] = ",".join(pending)
        log.warning("识别到购买方是我方主体，已交换买卖方：%s <-> %s", buyer, seller)



def _looks_scanned(pages: list[str]) -> bool:
    return sum(_clean_len(p) for p in pages) < OCR_MIN_TEXT_CHARS


# 平台自己加的标记行：每次下载都会变，不代表发票内容不同（如「下载次数：1 / 2」）
_PLATFORM_NOISE = (re.compile(r"^下载次数\s*[:：]?\s*\d+$"),)


def _content_lines(text: str) -> list[str]:
    """原样文本按行切分，只去掉空行与行首尾空白，保留其余字符用于逐行比对。"""
    return [line.strip() for line in (text or "").splitlines() if line.strip()]


def _is_noise(line: str) -> bool:
    return any(p.match(line) for p in _PLATFORM_NOISE)


def _similarity(a: str, b: str) -> float:
    left, right = re.sub(r"\s+", "", a or ""), re.sub(r"\s+", "", b or "")
    if not left or not right:
        return 0.0
    return difflib.SequenceMatcher(None, left, right).ratio()


def _page_text(inv: Invoice) -> str:
    return "\n".join((p.text or "") for p in sorted(inv.pages, key=lambda p: p.page_no))


# 红字发票备注里指向被冲红蓝字票的发票号码
_RED_BLUE_NO_PATTERNS = (
    r"被红冲蓝字(?:数电)?发票号码\s*[:：]?\s*(\d{8,20})",
    r"对应(?:的)?蓝字(?:数电)?发票号码\s*[:：]?\s*(\d{8,20})",
    r"对应正数发票[^\n]{0,30}?号码\s*[:：]?\s*(\d{8,20})",
    r"蓝字(?:数电)?发票号码\s*[:：]?\s*(\d{8,20})",
)


def _is_red_invoice_text(text: str, invoice: Invoice | None = None) -> bool:
    """票面有「红字发票/被红冲」字样或价税合计为负 → 红字发票。"""
    raw = text or ""
    if "红字发票" in raw or "被红冲" in raw:
        return True
    return invoice is not None and invoice.total_amount is not None and invoice.total_amount < 0


def _red_blue_invoice_no(text: str) -> str:
    normalized = normalize(text)
    for pattern in _RED_BLUE_NO_PATTERNS:
        m = re.search(pattern, normalized)
        if m:
            return m.group(1)
    return ""


def _strip_minus_amounts(text: str) -> str:
    """去掉金额前的负号后交给字段抽取，用于拿红字发票各字段的绝对值。"""
    normalized = normalize(text)
    normalized = re.sub(r"[-−]\s*([¥￥])\s*(?=\d)", r"\1", normalized)
    normalized = re.sub(r"([¥￥])\s*[-−]\s*(?=\d)", r"\1", normalized)
    return normalized


def _invoice_type_kind(value: str) -> str:
    value = value or ""
    if "专" in value:
        return "special"
    if "普" in value or "普通发票" in value:
        return "normal"
    return re.sub(r"\s+", "", value)


def _same_text(left: str, right: str) -> bool:
    return bool(left and right) and re.sub(r"\s+", "", left) == re.sub(r"\s+", "", right)


def _same_money(left: float | None, right: float | None) -> bool:
    return left is not None and right is not None and abs(float(left) - float(right)) <= 0.011


def _red_fields_match_done(red_fields: dict, done: Invoice) -> bool:
    """红字发票与蓝字原票的业务内容完全一致（日期、发票号码本身除外）。"""
    return (
        _same_text(red_fields.get("buyer_name") or "", done.buyer_name or "")
        and _same_text(red_fields.get("seller_name") or "", done.seller_name or "")
        and _same_text(red_fields.get("goods") or "", done.goods or "")
        and _invoice_type_kind(red_fields.get("invoice_type") or "") == _invoice_type_kind(done.invoice_type or "")
        and _same_money(red_fields.get("amount"), done.amount)
        and _same_money(red_fields.get("tax_amount"), done.tax_amount)
        and _same_money(red_fields.get("total_amount"), done.total_amount)
    )


def find_red_original(db, invoice: Invoice, full_text: str) -> Invoice | None:
    """找到被这张红字发票冲红的「已完成」蓝票；要求票号与内容都完全一致。"""
    blue_no = _red_blue_invoice_no(full_text)
    red_fields = extract_fields(_strip_minus_amounts(full_text))
    if not blue_no:
        return None
    candidates = (
        db.query(Invoice)
        .filter(
            Invoice.invoice_no == blue_no,
            Invoice.id != invoice.id,
            Invoice.status == STATUS_DONE,
        )
        .order_by(Invoice.id)
        .all()
    )
    for done in candidates:
        if _red_fields_match_done(red_fields, done):
            return done
    return None


def apply_red_offset(invoice: Invoice, original: Invoice) -> None:
    """红字发票命中已完成原票：隐藏红字票，把原票状态改为已冲红。"""
    invoice.status = STATUS_RED_OFFSET
    invoice.pending_fields = ""
    invoice.error = f"红字发票已确认冲红原发票「{original.original_name}」，原票已标记为已冲红，本票不再单独显示"
    original.status = STATUS_RED_FLUSH
    original.pending_fields = ""
    original.error = ""


def reconcile_red_invoices(db) -> list[tuple[int, int]]:
    """整理历史红字发票：能匹配到已完成原票的，隐藏红字票并冲红原票。"""
    reds = (
        db.query(Invoice)
        .filter(Invoice.status.in_((STATUS_RED_FLUSH, STATUS_NEEDS_REVIEW)))
        .order_by(Invoice.id)
        .all()
    )
    matched: list[tuple[int, int]] = []
    for red in reds:
        text = _page_text(red)
        if not _is_red_invoice_text(text, red):
            continue
        original = find_red_original(db, red, text)
        if original is None:
            continue
        apply_red_offset(red, original)
        matched.append((red.id, original.id))
    if matched:
        db.commit()
    return matched


def _compare_original(cur_text: str, dup: Invoice) -> tuple[bool | None, str]:
    """按发票原样（逐页文字）比对，确认是否完全一致。

    返回 (是否一致, 说明)；None 表示没有可比对的文字（扫描件/OCR 失败）。
    只忽略平台标记行（下载次数），其余任何一个字符不同都判为「不一致」并列出差异行。
    """
    cur_lines = _content_lines(cur_text)
    dup_lines = _content_lines(_page_text(dup))
    if not cur_lines or not dup_lines:
        return None, "原票或本票没有可对比的文字"

    if cur_lines == dup_lines:
        return True, "发票原样完全相同"

    cur_kept = [line for line in cur_lines if not _is_noise(line)]
    dup_kept = [line for line in dup_lines if not _is_noise(line)]
    if cur_kept == dup_kept:
        return True, "仅「下载次数」等平台标记不同，发票原样完全相同"

    diffs = [
        line
        for line in difflib.unified_diff(cur_kept, dup_kept, lineterm="", n=0)
        if line[:1] in "+-" and not line.startswith(("+++", "---"))
    ]
    detail = "；".join(diffs[:6])[:300]
    return False, f"文字相似度 {_similarity(cur_text, _page_text(dup)):.1%}，差异行：{detail}"


def process_invoice(invoice_id: int) -> None:
    """处理单张发票；异常一律落成 failed，不让 worker 崩掉。"""
    db = SessionLocal()
    try:
        invoice = db.get(Invoice, invoice_id)
        if invoice is None:
            log.warning("发票不存在：%s", invoice_id)
            return
        if invoice.status == STATUS_PROCESSING:
            return

        invoice.status = STATUS_PROCESSING
        invoice.error = ""
        db.commit()

        path = get_storage().abs_path(invoice.storage_path)
        if not path.exists():
            raise FileNotFoundError(f"原始文件丢失：{invoice.storage_path}")

        pages, count = extract_text_layer(path)
        if not any(_clean_len(p) for p in pages):
            fallback = extract_with_pdfplumber(path)
            if fallback:
                pages = fallback
                count = max(count, len(fallback))

        page_rows: list[InvoicePage] = []
        confidences: list[float] = []
        text_source = "text"

        ocr_ready = OCR_ENABLED and ocr.available()
        scanned = _looks_scanned(pages)

        if scanned and ocr_ready:
            # 扫描件/图片型 PDF：整本走 OCR
            text_source = "ocr"
            for page_no in range(1, count + 1):
                text, conf = "", None
                try:
                    text, conf = ocr.ocr_png(render_page_png(path, page_no, OCR_DPI))
                    confidences.append(conf)
                except Exception as exc:  # noqa: BLE001 - 单页失败不影响其他页
                    log.warning("第 %s 页 OCR 失败：%s", page_no, exc)
                page_rows.append(
                    InvoicePage(invoice_id=invoice.id, page_no=page_no, text=text, source="ocr", confidence=conf)
                )
        else:
            for page_no, text in enumerate(pages, start=1):
                page_rows.append(
                    InvoicePage(invoice_id=invoice.id, page_no=page_no, text=text, source="text", confidence=None)
                )
            # 文本层为空的页补 OCR（混合型 PDF）
            if ocr_ready:
                for idx, row in enumerate(page_rows):
                    if _clean_len(row.text) >= 10:
                        continue
                    try:
                        text, conf = ocr.ocr_png(render_page_png(path, idx + 1, OCR_DPI))
                    except Exception as exc:  # noqa: BLE001
                        log.warning("第 %s 页补 OCR 失败：%s", idx + 1, exc)
                        continue
                    if text:
                        row.text = text
                        row.source = "ocr"
                        row.confidence = conf
                        confidences.append(conf)
                        text_source = "mix" if text_source == "text" else text_source
            if not scanned and not any(_clean_len(r.text) for r in page_rows):
                text_source = "none"

        full_text = "\n".join(row.text for row in page_rows if row.text)
        fields = extract_fields(full_text)

        # ── 销项防错：确认购买方是客户、销售方是我方 ──
        # 我方主体可能有多家，只有「购买方命中主体名单、销售方不命中」时才判定抽反了，
        # 交换后写入待确认字段，提醒人工看一眼税号有没有跟着换。
        _fix_parties(fields)

        # ── 回写字段（人工改过业务类型的不覆盖）──
        # 已人工核对过的票只补空字段，避免「重试/重新识别」把人工修正冲掉
        only_fill_empty = bool(invoice.reviewed)
        for key in (
            "invoice_type",
            "invoice_code",
            "invoice_no",
            "issue_date",
            "check_code",
            "buyer_name",
            "buyer_tax_id",
            "seller_name",
            "seller_tax_id",
            "goods",
            "amount",
            "tax_amount",
            "total_amount",
            "tax_rate",
            "remark",
        ):
            if only_fill_empty and getattr(invoice, key, None) not in (None, ""):
                continue
            setattr(invoice, key, fields.get(key))

        if not invoice.category_manual:
            invoice.category = classify(full_text, fields)

        invoice.text_source = text_source if full_text else "none"
        invoice.page_count = max(count, len(page_rows))
        invoice.ocr_confidence = round(sum(confidences) / len(confidences), 4) if confidences else None
        invoice.pending_fields = fields.get("pending_fields", "")

        # ── 归档到 年份/月份/发票类型 ──
        if invoice.storage_path.startswith("_incoming/"):
            invoice.storage_path = get_storage().finalize(
                invoice.uid, invoice.issue_date, invoice.invoice_type, invoice.uploaded_at
            )

        # ── 替换逐页文本 ──
        for old in list(invoice.pages):
            db.delete(old)
        db.add_all(page_rows)

        # ── 疑似重复：同一张票常被重复下载/重发，文件字节不同但发票原样一致 ──
        # 不自动删除任何一张，只按原样文字比对给出结论：
        #   完全一致 → 判「重复」，不占待核对；有差异 → 待核对并列出差异行
        dup = None
        content_same: bool | None = None
        content_note = ""
        if invoice.invoice_no:
            dup = (
                db.query(Invoice)
                .filter(Invoice.invoice_no == invoice.invoice_no, Invoice.id != invoice.id)
                .order_by(Invoice.id)
                .first()
            )
            if dup is not None:
                content_same, content_note = _compare_original(full_text, dup)

        # 状态判定：有缺失/异常字段 / 低置信度 / 无文本 / 疑似重复且内容有差异 → 待核对
        low_conf = invoice.ocr_confidence is not None and invoice.ocr_confidence < OCR_LOW_CONFIDENCE
        no_text = invoice.text_source == "none"

        # 红字发票检测：票面有「红字发票」字样或金额为负
        is_red_flush = _is_red_invoice_text(full_text, invoice)
        # 若存在票号与业务内容完全一致的「已完成」蓝票：红字票不单独显示，直接把原票标记为已冲红
        red_original = find_red_original(db, invoice, full_text) if is_red_flush else None

        if red_original is not None:
            apply_red_offset(invoice, red_original)
            log.info("红字发票 %s 已自动冲红原票 %s", invoice.id, red_original.id)
        elif dup is not None and content_same:
            invoice.status = STATUS_DUPLICATE
            invoice.error = f"与原票「{dup.original_name}」{content_note}，可删除其中一份"
            # 逐行核对完全一致 = 同一张发票：把这次文件名里的天猫订单号补到原记录上，
            # 只在原记录为空时补，人工填过的不覆盖
            if invoice.order_no and not dup.order_no:
                dup.order_no = invoice.order_no
                invoice.error += f"；已把天猫订单号 {invoice.order_no} 补到原票"
        elif is_red_flush:
            invoice.status = STATUS_NEEDS_REVIEW
            invoice.error = "疑似原发票冲红，请到发票管理中核实"
        elif dup is not None:
            invoice.status = STATUS_NEEDS_REVIEW
            invoice.error = (
                f"疑似重复：发票号码 {invoice.invoice_no} 已存在（{dup.original_name}）；{content_note}"
            )
        elif invoice.pending_fields or low_conf or no_text:
            invoice.status = STATUS_NEEDS_REVIEW
            invoice.error = ""
        else:
            invoice.status = STATUS_DONE
            invoice.error = ""
        invoice.processed_at = datetime.now()
        db.commit()
        log.info("发票 %s 处理完成：%s", invoice_id, invoice.status)

    except Exception as exc:  # noqa: BLE001
        db.rollback()
        log.exception("发票 %s 处理失败", invoice_id)
        try:
            invoice = db.get(Invoice, invoice_id)
            if invoice is not None:
                invoice.status = STATUS_FAILED
                invoice.error = str(exc)[:500]
                invoice.processed_at = datetime.now()
                db.commit()
        except Exception:  # noqa: BLE001
            db.rollback()
    finally:
        db.close()
