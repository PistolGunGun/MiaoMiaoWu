"""上传接口：批量 / 文件夹结构 / ZIP 压缩包解包 / 校验 / 去重 / 投递识别任务。"""

from __future__ import annotations

import io
import logging
import shutil
import tempfile
import zipfile
from pathlib import Path, PurePosixPath

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status
from sqlalchemy.orm import Session

from ..config import (
    MAX_ARCHIVE_BYTES,
    MAX_ARCHIVE_FILES,
    MAX_ARCHIVE_MB,
    MAX_BATCH_FILES,
    MAX_UPLOAD_BYTES,
    MAX_UPLOAD_MB,
    TMP_DIR,
)
from ..db import get_db
from ..models import STATUS_QUEUED, Invoice
from ..schemas import CurrentUser, UploadResponse, UploadResultItem
from ..security import can_view, current_user, require_internal
from ..services import audit
from ..services.archive import (
    ZIP_MIME,
    clean_member_name,
    is_zip_head,
    is_zip_name,
    list_pdf_entries,
    parse_order_no,
    read_entry,
)
from ..services.extract import looks_like_pdf
from ..services.storage import get_storage, new_uid
from ..tasks import enqueue

log = logging.getLogger("invoice.upload")
router = APIRouter(prefix="/api/upload", tags=["upload"])

ALLOWED_EXT = {".pdf"}
ALLOWED_MIME = {"application/pdf", "application/octet-stream", "application/x-pdf", ""}


def _client_ip(request: Request) -> str:
    return request.client.host if request.client else ""


def _clean_rel_path(path: str, fallback: str) -> str:
    """规范化文件夹相对路径：去掉 .. / 绝对路径前缀，只保留展示用的层级。

    这个值只用于「来源文件夹」展示和辅助分类，绝不会拼进存储路径，
    但仍要清理，避免把可疑字符串写进库、导出表和日志。
    """
    raw = str(path or "").replace("\\", "/")
    parts = [p for p in PurePosixPath(raw).parts if p not in ("..", ".", "/", "")]
    cleaned = "/".join(parts)
    return (cleaned or fallback)[:512]


def _fail(original_name: str, message: str) -> UploadResultItem:
    return UploadResultItem(ok=False, original_name=original_name, message=message)


def _ingest_pdf(
    db: Session,
    user: CurrentUser,
    stream,
    original_name: str,
    rel_path: str,
    mime: str,
    ip: str,
) -> UploadResultItem:
    """校验一个 PDF 流、入库并投递识别任务。

    普通文件和压缩包内的文件都走这一条路径，保证去重、审计、排队逻辑完全一致。
    """
    storage = get_storage()

    head = stream.read(1024)
    if not looks_like_pdf(head):
        return UploadResultItem(ok=False, original_name=original_name, message="文件内容不是有效的 PDF")
    stream.seek(0)

    uid = new_uid()
    try:
        rel_storage, size, sha256 = storage.save_incoming(stream, uid)
    except Exception as exc:  # noqa: BLE001
        log.exception("保存上传文件失败")
        return UploadResultItem(ok=False, original_name=original_name, message=f"保存失败：{exc}")

    if size == 0:
        storage.delete(rel_storage)
        return UploadResultItem(ok=False, original_name=original_name, message="空文件（0 字节）")
    if size > MAX_UPLOAD_BYTES:
        storage.delete(rel_storage)
        return UploadResultItem(ok=False, original_name=original_name, message=f"文件超过 {MAX_UPLOAD_MB} MB 上限")

    # 哈希去重：同内容只入库一次，提示用户
    existed = db.query(Invoice).filter(Invoice.sha256 == sha256).first()
    if existed is not None:
        storage.delete(rel_storage)
        # 字节完全相同 = 同一张发票，只是这次文件名带上了天猫订单号：
        # 原记录还是空的时候补上，人工填过的不覆盖
        filled = ""
        new_order_no = parse_order_no(original_name)
        if new_order_no and not existed.order_no:
            existed.order_no = new_order_no
            db.commit()
            audit.write(db, "update", user, existed.id, f"重复上传补齐天猫订单号 {new_order_no}", ip)
            db.commit()
            filled = f"，已补天猫订单号 {new_order_no}"
        return UploadResultItem(
            ok=False,
            original_name=original_name,
            invoice_id=existed.id,
            status="duplicated",
            message=f"重复文件（已存在：{existed.original_name}）{filled}",
            size=size,
        )

    invoice = Invoice(
        uid=uid,
        original_name=original_name[:255],
        rel_path=str(rel_path)[:512],
        storage_path=rel_storage,
        size=size,
        sha256=sha256,
        mime=mime,
        # 天猫订单号来自文件名前缀（订单号_dzfp_…），上传时就写入，不等 OCR
        order_no=parse_order_no(original_name),
        status=STATUS_QUEUED,
        owner_id=user.id,
        owner_name=user.name,
    )
    db.add(invoice)
    db.commit()
    db.refresh(invoice)

    audit.write(db, "upload", user, invoice.id, f"上传 {original_name}", ip)
    db.commit()

    channel = enqueue(invoice.id)
    return UploadResultItem(
        ok=True,
        original_name=original_name,
        invoice_id=invoice.id,
        status=STATUS_QUEUED,
        message=f"已排队（{channel}）",
        size=size,
    )


