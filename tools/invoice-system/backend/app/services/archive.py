"""ZIP 压缩包处理：只取包内 PDF，带名称清洗与数量/体积保护。

安全要点：
- 落盘永远用 UUID，绝不使用包内路径，天然免疫 zip slip（路径穿越）；
- 包内名称只用于展示与分类辅助，仍然清洗盘符、`..` 和绝对路径；
- 单条与总量都限制解压体积，不信任 header 里声明的大小，防 zip 炸弹。
"""

from __future__ import annotations

import re
import zipfile
from dataclasses import dataclass
from pathlib import PurePosixPath

ZIP_SUFFIXES = {".zip"}
# 浏览器/系统给的压缩包 MIME 五花八门，只拦明显不是压缩包的
ZIP_MIME = {
    "application/zip",
    "application/x-zip-compressed",
    "application/x-zip",
    "multipart/x-zip",
    "application/octet-stream",
    "",
}
ZIP_MAGIC = (b"PK\x03\x04", b"PK\x05\x06", b"PK\x07\x08")
_DRIVE = re.compile(r"^[A-Za-z]:")


@dataclass(frozen=True)
class ArchiveEntry:
    """包内一个待处理的 PDF 条目。"""

    name: str
    size: int
    info: zipfile.ZipInfo


def is_zip_name(name: str) -> bool:
    return PurePosixPath(str(name or "")).suffix.lower() in ZIP_SUFFIXES


# 天猫/淘宝订单号：以纯数字为主，常见 16~19 位。
# 发票号码固定 20 位、下载时间戳固定 14 位（yyyyMMddHHmmss），靠长度和形态区分。
# 新命名还有一类：前面是 11 位中国手机号 + 发票号码 + 公司名
_ORDER_NO = re.compile(r"\d{10,24}")
_TIMESTAMP = re.compile(r"20\d{12}")
_PHONE = re.compile(r"1[3-9]\d{9}")  # 中国手机号 11 位


def parse_order_no(filename: str) -> str:
    """从文件名解析订单号（不读 PDF 内容）。

    新命名 1：3868123456789012345_dzfp_26952000005522192641_公司名_20261221182230.pdf
    新命名 2：13133403538_26952000005522328166_公司名.pdf（前面是 11 位手机号，也作为订单标识录入）
    老命名：dzfp_26952000005522192641_公司名_20261221182230.pdf（第一段是 dzfp，不会命中，返回空）

    订单号只可能出现在第一段，所以只看 first segment：
    - 第一段是纯数字、且第二段以 dzfp 开头 → 认（明确的批量下载命名）
    - 第一段是 11 位中国手机号形态（1 开头）→ 也认作订单标识
    - 没有 dzfp 前缀时兜底：只认 16 位以上、且不是 14 位时间戳形态的数字
    """
    stem = PurePosixPath(str(filename or "").replace("\\", "/")).stem
    parts = [p.strip() for p in stem.split("_") if p.strip()]
    if not parts:
        return ""
    head = parts[0]
    if not _ORDER_NO.fullmatch(head):
        return ""
    # 14 位且以 20 开头是 yyyyMMddHHmmss 下载时间戳，不是订单号
    if _TIMESTAMP.fullmatch(head):
        return ""
    # 11 位手机号（1 开头）也认作订单标识
    if _PHONE.fullmatch(head):
        return head
    if len(parts) > 1 and parts[1].lower().startswith("dzfp"):
        return head
    if len(head) >= 16:
        return head
    return ""


def is_zip_head(head: bytes) -> bool:
    return any(head.startswith(magic) for magic in ZIP_MAGIC)


def _decode_name(info: zipfile.ZipInfo) -> str:
    """还原包内文件名。

    Windows 资源管理器 / WinRAR 打的包常用 GBK 且不设 UTF-8 标志位，
    zipfile 会按 cp437 解成乱码，这里按原字节重新用 GBK 解一次。
    """
    if info.flag_bits & 0x800:
        return info.filename
    try:
        return info.filename.encode("cp437").decode("gbk")
    except (UnicodeEncodeError, UnicodeDecodeError):
        return info.filename


def clean_member_name(raw: str) -> str:
    """清洗包内路径：转 /、去掉盘符与 ..，只保留展示用的相对层级。"""
    text = str(raw or "").replace("\\", "/").lstrip("/")
    if _DRIVE.match(text):
        text = text[2:].lstrip("/")
    parts = [p for p in PurePosixPath(text).parts if p not in ("..", ".", "/", "")]
    return "/".join(parts)[:512]


def list_pdf_entries(zf: zipfile.ZipFile) -> tuple[list[ArchiveEntry], int]:
    """列出包内 PDF 条目，返回 (条目, 跳过的数量)。

    目录、隐藏文件（`.DS_Store` 等）、macOS 的 `__MACOSX/` 资源叉、
    以及包内嵌套的压缩包都会被跳过（不做递归解包）。
    """
    entries: list[ArchiveEntry] = []
    skipped = 0
    for info in zf.infolist():
        if info.is_dir():
            continue
        name = clean_member_name(_decode_name(info))
        base = PurePosixPath(name).name
        if not name or name.startswith("__MACOSX/") or base.startswith("."):
            skipped += 1
            continue
        if PurePosixPath(name).suffix.lower() != ".pdf":
            skipped += 1
            continue
        entries.append(ArchiveEntry(name=name, size=info.file_size, info=info))
    return entries, skipped


def read_entry(zf: zipfile.ZipFile, entry: ArchiveEntry, limit: int) -> bytes:
    """读取单个条目，超过 limit 直接判超限（不信任 header 声明的大小）。"""
    with zf.open(entry.info) as fh:
        data = fh.read(limit + 1)
    if len(data) > limit:
        raise ValueError("文件超过单文件上限")
    return data
