"""数据库连接与会话。

默认 SQLite 并开启 WAL：单进程写入 + 多读取的并发表现足够支撑
「子机/公网多端同时查询、单端上传」的使用方式；
需要 PostgreSQL 时只改 INVOICE_DATABASE_URL，模型层不用动。
"""

from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import DATABASE_URL

IS_SQLITE = DATABASE_URL.startswith("sqlite")


class Base(DeclarativeBase):
    pass


engine = create_engine(
    DATABASE_URL,
    connect_args={"check_same_thread": False, "timeout": 30} if IS_SQLITE else {},
    pool_pre_ping=True,
    future=True,
)

if IS_SQLITE:

    @event.listens_for(engine, "connect")
    def _sqlite_pragma(dbapi_conn, _record):  # noqa: ANN001
        """WAL + 忙等待 + 外键约束，减少多端并发读写的锁冲突。"""
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA journal_mode=WAL")
        cur.execute("PRAGMA synchronous=NORMAL")
        cur.execute("PRAGMA busy_timeout=10000")
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()


SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_db():
    """FastAPI 依赖：请求级会话。"""
    db: Session = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db() -> None:
    from . import models  # noqa: F401  确保模型已注册

    Base.metadata.create_all(engine)

    # 历史数据迁移：旧版 category 存的是「费用分类」（差旅/餐饮/办公…），
    # 销项场景改成「业务类型」后这些值不再属于枚举，统一归入「未分类」，
    # 由人工在列表/详情里重新标注，避免前端下拉里出现不存在的选项。
    with engine.begin() as conn:
        # 新增列补列：create_all 只建新表，不会给已经存在的老表加字段
        if IS_SQLITE:
            columns = {row[1] for row in conn.execute(text("PRAGMA table_info(invoices)"))}
            if "order_no" not in columns:
                conn.execute(text("ALTER TABLE invoices ADD COLUMN order_no VARCHAR(64) DEFAULT ''"))
            conn.execute(text("CREATE INDEX IF NOT EXISTS ix_invoices_order_no ON invoices(order_no)"))
        else:  # PostgreSQL / 其他：ADD COLUMN IF NOT EXISTS 是标准写法
            conn.execute(text("ALTER TABLE invoices ADD COLUMN IF NOT EXISTS order_no VARCHAR(64) DEFAULT ''"))
            conn.execute(text("CREATE INDEX IF NOT EXISTS ix_invoices_order_no ON invoices(order_no)"))

        conn.execute(
            text(
                "UPDATE invoices SET category = '未分类' "
                "WHERE category IN ('差旅','餐饮','办公','采购','运输','服务')"
            )
        )

        # 发票类型简写：电子专票/普票 → 增值税专票/普票
        conn.execute(text(
            "UPDATE invoices SET invoice_type = '增值税专票' "
            "WHERE invoice_type IN ('电子发票(增值税专用发票)', '电子发票（增值税专用发票）', '专票')"
        ))
        conn.execute(text(
            "UPDATE invoices SET invoice_type = '普票' "
            "WHERE invoice_type IN ('电子发票(普通发票)', '电子发票（普通发票）', '增值税电子普通发票')"
        ))

