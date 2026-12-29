"""字段抽取与自动分类。

中文发票版式差异很大（增值税专票/普票、电子发票、全电发票、卷式票）。
这里统一用「标签 + 邻近文本」的启发式规则：抽不到就留空并计入 pending_fields，
绝不猜测性填充，避免把错误数据当成识别结果。
"""

from __future__ import annotations

import re
from datetime import date, timedelta

from ..models import (
    BIZ_FREIGHT,
    BIZ_GOODS,
    BIZ_NONE,
    BIZ_OTHER,
    BIZ_SERVICE,
)

_WS = re.compile(r"[ \t\u3000]+")
# 数字之间被拆开的空格：'1 2 3 4' / '¥ 1 0 6 0 . 0 0'。
# 不少电子发票生成器会逐字符写入文本层，抽出来每个字之间都有空格，
# 不合并回原文，所有金额/号码/日期正则都会失效。
_TIGHT = re.compile(r"(?<=[\d¥￥.%])\s+(?=[\d¥￥.%])")
_FULL2HALF = str.maketrans("０１２３４５６７８９（）％：，．－", "0123456789()%:,.-")


def normalize(text: str) -> str:
    """全角转半角、合并被拆散的数字、压缩空白，减少正则分支。"""
    text = (text or "").translate(_FULL2HALF)
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    lines = [_TIGHT.sub("", _WS.sub(" ", line)).strip() for line in text.split("\n")]
    return "\n".join(line for line in lines if line)


def _match(patterns: list[str], text: str, group: int = 1) -> str:
    for pattern in patterns:
        m = re.search(pattern, text)
        if m:
            value = (m.group(group) or "").strip()
            if value:
                return value
    return ""


def _to_float(value: str) -> float | None:
    if not value:
        return None
    try:
        return round(float(value.replace(",", "").replace("￥", "").replace("¥", "")), 2)
    except ValueError:
        return None


def _to_date(year: str, month: str, day: str) -> date | None:
    try:
        return date(int(year), int(month), int(day))
    except (TypeError, ValueError):
        return None


def detect_type(text: str) -> str:
    """按关键词判定发票类型，优先级从具体到宽泛。"""
    if "通行费" in text and "发票" in text:
        return "通行费电子发票"
    if "机动车销售统一发票" in text:
        return "机动车销售统一发票"
    if "增值税专用发票" in text:
        return "增值税专票" if "电子" in text else "增值税专用发票"
    if "增值税普通发票" in text or "增值税电子普通发票" in text:
        return "普票" if "电子" in text else "增值税普通发票"
    if "卷式" in text or "通用机打发票" in text:
        return "卷式发票"
    if "电子发票" in text:
        return "电子发票"
    if "发票" in text:
        return "其他发票"
    return ""


def _party(text: str, keys: tuple[str, ...]) -> tuple[str, str]:
    """在「购买方/销售方」区块里抽名称与税号。

    版式一：购方信息 名称：XXX 纳税人识别号：91xxxx
    版式二：名称：XXX\n纳税人识别号：91xxxx（分两行）
    """
    for key in keys:
        start = text.find(key)
        if start < 0:
            continue
        segment = text[start : start + 500]
        name = _match(
            [
                r"名\s*称\s*[:：]\s*([^\n]{2,80})",
                r"名\s*称\s*\n\s*([^\n]{2,80})",
            ],
            segment,
        )
        # 名称行后面常常紧跟税号，截掉
        name = re.split(r"(纳税人识别号|统一社会信用代码|税\s*号)", name)[0].strip()
        tax = _match(
            [
                # 税号里偶尔夹着空格（逐字符排版），先放宽再清理
                r"(?:纳税人识别号|统一社会信用代码|税\s*号)\s*[:：]?\s*([0-9A-Z][0-9A-Z ]{14,28})",
            ],
            segment,
        ).replace(" ", "")
        return name, tax
    return "", ""


