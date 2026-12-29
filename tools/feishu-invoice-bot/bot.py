"""飞书群机器人：@机器人 发 PDF / ZIP 直接入发票库。

链路：飞书长连接收到 im.message.receive_v1 -> 下载附件 -> 调本机发票后端 /api/upload -> 回消息给群。
配置在同目录 bot.env；不依赖公网 IP（长连接由飞书主动推给我们）。
"""

import io
import json
import logging
import os
import pathlib
import re
import socket
import sqlite3
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from urllib.parse import unquote

import requests
import lark_oapi as lark
from lark_oapi.api.im.v1 import (
    CreateMessageRequest,
    CreateMessageRequestBody,
    CreateFileRequest,
    CreateFileRequestBody,
    CreateImageRequest,
    CreateImageRequestBody,
    GetChatRequest,
    GetMessageRequest,
    GetMessageResourceRequest,
    P2ImMessageReceiveV1,
)

# 米奇妙妙屋资源问答（配置存图 / 库存不足提醒图 / 零库存清单）
from resource_bot import (
    config_list_text,
    detect_resource_intent,
    fetch_sheet_data,
    low_stock_items,
    render_lowstock_image,
    render_sheet_image,
    resolve_config,
    stock_sync_hint,
    zero_stock_items,
    zero_stock_text,
)

# Uptime Kuma 告警转发 + AI 助手管理面板：FastAPI 轻量服务，后台线程跑
from fastapi import Body, FastAPI, Header, HTTPException, Query, Request
from fastapi.responses import HTMLResponse, JSONResponse, Response
import uvicorn

BASE = pathlib.Path(__file__).resolve().parent
ENV_FILE = BASE / "bot.env"
STATE_DB = BASE / "state.db"

ALLOWED_EXT = {".pdf", ".zip"}
MAX_BYTES = 100 * 1024 * 1024  # 单文件 100MB，飞书本身也有限制

# Uptime Kuma 告警转发配置（在 load_env() 之后赋值）
ALERT_CHAT_ID = ""
ALERT_WEBHOOK_PORT = 8090
ALERT_AT_OPEN_ID = ""
ALERT_AT_NAME = "伍振荣"


def load_env() -> None:
    """极简 .env 读取：KEY=VALUE，"#" 开头忽略。不引入额外依赖。"""
    global ALERT_CHAT_ID, ALERT_WEBHOOK_PORT, ALERT_AT_OPEN_ID, ALERT_AT_NAME
    if not ENV_FILE.exists():
        return
    for raw in ENV_FILE.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))
    # 读取告警配置
    ALERT_CHAT_ID = os.environ.get("ALERT_CHAT_ID", "").strip()
    ALERT_WEBHOOK_PORT = int(os.environ.get("ALERT_WEBHOOK_PORT", "8090"))
    ALERT_AT_OPEN_ID = os.environ.get("ALERT_AT_OPEN_ID", "").strip()
    ALERT_AT_NAME = os.environ.get("ALERT_AT_NAME", "伍振荣").strip() or "伍振荣"


load_env()

APP_ID = os.environ.get("FEISHU_APP_ID", "").strip()
APP_SECRET = os.environ.get("FEISHU_APP_SECRET", "").strip()
API_BASE = os.environ.get("INVOICE_API_BASE", "http://127.0.0.1:3490").rstrip("/")
# 机器人代谁入库：用管理员身份，避免游客账号被 require_internal 拒绝
QS_USER_ID = os.environ.get("QS_USER_ID", "1")
QS_USER_NAME = os.environ.get("QS_USER_NAME", "飞书机器人")
QS_USER_ROLE = os.environ.get("QS_USER_ROLE", "admin")

# ── 响应范围（避免在群里刷屏）─────────────────────────────
# 只有命中这些词的纯文本消息才回「使用说明」；其它聊天内容一律不理
HELP_KEYWORDS = [w.strip().lower() for w in os.environ.get(
    "HELP_KEYWORDS", "发票,帮助,help,怎么用,使用方法,使用说明,上传"
).split(",") if w.strip()]
# 收到非 PDF/ZIP 的文件时是否回一句提示；默认静默，只看日志
SILENT_ON_UNSUPPORTED = os.environ.get("SILENT_ON_UNSUPPORTED", "true").lower() != "false"
# 只处理这些群（逗号分隔 chat_id）；留空表示机器人所在的所有群
ALLOWED_CHATS = {c.strip() for c in os.environ.get("ALLOWED_CHATS", "").split(",") if c.strip()}

# ── AI 助手（DeepSeek 群对话）─────────────────────────────
# 实际配置存在 state.db 的 aibot_config 表，面板修改后立即生效，无需重启。
AI_DEFAULTS = {
    "api_base": "https://api.deepseek.com/v1",
    "model": "deepseek-chat",
    "system_prompt": (
        "你是米奇妙妙屋的内部 AI 助手，在飞书群里简洁、准确地回答同事的问题。"
        "回答使用中文，能分点时分点；不确定的内容请直接说明，不要编造。"
    ),
    "trigger_mode": "mention",   # mention=群里仅 @机器人 触发；all=群里所有文字消息都触发
    "allowed_chats": "",         # 可用群白名单（chat_id，空白分隔）；留空=机器人所在所有群
    "max_history": 8,            # 上下文保留的问答轮数（按群）
    "temperature": 0.7,
    "max_tokens": 1024,
}
AI_CONTEXT_TTL_SECONDS = 30 * 60   # 超过 30 分钟的旧对话不再带进上下文
AI_REPLY_CHUNK = 3500              # 飞书单条文本太长时按段落切分
AI_KEY_ENV = os.environ.get("AI_DEEPSEEK_API_KEY", "").strip()

_chat_locks: dict[str, threading.Lock] = {}
_chat_locks_guard = threading.Lock()
_chat_name_cache: dict[str, tuple[str, float]] = {}
_user_name_cache: dict[str, tuple[str, float]] = {}
_token_cache = {"token": "", "expires": 0.0}

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(message)s",
    stream=sys.stdout,
)
log = logging.getLogger("feishu-invoice-bot")

client = None
pool = ThreadPoolExecutor(max_workers=4)
BOT_OPEN_ID = ""   # 机器人自己的 open_id，用来判断群消息有没有真的 @ 到它

# ── 长时间静止后的网络唤醒保护 ─────────────────────────────
# 机器长时间空闲后飞书长连接仍可能收到事件，但随后第一次访问外网常因系统/网卡
# 尚未唤醒而报 getaddrinfo failed（见 logs/services/MiQiFeishuBot.out.log 中
# 22:05、13:35、16:15 的首次回复异常）。这里在首条消息处理前先探测并等待 DNS
# 恢复，同时对外网调用做一次唤醒重试，避免第一次 @查发票 等指令丢失。
WAKE_IDLE_SECONDS = 90
NET_READY_TTL_SECONDS = 20
WAKE_RETRY_TIMEOUT = 45.0
_net_state = {"last_ok": 0.0}
_inbound_state = {"last_at": 0.0}
_wake_lock = threading.Lock()


def _probe_feishu_network() -> bool:
    """轻量探测：能解析飞书 API 域名即视为网络/DNS 已可用。"""
    try:
        socket.getaddrinfo("open.feishu.cn", 443, type=socket.SOCK_STREAM)
        return True
    except OSError:
        return False


def _is_wake_network_error(exc: BaseException) -> bool:
    """判断是否为系统休眠后 DNS/网络尚未就绪导致的临时连接错误。"""
    seen: set[int] = set()
    parts: list[str] = []
    cur: BaseException | None = exc
    while cur is not None and id(cur) not in seen and len(parts) < 24:
        seen.add(id(cur))
        parts.append(type(cur).__name__.lower())
        parts.append(str(cur).lower())
        cur = cur.__cause__ or cur.__context__
    blob = " ".join(parts)
    return any(k in blob for k in (
        "gaierror", "getaddrinfo", "name resolution", "nameresolutionerror",
        "failed to resolve", "temporary failure in name resolution",
        "network is unreachable", "winerror 10050", "winerror 10051", "winerror 10065",
    ))


def ensure_network_ready(timeout: float = WAKE_RETRY_TIMEOUT, reason: str = "") -> bool:
    """等网络/DNS 从休眠态恢复；返回是否恢复成功。"""
    now = time.time()
    if _net_state["last_ok"] and now - _net_state["last_ok"] < NET_READY_TTL_SECONDS:
        return True
    with _wake_lock:
        now = time.time()
        if _net_state["last_ok"] and now - _net_state["last_ok"] < NET_READY_TTL_SECONDS:
            return True
        started = time.monotonic()
        deadline = started + timeout
        attempt = 0
        logged = False
        while True:
            attempt += 1
            if _probe_feishu_network():
                _net_state["last_ok"] = time.time()
                waited = time.monotonic() - started
                if waited >= 1.0:
                    log.info("网络已唤醒（DNS 恢复，等待 %.1fs，%s）", waited, reason or "后台任务")
                return True
            if not logged:
                log.info("网络/DNS 尚未就绪，等待系统唤醒后继续（%s）", reason or "后台任务")
                logged = True
            if time.monotonic() >= deadline:
                log.warning("网络唤醒超时（等待 %.1fs，%s）", time.monotonic() - started, reason or "后台任务")
                return False
            time.sleep(min(0.6 * attempt, 2.0))


