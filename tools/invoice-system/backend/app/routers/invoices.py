"""发票查询、详情、人工修订、删除。"""

from __future__ import annotations

import re
from datetime import date, datetime

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import String, cast, exists, func, or_
from sqlalchemy.orm import Session, joinedload

from ..db import get_db
from ..models import BIZ_ALL, HIDDEN_STATUSES, Invoice, InvoicePage, MANUAL_STATUSES, TERMINAL_STATUSES
from ..schemas import (
    CurrentUser,
    InvoiceDetail,
    InvoiceOut,
    InvoiceUpdate,
    PageMeta,
    PageText,
    mask_detail,
    mask_invoice,
)
from ..security import can_view, current_user, require_admin, require_internal, require_login
from ..services import audit
from ..services.storage import get_storage

router = APIRouter(prefix="/api/invoices", tags=["invoices"])

SORT_FIELDS = {
    "uploaded_at": Invoice.uploaded_at,
    "issue_date": Invoice.issue_date,
    "total_amount": Invoice.total_amount,
    "invoice_no": Invoice.invoice_no,
    "order_no": Invoice.order_no,
    "status": Invoice.status,
}


def _visible(db: Session, user: CurrentUser):
    """销项发票是内部共享档案：除游客外都能看全部，不按上传人隔离。

    已并入原票的红字冲销记录（STATUS_RED_OFFSET）不单独显示。
    """
    require_login(user)
    return db.query(Invoice).filter(Invoice.status.notin_(HIDDEN_STATUSES))



def _client_ip(request: Request) -> str:
    return request.client.host if request.client else ""


