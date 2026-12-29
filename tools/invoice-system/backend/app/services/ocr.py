"""PaddleOCR 封装。

- 懒加载：首次识别才把模型读进内存（约几十秒），避免拖慢服务启动
- 失败降级：PaddleOCR / paddlepaddle 没装好时，available() 返回 False，
  调用方把文件标记为「文本层缺失、OCR 不可用」，系统其余功能照常可用
"""

from __future__ import annotations

import io
import logging
import threading

from ..config import OCR_ENABLED

log = logging.getLogger("invoice.ocr")

_lock = threading.Lock()
_engine = None
_init_error = ""


def available() -> bool:
    if not OCR_ENABLED:
        return False
    try:
        import paddleocr  # noqa: F401
    except Exception as exc:  # noqa: BLE001
        global _init_error
        _init_error = str(exc)
        return False
    return True


def error() -> str:
    return _init_error


def _get_engine():
    global _engine, _init_error
    if _engine is not None:
        return _engine
    with _lock:
        if _engine is None:
            from paddleocr import PaddleOCR

            log.info("首次加载 PaddleOCR 模型，请稍候…")
            # show_log=False：paddle 默认会往 stdout 打大量调试信息
            _engine = PaddleOCR(use_angle_cls=True, lang="ch", show_log=False)
            log.info("PaddleOCR 模型加载完成")
    return _engine


def ocr_png(png_bytes: bytes) -> tuple[str, float]:
    """对单页 PNG 做识别，返回 (文本行拼成的字符串, 平均置信度)。"""
    import numpy as np
    from PIL import Image

    image = np.array(Image.open(io.BytesIO(png_bytes)).convert("RGB"))
    result = _get_engine().ocr(image, cls=True)

    lines: list[str] = []
    scores: list[float] = []
    for block in result or []:
        for item in block or []:
            try:
                text = item[1][0]
                score = float(item[1][1])
            except (IndexError, TypeError, ValueError):
                continue
            if text:
                lines.append(text)
                scores.append(score)
    confidence = sum(scores) / len(scores) if scores else 0.0
    return "\n".join(lines), round(confidence, 4)