def _call_with_wake_retry(operation, action: str, timeout: float = WAKE_RETRY_TIMEOUT):
    """执行外网调用；遇到休眠后的 DNS/网络未就绪，先等网络唤醒再重试。"""
    started = time.monotonic()
    attempt = 0
    logged = False
    while True:
        attempt += 1
        try:
            result = operation()
            _net_state["last_ok"] = time.time()
            if attempt > 1:
                log.info("%s 重试成功（第 %s 次）", action, attempt)
            return result
        except Exception as exc:
            if not _is_wake_network_error(exc):
                raise
            remaining = timeout - (time.monotonic() - started)
            if remaining <= 0:
                raise
            _net_state["last_ok"] = 0.0
            if not logged:
                log.info("%s 遇到休眠后网络未就绪，等待系统唤醒…（%s）", action, type(exc).__name__)
                logged = True
            ensure_network_ready(timeout=remaining, reason=action)
            time.sleep(0.4)


def submit_task(fn, *args) -> None:
    """投递后台任务：先确认网络已唤醒，并记录被线程池吞掉的未捕获异常。"""
    def _run():
        if not _net_state["last_ok"] or time.time() - _net_state["last_ok"] >= NET_READY_TTL_SECONDS:
            if not ensure_network_ready(reason=f"执行 {getattr(fn, '__name__', '任务')} 前预检"):
                log.warning("网络仍未恢复，继续尝试执行 %s", getattr(fn, "__name__", "任务"))
        fn(*args)

    future = pool.submit(_run)

    def _log_error(fut) -> None:
        exc = fut.exception()
        if exc is not None:
            log.error("后台任务 %s 执行异常", getattr(fn, "__name__", fn),
                      exc_info=(type(exc), exc, exc.__traceback__))

    future.add_done_callback(_log_error)


def fetch_bot_open_id() -> str:
    """拿机器人自己的 open_id：群消息里 mentions 只带 open_id，需要比对才知道有没有 @ 我。"""
    try:
        token = requests.post(
            "https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal",
            json={"app_id": APP_ID, "app_secret": APP_SECRET},
            timeout=15,
        ).json().get("tenant_access_token")
        if not token:
            return ""
        info = requests.get(
            "https://open.feishu.cn/open-apis/bot/v3/info",
            headers={"Authorization": "Bearer " + token},
            timeout=15,
        ).json()
        return ((info.get("bot") or {}).get("open_id")) or ""
    except Exception:
        log.warning("获取机器人 open_id 失败，将跳过 @ 校验", exc_info=True)
        return ""


def init_state() -> None:
    with sqlite3.connect(STATE_DB) as c:
        c.execute("CREATE TABLE IF NOT EXISTS processed(message_id TEXT PRIMARY KEY, ts INTEGER)")
        c.execute("""
            CREATE TABLE IF NOT EXISTS aibot_config(
                id INTEGER PRIMARY KEY CHECK(id = 1),
                enabled INTEGER NOT NULL DEFAULT 0,
                api_base TEXT NOT NULL DEFAULT '',
                api_key TEXT NOT NULL DEFAULT '',
                model TEXT NOT NULL DEFAULT '',
                system_prompt TEXT NOT NULL DEFAULT '',
                trigger_mode TEXT NOT NULL DEFAULT '',
                allowed_chats TEXT NOT NULL DEFAULT '',
                resource_enabled INTEGER NOT NULL DEFAULT 1,
                max_history INTEGER NOT NULL DEFAULT 8,
                temperature REAL NOT NULL DEFAULT 0.7,
                max_tokens INTEGER NOT NULL DEFAULT 1024,
                updated_at TEXT NOT NULL DEFAULT ''
            )
        """)
        c.execute("""
            CREATE TABLE IF NOT EXISTS aibot_messages(
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                chat_id TEXT NOT NULL,
                chat_name TEXT NOT NULL DEFAULT '',
                user_open_id TEXT NOT NULL DEFAULT '',
                user_name TEXT NOT NULL DEFAULT '',
                question TEXT NOT NULL,
                answer TEXT NOT NULL DEFAULT '',
                model TEXT NOT NULL DEFAULT '',
                ok INTEGER NOT NULL DEFAULT 1,
                error TEXT NOT NULL DEFAULT '',
                prompt_tokens INTEGER NOT NULL DEFAULT 0,
                completion_tokens INTEGER NOT NULL DEFAULT 0,
                latency_ms INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            )
        """)
        c.execute("CREATE INDEX IF NOT EXISTS idx_aibot_messages_created ON aibot_messages(created_at)")
        c.execute("CREATE INDEX IF NOT EXISTS idx_aibot_messages_chat ON aibot_messages(chat_id, created_at)")
        # 记录机器人发出的消息 ID：群里用户回复/引用这些消息时，无需 @机器人也能触发
        c.execute("""
            CREATE TABLE IF NOT EXISTS bot_sent_messages(
                message_id TEXT PRIMARY KEY,
                chat_id TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT ''
            )
        """)
        c.execute("CREATE INDEX IF NOT EXISTS idx_bot_sent_messages_chat ON bot_sent_messages(chat_id, created_at)")
        # 旧库补列：米奇妙妙屋资源指令开关（配置存图 / 库存不足提醒 / 零库存清单）
        config_cols = {row[1] for row in c.execute("PRAGMA table_info(aibot_config)")}
        if "resource_enabled" not in config_cols:
            c.execute("ALTER TABLE aibot_config ADD COLUMN resource_enabled INTEGER NOT NULL DEFAULT 1")
        c.execute("INSERT OR IGNORE INTO aibot_config(id) VALUES(1)")
        # 首次启动可从 bot.env 的 AI_DEEPSEEK_API_KEY 预填密钥，面板里保存新 Key 后以面板为准
        if AI_KEY_ENV:
            c.execute("UPDATE aibot_config SET api_key = ? WHERE id = 1 AND api_key = ''", (AI_KEY_ENV,))


def seen(message_id: str) -> bool:
    """同一条消息只处理一次：飞书事件偶尔会重投。"""
    with sqlite3.connect(STATE_DB) as c:
        try:
            c.execute("INSERT INTO processed(message_id, ts) VALUES (?, ?)", (message_id, int(time.time())))
            return False
        except sqlite3.IntegrityError:
            return True


def remember_bot_message(message_id: str, chat_id: str = "") -> None:
    """记录机器人发出的消息 ID，用于识别用户是否在回复/引用机器人消息。"""
    if not message_id:
        return
    try:
        with sqlite3.connect(STATE_DB, timeout=10) as c:
            c.execute(
                "INSERT OR IGNORE INTO bot_sent_messages(message_id, chat_id, created_at) VALUES (?, ?, ?)",
                (message_id, chat_id, datetime.now().strftime("%Y-%m-%d %H:%M:%S")),
            )
    except Exception:
        log.warning("记录机器人消息ID失败 message_id=%s", message_id, exc_info=True)


def is_bot_message(message_id: str, chat_id: str = "") -> bool:
    """判断被回复/引用的消息是不是机器人自己发的。

    优先查本地记录；功能上线前发出的历史消息本地没有记录，则调飞书接口核验发送者。
    """
    if not message_id:
        return False
    try:
        with sqlite3.connect(STATE_DB, timeout=10) as c:
            row = c.execute(
                "SELECT 1 FROM bot_sent_messages WHERE message_id = ? LIMIT 1", (message_id,)
            ).fetchone()
        if row:
            return True
    except Exception:
        log.warning("查询机器人消息记录失败", exc_info=True)

    if not BOT_OPEN_ID and not APP_ID:
        return False
    try:
        req = GetMessageRequest.builder().message_id(message_id).build()
        resp = client.im.v1.message.get(req)
        if not resp.success():
            log.info("核验引用消息失败 message_id=%s code=%s msg=%s", message_id, resp.code, resp.msg)
            return False
        for item in (getattr(resp.data, "items", None) or []):
            sender = getattr(item, "sender", None)
            sender_id = getattr(sender, "id", "") or ""
            sender_type = getattr(sender, "sender_type", "") or ""
            # 机器人通过 API 发出的消息，sender.id 是应用 app_id（sender_type=app），不是 open_id
            if sender_id == BOT_OPEN_ID or (sender_type == "app" and sender_id == APP_ID):
                remember_bot_message(message_id, chat_id)
                return True
    except Exception:
        log.warning("核验引用消息异常 message_id=%s", message_id, exc_info=True)
    return False


