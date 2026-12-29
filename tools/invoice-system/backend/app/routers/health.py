"""健康检查、当前用户、管理员审计查询。"""

from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from ..config import CELERY_TASK_ALWAYS_EAGER, REDIS_URL
from ..db import get_db
from ..models import AuditLog
from ..schemas import CurrentUser, HealthOut
from ..security import current_user
from ..services import ocr
from ..tasks import worker_alive

router = APIRouter(tags=["system"])
log = logging.getLogger("invoice.health")


def _db_ok(db: Session) -> bool:
    try:
        db.execute(text("SELECT 1"))
        return True
    except Exception:  # noqa: BLE001
        return False


def _redis_ok() -> bool:
    try:
        import redis

        client = redis.Redis.from_url(REDIS_URL, socket_connect_timeout=1, socket_timeout=1)
        return bool(client.ping())
    except Exception:  # noqa: BLE001
        return False


@router.get("/healthz", response_model=HealthOut)
def healthz(db: Session = Depends(get_db)) -> HealthOut:
    """给托盘看门狗与运维用的探活接口。

    worker 字段是关键：worker 挂掉时任务会堆在 Redis 里没人消费，
    看门狗靠它判断要不要重新点火（见 tools\launcher.ps1 的 Test-Invoice）。
    """
    redis_ok = _redis_ok()
    return HealthOut(
        db=_db_ok(db),
        redis=redis_ok,
        ocr=ocr.available(),
        celery_eager=CELERY_TASK_ALWAYS_EAGER,
        worker=worker_alive() if redis_ok else None,
    )


@router.get("/api/me")
def me(user: CurrentUser = Depends(current_user)) -> dict:
    """前端用它判断管理员身份（用于显示「全部用户」筛选等）。"""
    return {"id": user.id, "name": user.name, "role": user.role, "is_admin": user.is_admin}


@router.get("/api/audit")
def audit_list(
    limit: int = 100,
    db: Session = Depends(get_db),
    user: CurrentUser = Depends(current_user),
) -> list[dict]:
    if not user.is_admin:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "仅管理员可查看操作日志")
    rows = db.query(AuditLog).order_by(AuditLog.created_at.desc()).limit(min(max(limit, 1), 500)).all()
    return [
        {
            "id": r.id,
            "invoice_id": r.invoice_id,
            "action": r.action,
            "user_id": r.user_id,
            "user_name": r.user_name,
            "detail": r.detail,
            "ip": r.ip,
            "created_at": r.created_at.isoformat(sep=" ", timespec="seconds"),
        }
        for r in rows
    ]
