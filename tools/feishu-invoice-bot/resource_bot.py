"""米奇妙妙屋资源问答：配置存图、库存不足提醒图、零库存物料清单。

机器人收到 @消息 后先用本地语义规则识别意图（不依赖大模型，AI 未启用/不可用时也能用），
再通过主站本机接口 /api/bot/sheet 读取配置表数据，用 Pillow 复刻网页端「存图」的版式发到群里。
"""

from __future__ import annotations

import io
import os
import re
import unicodedata
from datetime import datetime
from typing import Any

import requests
from PIL import Image, ImageDraw, ImageFont

QS_API_BASE = os.environ.get("QS_API_BASE", "http://127.0.0.1:8080").rstrip("/")

# 与 wwwroot/app.js 的配置表固定行保持完全一致（同类第 2 件走 dup=1 的「硬盘」第二行）
SHEET_FIXED_ROWS = [
    {"label": "处理器", "cat": "CPU"},
    {"label": "主板", "cat": "主板"},
    {"label": "内存", "cat": "内存"},
    {"label": "硬盘", "cat": "硬盘", "dup": 0},
    {"label": "硬盘", "cat": "硬盘", "dup": 1},
    {"label": "显卡", "cat": "显卡"},
    {"label": "电源", "cat": "电源"},
    {"label": "散热器", "cat": "散热器"},
    {"label": "机箱", "cat": "机箱"},
    {"label": "显示器", "cat": "显示器"},
]
SHEET_SYSTEM_LABELS = [
    "其他", "赠品", "代发费", "税费", "运费", "主机成本", "单主机到手价",
    "退货费用损失", "退货率", "获客成本", "人工成本", "平台扣点", "最终利润",
]
SHEET_FIXED_LABELS = {r["label"] for r in SHEET_FIXED_ROWS}


# ── 主站数据 ────────────────────────────────────────────────
_KNOWN_CONFIG_TOKENS: set[str] = set()


def _config_name_tokens(cfg: dict) -> set[str]:
    """配置名/编码的可识别片段：如「套三」「办公高配」「c03」，用于不出现「配置」二字时也能识别。"""
    tokens: set[str] = set()
    name = cfg.get("name") or ""
    for part in [name] + re.split(r"[\s·・\-—_/|,，]+", name):
        pc = _PUNCT_RE.sub("", unicodedata.normalize("NFKC", part).lower())
        if len(pc) >= 2:
            tokens.add(pc)
    code = (cfg.get("code") or "").strip().lower()
    if len(code) >= 2:
        tokens.add(code)
    return tokens


def remember_configs(payload: dict) -> None:
    """缓存当前启用的配置名片段，供下一条消息做语义识别。"""
    global _KNOWN_CONFIG_TOKENS
    tokens: set[str] = set()
    for cfg in payload.get("configs") or []:
        tokens |= _config_name_tokens(cfg)
    if tokens:
        _KNOWN_CONFIG_TOKENS = tokens


def fetch_sheet_data(timeout: float = 15) -> dict:
    """读取主站本机接口：配置表配置项、配件库存/分类阈值、公司名与聚水潭最近同步时间。"""
    resp = requests.get(f"{QS_API_BASE}/api/bot/sheet", timeout=timeout)
    if resp.status_code >= 400:
        raise RuntimeError(f"主站返回 {resp.status_code}")
    payload = resp.json()
    remember_configs(payload)
    return payload


def can_be_sheet_row(cat: str) -> bool:
    return cat not in SHEET_FIXED_LABELS and cat not in SHEET_SYSTEM_LABELS


def build_rows(parts: list[dict], configs: list[dict]) -> list[dict]:
    """固定行 + 配置里出现的自定义分类行（复刻前端 pageSheet 的 rows 计算）。"""
    known = {r["cat"] for r in SHEET_FIXED_ROWS}
    parts_by_id = {p["id"]: p for p in parts}
    extra: list[str] = []
    for cfg in configs:
        for it in cfg.get("items") or []:
            part = parts_by_id.get(it.get("partId"))
            if not part:
                continue
            cat = part.get("category") or ""
            if cat not in known and can_be_sheet_row(cat) and cat not in extra:
                extra.append(cat)
    return SHEET_FIXED_ROWS + [{"label": cat, "cat": cat} for cat in extra]