def send_text(chat_id: str, text: str) -> str:
    try:
        def _create():
            body = (
                CreateMessageRequestBody.builder()
                .receive_id(chat_id)
                .msg_type("text")
                .content(json.dumps({"text": text}, ensure_ascii=False))
                .build()
            )
            req = (
                CreateMessageRequest.builder()
                .receive_id_type("chat_id")
                .request_body(body)
                .build()
            )
            return client.im.v1.message.create(req)

        resp = _call_with_wake_retry(_create, "发送文本消息")
        if not resp.success():
            log.warning("回复失败 code=%s msg=%s", resp.code, resp.msg)
            return ""
        message_id = getattr(getattr(resp, "data", None), "message_id", "") or ""
        remember_bot_message(message_id, chat_id)
        return message_id
    except Exception:
        # 回复失败不能阻断下载、入库流程
        log.warning("回复消息异常 chat_id=%s", chat_id, exc_info=True)
        return ""


# ── Uptime Kuma 告警转发 ──────────────────────────────────────
alert_app = FastAPI()


@alert_app.post("/webhook/uptime")
async def uptime_webhook(request: Request):
    """接收 Uptime Kuma 的告警 JSON，用应用机器人发到群里。"""
    try:
        body = await request.json()
    except Exception:
        body = {}

    # Uptime Kuma 默认字段：monitor_name, heartbeat.status, msg
    name = body.get("monitor_name") or body.get("name") or "未知监控"
    status = body.get("heartbeat", {}).get("status")
    msg = body.get("msg") or ""
    # status: 0=down, 1=up, 2=pending
    if status == 0:
        icon = "🔴"
        title = "服务故障"
    elif status == 1:
        icon = "🟢"
        title = "服务恢复"
    else:
        icon = "🟡"
        title = "状态变化"

    mention = ""
    if ALERT_AT_OPEN_ID:
        # 飞书文本消息的 @ 语法：<at user_id="open_id">显示名</at>
        mention = f'<at user_id="{ALERT_AT_OPEN_ID}">{ALERT_AT_NAME}</at> '
    text = f"{mention}{icon} [{title}] {name}\n{msg}".strip()

    if ALERT_CHAT_ID:
        send_text(ALERT_CHAT_ID, text)
        log.info("告警已转发到群 %s: %s", ALERT_CHAT_ID, name)
    else:
        log.warning("ALERT_CHAT_ID 未配置，告警未发送: %s", name)

    return {"ok": True}


def start_alert_server() -> None:
    """后台线程跑 FastAPI，不阻塞长连接。"""
    uvicorn.run(alert_app, host="127.0.0.1", port=ALERT_WEBHOOK_PORT, log_level="warning")


def download(message_id: str, file_key: str) -> bytes:
    def _get():
        req = (
            GetMessageResourceRequest.builder()
            .message_id(message_id)
            .file_key(file_key)
            .type("file")
            .build()
        )
        return client.im.v1.message_resource.get(req)

    resp = _call_with_wake_retry(_get, "下载飞书附件")
    if not resp.success():
        raise RuntimeError(f"下载附件失败 code={resp.code} msg={resp.msg}")
    data = resp.file.read()
    if isinstance(data, str):
        data = data.encode("utf-8")
    return io.BytesIO(data).getvalue()


def upload_to_invoice(file_name: str, data: bytes) -> dict:
    headers = {
        "x-qs-user-id": QS_USER_ID,
        "x-qs-user-name": requests.utils.quote(QS_USER_NAME),
        "x-qs-user-role": QS_USER_ROLE,
    }
    resp = requests.post(
        f"{API_BASE}/api/upload",
        files=[("files", (file_name, data, "application/octet-stream"))],
        data={"rel_paths": file_name},
        headers=headers,
        timeout=900,
    )
    if resp.status_code >= 400:
        raise RuntimeError(f"后端返回 {resp.status_code}：{resp.text[:200]}")
    return resp.json()


def summarize(name: str, result: dict) -> str:
    accepted = result.get("accepted", 0)
    dup = result.get("duplicated", 0)
    failed = result.get("failed", 0)
    return (
        f"📄 {name}\n"
        f"入库 {accepted} 张，重复 {dup} 张，失败 {failed} 张"
    )


# 红字发票识别是后台异步的（上传返回时状态还是「排队中」），
# 所以汇总先发，再回查识别结果，真识别出红字发票才单独提醒
_SETTLED_STATUS = {"done", "needs_review", "duplicated", "failed", "red_flush", "red_offset"}


def notify_red_flush(chat_id: str, name: str, result: dict, timeout: float = 180.0) -> None:
    """等这批发票识别结束，若检出疑似冲红则单独提醒群。"""
    headers = {
        "x-qs-user-id": QS_USER_ID,
        "x-qs-user-name": requests.utils.quote(QS_USER_NAME),
        "x-qs-user-role": QS_USER_ROLE,
    }
    pending = {
        item.get("invoice_id")
        for item in result.get("items") or []
        if item.get("ok") and item.get("invoice_id")
    }
    red = 0
    auto_offset = 0
    deadline = time.monotonic() + timeout
    while pending and time.monotonic() < deadline:
        for inv_id in list(pending):
            try:
                resp = requests.get(
                    f"{API_BASE}/api/invoices/{inv_id}", headers=headers, timeout=15
                )
            except Exception:
                continue
            if resp.status_code >= 400:
                pending.discard(inv_id)
                continue
            data = resp.json()
            if data.get("status") not in _SETTLED_STATUS:
                continue
            if data.get("status") == "red_offset":
                auto_offset += 1
            elif "冲红" in (data.get("error") or ""):
                red += 1
            pending.discard(inv_id)
        if pending:
            time.sleep(3)
    if auto_offset > 0:
        log.info("自动冲红原票 %s 张（%s）", auto_offset, name)
        send_text(
            chat_id,
            f"✅ {name}：识别到红字发票，已自动将对应原发票标记为「已冲红」",
        )
    if red > 0:
        log.info("检出疑似冲红 %s 张（%s）", red, name)
        send_text(
            chat_id,
            f"⚠️ {name}：疑似原发票冲红 {red} 张（已标记「待核对」），请到发票管理中核实",
        )


HELP_TEXT = (
    "把发票 PDF 或 ZIP 压缩包发给我就能自动入库。\n"
    "· 支持：PDF、ZIP（压缩包内可以有文件夹结构）\n"
    "· 不支持直接发文件夹（飞书本身发不了文件夹），请把它们压成 zip\n"
    "· 单文件不超过 100MB\n"
    "发送后我会回一条汇总：入库 / 重复 / 失败 各多少。"
)


def handle_file(message_id: str, chat_id: str, content: dict, sender: str) -> None:
    name = str(content.get("file_name") or "未命名")
    file_key = content.get("file_key")
    ext = pathlib.PurePosixPath(name).suffix.lower()
    if ext not in ALLOWED_EXT:
        log.info("忽略非发票文件 %s（%s）", name, ext or "未知类型")
        if not SILENT_ON_UNSUPPORTED:
            send_text(chat_id, f"只支持 PDF 或 ZIP，收到的是 {ext or '未知类型'}：{name}")
        return

    log.info("收到附件 %s（%s）来自 %s", name, file_key, sender)
    send_text(chat_id, f"收到 {name}，开始下载并入库…")
    try:
        data = download(message_id, file_key)
        if len(data) > MAX_BYTES:
            send_text(chat_id, f"{name} 超过 100MB（{len(data) // 1024 // 1024}MB），请拆分后再发。")
            return
        result = upload_to_invoice(name, data)
        log.info("入库完成 %s accepted=%s duplicated=%s failed=%s",
                 name, result.get("accepted"), result.get("duplicated"), result.get("failed"))
        send_text(chat_id, summarize(name, result))
        # 后台回查识别结果，只有真检出红字发票才提醒
        threading.Thread(
            target=notify_red_flush, args=(chat_id, name, result), daemon=True
        ).start()
    except Exception as exc:  # 任何异常都要回消息，否则用户不知道结果
        log.exception("处理 %s 失败", name)
        send_text(chat_id, f"❌ {name} 处理失败：{exc}")


# ── 发票查询与会话状态 ──────────────────────────────────────
# 查询结果有效期：超过 5 分钟再回数字不再响应
QUERY_TTL_SECONDS = 300
# chat_id -> (搜索结果列表, 过期时间戳)；内存态，重启失效
_query_sessions: dict[str, tuple[list[dict], float]] = {}


def session_items(chat_id: str) -> list[dict] | None:
    """取出未过期的查询结果；已过期则顺手清掉，返回 None"""
    entry = _query_sessions.get(chat_id)
    if not entry:
        return None
    items, expires_at = entry
    if time.monotonic() >= expires_at:
        _query_sessions.pop(chat_id, None)
        return None
    return items


_SELECTION_SPLIT = re.compile(r"[\s,，、;；]+")


