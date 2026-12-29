"""审计日志。

只记录「谁在什么时候对哪张发票做了什么」，不落发票正文/OCR 文字，
避免日志里出现敏感信息。
"""

from __future__ import annotations

from sqlalchemy.orm import Session

from ..models import AuditLog
from ..schemas import CurrentUser


def write(
    db: Session,
    action: str,
    user: CurrentUser | None,
    invoice_id: int | None = None,
    detail: str = "",
    ip: str = "",
) -> None:
    db.add(
        AuditLog(
            invoice_id=invoice_id,
            action=action,
            user_id=user.id if user else 0,
            user_name=user.name if user else "",
            detail=detail[:500],
            ip=ip[:64],
        )
    )