def normalize_cells(parts: list[dict], rows: list[dict], cfg: dict) -> list[tuple[dict | None, int]]:
    """复刻前端 normalizeSheetConfig：按分类把配置项落进对应的表行（discard 已停用配件）。"""
    parts_by_id = {p["id"]: p for p in parts}
    by_cat: dict[str, list[dict]] = {}
    for it in cfg.get("items") or []:
        part = parts_by_id.get(it.get("partId"))
        if not part:
            continue
        by_cat.setdefault(part.get("category") or "", []).append(
            {"part": part, "qty": int(it.get("qty") or 1)}
        )
    cells: list[tuple[dict | None, int]] = []
    for row in rows:
        lst = by_cat.get(row["cat"]) or []
        dup = row.get("dup")
        entry = None
        if dup is not None:
            if 0 <= dup < len(lst):
                entry = lst[dup]
        elif lst:
            entry = lst[0]
        cells.append((entry["part"], entry["qty"]) if entry else (None, 0))
    return cells


def is_placeholder_part(part: dict) -> bool:
    """「无内存 / 无硬盘 / 无显卡」这类成本为 0 的占位件不参与库存提醒。"""
    name = str(part.get("name") or "").strip()
    return name.startswith("无") and not float(part.get("cost") or 0)


def low_stock_items(payload: dict) -> list[dict]:
    """库存不足提醒：只看配置表里在用的配件，库存低于各自分类预警值（复刻低库存弹窗口径）。"""
    parts = payload.get("parts") or []
    configs = payload.get("configs") or []
    rows = build_rows(parts, configs)
    found: dict[int, dict] = {}
    for cfg in configs:
        cells = normalize_cells(parts, rows, cfg)
        for row, (part, qty) in zip(rows, cells):
            if not part or qty <= 0 or is_placeholder_part(part):
                continue
            stock = part.get("stock")
            if stock is None:
                continue
            threshold = part.get("lowStockThreshold")
            threshold = float(threshold) if threshold is not None else 0
            if threshold <= 0 or float(stock) >= threshold:
                continue
            item = found.get(part["id"])
            if item is None:
                item = {
                    "id": part["id"],
                    "name": part.get("name") or "",
                    "cat": part.get("category") or "",
                    "stock": int(stock),
                    "threshold": int(threshold),
                    "used": [],
                }
                found[part["id"]] = item
            label = row["label"]
            if label not in item["used"]:
                item["used"].append(label)
    return list(found.values())


def zero_stock_items(payload: dict) -> list[dict]:
    """配置表内在用且库存为 0（含负库存/超卖）的物料，带使用它的配置名。"""
    parts = payload.get("parts") or []
    configs = payload.get("configs") or []
    rows = build_rows(parts, configs)
    found: dict[int, dict] = {}
    for cfg in configs:
        cells = normalize_cells(parts, rows, cfg)
        cfg_name = (cfg.get("name") or "").strip() or (cfg.get("code") or "").strip() or f"配置{cfg.get('id')}"
        for _row, (part, qty) in zip(rows, cells):
            if not part or qty <= 0 or is_placeholder_part(part):
                continue
            stock = part.get("stock")
            if stock is None or float(stock) > 0:
                continue
            entry = found.setdefault(part["id"], {"part": part, "configs": []})
            if cfg_name not in entry["configs"]:
                entry["configs"].append(cfg_name)
    order: dict[str, int] = {}
    for idx, p in enumerate(parts):
        order.setdefault(p.get("category") or "", idx)
    items = list(found.values())
    items.sort(key=lambda e: (order.get(e["part"].get("category") or "", 9999),
                              e["part"].get("name") or ""))
    return items


def stock_sync_hint(payload: dict) -> str:
    last = (payload.get("stockSyncedAt") or "").strip()
    when = f"（最近同步：{last[:16]}）" if last else ""
    return (
        f"⚠️ 库存由聚水潭同步，1小时更新一次，可能存在出入{when}，请以聚水潭实际库存为准。"
    )


