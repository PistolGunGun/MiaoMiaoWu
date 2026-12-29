"""客户统计与业务类型管理。

销项发票的主分类维度是「客户（购买方）」：
- /api/customers/stats  按客户汇总张数、累计金额、最近开票日期
- /api/categories/stats 业务类型（服务费/货物销售/运费/其他）分布
- /api/categories/move  批量改业务类型（人工纠错用）
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import (
    BIZ_ALL,
    BIZ_NONE,
    STATUS_DUPLICATE,
    STATUS_FAILED,
    STATUS_RED_FLUSH,
    STATUS_RED_OFFSET,
    Invoice,
)
from ..schemas import BatchMoveReq, CategoryStat, CurrentUser, CustomerStat
from ..security import current_user, require_internal, require_login
from ..services import audit

router = APIRouter(prefix="/api", tags=["categories"])

# 统计口径：已冲红（作废）、重复（同一张票的副本）、失败（未识别成功）都不参与金额/张数统计，
# 否则客户累计金额与业务类型分布会虚高。
STAT_EXCLUDED = (STATUS_RED_FLUSH, STATUS_RED_OFFSET, STATUS_DUPLICATE, STATUS_FAILED)


@router.get("/customers/stats", response_model=list[CustomerStat])
def customer_stats(
    limit: int = 200,
    db: Session = Depends(get_db),
    user: CurrentUser = Depends(current_user),
) -> list[CustomerStat]:
    """按客户（购买方名称）汇总，张数多的排前面；税号取该客户记录里最完整的一个。"""
    require_login(user)

    rows = (
        db.query(
            Invoice.buyer_name,
            func.max(Invoice.buyer_tax_id),
            func.count(Invoice.id),
            func.coalesce(func.sum(Invoice.total_amount), 0),
            func.max(Invoice.issue_date),
        )
        .filter(Invoice.buyer_name != "", Invoice.status.notin_(STAT_EXCLUDED))
        # 同名同客户合并成一行：同一家客户不同票上税号识别完整度不同，分开统计会显得很碎
        .group_by(Invoice.buyer_name)
        .order_by(func.count(Invoice.id).desc(), func.sum(Invoice.total_amount).desc())
        .limit(min(max(limit, 1), 1000))
        .all()
    )
    result = [
        CustomerStat(
            name=name or "",
            tax_id=tax_id or "",
            count=count or 0,
            total_amount=float(total or 0),
            last_issue_date=last,
        )
        for name, tax_id, count, total, last in rows
    ]
    # 没识别出客户的票单独归一行，避免它们从统计里凭空消失
    unknown = (
        db.query(func.count(Invoice.id), func.coalesce(func.sum(Invoice.total_amount), 0))
        .filter(Invoice.buyer_name == "", Invoice.status.notin_(STAT_EXCLUDED))
        .one()
    )
    if unknown[0]:
        result.append(
            CustomerStat(name="未识别客户", tax_id="", count=unknown[0], total_amount=float(unknown[1] or 0), last_issue_date=None)
        )
    # 游客是外部只读账号：客户名/税号/金额在接口层直接打码（页面上的 **** 只是展示）
    if user.role == "guest":
        return [
            CustomerStat(
                name="****",
                tax_id="****",
                count=c.count,
                total_amount=0.0,
                last_issue_date=c.last_issue_date,
            )
            for c in result
        ]
    return result


@router.get("/categories/stats", response_model=list[CategoryStat])
def category_stats(db: Session = Depends(get_db), user: CurrentUser = Depends(current_user)) -> list[CategoryStat]:
    """业务类型分布（服务费/货物销售/运费/其他/未分类）。"""
    require_login(user)

    rows = (
        db.query(Invoice.category, func.count(Invoice.id), func.coalesce(func.sum(Invoice.total_amount), 0))
        .filter(Invoice.status.notin_(STAT_EXCLUDED))
        .group_by(Invoice.category)
        .all()
    )
    data = {category: (count, float(total or 0)) for category, count, total in rows}
    result = [
        CategoryStat(
            category=category,
            count=data.get(category, (0, 0.0))[0],
            total_amount=data.get(category, (0, 0.0))[1],
        )
        for category in BIZ_ALL
    ]
    # 兼容历史上出现过、但不在枚举里的值（例如旧版费用分类）
    for category, (count, total) in data.items():
        if category not in BIZ_ALL:
            result.append(CategoryStat(category=category or BIZ_NONE, count=count, total_amount=total))
    return result


@router.post("/categories/move")
def move_category(
    payload: BatchMoveReq,
    request: Request,
    db: Session = Depends(get_db),
    user: CurrentUser = Depends(current_user),
) -> dict:
    require_internal(user)
    if payload.category not in BIZ_ALL:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"未知业务类型：{payload.category}")

    moved = 0
    for invoice_id in payload.ids:
        invoice = db.get(Invoice, invoice_id)
        if invoice is None:
            continue
        invoice.category = payload.category
        invoice.category_manual = True
        moved += 1

    audit.write(
        db,
        "category",
        user,
        None,
        f"批量改业务类型 {moved} 张为「{payload.category}」",
        request.client.host if request.client else "",
    )
    db.commit()
    return {"ok": True, "moved": moved}