def _ingest_zip(
    db: Session,
    user: CurrentUser,
    upload: UploadFile,
    original_name: str,
    ip: str,
) -> list[UploadResultItem]:
    """解包 ZIP，逐个识别包内 PDF；包内再套的压缩包不递归。"""
    zip_stem = PurePosixPath(original_name).stem
    workdir = Path(tempfile.mkdtemp(prefix="zip-", dir=TMP_DIR))
    archive_path = workdir / "archive.zip"
    try:
        with archive_path.open("wb") as fh:
            shutil.copyfileobj(upload.file, fh, 1024 * 1024)

        try:
            zf = zipfile.ZipFile(archive_path)
        except zipfile.BadZipFile:
            return [UploadResultItem(ok=False, original_name=original_name, message="压缩包已损坏或不是有效的 ZIP")]

        with zf:
            entries, skipped = list_pdf_entries(zf)
            if not entries:
                hint = f"（已跳过 {skipped} 个非 PDF 文件）" if skipped else ""
                return [
                    UploadResultItem(ok=False, original_name=original_name, message=f"压缩包里没有 PDF 文件{hint}")
                ]

            dropped = 0
            if len(entries) > MAX_ARCHIVE_FILES:
                dropped = len(entries) - MAX_ARCHIVE_FILES
                entries = entries[:MAX_ARCHIVE_FILES]

            items: list[UploadResultItem] = []
            total = 0
            for entry in entries:
                name = PurePosixPath(entry.name).name
                if entry.size > MAX_UPLOAD_BYTES:
                    items.append(
                        UploadResultItem(ok=False, original_name=name, message=f"文件超过 {MAX_UPLOAD_MB} MB 上限")
                    )
                    continue
                total += entry.size
                if total > MAX_ARCHIVE_BYTES:
                    items.append(
                        UploadResultItem(
                            ok=False,
                            original_name=original_name,
                            message=f"解压后总大小超过 {MAX_ARCHIVE_MB} MB 上限，剩余文件已跳过",
                        )
                    )
                    break
                try:
                    data = read_entry(zf, entry, MAX_UPLOAD_BYTES)
                except ValueError:
                    items.append(
                        UploadResultItem(ok=False, original_name=name, message=f"文件超过 {MAX_UPLOAD_MB} MB 上限")
                    )
                    continue
                except Exception as exc:  # noqa: BLE001 - 加密/损坏的单条不应中断整包
                    log.warning("读取压缩包条目失败 %s：%s", entry.name, exc)
                    items.append(UploadResultItem(ok=False, original_name=name, message="压缩包内文件读取失败"))
                    continue

                inner_rel = _clean_rel_path(f"{zip_stem}/{clean_member_name(entry.name)}", f"{zip_stem}/{name}")
                items.append(_ingest_pdf(db, user, io.BytesIO(data), name, inner_rel, "application/pdf", ip))

            if dropped:
                items.append(
                    UploadResultItem(
                        ok=False,
                        original_name=original_name,
                        message=f"压缩包内超过 {MAX_ARCHIVE_FILES} 个文件，已忽略其余 {dropped} 个",
                    )
                )
            return items
    except Exception as exc:  # noqa: BLE001
        log.exception("解压压缩包失败")
        return [UploadResultItem(ok=False, original_name=original_name, message=f"解压失败：{exc}")]
    finally:
        shutil.rmtree(workdir, ignore_errors=True)