def zero_stock_text(payload: dict, items: list[dict]) -> str:
    hint = stock_sync_hint(payload)
    if not items:
        return "配置表内在用的物料目前没有库存为 0 的。\n" + hint
    lines = [f"📦 配置表内在用、库存为 0 的物料共 {len(items)} 项："]
    for i, ent in enumerate(items, 1):
        part = ent["part"]
        stock = part.get("stock")
        stock_txt = str(stock)
        if stock is not None and int(stock) < 0:
            stock_txt = f"{stock}（负库存/超卖）"
        used = "、".join(ent["configs"][:3]) + (" 等" if len(ent["configs"]) > 3 else "")
        lines.append(f"{i}. [{part.get('category') or '未分类'}] {part.get('name') or ''} — 库存 {stock_txt}（用于：{used}）")
    lines.append("")
    lines.append(hint)
    return "\n".join(lines)


# ── 语义意图识别（规则匹配：说法不同但意思相同即可触发）───────────
_PUNCT_RE = re.compile(
    r"[\s\u3000，。！？、,.!?：:；;~～…\-—_/\\|·・\"'“”‘’（）()【】\[\]<>《》]+"
)
_CN_DIGITS = {"零": 0, "〇": 0, "一": 1, "二": 2, "两": 2, "三": 3,
              "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9}


def _normalize(text: str) -> tuple[str, str]:
    s = re.sub(r"@_user_\d+", " ", text or "")
    s = unicodedata.normalize("NFKC", s).lower().strip()
    compact = _PUNCT_RE.sub("", s)
    return s, compact


def _cn_to_int(token: str) -> int | None:
    token = (token or "").strip()
    if not token:
        return None
    if token.isdigit():
        return int(token)
    if "十" in token:
        left, _, right = token.partition("十")
        if (left and left not in _CN_DIGITS) or (right and right not in _CN_DIGITS):
            return None
        tens = _CN_DIGITS[left] if left else 1
        ones = _CN_DIGITS[right] if right else 0
        return tens * 10 + ones
    if all(ch in _CN_DIGITS for ch in token):
        return int("".join(str(_CN_DIGITS[ch]) for ch in token))
    return None


_LOWSTOCK_EXPLICIT = (
    "库存预警", "库存告警", "库存报警", "库存提醒", "库存不足提醒", "低库存预警", "缺货预警",
    "补货预警", "库存警告", "库存不足", "库存不够", "库存紧张", "低库存", "库存偏低",
    "库存低", "需要补货", "该补货了", "要补货", "该补货", "补货提醒", "缺货提醒",
)
_LOWSTOCK_WARN = ("预警", "告警", "报警", "提醒", "警告")
_STOCK_WORDS = ("库存", "存货", "备货", "物料", "配件", "货")
_ZERO_PHRASES = (
    "没库存", "没有库存", "无库存", "0库存", "零库存", "库存为0", "库存是0", "库存为零", "库存是零",
    "没货", "没有货", "无货", "缺货", "断货", "售罄", "卖光", "卖完", "用光", "用完",
    "库存空了", "库存见底", "库存没了", "库存空", "没东西了", "没物料了", "没有物料", "没备货",
)
_CONFIG_TOPIC_WORDS = ("配置", "套餐", "方案")
_IMAGE_WORDS = ("图", "存图", "截图", "截屏", "照片", "相片", "海报", "图片")
_SEND_WORDS = ("发", "来", "给", "要", "看", "出来", "导出", "展示", "整", "拿", "传")
_CONFIG_ASK_GUARD = (
    "利润", "成本", "毛利", "多少钱", "卖多少", "到手价", "售价", "价格", "怎么样", "如何",
    "为什么", "有哪些", "有什么", "包含", "型号", "规格", "改成", "修改", "保存", "删除",
    "新增", "增加", "替换", "换掉", "对比", "哪个好", "推荐", "赚", "亏", "税", "运费",
    "人工", "获客", "平台扣点", "退货", "是什么", "是啥", "什么意思",
)


def _is_lowstock_image_query(compact: str) -> bool:
    if any(w in compact for w in _LOWSTOCK_EXPLICIT):
        return True
    return any(w in compact for w in _LOWSTOCK_WARN) and any(w in compact for w in _STOCK_WORDS)


def _is_zero_stock_query(compact: str) -> bool:
    if any(w in compact for w in _ZERO_PHRASES):
        return True
    if re.search(r"库存.{0,4}(0|零)", compact):
        return True
    if re.search(r"(哪些|什么|哪个|啥|有没有|还有).{0,8}(没|无|缺).{0,4}(库存|货|备货|物料|东西)", compact):
        return True
    return False


def _is_config_image_query(raw_s: str, compact: str) -> bool:
    # 直接点名了配置名片段（办公高配 / 游戏入门 / 套三 / c03）也算在说配置
    named = any(tok in compact for tok in _KNOWN_CONFIG_TOKENS)
    has_topic = (
        named
        or "存图" in compact
        or any(w in compact for w in _CONFIG_TOPIC_WORDS)
        or bool(re.search(r"套[0-9零〇一二两三四五六七八九十]+", compact))
        or bool(re.search(r"(?<![a-z])c\s*0?\d{1,2}(?!\d)", compact))
    )
    if not has_topic:
        return False
    has_specific = (
        named
        or bool(re.search(r"(?:配置|套餐|方案|套)[0-9a-z零〇一二两三四五六七八九十]+", compact))
        or bool(re.search(r"第[0-9零〇一二两三四五六七八九十]+", compact))
        or bool(re.search(r"(?<![a-z])c\s*0?\d{1,2}(?!\d)", compact))
    )
    image_word = any(w in compact for w in _IMAGE_WORDS)
    # 「配置表 / 配件」这类没指明某一套的问题不发图
    if any(w in compact for w in ("配置表", "配件", "自配")) and not has_specific and not image_word:
        return False
    if any(w in compact for w in _CONFIG_ASK_GUARD) and not image_word:
        return False
    if image_word:
        return True
    # 只说了「配置」二字、没有具体指向（如「发一下配置建议」）时不抢 AI 的问答
    if any(w in compact for w in _SEND_WORDS) and (has_specific or named):
        return True
    # 单独一条「配置3」「配置三」「第三套」也直接发
    if has_specific and len(compact) <= 12 and "?" not in raw_s and "？" not in raw_s:
        return True
    return False


def detect_resource_intent(text: str) -> dict[str, Any] | None:
    """本地语义识别资源类提问，返回 {'kind': ...} 或 None。只做文本判断，不发网络请求。"""
    raw_s, compact = _normalize(text)
    if not compact:
        return None
    if _is_lowstock_image_query(compact):
        return {"kind": "lowstock_image"}
    if _is_zero_stock_query(compact):
        return {"kind": "zero_stock"}
    if _is_config_image_query(raw_s, compact):
        return {"kind": "config_image"}
    return None


# ── 配置定位 ────────────────────────────────────────────────
def _config_label(cfg: dict) -> str:
    name = (cfg.get("name") or "").strip() or "未命名配置"
    code = (cfg.get("code") or "").strip()
    return f"{name}（{code}）" if code else name


def _code_number(code: str) -> int | None:
    m = re.search(r"(\d+)\s*$", (code or "").strip())
    return int(m.group(1)) if m else None


def resolve_config(payload: dict, text: str) -> dict:
    """按配置名 / 编码 / 第 N 套（含中文数字）定位配置。"""
    configs = payload.get("configs") or []
    if not configs:
        return {"error": "empty"}
    _raw_s, compact = _normalize(text)
    hits: dict[int, int] = {}

    # 1) 配置名 / 编码直接命中（名称拆段：套三 / 办公高配 / 游戏入门 等）
    for idx, cfg in enumerate(configs):
        name = (cfg.get("name") or "").strip()
        code = (cfg.get("code") or "").strip()
        score = 0
        if code and len(code) >= 2 and code.lower() in compact:
            score = max(score, len(code) + 2)
        if name:
            name_c = _PUNCT_RE.sub("", unicodedata.normalize("NFKC", name).lower())
            if len(name_c) >= 2 and name_c in compact:
                score = max(score, len(name_c) + 1)
            for seg in re.split(r"[\s·・\-—_/|,，]+", name):
                seg_c = _PUNCT_RE.sub("", unicodedata.normalize("NFKC", seg).lower())
                if len(seg_c) >= 2 and seg_c in compact:
                    score = max(score, len(seg_c))
        if score > 0:
            hits[idx] = score

    # 2) 数字序号：配置3 / 配置C03 / 第3套 / 3号配置 / 套三
    number: int | None = None
    m = re.search(r"(?:配置|套餐|方案|套)\s*([a-z]?\d+|[零〇一二两三四五六七八九十]+)", compact)
    if m:
        tok = m.group(1)
        if re.fullmatch(r"[a-z]\d+", tok):
            number = int(re.sub(r"\D", "", tok))
        else:
            number = _cn_to_int(tok)
    if number is None:
        m = re.search(r"第\s*([0-9]+|[零〇一二两三四五六七八九十]+)\s*(?:个|套|份|款|号)?", compact)
        if m:
            number = _cn_to_int(m.group(1))
    if number is None:
        m = re.search(r"([0-9]+|[零〇一二两三四五六七八九十]+)\s*号\s*(?:配置|套餐|方案|套)", compact)
        if m:
            number = _cn_to_int(m.group(1))
    if number is None:
        m = re.search(r"(?<![a-z])c0*(\d{1,2})(?!\d)", compact)
        if m:
            number = int(m.group(1))

    if not hits and number is not None:
        for idx, cfg in enumerate(configs):
            if _code_number(cfg.get("code") or "") == number:
                hits[idx] = 100
                break
        if not hits:
            cn = "零一二三四五六七八九十"
            for idx, cfg in enumerate(configs):
                name = cfg.get("name") or ""
                if 0 < number < len(cn) and f"套{cn[number]}" in name:
                    hits[idx] = 90
                    break
        if not hits and 1 <= number <= len(configs):
            hits[number - 1] = 80

    if not hits:
        return {"error": "not_found"}
    if len(hits) > 1:
        best = max(hits.values())
        top = [idx for idx, sc in hits.items() if sc == best]
        if len(top) == 1:
            return {"config": configs[top[0]]}
        return {"error": "ambiguous", "candidates": [configs[i] for i in top]}
    idx = next(iter(hits))
    return {"config": configs[idx]}


def config_list_text(payload: dict, header: str = "没找到对应的配置", configs: list[dict] | None = None) -> str:
    targets = configs if configs is not None else (payload.get("configs") or [])
    if not targets:
        return "配置表里目前没有启用的配置。"
    lines = [f"{header}，现有配置："]
    for i, c in enumerate(targets, 1):
        lines.append(f"{i}. {_config_label(c)}")
    lines.append("用法：@机器人 发配置3 / 发配置C03 / 发「办公高配」都可以。")
    return "\n".join(lines)


# ── 图片渲染（复刻 app.js 的存图版式，浅色经典风格）─────────────
SCALE = 2
_FONT_CACHE: dict[tuple[bool, int], ImageFont.FreeTypeFont] = {}
_FONT_REGULAR_PATHS = [
    r"C:\Windows\Fonts\msyh.ttc",
    r"C:\Windows\Fonts\simhei.ttf",
    r"C:\Windows\Fonts\simsun.ttc",
]
_FONT_BOLD_PATHS = [
    r"C:\Windows\Fonts\msyhbd.ttc",
    r"C:\Windows\Fonts\msyh.ttc",
    r"C:\Windows\Fonts\simhei.ttf",
]

TONE_CLASSIC = {
    "bg": "#ffffff", "head": "#f5f5f7", "title": "#1d1d1f", "sub": "#86868b", "date": "#a1a1a6",
    "th": "#6e6e73", "label": "#424245", "bad": "#dc2626", "zeroBg": "#fef2f2",
    "lineStrong": "#e5e5ea", "line": "#ececf0", "headLine": "#e5e5ea", "radius": 12,
}


def _font(bold: bool, size_css: float):
    px = int(round(size_css * SCALE))
    key = (bold, px)
    cached = _FONT_CACHE.get(key)
    if cached is not None:
        return cached
    for path in (_FONT_BOLD_PATHS if bold else _FONT_REGULAR_PATHS):
        if os.path.exists(path):
            try:
                f = ImageFont.truetype(path, px)
                _FONT_CACHE[key] = f
                return f
            except Exception:
                continue
    f = ImageFont.load_default()
    _FONT_CACHE[key] = f
    return f


def _fit(draw: ImageDraw.ImageDraw, text: Any, max_css_w: float, font) -> str:
    s = str(text if text is not None else "")
    limit = max_css_w * SCALE
    if draw.textlength(s, font=font) <= limit:
        return s
    while len(s) > 1 and draw.textlength(s + "…", font=font) > limit:
        s = s[:-1]
    return s + "…"


def _rounded_mask(size: tuple[int, int], radius: int) -> Image.Image:
    mask = Image.new("L", size, 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, size[0] - 1, size[1] - 1], radius=radius, fill=255)
    return mask


