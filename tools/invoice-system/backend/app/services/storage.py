"""文件存储。

本地存储按「年份/月份/发票类型」分目录，内部文件名统一用 UUID，
原始文件名只存数据库，任何路径都不拼接用户输入，避免路径穿越。

同时定义 StorageBackend 抽象，将来接对象存储（S3/OSS/MinIO）时
只需实现同一组方法，业务代码不用改。
"""

from __future__ import annotations

import hashlib
import re
import shutil
import uuid
from abc import ABC, abstractmethod
from datetime import date, datetime
from pathlib import Path
from typing import BinaryIO

from ..config import TMP_DIR, UPLOAD_DIR

_INCOMING = UPLOAD_DIR / "_incoming"
_SAFE = re.compile(r"[^\w\u4e00-\u9fa5()\-]+")


def safe_dirname(name: str, fallback: str = "未分类") -> str:
    """目录名安全化：去掉路径分隔符与非法字符，限制长度。"""
    name = (name or "").strip().replace("/", "_").replace("\\", "_")
    name = _SAFE.sub("_", name).strip("._")
    return (name or fallback)[:40]


class StorageBackend(ABC):
    """存储接口（本地实现 + 预留对象存储）。"""

    @abstractmethod
    def save_incoming(self, stream: BinaryIO, uid: str) -> tuple[str, int, str]:
        """落到临时区，返回 (相对路径, 字节数, sha256)。"""

    @abstractmethod
    def finalize(self, uid: str, issue_date: date | None, invoice_type: str, uploaded_at: datetime) -> str:
        """按年月与类型归档，返回最终相对路径。"""

    @abstractmethod
    def abs_path(self, rel: str) -> Path: ...

    @abstractmethod
    def delete(self, rel: str) -> None: ...


class LocalStorage(StorageBackend):
    def __init__(self, root: Path = UPLOAD_DIR) -> None:
        self.root = root
        (self.root / "_incoming").mkdir(parents=True, exist_ok=True)

    def save_incoming(self, stream: BinaryIO, uid: str) -> tuple[str, int, str]:
        """边写边算 SHA-256，避免大文件二次读盘。"""
        rel = f"_incoming/{uid}.pdf"
        target = self.root / rel
        digest = hashlib.sha256()
        size = 0
        with target.open("wb") as fh:
            while True:
                chunk = stream.read(1024 * 1024)
                if not chunk:
                    break
                size += len(chunk)
                digest.update(chunk)
                fh.write(chunk)
        return rel, size, digest.hexdigest()

    def finalize(self, uid: str, issue_date: date | None, invoice_type: str, uploaded_at: datetime) -> str:
        # 有开票日期按开票年月归档，没有就按上传年月，保证目录可预期
        anchor = issue_date or uploaded_at.date()
        folder = f"{anchor.year:04d}/{anchor.month:02d}/{safe_dirname(invoice_type, '未分类')}"
        rel = f"{folder}/{uid}.pdf"
        target = self.root / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        src = self.root / f"_incoming/{uid}.pdf"
        if src.exists():
            shutil.move(str(src), str(target))
        return rel

    def abs_path(self, rel: str) -> Path:
        """只接受数据库里的相对路径，并做一次越界校验。"""
        root = self.root.resolve()
        path = (root / rel).resolve()
        # 不能用字符串 startswith：root=C:\a\uploads 时 C:\a\uploads_evil 也会命中，
        # 必须按目录层级判断，path 要么就是 root 本身，要么 root 是它的父目录之一。
        if path != root and root not in path.parents:
            raise ValueError("非法文件路径")
        return path

    def delete(self, rel: str) -> None:
        try:
            self.abs_path(rel).unlink(missing_ok=True)
        except (ValueError, OSError):
            pass


class ObjectStorageStub(StorageBackend):
    """对象存储占位实现：接入 S3/OSS/MinIO 时在这里补齐。"""

    def __init__(self, *_args, **_kwargs) -> None:
        raise NotImplementedError("对象存储尚未接入，请使用 INVOICE_STORAGE=local")

    def save_incoming(self, stream: BinaryIO, uid: str):  # pragma: no cover
        raise NotImplementedError

    def finalize(self, uid, issue_date, invoice_type, uploaded_at):  # pragma: no cover
        raise NotImplementedError

    def abs_path(self, rel):  # pragma: no cover
        raise NotImplementedError

    def delete(self, rel):  # pragma: no cover
        raise NotImplementedError


_instance: LocalStorage | None = None


def get_storage() -> LocalStorage:
    global _instance
    if _instance is None:
        _instance = LocalStorage()
    return _instance


def new_uid() -> str:
    return str(uuid.uuid4())


def tmp_path(suffix: str = ".pdf") -> Path:
    """临时文件（导出 ZIP/Excel 用），由调用方负责清理。"""
    return TMP_DIR / f"{uuid.uuid4().hex}{suffix}"