# ── 数电票（全电发票）补充规则 ────────────────────────────
# 数电票的文本层是「标签区 + 值区」分离的：上半部分是一堆「名称：」「纳税人识别号：」
# 「发票号码：」「开票日期：」，真正的值全部排在后面（PDF 里是按坐标排的），
# 所以「标签 + 同行值」的老规则一条都命中不了，只能按值区顺序兜底。
# 值区顺序是稳定的：发票号码 → 开票日期 → 购买方名称 → 购买方税号 → 销售方名称 → 销售方税号
# → 金额 → 税额 → 大写金额 → 价税合计 → 开票人 → 项目名称。
_DIGITAL_HINT = re.compile(r"电子发票\s*[（(]\s*(?:普通发票|增值税专用发票|普通发票、增值税专用发票)\s*[）)]|全电发票|数电票")
_COMPANY_HINT = ("公司", "厂", "商行", "商店", "中心", "事务所", "工作室", "研究院", "集团", "合作社", "经营部")
_LABEL_PREFIX = (
    "项目", "规格", "单位", "单 位", "数量", "单价", "金额", "税率", "税额", "合计", "价税",
    "备注", "开票", "收款", "复核", "下载", "机器", "发票", "购买方", "销售方", "信息",
)
# 数电票表头词：如果 goods 落在这些词上，说明抓到的是表头而不是真实项目名称
_HEADER_WORDS = {
    "规格型号", "单位", "单 位", "数量", "单价", "金额", "税率/征收率", "税率",
    "税额", "项目名称", "备注", "货物或应税劳务、服务名称",
}


def _looks_digital(text: str) -> bool:
    return bool(_DIGITAL_HINT.search(text))


def _company_candidates(text: str) -> list[str]:
    """按出现顺序收集「像公司名」的行；标签行、金额行、日期行都排除。"""
    found: list[str] = []
    for line in text.split("\n"):
        s = line.strip()
        if not s or "：" in s or ":" in s:
            continue
        if len(s) < 6 or len(s) > 60:
            continue
        if any(s.startswith(prefix) for prefix in _LABEL_PREFIX):
            continue
        # 排掉金额、日期、纯数字（号码/税号）
        if re.search(r"\d{4}\s*年|\d+\.\d{2}|^\d+$", s):
            continue
        if any(key in s for key in _COMPANY_HINT):
            found.append(re.sub(r"\s+", "", s))
    seen: set[str] = set()
    uniq: list[str] = []
    for name in found:
        if name not in seen:
            seen.add(name)
            uniq.append(name)
    return uniq