@router.get("", response_model=PageMeta)
def list_invoices(
    kw: str = "",
    invoice_type: str = "",
    status_filter: str = "",
    category: str = "",
    seller: str = "",
    buyer: str = "",
    owner_id: int | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    amount_min: float | None = None,
    amount_max: float | None = None,
    upload_from: datetime | None = None,
    upload_to: datetime | None = None,
    sort: str = "uploaded_at",
    order: str = "desc",
    page: int = 1,
    page_size: int = 20,
    db: Session = Depends(get_db),
    user: CurrentUser = Depends(current_user),
) -> PageMeta:
    query = _visible(db, user)

    if kw:
        like = f"%{kw.strip()}%"
        # 全文搜索：结构化字段 + 逐页识别文本
        page_hit = exists().where(InvoicePage.invoice_id == Invoice.id).where(InvoicePage.text.like(like))
        query = query.filter(
            or_(
                Invoice.original_name.like(like),
                Invoice.invoice_no.like(like),
                Invoice.invoice_code.like(like),
                Invoice.order_no.like(like),
                Invoice.check_code.like(like),
                Invoice.buyer_name.like(like),
                Invoice.buyer_tax_id.like(like),
                Invoice.seller_name.like(like),
                Invoice.seller_tax_id.like(like),
                Invoice.goods.like(like),
                Invoice.remark.like(like),
                Invoice.rel_path.like(like),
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
    if owner_id and user.is_admin:
        query = query.filter(Invoice.owner_id == owner_id)
    if date_from:
        query = query.filter(Invoice.issue_date >= date_from)
    if date_to:
        query = query.filter(Invoice.issue_date <= date_to)
    if amount_min is not None:
        query = query.filter(Invoice.total_amount >= amount_min)
    if amount_max is not None:
        query = query.filter(Invoice.total_amount <= amount_max)
    if upload_from:
        query = query.filter(Invoice.uploaded_at >= upload_from)
    if upload_to:
        query = query.filter(Invoice.uploaded_at <= upload_to)

    total = query.count()
    column = SORT_FIELDS.get(sort, Invoice.uploaded_at)
    query = query.order_by(column.desc() if order == "desc" else column.asc(), Invoice.id.desc())

    page = max(1, page)
    page_size = min(max(1, page_size), 200)
    rows = query.offset((page - 1) * page_size).limit(page_size).all()
    return PageMeta(
        page=page,
        page_size=page_size,
        total=total,
        items=[mask_invoice(InvoiceOut.model_validate(row), user) for row in rows],
    )


@router.get("/options")
def filter_options(db: Session = Depends(get_db), user: CurrentUser = Depends(current_user)) -> dict:
    """筛选栏用的下拉候选：发票类型、业务类型、客户（购买方）、我方主体（销售方）。"""
    base = _visible(db, user)
    types = [r[0] for r in base.with_entities(Invoice.invoice_type).distinct().all() if r[0]]
    sellers = [
        r[0]
        for r in base.with_entities(Invoice.seller_name)
        .filter(Invoice.seller_name != "")
        .distinct()
        .limit(200)
        .all()
        if r[0]
    ]
    customers = [
        r[0]
        for r in base.with_entities(Invoice.buyer_name)
        .filter(Invoice.buyer_name != "")
        .distinct()
        .limit(500)
        .all()
        if r[0]
    ]
    return {
        "types": sorted(types),
        "biz_types": BIZ_ALL,
        # categories 与 biz_types 同义，保留旧键避免老页面失效
        "categories": BIZ_ALL,
        # 候选里是真实客户名与我方主体，游客接口层不给
        "customers": [] if user.role == "guest" else sorted(customers),
        "sellers": [] if user.role == "guest" else sorted(sellers),
    }



@router.get("/{invoice_id}", response_model=InvoiceDetail)
def invoice_detail(
    invoice_id: int,
    kw: str = "",
    request: Request = None,  # type: ignore[assignment]
    db: Session = Depends(get_db),
    user: CurrentUser = Depends(current_user),
) -> InvoiceDetail:
    invoice = (
        db.query(Invoice).options(joinedload(Invoice.pages)).filter(Invoice.id == invoice_id).first()
    )
    if invoice is None or not can_view(user, invoice.owner_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "发票不存在")

    pages = [
        PageText(page_no=p.page_no, source=p.source, confidence=p.confidence, text=p.text) for p in invoice.pages
    ]
    matches: list[dict] = []
    if kw:
        pattern = re.compile(re.escape(kw), re.IGNORECASE)
        for p in invoice.pages:
            for m in pattern.finditer(p.text or ""):
                start = max(0, m.start() - 40)
                matches.append({"page_no": p.page_no, "snippet": (p.text or "")[start : m.end() + 40].replace("\n", " ")})
                if len(matches) >= 50:
                    break

    audit.write(db, "view", user, invoice.id, "查看详情", _client_ip(request))
    db.commit()

    # 先用 InvoiceOut 转换，再补 pages —— 直接 validate(invoice) 会把 ORM 的
    # InvoicePage 对象塞进 PageText 校验，触发 ValidationError。
    detail = InvoiceDetail(**InvoiceOut.model_validate(invoice).model_dump())
    detail.pages = pages
    detail.full_text = "\n".join(p.text for p in pages)
    detail.matches = matches
    return mask_detail(detail, user)


@router.patch("/{invoice_id}", response_model=InvoiceOut)
def update_invoice(
    invoice_id: int,
    payload: InvoiceUpdate,
    request: Request,
    db: Session = Depends(get_db),
    user: CurrentUser = Depends(current_user),
) -> InvoiceOut:
    invoice = db.get(Invoice, invoice_id)
    if invoice is None or not can_view(user, invoice.owner_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "发票不存在")

    changed: list[str] = []
    for field, value in payload.model_dump(exclude_unset=True).items():
        if field == "category":
            if value not in BIZ_ALL:
                raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"未知业务类型：{value}")
            invoice.category_manual = True
        elif field == "status":
            # 手动改状态只允许终态 + 待核对，不让把一张票改回 queued/processing 这种内部态
            if value not in MANUAL_STATUSES:
                raise HTTPException(
                    status.HTTP_422_UNPROCESSABLE_ENTITY,
                    f"不允许把状态改成 {value}，可选：已完成/待核对/重复/失败/已冲红",
                )
            prev = invoice.status
            if prev == value:
                continue
            setattr(invoice, field, value)
            changed.append(f"status {prev} → {value}")
            # 状态改成终态时清掉「待核对」相关字段，避免界面上同时出现「已冲红」和「待核对」
            if value in TERMINAL_STATUSES:
                invoice.pending_fields = ""
                if value != "failed":
                    invoice.error = ""
            continue
        setattr(invoice, field, value)
        changed.append(field)

    db.commit()
    db.refresh(invoice)
    audit.write(db, "update", user, invoice.id, "修改字段：" + ",".join(changed), _client_ip(request))
    db.commit()
    return InvoiceOut.model_validate(invoice)


@router.delete("/{invoice_id}")
def delete_invoice(
    invoice_id: int,
    request: Request,
    db: Session = Depends(get_db),
    user: CurrentUser = Depends(current_user),
) -> dict:
    # 删除会连带删掉原始 PDF，误删无法恢复，所以只允许管理员操作；
    # 其余角色的查看/下载/修订/上传都开放。
    require_admin(user)
    invoice = db.get(Invoice, invoice_id)
    if invoice is None or not can_view(user, invoice.owner_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "发票不存在")
    get_storage().delete(invoice.storage_path)
    db.delete(invoice)
    audit.write(db, "delete", user, invoice_id, f"删除 {invoice.original_name}", _client_ip(request))
    db.commit()
    return {"ok": True}


@router.post("/batch-delete")
def batch_delete(
    ids: list[int],
    request: Request,
    db: Session = Depends(get_db),
    user: CurrentUser = Depends(current_user),
) -> dict:
    require_admin(user)
    deleted = 0
    for invoice_id in ids:
        invoice = db.get(Invoice, invoice_id)
        if invoice is None or not can_view(user, invoice.owner_id):
            continue
        get_storage().delete(invoice.storage_path)
        db.delete(invoice)
        deleted += 1
    audit.write(db, "delete", user, None, f"批量删除 {deleted} 张发票", _client_ip(request))
    db.commit()
    return {"ok": True, "deleted": deleted}


@router.get("/{invoice_id}/audit")
def invoice_audit(
    invoice_id: int,
    db: Session = Depends(get_db),
    user: CurrentUser = Depends(current_user),
) -> list[dict]:
    """单张发票的操作记录（管理员或本人）。"""
    invoice = db.get(Invoice, invoice_id)
    if invoice is None or not can_view(user, invoice.owner_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "发票不存在")
    from ..models import AuditLog

    rows = (
        db.query(AuditLog)
        .filter(AuditLog.invoice_id == invoice_id)
        .order_by(AuditLog.created_at.desc())
        .limit(100)
        .all()
    )
    return [
        {
            "action": r.action,
            "user_name": r.user_name,
            "detail": r.detail,
            "created_at": r.created_at.isoformat(sep=" ", timespec="seconds"),
        }
        for r in rows
    ]