def parse_invoice_selection(text: str) -> list[int] | None:
    """解析查询结果的选择序号：支持单序号、逗号/空格分隔多选，如 1 或 1,2 / 1 2。

    返回去重保序的整数列表；不是序号表达式时返回 None。
    """
    raw = str(text or "").strip()
    if not raw:
        return None
    if not re.fullmatch(r"\d+(?:[\s,，、;；]+\d+)*", raw):
        return None
    result: list[int] = []
    for part in _SELECTION_SPLIT.split(raw):
        if not part:
            continue
        number = int(part)
        if number not in result:
            result.append(number)
    return result or None

# 发票后端请求头（代管理员身份，格式跟上传接口一致）
_INVOICE_HEADERS = {
    "x-qs-user-id": os.environ.get("QS_USER_ID", "1"),
    "x-qs-user-name": requests.utils.quote("feishu-bot"),
    "x-qs-user-role": os.environ.get("QS_USER_ROLE", "admin"),
}


# 长指令在前，避免「查这个」抢先匹配「查这个发票」
QUERY_COMMANDS = (
    "查一下这个发票",
    "查一下发票",
    "查这个发票",
    "查发票",
    "查这个",
    "查一下",
)


def parse_invoice_query(text: str) -> str | None:
    """识别查发票指令并返回关键词；@ 在指令前后均可。"""
    # 飞书文本里的 @ 是 @_user_1 这类占位符，先全部去掉再匹配
    normalized = re.sub(r"@_user_\d+", " ", text or "")
    normalized = " ".join(normalized.split())
    for command in QUERY_COMMANDS:
        if command in normalized:
            keyword = normalized.replace(command, " ", 1)
            return " ".join(keyword.split()).strip(" :：,，")
    return None


_TAX_ID_RE = re.compile(r"(?<![0-9A-Za-z])([0-9A-Za-z]{15,20})(?![0-9A-Za-z])")


def parse_tax_order_query(text: str) -> str | None:
    """识别「按税号反查订单号」的提问，返回税号。

    支持：查91442000MAKQ00T36P的订单号 / 查91442000MAKQ00T36P的订单号是多少
    / 税号91442000MAKQ00T36P的订单号 / 查询税号为...的订单号 等相近说法。
    """
    cleaned = re.sub(r"@_user_\d+", " ", text or "")
    cleaned = " ".join(cleaned.split()).strip()
    if not cleaned:
        return None
    if not any(hint in cleaned for hint in ("订单号", "订单编号", "订单号码")):
        return None
    has_tax_word = "税号" in cleaned or "纳税人识别号" in cleaned
    for match in _TAX_ID_RE.finditer(cleaned):
        candidate = match.group(1)
        # 19 位纯数字一般是订单号而不是税号，避免把订单号当税号查
        if candidate.isdigit() and len(candidate) == 19:
            continue
        # 含字母的 15~20 位编号按税号/统一社会信用代码处理；
        # 纯数字税号需要句子里明确出现「税号」才认定，避免误触发普通提问
        if has_tax_word or re.search(r"[A-Za-z]", candidate):
            return candidate.upper()
    return None


def handle_query_order_by_tax(chat_id: str, tax_id: str) -> None:
    """按购买方税号反查发票上登记的订单号，回复格式贴合群内提问。"""
    tax_upper = tax_id.strip().upper()
    _query_sessions.pop(chat_id, None)
    items: list[dict] = []
    try:
        page = 1
        while page <= 10:
            resp = requests.get(
                f"{API_BASE}/api/invoices",
                params={"kw": tax_upper, "page": page, "page_size": 200},
                headers=_INVOICE_HEADERS,
                timeout=30,
            )
            if resp.status_code >= 400:
                send_text(chat_id, f"查询订单号失败：后端返回 {resp.status_code}")
                return
            data = resp.json()
            batch = data.get("items") or data.get("invoices") or []
            items.extend(batch)
            total = int(data.get("total") or len(items))
            if not batch or len(items) >= total:
                break
            page += 1
    except Exception as exc:
        log.exception("按税号查询订单号失败")
        send_text(chat_id, f"查询订单号出错：{exc}")
        return

    matched = [
        inv for inv in items
        if str(inv.get("buyer_tax_id") or "").strip().upper() == tax_upper
    ]
    if not matched:
        send_text(chat_id, f"未查到税号{tax_upper}的发票，无法反查订单号")
        return

    orders: list[str] = []
    for inv in matched:
        order_no = str(inv.get("order_no") or "").strip()
        if order_no and order_no not in orders:
            orders.append(order_no)

    if not orders:
        send_text(chat_id, f"税号{tax_upper}查到 {len(matched)} 张发票，但都没有登记订单号")
        return
    if len(orders) == 1:
        send_text(chat_id, f"税号{tax_upper}的订单号是：{orders[0]}")
    else:
        send_text(
            chat_id,
            f"税号{tax_upper}的订单号有 {len(orders)} 个：\n" + "\n".join(orders),
        )


def handle_query_invoice(chat_id: str, keyword: str) -> None:
    """@机器人 发查发票指令 → 搜索并返回列表"""
    # 新指令会让旧序号失效，避免拿上一次的结果继续发
    _query_sessions.pop(chat_id, None)
    if not keyword:
        send_text(chat_id, "用法：@机器人 查发票 + 公司名/税号/订单号\n例如：@机器人 查发票 晋江")
        return

    try:
        url = f"{API_BASE}/api/invoices"
        resp = requests.get(url, params={"kw": keyword, "page": 1, "page_size": 10},
                           headers=_INVOICE_HEADERS, timeout=30)
        if resp.status_code >= 400:
            send_text(chat_id, f"搜索失败：后端返回 {resp.status_code}")
            return

        data = resp.json()
        items = data.get("items") or data.get("invoices") or []
        if not items:
            send_text(chat_id, f"没搜到包含「{keyword}」的发票")
            return

        # 存会话：5 分钟内回数字才有效
        _query_sessions[chat_id] = (items, time.monotonic() + QUERY_TTL_SECONDS)

        lines = [f"搜到 {len(items)} 张发票「回复序号取原件，多个用逗号或空格隔开（如 1,2）」发送："]
        for i, inv in enumerate(items[:10], 1):
            buyer = inv.get("buyer_name") or "?"
            amount = inv.get("total_amount") or inv.get("amount") or "?"
            date = inv.get("issue_date") or "?"
            inv_no = inv.get("invoice_no") or ""
            lines.append(f"{i}. {buyer} ¥{amount} {date} {inv_no}")

        send_text(chat_id, "\n".join(lines))
    except Exception as exc:
        log.exception("查发票失败")
        send_text(chat_id, f"查发票出错：{exc}")


def handle_send_invoice(chat_id: str, text: str) -> None:
    """按序号取发票原件，支持逗号/空格分隔多选；会话先取出，防止重复序号并发发送"""
    entry = _query_sessions.get(chat_id)
    if not entry:
        # 没有待选择的查询结果时直接忽略，不响应群里的普通数字
        return

    items, expires_at = entry
    # 超过 5 分钟：静默丢弃会话，不响应
    if time.monotonic() >= expires_at:
        _query_sessions.pop(chat_id, None)
        log.info("查询结果已过期（%s），忽略数字 %s", chat_id, text)
        return

    # 先摘除会话：成功了就不再接受序号；失败再按原过期时间放回
    _query_sessions.pop(chat_id, None)
    restore = lambda: _query_sessions.setdefault(chat_id, (items, expires_at))

    # 解析数字（支持 1,2 / 1 2 / 1，2 / 1、2 多选）
    numbers = parse_invoice_selection(text)
    if not numbers:
        restore()
        return
    total = len(items)
    invalid = [n for n in numbers if n < 1 or n > total]
    if invalid:
        restore()
        bad = "、".join(str(n) for n in invalid)
        send_text(chat_id, f"序号超出范围（当前共 {total} 张）：{bad}")
        return

    sent_names: list[str] = []
    for number in numbers:
        inv = items[number - 1]
        inv_id = inv.get("id") or inv.get("invoice_id")
        name = inv.get("original_name") or f"发票_{inv_id}.pdf"
        try:
            # 下载 PDF
            url = f"{API_BASE}/api/invoices/{inv_id}/download"
            resp = requests.get(url, headers=_INVOICE_HEADERS, timeout=60)
            if resp.status_code >= 400:
                restore()
                prefix = f"已发送 {len(sent_names)} 张，但" if sent_names else ""
                send_text(chat_id, f"{prefix}序号{number}下载失败：后端返回 {resp.status_code}")
                return

            # 上传到飞书群；失败时按原过期时间恢复会话，便于重试
            send_file(chat_id, name, resp.content)
            sent_names.append(name)
        except Exception as exc:
            # 失败允许重试，但如果期间已发起新查询，不覆盖新会话
            restore()
            log.exception("发发票失败（序号 %s）", number)
            prefix = f"已发送 {len(sent_names)} 张，但" if sent_names else ""
            send_text(chat_id, f"{prefix}序号{number}发发票出错：{exc}")
            return

    if len(sent_names) == 1:
        send_text(chat_id, f"已发送：{sent_names[0]}")
    else:
        detail = "\n".join(f"{i}. {name}" for i, name in enumerate(sent_names, 1))
        send_text(chat_id, f"已发送 {len(sent_names)} 张发票：\n{detail}")