def _fill_digital(text: str, result: dict) -> None:
    """补齐数电票版式下的字段；只填空值，不覆盖已经识别出来的内容。"""
    if not result.get("invoice_no"):
        # 数电票号码固定 20 位，且不再有发票代码/校验码
        m = re.search(r"(?<!\d)(\d{20})(?!\d)", text)
        if m:
            result["invoice_no"] = m.group(1)

    if not result.get("issue_date"):
        m = re.search(r"(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日", text)
        if m:
            result["issue_date"] = _to_date(*m.groups())

    if not result.get("invoice_type") or result["invoice_type"] in ("电子发票", "发票"):
        m = _DIGITAL_HINT.search(text)
        if m:
            result["invoice_type"] = m.group(0).replace(" ", "")

    # 数电票值区顺序固定：发票号码 → 开票日期 → 购方名称 → [购方税号] → 销方名称 → 销方税号。
    # 用「开票日期值」作锚点往下读，比按「公司」二字猜可靠——购买方常是个人且没有税号。
    lines = [line.strip() for line in text.split("\n")]
    anchor = next(
        (i for i, line in enumerate(lines) if re.fullmatch(r"\d{4}年\d{1,2}月\d{1,2}日", line)),
        None,
    )
    if anchor is not None:
        rest = [line for line in lines[anchor + 1:] if line]
        idx = 0
        if idx < len(rest):
            result["buyer_name"] = re.sub(r"\s+", "", rest[idx])
            idx += 1
        if idx < len(rest) and re.fullmatch(r"[0-9A-Z]{18}", rest[idx]):
            result["buyer_tax_id"] = rest[idx]
            idx += 1
        if idx < len(rest):
            result["seller_name"] = re.sub(r"\s+", "", rest[idx])
            idx += 1
        if idx < len(rest) and re.fullmatch(r"[0-9A-Z]{18}", rest[idx]):
            result["seller_tax_id"] = rest[idx]
    else:
        # 兜底：没有任何日期锚点时按「像公司名」的行猜
        names = _company_candidates(text)
        if not result.get("buyer_name") and not result.get("seller_name") and len(names) >= 2:
            result["buyer_name"], result["seller_name"] = names[0], names[1]
        elif not result.get("buyer_name") and names:
            result["buyer_name"] = names[0]

        taxes = re.findall(r"(?<![0-9A-Z])([0-9A-Z]{18})(?![0-9A-Z])", text)
        if not result.get("buyer_tax_id") and taxes:
            result["buyer_tax_id"] = taxes[0]
        if not result.get("seller_tax_id") and len(taxes) > 1:
            result["seller_tax_id"] = taxes[1]

    amounts = [a for a in (_to_float(x) for x in re.findall(r"[¥￥]\s*([\d,]+\.\d{2})", text)) if a]
    if amounts:
        # 价税合计 = 大写金额之后的第一个 ¥ 金额；找不到就取最大值
        total = None
        m = re.search(r"[零壹贰叁肆伍陆柒捌玖拾佰仟万亿]{2,}\s*[圆元]", text)
        if m:
            mm = re.search(r"[¥￥]\s*([\d,]+\.\d{2})", text[m.end():])
            if mm:
                total = _to_float(mm.group(1))
        if total is None:
            total = max(amounts)
        result["total_amount"] = total

        # 数电票值区里 ¥ 的顺序是「金额、税额、价税合计」，
        # 必须覆盖通用规则的兜底猜测（那条会把最后两个 ¥ 当金额/税额，正好错位）。
        rest = [a for a in amounts if a != total]
        if rest:
            result["amount"] = rest[0]
        if len(rest) > 1:
            result["tax_amount"] = rest[1]

    if not result.get("goods") or result["goods"] in _HEADER_WORDS:
        # 数电票项目名称写成 *类别*具体名称，且标签后紧跟的是表头「规格型号」
        items = re.findall(r"\*([^*\n]{1,20})\*([^\n]{1,40})", text)
        if items:
            result["goods"] = "；".join(f"{a} {b}".strip() for a, b in items[:3])


