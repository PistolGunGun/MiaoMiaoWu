"""Celery 应用与任务投递。

Windows 上 Celery 用 --pool=solo 运行（不支持 fork 的 prefork）。
Redis 不可用时 enqueue() 会退回进程内后台线程，保证「上传即处理」不断档，
只是并发度下降——这也是本机开发不启动 Redis 时的自动降级路径。

注意：不要直接 process_invoice_task.delay() 了事。Celery 连不上 broker 时
默认会带着重试策略慢慢耗，单次 apply_async 能卡住 60 秒以上，表现为「上传按钮转圈」。
所以先用 0.4 秒超时的 ping 探一下，探不通就立刻走线程。
"""

from __future__ import annotations

import logging
import threading
import time

from celery import Celery
from celery.signals import worker_ready

from .config import CELERY_TASK_ALWAYS_EAGER, REDIS_URL

log = logging.getLogger("invoice.tasks")

# worker 存活心跳：worker 启动后每 30 秒续期一次，TTL 90 秒。
# 这样 healthz 能直接看出「队列有人消费」，托盘看门狗也能据此重启挂掉的 worker——
# 否则 worker 死了之后任务会一直堆在 Redis 里，发票永远停在「排队中」。
WORKER_KEY = "invoice:worker:alive"
HEARTBEAT_TTL = 60
HEARTBEAT_INTERVAL = 20

celery_app = Celery("invoice", broker=REDIS_URL, backend=REDIS_URL)
celery_app.conf.update(
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    timezone="Asia/Shanghai",
    enable_utc=False,
    task_always_eager=CELERY_TASK_ALWAYS_EAGER,
    broker_connection_retry_on_startup=True,
    broker_connection_timeout=2,
    task_publish_retry=False,
    broker_transport_options={"socket_connect_timeout": 2, "socket_timeout": 2},
    worker_max_tasks_per_child=50,
)

# broker 探活结果的短缓存：同一批文件上传时不必每个文件都 ping 一次
_probe_lock = threading.Lock()
_probe_ok = False
_probe_at = 0.0
_PROBE_TTL = 10.0


@celery_app.task(name="invoice.process")
def process_invoice_task(invoice_id: int) -> None:
    from .services.pipeline import process_invoice

    process_invoice(invoice_id)


def broker_ok() -> bool:
    """Redis(broker) 是否可用；结果缓存 10 秒。"""
    global _probe_ok, _probe_at
    now = time.monotonic()
    with _probe_lock:
        if now - _probe_at < _PROBE_TTL:
            return _probe_ok
        try:
            import redis as redis_lib

            client = redis_lib.Redis.from_url(REDIS_URL, socket_connect_timeout=0.4, socket_timeout=0.4)
            _probe_ok = bool(client.ping())
        except Exception:  # noqa: BLE001 - 没装 redis / 没启动都算不可用
            _probe_ok = False
        _probe_at = now
        return _probe_ok


def enqueue(invoice_id: int) -> str:
    """投递任务，返回实际使用的通道（celery / thread / none）。"""
    if broker_ok():
        try:
            process_invoice_task.delay(invoice_id)
            return "celery"
        except Exception as exc:  # noqa: BLE001 - broker 中途挂了
            log.warning("Celery 投递失败（%s），改用进程内线程处理", exc)

    # 降级通道本身也要兜住异常：否则上传接口会在「已入库」之后抛 500，
    # 用户看到失败提示，但文件已经占用哈希，重传又被判重复。
    try:
        from .services.pipeline import process_invoice
    except Exception:  # noqa: BLE001
        log.exception("识别模块加载失败，发票 %s 保持排队状态，可在列表里点「重试」", invoice_id)
        return "none"

    threading.Thread(target=process_invoice, args=(invoice_id,), daemon=True).start()
    return "thread"


def _heartbeat_loop() -> None:
    import redis as redis_lib

    client = redis_lib.Redis.from_url(REDIS_URL, socket_connect_timeout=1, socket_timeout=1)
    while True:
        try:
            client.setex(WORKER_KEY, HEARTBEAT_TTL, "1")
            log.debug("worker 心跳已续期")
        except Exception:  # noqa: BLE001 - Redis 短暂不可用就跳过下次再试
            pass
        time.sleep(HEARTBEAT_INTERVAL)


@worker_ready.connect
def _on_worker_ready(**_kwargs) -> None:  # noqa: ANN003
    """worker 起来后立刻打一次心跳，再交给后台线程维持。"""
    threading.Thread(target=_heartbeat_loop, daemon=True).start()


def worker_alive() -> bool | None:
    """Redis 可用时返回 worker 是否有心跳；Redis 不可用返回 None（此时不需要 worker）。"""
    try:
        import redis as redis_lib

        client = redis_lib.Redis.from_url(REDIS_URL, socket_connect_timeout=1, socket_timeout=1)
        return bool(client.exists(WORKER_KEY))
    except Exception:  # noqa: BLE001
        return None
