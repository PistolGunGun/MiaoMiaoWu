"""PDF 文本提取与页面渲染。

优先读 PDF 自带文本层（电子发票都有），读不到再交给 OCR。
页面渲染用于把扫描页转成图片喂给 PaddleOCR。
"""

from __future__ import annotations

from pathlib import Path

try:  # PyMuPDF >= 1.24 同时提供 pymupdf / fitz 两个模块名
    import pymupdf as fitz
except ImportError:  # pragma: no cover - 老版本只提供 fitz
    import fitz  # type: ignore


def page_count(path: str | Path) -> int:
    doc = fitz.open(str(path))
    try:
        return doc.page_count
    finally:
        doc.close()


def extract_text_layer(path: str | Path) -> tuple[list[str], int]:
    """返回逐页文本与页数。整本都是空字符串时说明是扫描件。"""
    doc = fitz.open(str(path))
    try:
        pages = [(p.get_text("text") or "") for p in doc]
        return pages, doc.page_count
    finally:
        doc.close()


def extract_with_pdfplumber(path: str | Path) -> list[str] | None:
    """fitz 抽不出内容时的回退方案（个别 PDF 的字体编码 fitz 处理不好）。"""
    try:
        import pdfplumber

        with pdfplumber.open(str(path)) as pdf:
            return [(p.extract_text() or "") for p in pdf.pages]
    except Exception:  # noqa: BLE001 - 回退失败就交给 OCR
        return None


def render_page_png(path: str | Path, page_no: int, dpi: int = 200) -> bytes:
    """把第 page_no 页（从 1 开始）渲染成 PNG，供 OCR 使用。"""
    doc = fitz.open(str(path))
    try:
        page = doc[page_no - 1]
        zoom = dpi / 72.0
        pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=False)
        return pix.tobytes("png")
    finally:
        doc.close()


def looks_like_pdf(head: bytes) -> bool:
    """校验真实文件格式的魔数，不只看扩展名。"""
    return b"%PDF-" in head[:1024]