@router.post("", response_model=UploadResponse)
async def upload_files(
    request: Request,
    files: list[UploadFile] = File(...),
    rel_paths: list[str] = Form(default=[]),
    db: Session = Depends(get_db),
    user: CurrentUser = Depends(current_user),
) -> UploadResponse:
    """接收一批 PDF / ZIP（支持保留文件夹相对路径），逐个校验后入库并投递识别任务。

    ZIP 会被解包，包内每个 PDF 都按普通上传处理，返回结果里逐条列出包内文件。
    """
    require_internal(user)
    if len(files) > MAX_BATCH_FILES:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, f"单批最多 {MAX_BATCH_FILES} 个文件")

    ip = _client_ip(request)
    items: list[UploadResultItem] = []

    for index, upload in enumerate(files):
        # 浏览器偶尔会把整个路径塞进 filename，这里只取文件名部分
        original_name = PurePosixPath((upload.filename or "").replace("\\", "/")).name.strip() or f"未命名{index}.pdf"
        rel_path = _clean_rel_path(
            rel_paths[index] if index < len(rel_paths) else original_name, original_name
        )
        mime = upload.content_type or ""

        # 1) 扩展名
        is_zip = is_zip_name(original_name)
        if not is_zip and PurePosixPath(original_name).suffix.lower() not in ALLOWED_EXT:
            items.append(_fail(original_name, "只允许上传 PDF 或 ZIP 压缩包"))
            continue

        # 2) MIME（浏览器对文件夹上传经常给 octet-stream，这里只拦明显不对的）
        allowed_mime = ZIP_MIME if is_zip else ALLOWED_MIME
        if mime not in allowed_mime:
            items.append(_fail(original_name, f"文件类型不被允许：{mime}"))
            continue

        # 3) 大小（UploadFile.size 由 Starlette 统计）
        if upload.size == 0:
            items.append(_fail(original_name, "空文件（0 字节）"))
            continue
        if upload.size is not None and upload.size > MAX_UPLOAD_BYTES:
            items.append(_fail(original_name, f"文件超过 {MAX_UPLOAD_MB} MB 上限"))
            continue

        # 4) 真实格式：读前 1KB 校验魔数（%PDF- 或 zip 的 PK 头）
        head = await upload.read(1024)
        await upload.seek(0)
        if is_zip:
            if not is_zip_head(head):
                items.append(_fail(original_name, "文件内容不是有效的 ZIP 压缩包"))
                continue
            items.extend(_ingest_zip(db, user, upload, original_name, ip))
            continue

        if not looks_like_pdf(head):
            items.append(_fail(original_name, "文件内容不是有效的 PDF"))
            continue

        items.append(_ingest_pdf(db, user, upload.file, original_name, rel_path, mime or "application/pdf", ip))

    accepted = sum(1 for i in items if i.ok)
    duplicated = sum(1 for i in items if i.status == "duplicated")
    return UploadResponse(
        items=items, accepted=accepted, duplicated=duplicated, failed=len(items) - accepted - duplicated
    )


@router.post("/{invoice_id}/retry", response_model=UploadResultItem)
def retry_process(
    invoice_id: int,
    request: Request,
    db: Session = Depends(get_db),
    user: CurrentUser = Depends(current_user),
) -> UploadResultItem:
    """失败重试：把状态重置为排队中并重新投递。"""
    require_internal(user)
    invoice = db.get(Invoice, invoice_id)
    if invoice is None or not can_view(user, invoice.owner_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "发票不存在")
    if invoice.status in ("queued", "processing"):
        return UploadResultItem(ok=False, original_name=invoice.original_name, invoice_id=invoice.id, message="任务正在处理")

    invoice.status = STATUS_QUEUED
    invoice.error = ""
    db.commit()
    enqueue(invoice.id)
    audit.write(db, "retry", user, invoice.id, "重新识别", _client_ip(request))
    db.commit()
    return UploadResultItem(
        ok=True, original_name=invoice.original_name, invoice_id=invoice.id, status=STATUS_QUEUED, message="已重新排队"
    )