def send_image(chat_id: str, data: bytes) -> None:
    """把 PNG 作为飞书图片消息发到群里（群内直接显示图片，和网页端「存图」一致）。"""
    def _upload():
        req = (
            CreateImageRequest.builder()
            .request_body(
                CreateImageRequestBody.builder()
                .image_type("message")
                .image(io.BytesIO(data))
                .build()
            )
            .build()
        )
        return client.im.v1.image.create(req)

    resp = _call_with_wake_retry(_upload, "上传飞书图片")
    if not resp.success():
        raise RuntimeError(f"飞书图片上传失败 code={resp.code} msg={resp.msg}")
    image_key = resp.data.image_key

    def _send():
        body = (
            CreateMessageRequestBody.builder()
            .receive_id(chat_id)
            .msg_type("image")
            .content(json.dumps({"image_key": image_key}))
            .build()
        )
        req2 = (
            CreateMessageRequest.builder()
            .receive_id_type("chat_id")
            .request_body(body)
            .build()
        )
        return client.im.v1.message.create(req2)

    resp2 = _call_with_wake_retry(_send, "发送飞书图片消息")
    if not resp2.success():
        raise RuntimeError(f"飞书图片消息发送失败 code={resp2.code} msg={resp2.msg}")
    remember_bot_message(getattr(getattr(resp2, "data", None), "message_id", "") or "", chat_id)


def send_file(chat_id: str, filename: str, data: bytes) -> None:
    """把字节数组作为文件发到飞书群。"""
    def _upload():
        req = (
            CreateFileRequest.builder()
            .request_body(
                CreateFileRequestBody.builder()
                .file_type("pdf")
                .file_name(filename)
                .file(io.BytesIO(data))
                .build()
            )
            .build()
        )
        return client.im.v1.file.create(req)

    resp = _call_with_wake_retry(_upload, "上传飞书文件")
    if not resp.success():
        raise RuntimeError(f"飞书文件上传失败 code={resp.code} msg={resp.msg}")

    file_key = resp.data.file_key

    def _send():
        body = (
            CreateMessageRequestBody.builder()
            .receive_id(chat_id)
            .msg_type("file")
            .content(json.dumps({"file_key": file_key}))
            .build()
        )
        req2 = (
            CreateMessageRequest.builder()
            .receive_id_type("chat_id")
            .request_body(body)
            .build()
        )
        return client.im.v1.message.create(req2)

    resp2 = _call_with_wake_retry(_send, "发送飞书文件消息")
    if not resp2.success():
        raise RuntimeError(f"飞书发文件消息失败 code={resp2.code} msg={resp2.msg}")
    remember_bot_message(getattr(getattr(resp2, "data", None), "message_id", "") or "", chat_id)


# ── AI 助手：配置、DeepSeek 调用与群聊回复 ────────────────────
def _aibot_fetch_config_row() -> dict:
    con = sqlite3.connect(STATE_DB, timeout=10)
    con.row_factory = sqlite3.Row
    try:
        row = con.execute("SELECT * FROM aibot_config WHERE id = 1").fetchone()
    finally:
        con.close()
    return dict(row) if row else {}


def get_aibot_config() -> dict:
    """每次现读数据库：面板保存后下一条群消息立刻按新配置执行。"""
    row = _aibot_fetch_config_row()
    cfg = dict(AI_DEFAULTS)
    for key in ("api_base", "model", "system_prompt", "trigger_mode", "allowed_chats", "updated_at"):
        value = (row.get(key) or "").strip()
        if value:
            cfg[key] = value
    for key in ("max_history", "max_tokens"):
        if row.get(key) is not None:
            cfg[key] = int(row[key])
    if row.get("temperature") is not None:
        cfg["temperature"] = float(row["temperature"])
    cfg["enabled"] = bool(row.get("enabled"))
    # 资源指令开关默认开启：老库迁移后也能直接用
    cfg["resource_enabled"] = True if row.get("resource_enabled") is None else bool(row.get("resource_enabled"))
    cfg["api_key"] = (row.get("api_key") or "").strip()
    cfg["has_key"] = bool(cfg["api_key"])
    key = cfg["api_key"]
    cfg["key_hint"] = f"{key[:6]}…{key[-4:]}" if len(key) > 12 else ("已配置" if key else "")
    return cfg


def _ai_allowed_chats(cfg: dict) -> set[str]:
    return {x for x in re.split(r"[\s,，;；]+", cfg.get("allowed_chats") or "") if x}


def _ai_chat_allowed(cfg: dict, chat_id: str) -> bool:
    chats = _ai_allowed_chats(cfg)
    return not chats or chat_id in chats


def _clean_ai_text(text: str) -> str:
    """去掉飞书文本里的 @_user_N 占位符，只留用户真正输入的问题。"""
    normalized = re.sub(r"@_user_\d+", " ", text or "")
    return " ".join(normalized.split()).strip()


def call_deepseek(cfg: dict, messages: list[dict], timeout: float = 120) -> tuple[str, dict]:
    """调用 DeepSeek（OpenAI 兼容 /chat/completions），返回 (回复文本, usage)。"""
    base = (cfg.get("api_base") or AI_DEFAULTS["api_base"]).rstrip("/")
    api_key = (cfg.get("api_key") or "").strip()
    if not api_key:
        raise RuntimeError("未配置 DeepSeek API Key")
    payload = {
        "model": cfg.get("model") or AI_DEFAULTS["model"],
        "messages": messages,
        "stream": False,
        "temperature": float(cfg.get("temperature", AI_DEFAULTS["temperature"])),
        "max_tokens": int(cfg.get("max_tokens", AI_DEFAULTS["max_tokens"])),
    }
    resp = _call_with_wake_retry(
        lambda: requests.post(
            f"{base}/chat/completions",
            json=payload,
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
            timeout=timeout,
        ),
        "调用 DeepSeek",
    )
    if resp.status_code >= 400:
        detail = ""
        try:
            detail = ((resp.json() or {}).get("error") or {}).get("message") or ""
        except Exception:
            detail = ""
        raise RuntimeError(f"DeepSeek 返回 {resp.status_code}：{detail or resp.text[:200]}")
    data = resp.json()
    choices = data.get("choices") or []
    content = ""
    if choices:
        content = ((choices[0] or {}).get("message") or {}).get("content") or ""
    return content.strip(), data.get("usage") or {}


def _ai_history(chat_id: str, limit: int) -> list[dict]:
    """取同群最近 N 轮成功对话作为上下文，过期的旧对话不再带入。"""
    if limit <= 0:
        return []
    since = datetime.fromtimestamp(time.time() - AI_CONTEXT_TTL_SECONDS).strftime("%Y-%m-%d %H:%M:%S")
    con = sqlite3.connect(STATE_DB, timeout=10)
    con.row_factory = sqlite3.Row
    try:
        rows = con.execute(
            "SELECT question, answer FROM aibot_messages "
            "WHERE chat_id = ? AND ok = 1 AND created_at >= ? ORDER BY id DESC LIMIT ?",
            (chat_id, since, limit),
        ).fetchall()
    finally:
        con.close()
    history: list[dict] = []
    for row in reversed(rows):
        history.append({"role": "user", "content": row["question"]})
        history.append({"role": "assistant", "content": row["answer"]})
    return history


