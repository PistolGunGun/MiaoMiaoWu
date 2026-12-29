"""文件类接口：在线预览、单张下载、批量 ZIP、筛选结果导出 Excel。"""

from __future__ import annotations

import io
import zipfile
from datetime import date, datetime
from pathlib import Path
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import FileResponse, Response
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import HIDDEN_STATUSES, Invoice, InvoicePage
from ..schemas import CurrentUser
from ..security import can_view, current_user, require_internal
from ..services import audit
from ..services.party import display_tax_id
from ..services.storage import get_storage
from sqlalchemy import exists, or_

router = APIRouter(prefix="/api", tags=["files"])


def _get_invoice(db: Session, invoice_id: int) -> Invoice:
    invoice = db.get(Invoice, invoice_id)
    if invoice is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "发票不存在")
    return invoice


def _abs_pdf(invoice: Invoice) -> Path:
    path = get_storage().abs_path(invoice.storage_path)
    if not path.exists():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "原始文件已丢失")
    return path


def _safe_name(name: str, fallback: str) -> str:
    cleaned = (name or "").replace("/", "_").replace("\\", "_").strip()
    return cleaned or fallback


@router.get("/invoices/{invoice_id}/file")
def preview_pdf(
    invoice_id: int,
    db: Session = Depends(get_db),
    user: CurrentUser = Depends(current_user),
) -> FileResponse:
    """iframe / 新窗口内联预览，原文件不做任何修改。"""
    # 发票原件含客户名、税号、金额等全部信息，游客只能看打码后的页面，不能拿原件
    require_internal(user)
    invoice = _get_invoice(db, invoice_id)
    if not can_view(user, invoice.owner_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "发票不存在")
    return FileResponse(
        _abs_pdf(invoice),
        media_type="application/pdf",
        filename=_safe_name(invoice.original_name, f"{invoice.uid}.pdf"),
        content_disposition_type="inline",
    )


@router.get("/invoices/{invoice_id}/download")
def download_pdf(
    invoice_id: int,
    request: Request,
    db: Session = Depends(get_db),
    user: CurrentUser = Depends(current_user),
) -> FileResponse:
    require_internal(user)
    invoice = _get_invoice(db, invoice_id)
    if not can_view(user, invoice.owner_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "发票不存在")
    audit.write(db, "download", user, invoice.id, f"下载 {invoice.original_name}", request.client.host if request.client else "")
    db.commit()
    return FileResponse(
        _abs_pdf(invoice),
        media_type="application/pdf",
        filename=_safe_name(invoice.original_name, f"{invoice.uid}.pdf"),
        content_disposition_type="attachment",
    )


@router.post("/download/zip")
def download_zip(
    ids: list[int],
    request: Request,
    db: Session = Depends(get_db),
    user: CurrentUser = Depends(current_user),
) -> Response:
    """批量下载：ZIP 内保留原始文件名，重名自动加序号。"""
    require_internal(user)
    if not ids:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "请先选择发票")
    if len(ids) > 500:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "单次最多打包 500 张")

    buffer = io.BytesIO()
    used: set[str] = set()
    count = 0
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as zf:
        for invoice_id in ids:
            invoice = db.get(Invoice, invoice_id)
            if invoice is None or not can_view(user, invoice.owner_id):
                continue
            try:
                path = _abs_pdf(invoice)
            except HTTPException:
                continue
            name = _safe_name(invoice.original_name, f"{invoice.uid}.pdf")
            if not name.lower().endswith(".pdf"):
                name += ".pdf"
            stem, suffix, index = name[:-4], ".pdf", 1
            while name in used:
                name = f"{stem}({index}){suffix}"
                index += 1
            used.add(name)
            zf.write(path, arcname=name)
            count += 1

    if count == 0:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "没有可下载的发票")

    audit.write(db, "download", user, None, f"批量下载 {count} 张发票", request.client.host if request.client else "")
    db.commit()
    filename = f"发票_{datetime.now():%Y%m%d_%H%M}.zip"
    return Response(
        content=buffer.getvalue(),
        media_type="application/zip",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}"},
    )


@router.get("/export.xlsx")
def export_excel(
    kw: str = "",
    invoice_type: str = "",
    status_filter: str = "",
    category: str = "",
    seller: str = "",
    buyer: str = "",
    date_from: date | None = None,
    date_to: date | None = None,
    amount_min: float | None = None,
    amount_max: float | None = None,
    db: Session = Depends(get_db),
    user: CurrentUser = Depends(current_user),
) -> Response:
    """把当前筛选结果导出为 Excel（销项口径：客户在前，业务类型替代费用分类）。"""
    from openpyxl import Workbook

    require_internal(user)
    query = db.query(Invoice).filter(Invoice.status.notin_(HIDDEN_STATUSES))
    if kw:
        like = f"%{kw.strip()}%"
        page_hit = exists().where(InvoicePage.invoice_id == Invoice.id).where(InvoicePage.text.like(like))
        query = query.filter(
            or_(
                Invoice.original_name.like(like),
                Invoice.invoice_no.like(like),
                Invoice.order_no.like(like),
                Invoice.buyer_name.like(like),
                Invoice.seller_name.like(like),
                Invoice.goods.like(like),
                Invoice.remark.like(like),
                page_hit,
            )
        )
    if invoice_type:
        query = query.filter(Invoice.invoice_type == invoice_type)
    if status_filter:
        query = query.filter(Invoice.status == status_filter)
    if category:
        query = query.filter(Invoice.category == category)
    if seller:
        query = query.filter(Invoice.seller_name.like(f"%{seller}%"))
    if buyer:
        query = query.filter(Invoice.buyer_name.like(f"%{buyer}%"))
    if date_from:
        query = query.filter(Invoice.issue_date >= date_from)
    if date_to:
        query = query.filter(Invoice.issue_date <= date_to)
    if amount_min is not None:
        query = query.filter(Invoice.total_amount >= amount_min)
    if amount_max is not None:
        query = query.filter(Invoice.total_amount <= amount_max)

    rows = query.order_by(Invoice.issue_date.desc(), Invoice.id.desc()).limit(20000).all()

    wb = Workbook()
    ws = wb.active
    ws.title = "发票"
    headers = [
        "开票日期",
        "发票类型",
        "发票号码",
        "天猫订单号",
        "购买方（客户）",
        "客户税号",
        "销售方（我方）",
        "金额",
        "税额",
        "价税合计",
        "业务类型",
        "原始文件名",
        "识别状态",
        "上传时间",
    ]
    ws.append(headers)
    for invoice in rows:
        ws.append(
            [
                invoice.issue_date.isoformat() if invoice.issue_date else "",
                invoice.invoice_type,
                invoice.invoice_no,
                invoice.order_no,
                invoice.buyer_name,
                display_tax_id(invoice.buyer_name, invoice.buyer_tax_id),
                invoice.seller_name,
                invoice.amount,
                invoice.tax_amount,
                invoice.total_amount,
                invoice.category,
                invoice.original_name,
                invoice.status_label,
                invoice.uploaded_at.strftime("%Y-%m-%d %H:%M"),
            ]
        )
    for column, width in zip("ABCDEFGHIJKLMN", (12, 22, 22, 24, 30, 24, 28, 12, 12, 12, 12, 32, 10, 18)):
        ws.column_dimensions[column].width = width
    ws.freeze_panes = "A2"

    buffer = io.BytesIO()
    wb.save(buffer)
    filename = f"发票导出_{datetime.now():%Y%m%d_%H%M}.xlsx"
    return Response(
        content=buffer.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}"},
    )