def _png_bytes(img: Image.Image) -> bytes:
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _today_label() -> str:
    now = datetime.now()
    return f"{now.year}/{now.month}/{now.day}"


def sheet_image_items(payload: dict, cfg: dict) -> list[dict]:
    """按前端 buildSheetImage 的取数口径：固定表行对齐配件与数量。"""
    parts = payload.get("parts") or []
    configs = payload.get("configs") or []
    rows = build_rows(parts, configs)
    cells = normalize_cells(parts, rows, cfg)
    items: list[dict] = []
    for row, (part, qty) in zip(rows, cells):
        qty_num = int(qty or 0)
        if part is None and not qty_num:
            continue
        items.append({
            "label": row["label"],
            "name": (part.get("name") if part else "—") or "—",
            "qty": qty_num if qty_num else "",
        })
    if not items:
        items.append({"label": "—", "name": "（空配置）", "qty": ""})
    return items


def render_sheet_image(payload: dict, cfg: dict) -> bytes:
    items = sheet_image_items(payload, cfg)
    W, PAD, HEAD_H, ROW_H, TOP = 720, 32, 42, 44, 112
    table_w = W - PAD * 2
    table_h = HEAD_H + len(items) * ROW_H
    H = TOP + table_h + 40
    C = TONE_CLASSIC

    img = Image.new("RGB", (W * SCALE, H * SCALE), C["bg"])
    draw = ImageDraw.Draw(img)
    company = (payload.get("companyName") or "米奇妙妙屋").strip()
    title = (cfg.get("name") or "配置").strip() or "配置"

    draw.text((PAD * SCALE, 44 * SCALE), _fit(draw, title, table_w - 60, _font(True, 23)),
              font=_font(True, 23), fill=C["title"], anchor="lm")
    draw.text((PAD * SCALE, 72 * SCALE),
              _fit(draw, f"{company} · 配置明细", table_w - 80, _font(False, 12.5)),
              font=_font(False, 12.5), fill=C["sub"], anchor="lm")
    draw.text(((W - PAD) * SCALE, 72 * SCALE), _today_label(),
              font=_font(False, 12.5), fill=C["date"], anchor="rm")

    col_item, col_qty = 148, 64
    x1 = col_item
    name_w = table_w - col_qty - 12 - (x1 + 10)

    table = Image.new("RGB", (table_w * SCALE, table_h * SCALE), C["bg"])
    td = ImageDraw.Draw(table)
    td.rectangle([0, 0, table_w * SCALE, HEAD_H * SCALE], fill=C["head"])
    f_th = _font(False, 13)
    td.text((18 * SCALE, HEAD_H * SCALE / 2), "项目", font=f_th, fill=C["th"], anchor="lm")
    td.text(((x1 + 10) * SCALE, HEAD_H * SCALE / 2), "配件", font=f_th, fill=C["th"], anchor="lm")
    td.text(((table_w - 18) * SCALE, HEAD_H * SCALE / 2), "数量", font=f_th, fill=C["th"], anchor="rm")
    td.line([0, HEAD_H * SCALE + 1, table_w * SCALE, HEAD_H * SCALE + 1], fill=C["headLine"], width=2)
    for i, it in enumerate(items):
        y = HEAD_H + i * ROW_H
        if i > 0:
            td.line([0, y * SCALE + 1, table_w * SCALE, y * SCALE + 1], fill=C["line"], width=2)
        cy = (y + ROW_H / 2) * SCALE
        f_label = _font(False, 13.5)
        td.text((18 * SCALE, cy), _fit(td, it["label"], col_item - 26, f_label),
                font=f_label, fill=C["label"], anchor="lm")
        f_name = _font(False, 14)
        td.text(((x1 + 10) * SCALE, cy), _fit(td, it["name"], name_w, f_name),
                font=f_name, fill=C["title"], anchor="lm")
        if it["qty"] != "":
            td.text(((table_w - 18) * SCALE, cy), str(it["qty"]),
                    font=f_name, fill=C["title"], anchor="rm")
    table = table.convert("RGBA")
    table.putalpha(_rounded_mask(table.size, C["radius"] * SCALE))
    img.paste(table, (PAD * SCALE, TOP * SCALE), table)
    draw.rounded_rectangle(
        [PAD * SCALE + 1, TOP * SCALE + 1, (PAD + table_w) * SCALE - 1, (TOP + table_h) * SCALE - 1],
        radius=C["radius"] * SCALE, outline=C["lineStrong"], width=2,
    )
    return _png_bytes(img)


