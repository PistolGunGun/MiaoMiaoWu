"""发票管理系统后端入口（FastAPI）。

只监听 127.0.0.1:3490，外部通过米奇妙妙屋主站的 /invoice 同源反代访问；
身份由主站注入的 X-QS-User-* 头提供，服务本身不做登录。
"""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from logging.handlers import RotatingFileHandler

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .config import FRONTEND_DIST, LOG_DIR
from .db import SessionLocal, init_db
from .routers import categories, files, health, invoices, uploads
from .services.pipeline import reconcile_red_invoices

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s - %(message)s",
    handlers=[
        # 单文件上限 5MB、保留 3 份：长期运行不会把磁盘写满，出问题也能翻到最近几天
        RotatingFileHandler(
            LOG_DIR / "app.log", maxBytes=5 * 1024 * 1024, backupCount=3, encoding="utf-8"
        ),
        logging.StreamHandler(),
    ],
)
log = logging.getLogger("invoice.main")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    db = SessionLocal()
    try:
        fixed = reconcile_red_invoices(db)
        if fixed:
            log.info("已自动整理历史红字发票 %s 张（红字票ID, 原票ID）：%s", len(fixed), fixed)
    finally:
        db.close()
    log.info("发票管理系统已启动，前端目录：%s", FRONTEND_DIST)
    yield


app = FastAPI(
    title="发票管理系统 API",
    version="1.0.0",
    description="米奇妙妙屋子分区：上传/识别/分类/检索/下载发票。所有接口需经主站反代并携带身份头。",
    lifespan=lifespan,
)

app.include_router(health.router)
app.include_router(uploads.router)
app.include_router(invoices.router)
app.include_router(categories.router)
app.include_router(files.router)


# ── 前端静态资源（Vite 构建产物）──
class ImmutableStatic(StaticFiles):
    """文件名带内容 hash 的构建产物可以永久缓存：第二次打开直接命中本地缓存。"""

    async def get_response(self, path, scope):
        response = await super().get_response(path, scope)
        if response.status_code == 200:
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        return response


if (FRONTEND_DIST / "index.html").exists():
    assets = FRONTEND_DIST / "assets"
    if assets.exists():
        app.mount("/assets", ImmutableStatic(directory=assets), name="assets")

    @app.get("/", include_in_schema=False)
    def index() -> FileResponse:
        # index.html 不能长缓存，否则发版后仍引用旧 hash 资源
        return FileResponse(FRONTEND_DIST / "index.html", headers={"Cache-Control": "no-cache"})

    @app.get("/favicon.ico", include_in_schema=False)
    def favicon() -> FileResponse:
        # 构建产物里可能没有 favicon，缺文件时返回 204 而不是 500
        icon = FRONTEND_DIST / "favicon.ico"
        if not icon.exists():
            from fastapi import Response

            return Response(status_code=204)
        return FileResponse(icon)