def _ai_save_log(entry: dict) -> None:
    con = sqlite3.connect(STATE_DB, timeout=10)
    try:
        with con:
            con.execute(
                """INSERT INTO aibot_messages(chat_id, chat_name, user_open_id, user_name, question,
                       answer, model, ok, error, prompt_tokens, completion_tokens, latency_ms, created_at)
                   VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (entry["chat_id"], entry["chat_name"], entry["user_open_id"], entry["user_name"],
                 entry["question"], entry["answer"], entry["model"], entry["ok"], entry["error"],
                 entry["prompt_tokens"], entry["completion_tokens"], entry["latency_ms"],
                 entry["created_at"]),
            )
    finally:
        con.close()


def _tenant_token() -> str:
    now = time.time()
    if _token_cache["token"] and now < _token_cache["expires"] - 60:
        return _token_cache["token"]
    try:
        data = requests.post(
            "https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal",
            json={"app_id": APP_ID, "app_secret": APP_SECRET}, timeout=10,
        ).json()
        if data.get("tenant_access_token"):
            _token_cache["token"] = data["tenant_access_token"]
            _token_cache["expires"] = now + int(data.get("expire") or 7200)
    except Exception:
        log.debug("获取 tenant_access_token 失败", exc_info=True)
    return _token_cache["token"]


def resolve_chat_name(chat_id: str) -> str:
    """尽量拿群名；没有读群信息权限时退回 chat_id，不拖慢回复。"""
    cached = _chat_name_cache.get(chat_id)
    if cached and cached[1] > time.time():
        return cached[0]
    name = ""
    if client is not None:
        try:
            req = GetChatRequest.builder().chat_id(chat_id).build()
            resp = client.im.v1.chat.get(req)
            if resp.success() and resp.data:
                name = resp.data.name or ""
        except Exception:
            name = ""
    if not name:
        con = sqlite3.connect(STATE_DB, timeout=10)
        try:
            row = con.execute(
                "SELECT chat_name FROM aibot_messages WHERE chat_id = ? AND chat_name <> '' "
                "AND chat_name <> ? ORDER BY id DESC LIMIT 1", (chat_id, chat_id)
            ).fetchone()
            if row:
                name = row[0]
        except Exception:
            pass
        finally:
            con.close()
    if not name:
        name = chat_id
    _chat_name_cache[chat_id] = (name, time.time() + (3600 if name != chat_id else 300))
    return name


def resolve_user_name(open_id: str) -> str:
    """读通讯录拿提问人姓名；没权限时用 open_id 末 6 位兜底，缓存 10 分钟。"""
    if not open_id:
        return ""
    cached = _user_name_cache.get(open_id)
    if cached and cached[1] > time.time():
        return cached[0]
    name = ""
    token = _tenant_token()
    if token:
        try:
            resp = requests.get(
                f"https://open.feishu.cn/open-apis/contact/v3/users/{open_id}",
                params={"user_id_type": "open_id"},
                headers={"Authorization": f"Bearer {token}"}, timeout=5,
            )
            if resp.status_code == 200:
                name = (((resp.json() or {}).get("data") or {}).get("user") or {}).get("name") or ""
        except Exception:
            name = ""
    if name:
        _user_name_cache[open_id] = (name, time.time() + 3600)
        return name
    fallback = f"成员 {open_id[-6:]}" if len(open_id) > 6 else open_id
    _user_name_cache[open_id] = (fallback, time.time() + 600)
    return fallback


def _split_reply(text: str, limit: int = AI_REPLY_CHUNK) -> list[str]:
    """飞书单条文本不宜过长：按段落切分，避免超长回复被拒。"""
    text = text or ""
    if len(text) <= limit:
        return [text] if text else []
    chunks: list[str] = []
    while len(text) > limit:
        cut = text.rfind("\n", 0, limit)
        if cut < limit // 2:
            cut = limit
        chunks.append(text[:cut].rstrip())
        text = text[cut:].lstrip("\n")
    if text.strip():
        chunks.append(text)
    return chunks


def handle_ai_chat(chat_id: str, sender_open_id: str, text: str) -> None:
    """群/私聊里 @机器人 的普通提问 → DeepSeek 回复，并记录问答。"""
    cfg = get_aibot_config()
    if not cfg["enabled"]:
        return
    question = _clean_ai_text(text)
    if not question:
        return
    if not _ai_chat_allowed(cfg, chat_id):
        log.info("AI 对话不在允许的群里，忽略 chat_id=%s", chat_id)
        return

    with _chat_locks_guard:
        lock = _chat_locks.setdefault(chat_id, threading.Lock())
    # 同一个群的提问串行处理，避免并发时上下文互相穿插
    with lock:
        started = time.monotonic()
        chat_name = resolve_chat_name(chat_id)
        user_name = resolve_user_name(sender_open_id)
        model = cfg["model"]
        ok = 1
        error = ""
        answer = ""
        prompt_tokens = completion_tokens = 0

        if not cfg["has_key"]:
            ok = 0
            error = "未配置 DeepSeek API Key"
            answer = "AI 助手还没有配置模型密钥，请管理员到米奇妙妙屋「AI助手」里填写后再试。"
        else:
            messages = [{"role": "system", "content": cfg["system_prompt"]}]
            messages.extend(_ai_history(chat_id, int(cfg["max_history"])))
            messages.append({"role": "user", "content": question})
            try:
                answer, usage = call_deepseek(cfg, messages)
                prompt_tokens = int(usage.get("prompt_tokens") or 0)
                completion_tokens = int(usage.get("completion_tokens") or 0)
                if not answer:
                    ok = 0
                    error = "模型返回空内容"
                    answer = "AI 这次没有返回内容，请稍后再问一次。"
            except Exception as exc:
                ok = 0
                error = str(exc)[:500]
                answer = "AI 暂时出了点问题，请稍后再试；管理员可在米奇妙妙屋「AI助手」的对话记录里查看原因。"
                log.warning("DeepSeek 调用失败 chat_id=%s: %s", chat_id, exc)

        latency_ms = int((time.monotonic() - started) * 1000)
        try:
            _ai_save_log({
                "chat_id": chat_id, "chat_name": chat_name, "user_open_id": sender_open_id or "",
                "user_name": user_name, "question": question, "answer": answer, "model": model,
                "ok": ok, "error": error, "prompt_tokens": prompt_tokens,
                "completion_tokens": completion_tokens, "latency_ms": latency_ms,
                "created_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            })
        except Exception:
            log.exception("写入 AI 对话记录失败")
        if answer:
            for chunk in _split_reply(answer):
                send_text(chat_id, chunk)
        log.info("AI 回复完成 chat=%s user=%s ok=%s 耗时=%sms", chat_id, user_name, ok, latency_ms)


def handle_resource_query(chat_id: str, sender: str, text: str, intent: dict | None = None) -> None:
    """@机器人 的资源类提问：发配置存图、库存不足提醒图、零库存物料清单。"""
    intent = intent or detect_resource_intent(text)
    if not intent:
        return
    kind = intent["kind"]
    try:
        payload = fetch_sheet_data()
    except Exception as exc:
        log.warning("读取米奇妙妙屋配置表失败：%s", exc)
        send_text(chat_id, "读取米奇妙妙屋数据失败，请稍后再试（主站可能正在重启）。")
        return

    if kind == "config_image":
        res = resolve_config(payload, text)
        err = res.get("error")
        if err == "empty":
            send_text(chat_id, "配置表里目前没有启用的配置。")
            return
        if err == "not_found":
            send_text(chat_id, config_list_text(payload, "没找到对应的配置"))
            return
        if err == "ambiguous":
            send_text(chat_id, config_list_text(payload, "匹配到多套配置，请说得更具体一点",
                                               configs=res.get("candidates") or []))
            return
        cfg = res["config"]
        try:
            png = render_sheet_image(payload, cfg)
            send_image(chat_id, png)
            log.info("已发送配置存图：%s（%s）→ %s", cfg.get("name"), cfg.get("code"), chat_id)
        except Exception as exc:
            log.exception("生成/发送配置图失败")
            send_text(chat_id, f"配置图生成或发送失败：{exc}")
        return

    if kind == "lowstock_image":
        items = low_stock_items(payload)
        if not items:
            send_text(chat_id, "当前没有低于各自分类预警值的物料。\n" + stock_sync_hint(payload))
            return
        try:
            png = render_lowstock_image(payload, items)
            send_image(chat_id, png)
            log.info("已发送库存不足提醒图（%s 项）→ %s", len(items), chat_id)
        except Exception as exc:
            log.exception("生成/发送库存不足提醒图失败")
            send_text(chat_id, f"库存不足提醒图生成或发送失败：{exc}")
        return

    if kind == "zero_stock":
        reply = zero_stock_text(payload, zero_stock_items(payload))
        for chunk in _split_reply(reply):
            send_text(chat_id, chunk)
        log.info("已回复零库存清单 → %s", chat_id)


def help_text(cfg: dict | None = None) -> str:
    text = HELP_TEXT
    text += (
        "\n\n群里 @我 还能直接用这些（说法相近即可）：\n"
        "· 发配置3 / 发配置C03 / 发「办公高配」→ 发对应配置图（存图）\n"
        "· 库存预警 → 发库存不足提醒图\n"
        "· 什么没库存了 → 列出配置表内库存为 0 的物料（库存来自聚水潭，1小时更新一次，可能存在出入）\n"
        "· 查91442000MAKQ00T36P的订单号（或「查税号xxx的订单号是多少」）→ 按购买方税号反查发票上的订单号\n"
        "· 查发票 关键词 → 回复序号取原件；多个序号用逗号或空格隔开（如 1,2 或 1 2）\n"
        "· 群里直接「回复/引用」机器人消息即可继续提问，不需要再 @机器人"
    )
    if cfg and cfg.get("enabled"):
        text += "\n· 其它问题直接 @我 提问，我会用 AI 回答（也可以私聊我）。"
    return text


# ── AI 助手管理面板 API ──────────────────────────────────────
# 面板经主站 /aibot 反代访问：登录态与权限由反代校验，并用请求头注入当前用户身份。
# 这里再次要求必须带身份头，避免端口被直连时绕过鉴权。
def _panel_user(uid: str | None, role: str | None, name: str | None) -> dict:
    if not uid:
        raise HTTPException(status_code=403, detail="请通过米奇妙妙屋访问")
    return {"id": uid, "role": (role or "").strip().lower(), "name": unquote(name or "")}


def _panel_admin(uid: str | None, role: str | None, name: str | None) -> dict:
    me = _panel_user(uid, role, name)
    if me["role"] != "admin":
        raise HTTPException(status_code=403, detail="仅管理员可以修改 AI 助手配置")
    return me


def _panel_payload(me: dict) -> dict:
    cfg = get_aibot_config()
    return {
        "config": {
            "enabled": cfg["enabled"], "api_base": cfg["api_base"], "model": cfg["model"],
            "system_prompt": cfg["system_prompt"], "trigger_mode": cfg["trigger_mode"],
            "allowed_chats": cfg["allowed_chats"], "max_history": cfg["max_history"],
            "temperature": cfg["temperature"], "max_tokens": cfg["max_tokens"],
            "resource_enabled": cfg["resource_enabled"],
            "has_key": cfg["has_key"], "key_hint": cfg["key_hint"],
            "updated_at": cfg.get("updated_at", ""),
        },
        "defaults": AI_DEFAULTS,
        "me": {"id": me["id"], "name": me["name"], "role": me["role"], "can_edit": me["role"] == "admin"},
    }


@alert_app.get("/", response_class=HTMLResponse)
def panel_index():
    try:
        html = (BASE / "panel.html").read_text(encoding="utf-8")
    except Exception:
        html = "<h3>面板文件缺失：panel.html</h3>"
    return HTMLResponse(html, headers={"Cache-Control": "no-cache, must-revalidate"})


@alert_app.get("/favicon.ico")
def panel_favicon():
    return Response(status_code=204)


@alert_app.get("/api/health")
def panel_health(x_qs_user_id: str | None = Header(default=None),
                 x_qs_user_name: str | None = Header(default=None),
                 x_qs_user_role: str | None = Header(default=None)):
    _panel_user(x_qs_user_id, x_qs_user_role, x_qs_user_name)
    cfg = get_aibot_config()
    return {"ok": True, "enabled": cfg["enabled"], "has_key": cfg["has_key"], "model": cfg["model"]}


@alert_app.get("/api/config")
def panel_get_config(x_qs_user_id: str | None = Header(default=None),
                     x_qs_user_name: str | None = Header(default=None),
                     x_qs_user_role: str | None = Header(default=None)):
    me = _panel_user(x_qs_user_id, x_qs_user_role, x_qs_user_name)
    return _panel_payload(me)


@alert_app.put("/api/config")
def panel_put_config(payload: dict | None = Body(default=None),
                     x_qs_user_id: str | None = Header(default=None),
                     x_qs_user_name: str | None = Header(default=None),
                     x_qs_user_role: str | None = Header(default=None)):
    me = _panel_admin(x_qs_user_id, x_qs_user_role, x_qs_user_name)
    if not isinstance(payload, dict):
        raise HTTPException(status_code=400, detail="请求格式错误")
    current = _aibot_fetch_config_row()

    def text_field(key: str, default: str, max_len: int) -> str:
        value = payload.get(key)
        if value is None:
            value = current.get(key) or default
        return str(value).strip()[:max_len]

    api_base = text_field("api_base", AI_DEFAULTS["api_base"], 300).rstrip("/") or AI_DEFAULTS["api_base"]
    if not api_base.startswith(("http://", "https://")):
        raise HTTPException(status_code=400, detail="API 地址需以 http:// 或 https:// 开头")
    model = text_field("model", AI_DEFAULTS["model"], 100) or AI_DEFAULTS["model"]
    system_prompt = text_field("system_prompt", AI_DEFAULTS["system_prompt"], 4000) or AI_DEFAULTS["system_prompt"]
    trigger_mode = text_field("trigger_mode", AI_DEFAULTS["trigger_mode"], 20)
    if trigger_mode not in ("mention", "all"):
        raise HTTPException(status_code=400, detail="触发方式不支持")
    raw_chats = text_field("allowed_chats", "", 4000)
    allowed_chats = "\n".join(dict.fromkeys(x for x in re.split(r"[\s,，;；]+", raw_chats) if x))

    try:
        max_history = int(payload.get("max_history", current.get("max_history") or AI_DEFAULTS["max_history"]))
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="上下文轮数必须是数字")
    max_history = max(0, min(30, max_history))
    raw_temp = payload.get("temperature")
    if raw_temp is None:
        raw_temp = current.get("temperature")
    if raw_temp is None:
        raw_temp = AI_DEFAULTS["temperature"]
    try:
        temperature = round(float(raw_temp), 2)
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="温度必须是数字")
    temperature = max(0.0, min(1.5, temperature))
    try:
        max_tokens = int(payload.get("max_tokens", current.get("max_tokens") or AI_DEFAULTS["max_tokens"]))
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="最大回复长度必须是数字")
    max_tokens = max(64, min(4096, max_tokens))

    enabled = 1 if payload.get("enabled") else 0
    raw_resource = payload.get("resource_enabled")
    if raw_resource is None:
        raw_resource = current.get("resource_enabled", 1)
    resource_enabled = 1 if raw_resource else 0

    api_key = current.get("api_key") or ""
    new_key = str(payload.get("api_key") or "").strip()
    if payload.get("clear_key"):
        api_key = ""
    elif new_key:
        api_key = new_key

    updated_at = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    con = sqlite3.connect(STATE_DB, timeout=10)
    try:
        with con:
            con.execute(
                """UPDATE aibot_config SET enabled=?, api_base=?, api_key=?, model=?, system_prompt=?,
                       trigger_mode=?, allowed_chats=?, resource_enabled=?, max_history=?, temperature=?,
                       max_tokens=?, updated_at=?
                   WHERE id = 1""",
                (enabled, api_base, api_key, model, system_prompt, trigger_mode, allowed_chats,
                 resource_enabled, max_history, temperature, max_tokens, updated_at),
            )
    finally:
        con.close()

    log.info("AI 助手配置已更新 by %s：enabled=%s resource=%s model=%s trigger=%s chats=%s key=%s",
             me["name"] or me["id"], enabled, resource_enabled, model, trigger_mode,
             allowed_chats or "(不限)", "已配置" if api_key else "未配置")
    return _panel_payload(me)


@alert_app.post("/api/test")
def panel_test(payload: dict | None = Body(default=None),
               x_qs_user_id: str | None = Header(default=None),
               x_qs_user_name: str | None = Header(default=None),
               x_qs_user_role: str | None = Header(default=None)):
    _panel_admin(x_qs_user_id, x_qs_user_role, x_qs_user_name)
    if not isinstance(payload, dict):
        payload = {}
    cfg = get_aibot_config()
    if str(payload.get("api_key") or "").strip():
        cfg["api_key"] = str(payload["api_key"]).strip()
        cfg["has_key"] = True
    if str(payload.get("api_base") or "").strip():
        cfg["api_base"] = str(payload["api_base"]).strip().rstrip("/")
    if str(payload.get("model") or "").strip():
        cfg["model"] = str(payload["model"]).strip()
    if not cfg["has_key"]:
        raise HTTPException(status_code=400, detail="请先填写 DeepSeek API Key")
    started = time.monotonic()
    try:
        reply, _ = call_deepseek(cfg, [{"role": "user", "content": "请只回复两个字：正常"}], timeout=30)
    except Exception as exc:
        return JSONResponse(status_code=200, content={
            "ok": False, "error": str(exc)[:300],
            "latency_ms": int((time.monotonic() - started) * 1000),
        })
    return {"ok": True, "reply": reply[:100], "model": cfg["model"],
            "latency_ms": int((time.monotonic() - started) * 1000)}


@alert_app.get("/api/logs")
def panel_logs(page: int = Query(default=1, ge=1), page_size: int = Query(default=20, ge=1, le=100),
               chat_id: str = Query(default=""), kw: str = Query(default=""),
               x_qs_user_id: str | None = Header(default=None),
               x_qs_user_name: str | None = Header(default=None),
               x_qs_user_role: str | None = Header(default=None)):
    _panel_user(x_qs_user_id, x_qs_user_role, x_qs_user_name)
    where = ["1=1"]
    args: list = []
    chat_id = (chat_id or "").strip()
    kw = (kw or "").strip()
    if chat_id:
        where.append("chat_id = ?")
        args.append(chat_id)
    if kw:
        like = f"%{kw}%"
        where.append("(question LIKE ? OR answer LIKE ? OR user_name LIKE ? OR chat_name LIKE ?)")
        args.extend([like, like, like, like])
    clause = " AND ".join(where)
    con = sqlite3.connect(STATE_DB, timeout=10)
    con.row_factory = sqlite3.Row
    try:
        total = con.execute(f"SELECT COUNT(*) FROM aibot_messages WHERE {clause}", args).fetchone()[0]
        rows = con.execute(
            "SELECT id, chat_id, chat_name, user_open_id, user_name, question, answer, model, ok, error, "
            "prompt_tokens, completion_tokens, latency_ms, created_at FROM aibot_messages "
            f"WHERE {clause} ORDER BY id DESC LIMIT ? OFFSET ?",
            args + [page_size, (page - 1) * page_size],
        ).fetchall()
    finally:
        con.close()
    return {"items": [dict(r) for r in rows], "total": total, "page": page, "page_size": page_size}


@alert_app.get("/api/chats")
def panel_chats(x_qs_user_id: str | None = Header(default=None),
                x_qs_user_name: str | None = Header(default=None),
                x_qs_user_role: str | None = Header(default=None)):
    _panel_user(x_qs_user_id, x_qs_user_role, x_qs_user_name)
    con = sqlite3.connect(STATE_DB, timeout=10)
    con.row_factory = sqlite3.Row
    try:
        rows = con.execute("""
            SELECT chat_id,
                   COALESCE(MAX(NULLIF(NULLIF(chat_name, ''), chat_id)), chat_id) AS chat_name,
                   COUNT(*) AS count, MAX(created_at) AS last_at
            FROM aibot_messages GROUP BY chat_id ORDER BY last_at DESC
        """).fetchall()
    finally:
        con.close()
    return {"items": [dict(r) for r in rows]}


def on_message(data: P2ImMessageReceiveV1) -> None:
    try:
        event = data.event
        msg = event.message
        message_id = msg.message_id
        chat_id = msg.chat_id
        msg_type = msg.message_type
        sender = ""
        try:
            sender = event.sender.sender_id.open_id or ""
        except Exception:
            pass

        from_chat = getattr(msg, "chat_type", "") or ""
        log.info("收到消息 chat_id=%s chat_type=%s msg_type=%s", chat_id, from_chat, msg_type)

        # 只处理指定群（没配就放开）
        if ALLOWED_CHATS and chat_id not in ALLOWED_CHATS:
            return

        # AI 配置每条文本现读一次：面板里改完立即生效
        ai_cfg = get_aibot_config() if msg_type == "text" else None
        # 触发方式为「群内任意消息」且 AI 已启用时，群里不 @ 机器人也会进 AI 对话
        ai_any = bool(ai_cfg and ai_cfg["enabled"] and ai_cfg["trigger_mode"] == "all")

        # 群里必须真的 @ 到机器人才处理文本消息；文件消息（PDF/ZIP）发到群里自动入库，不需要@
        # 例外：纯数字（发第N张）不需要@，因为它是查询后的确认操作
        if from_chat != "p2p" and BOT_OPEN_ID and msg_type == "text" and not ai_any:
            # 先解析文本判断是否查询结果序号（单个数字或逗号/空格分隔的多选）
            try:
                raw_text = json.loads(msg.content or "{}").get("text") or ""
            except Exception:
                raw_text = ""
            is_selection = bool(session_items(chat_id) and parse_invoice_selection(raw_text))
            is_pure_digit = raw_text.strip().isdigit() or is_selection

            if not is_pure_digit:
                mentioned = any(
                    getattr(getattr(m, "id", None), "open_id", "") == BOT_OPEN_ID
                    for m in (msg.mentions or [])
                )
                if not mentioned:
                    # 用户对机器人消息点「回复/引用」时，飞书消息不带 @，但 parent_id 指向机器人消息
                    parent_id = getattr(msg, "parent_id", "") or ""
                    quoted_bot = bool(parent_id and is_bot_message(parent_id, chat_id))
                    if not quoted_bot:
                        return
                    log.info("识别为引用机器人消息，按触发处理 chat_id=%s parent_id=%s", chat_id, parent_id)

        if seen(message_id):
            return

        # 长时间静止后首条消息：强制先做一次网络唤醒预检，避免首次回复因 DNS 未就绪丢失
        now_mono = time.monotonic()
        last_at = _inbound_state["last_at"]
        gap = now_mono - last_at if last_at else 0.0
        _inbound_state["last_at"] = now_mono
        if gap >= WAKE_IDLE_SECONDS:
            log.info("检测到静止 %.0f 秒后首条消息，先确认网络唤醒", gap)
            _net_state["last_ok"] = 0.0

        # 附件 / 文本都丢后台线程处理，避免阻塞长连接收包
        if msg_type == "file":
            content = json.loads(msg.content or "{}")
            submit_task(handle_file, message_id, chat_id, content, sender)
        elif msg_type == "text":
            try:
                text = json.loads(msg.content or "{}").get("text") or ""
            except Exception:
                text = ""
            text_lower = text.lower()

            # 按税号反查订单号：优先于查发票指令，避免被「查…」笼统吞掉
            tax_order = parse_tax_order_query(text)
            # 查发票：支持多种问法，@ 在指令前后均可
            query_keyword = parse_invoice_query(text) if tax_order is None else None
            if tax_order is not None:
                submit_task(handle_query_order_by_tax, chat_id, tax_order)
            elif query_keyword is not None:
                submit_task(handle_query_invoice, chat_id, query_keyword)
            # 序号回复：支持单个数字及逗号/空格分隔多选，仅在 5 分钟内查询结果存在时响应
            elif session_items(chat_id) and parse_invoice_selection(text):
                submit_task(handle_send_invoice, chat_id, text.strip())
            # 资源类提问（配置存图 / 库存预警图 / 零库存清单）：本地语义识别，不依赖 AI 开关；
            # 是否启用、可用群白名单跟随 AI 助手面板里的「米奇妙妙屋资源指令」设置
            elif ((res_intent := detect_resource_intent(text)) is not None
                  and ai_cfg and ai_cfg["resource_enabled"]
                  and _ai_chat_allowed(ai_cfg, chat_id)):
                submit_task(handle_resource_query, chat_id, sender, text, res_intent)
            elif any(w in text_lower for w in HELP_KEYWORDS):
                submit_task(send_text, chat_id, help_text(ai_cfg))
            elif ai_cfg and ai_cfg["enabled"] and _ai_chat_allowed(ai_cfg, chat_id):
                # 其余 @机器人 的普通提问走 DeepSeek，发票/查发票指令优先级更高
                submit_task(handle_ai_chat, chat_id, sender, text)
            else:
                log.info("忽略无关文本（来自 %s）：%s", sender, text[:30])
        else:
            # 图片、表情、贴纸等一律不回应，避免群里刷屏
            log.info("忽略 %s 类型消息（来自 %s）", msg_type, sender)
    except Exception:
        log.exception("事件处理异常")
    return None


def main() -> None:
    global client, BOT_OPEN_ID
    if not APP_ID or not APP_SECRET:
        log.error("缺少 FEISHU_APP_ID / FEISHU_APP_SECRET，请填写 %s", ENV_FILE)
        time.sleep(300)
        return

    init_state()
    client = (
        lark.Client.builder()
        .app_id(APP_ID)
        .app_secret(APP_SECRET)
        .log_level(lark.LogLevel.INFO)
        .build()
    )
    BOT_OPEN_ID = fetch_bot_open_id()
    log.info("机器人 open_id=%s，帮助关键词=%s，限定群=%s", BOT_OPEN_ID or "(未知)",
             HELP_KEYWORDS, sorted(ALLOWED_CHATS) or "(不限)")

    handler = (
        lark.EventDispatcherHandler.builder("", "")
        .register_p2_im_message_receive_v1(on_message)
        .build()
    )

    # 后台线程跑 Uptime Kuma 告警转发 + AI 助手管理面板
    threading.Thread(target=start_alert_server, daemon=True).start()
    log.info("告警转发 / AI 助手面板服务启动在 http://127.0.0.1:%d（告警 /webhook/uptime，面板 /）",
             ALERT_WEBHOOK_PORT)

    # 预热配置名缓存（主站启动晚于机器人时每 30 秒重试，成功后由每次资源查询顺带刷新）
    def _warm_resource_cache() -> None:
        time.sleep(8)
        while True:
            try:
                fetch_sheet_data(timeout=5)
                log.info("已缓存配置表配置名（资源问答：配置存图 / 库存预警 / 零库存清单）")
                return
            except Exception as exc:
                log.info("读取主站配置表失败，30 秒后重试：%s", exc)
                time.sleep(30)

    threading.Thread(target=_warm_resource_cache, daemon=True).start()

    ws = lark.ws.Client(APP_ID, APP_SECRET, log_level=lark.LogLevel.INFO, event_handler=handler)
    log.info("飞书长连接启动，等待群消息…")
    ws.start()


if __name__ == "__main__":
    main()