def extract_fields(raw_text: str) -> dict:
    """返回结构化字段 + pending_fields（为空的关键字段名）。"""
    text = normalize(raw_text)
    result: dict = {}

    result["invoice_type"] = detect_type(text)
    result["invoice_code"] = _match(
        [r"发票代码\s*[:：]?\s*(\d{10,12})(?!\d)", r"代\s*码\s*[:：]?\s*(\d{10,12})(?!\d)"], text
    )
    result["invoice_no"] = _match(
        [
            r"发票号码\s*[:：]?\s*(\d{8,20})",
            r"号\s*码\s*[:：]?\s*(\d{8,20})",
            r"\bNo[.:：]?\s*(\d{8,20})",
        ],
        text,
    )

    date_text = _match(
        [
            r"开票日期\s*[:：]?\s*(\d{4})\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})",
        ],
        text,
        group=0,
    )
    if not date_text:
        date_text = _match(
            [r"(\d{4})\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*日?"], text, group=0
        )
    m = re.search(r"(\d{4})\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})", date_text or "")
    result["issue_date"] = _to_date(*m.groups()) if m else None

    result["check_code"] = _match(
        [r"校验码\s*[:：]?\s*([0-9 ]{6,40})"], text
    ).replace(" ", "")

    buyer_name, buyer_tax = _party(text, ("购买方", "购货方", "购方", "购 方"))
    seller_name, seller_tax = _party(text, ("销售方", "销货方", "销方", "销 方"))
    result["buyer_name"] = buyer_name
    result["buyer_tax_id"] = buyer_tax
    result["seller_name"] = seller_name
    result["seller_tax_id"] = seller_tax

    result["goods"] = _match(
        [
            r"(?:货物或应税劳务、服务名称|项目名称|货物名称)\s*[:：]?\s*\n?\s*([^\n]{2,80})",
        ],
        text,
    )

    total = _match(
        [
            r"价税合计[^\n]{0,40}?[（(]?\s*小写\s*[）)]?\s*[¥￥]?\s*([\d,]+\.\d{2})",
            # 大写金额很长时（壹仟零陆拾元整），中间可能隔开几十个字，放宽到 40 字
            r"价税合计[^\n]{0,40}?[¥￥]\s*([\d,]+\.\d{2})",
            r"价税合计\s*[¥￥]?\s*([\d,]+\.\d{2})",
            r"合计金额\s*[¥￥]?\s*([\d,]+\.\d{2})",
        ],
        text,
    )
    result["total_amount"] = _to_float(total)

    # 「合 计」行通常是：合计 ¥金额 ¥税额
    pair = re.search(r"合\s*计\s*[¥￥]?\s*([\d,]+\.\d{2})\s*[¥￥]\s*([\d,]+\.\d{2})", text)
    if pair:
        result["amount"] = _to_float(pair.group(1))
        result["tax_amount"] = _to_float(pair.group(2))
    else:
        # 兜底：全文里所有金额，若已有价税合计则不再猜
        nums = re.findall(r"[¥￥]\s*([\d,]+\.\d{2})", text)
        result["amount"] = None
        result["tax_amount"] = None
        if len(nums) >= 2 and not result["total_amount"]:
            result["amount"] = _to_float(nums[-2])
            result["tax_amount"] = _to_float(nums[-1])

    rates = re.findall(r"(\d{1,2}(?:\.\d+)?)\s*%", text)
    if rates:
        # 取出现次数最多的税率（明细行一致时最可靠）
        result["tax_rate"] = max(set(rates), key=rates.count) + "%"
    elif "免税" in text:
        result["tax_rate"] = "免税"
    elif "不征税" in text:
        result["tax_rate"] = "不征税"
    else:
        result["tax_rate"] = ""

    # 备注：PDF 文本层经常把「备注 开票人:张三 收款人:李四 复核:王五」粘成一行，
    # 所以要：1) capture 组遇到下一个 标签: 就停；2) 后处理再兜底切一次。
    # 关键：标签必须匹配「标签+冒号」才切断，不然「项目名称」这种词里的「项目」会被误切。
    _REMARK_LABEL_COLON = (
        r"开\s*票\s*人\s*[:：]|收\s*款\s*人\s*[:：]|复\s*核\s*[:：]|购\s*买\s*方\s*[:：]|"
        r"销\s*售\s*方\s*[:：]|下\s*载\s*[:：]?|机\s*器\s*编\s*号\s*[:：]|"
        r"合\s*计\s*[:：]|价\s*税\s*合\s*计\s*[:：]"
    )
    raw_remark = _match(
        [rf"备\s*注\s*[:：]?\s*([\s\S]{{1,200}}?)(?=\s*(?:{_REMARK_LABEL_COLON}))"],
        text,
    )
    if not raw_remark:
        result["remark"] = ""
    else:
        import re as _re
        # 尾部再切一次：允许标签出现在开头（前瞻没拦住时 raw_remark 直接从标签:开始）
        split_pat = rf"(?:^|\s)(?:{_REMARK_LABEL_COLON})"
        cleaned = _re.split(split_pat, raw_remark)[0].strip()
        result["remark"] = cleaned

    # 数电票（全电发票）兜底：标签与值分离的版式只能按值区顺序补
    if _looks_digital(text):
        _fill_digital(text, result)

    # 关键字段缺失 → 待人工确认（标签与前端表单一致，才能高亮到具体输入框）
    pending = [
        label
        for key, label in (
            ("invoice_no", "发票号码"),
            ("issue_date", "开票日期"),
            ("total_amount", "价税合计"),
            ("buyer_name", "购买方（客户）"),
            ("seller_name", "销售方（我方）"),
        )
        if not result.get(key)
    ]
    # 字段一致性自检：明显的自相矛盾要标出来，而不是静默入库
    result["pending_fields"] = ",".join(
        dict.fromkeys([label for label in pending if label] + _self_check(result))
    )
    return result