def render_lowstock_image(payload: dict, items: list[dict]) -> bytes:
    W, PAD, HEAD_H, ROW_H, TOP = 520, 28, 42, 44, 112
    table_w = W - PAD * 2
    row_count = max(len(items), 1)
    H = TOP + HEAD_H + row_count * ROW_H + 40
    C = TONE_CLASSIC

    img = Image.new("RGB", (W * SCALE, H * SCALE), C["bg"])
    draw = ImageDraw.Draw(img)
    company = (payload.get("companyName") or "米奇妙妙屋").strip()
    zero_count = sum(1 for p in items if int(p.get("stock") or 0) <= 0)

    draw.text((PAD * SCALE, 44 * SCALE), "库存不足提醒", font=_font(True, 23), fill=C["title"], anchor="lm")
    subtitle = f"{company} · 共 {len(items)} 项低于各自分类预警值" + (
        f"（{zero_count} 项无库存）" if zero_count else ""
    )
    draw.text((PAD * SCALE, 72 * SCALE), _fit(draw, subtitle, table_w - 80, _font(False, 12.5)),
              font=_font(False, 12.5), fill=C["sub"], anchor="lm")
    draw.text(((W - PAD) * SCALE, 72 * SCALE), _today_label(),
              font=_font(False, 12.5), fill=C["date"], anchor="rm")

    cat_x = table_w - 168
    stock_x = table_w - 88
    name_w = cat_x - 14 - 18
    cat_w = stock_x - 10 - cat_x
    table_h = HEAD_H + row_count * ROW_H

    table = Image.new("RGB", (table_w * SCALE, table_h * SCALE), C["bg"])
    td = ImageDraw.Draw(table)
    td.rectangle([0, 0, table_w * SCALE, HEAD_H * SCALE], fill=C["head"])
    f_th = _font(False, 13)
    td.text((18 * SCALE, HEAD_H * SCALE / 2), "物料", font=f_th, fill=C["th"], anchor="lm")
    td.text((cat_x * SCALE, HEAD_H * SCALE / 2), "分类", font=f_th, fill=C["th"], anchor="lm")
    td.text(((table_w - 18) * SCALE, HEAD_H * SCALE / 2), "当前库存", font=f_th, fill=C["th"], anchor="rm")
    td.line([0, HEAD_H * SCALE + 1, table_w * SCALE, HEAD_H * SCALE + 1], fill=C["headLine"], width=2)
    for i, p in enumerate(items):
        y = HEAD_H + i * ROW_H
        zero = int(p.get("stock") or 0) <= 0
        if zero:
            td.rectangle([0, y * SCALE, table_w * SCALE, (y + ROW_H) * SCALE], fill=C["zeroBg"])
        if i > 0:
            td.line([0, y * SCALE + 1, table_w * SCALE, y * SCALE + 1], fill=C["line"], width=2)
        cy = (y + ROW_H / 2) * SCALE
        f_name = _font(zero, 13.5)
        td.text((18 * SCALE, cy), _fit(td, p.get("name") or "", name_w, f_name),
                font=f_name, fill=C["bad"] if zero else C["title"], anchor="lm")
        f_cat = _font(False, 13)
        cat_text = " / ".join(p.get("used") or []) or p.get("cat") or "—"
        td.text((cat_x * SCALE, cy), _fit(td, cat_text, cat_w, f_cat),
                font=f_cat, fill=C["bad"] if zero else C["th"], anchor="lm")
        f_stock = _font(zero, 14)
        td.text(((table_w - 18) * SCALE, cy), str(p.get("stock")),
                font=f_stock, fill=C["bad"] if zero else C["title"], anchor="rm")
    table = table.convert("RGBA")
    table.putalpha(_rounded_mask(table.size, C["radius"] * SCALE))
    img.paste(table, (PAD * SCALE, TOP * SCALE), table)
    draw.rounded_rectangle(
        [PAD * SCALE + 1, TOP * SCALE + 1, (PAD + table_w) * SCALE - 1, (TOP + table_h) * SCALE - 1],
        radius=C["radius"] * SCALE, outline=C["lineStrong"], width=2,
    )
    return _png_bytes(img)