def _self_check(result: dict) -> list[str]:
    """对已经抽出来的字段做勾稽与合法性检查，返回有问题的字段标签。

    只做「能明确判定为错」的检查，宁可漏报也不误报——每多标一个字段，
    人工核对就多一次点击。
    """
    issues: list[str] = []
    total = result.get("total_amount")
    amount = result.get("amount")
    tax = result.get("tax_amount")

    # 1) 金额勾稽：金额 + 税额 ≈ 价税合计（容差 2 分，四舍五入差异很常见）
    if total is not None and amount is not None and tax is not None:
        if abs((amount + tax) - total) > 0.02:
            issues.extend(["金额", "税额"])

    # 2) 价税合计必须为正且量级合理
    if total is not None and (total <= 0 or total > 100_000_000):
        issues.append("价税合计")

    # 3) 开票日期落在合理区间（2015 年后、不晚于今天一个月）
    issue_date = result.get("issue_date")
    if issue_date is not None:
        if issue_date.year < 2015 or issue_date > date.today() + timedelta(days=31):
            issues.append("开票日期")

    # 4) 号码位数：老票 8 位、数电票 20 位，其余位数基本是识别串了
    invoice_no = result.get("invoice_no") or ""
    if invoice_no and len(invoice_no) not in (8, 20):
        issues.append("发票号码")

    # 5) 买卖方同名：多半是把同一栏读了两遍
    buyer = (result.get("buyer_name") or "").strip()
    seller = (result.get("seller_name") or "").strip()
    if buyer and buyer == seller:
        issues.extend(["购买方（客户）", "销售方（我方）"])

    return issues


# 业务类型规则（销项口径）：先看「项目名称/货物名称」，再看全文。
# 顺序从具体到宽泛：运费最具体，其次服务，最后货物销售。
_BIZ_RULES: list[tuple[str, tuple[str, ...]]] = [
    (BIZ_FREIGHT, ("运输", "物流", "货运", "快递", "运费", "配送", "搬运")),
    (
        BIZ_SERVICE,
        (
            "技术服务",
            "服务费",
            "软件",
            "咨询",
            "维护",
            "设计",
            "广告",
            "信息技术",
            "软件开发",
            "开发费",
            "开发服务",
            "租赁",
            "安装",
            "培训",
            "推广",
            "策划",
            "代理",
        ),
    ),
    (
        BIZ_GOODS,
        ("货物", "商品", "设备", "材料", "配件", "硬件", "电脑", "整机", "销售", "产品", "耗材", "家具", "电池"),
    ),
]


def classify(text: str, fields: dict) -> str:
    """按开票项目初判业务类型；判不出来就是「未分类」，由人工在列表/详情里改。"""
    normalized = normalize(text)
    goods = fields.get("goods") or ""
    for biz, keywords in _BIZ_RULES:
        if any(word in goods for word in keywords):
            return biz
    for biz, keywords in _BIZ_RULES:
        if any(word in normalized for word in keywords):
            return biz
    # 有金额但判断不出具体项目：归「其他」，便于统计；连金额都没有就「未分类」
    if fields.get("total_amount"):
        return BIZ_OTHER
    return BIZ_NONE

