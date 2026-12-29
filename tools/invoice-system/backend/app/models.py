"""数据模型。

三张表：
- invoices      发票主表（原始文件信息 + 结构化字段 + 状态）
- invoice_pages 逐页文本（保留页码，供全文搜索与详情页展示）
- audit_logs    操作日志（上传/查看/下载/修改/删除，敏感内容不落库）
"""

from datetime import date, datetime

from sqlalchemy import Boolean, Date, DateTime, Float, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base

# 处理状态：排队中 / 处理中 / 待核对 / 已完成 / 重复 / 失败 / 已冲红 / 红字冲销
STATUS_QUEUED = "queued"
STATUS_PROCESSING = "processing"
STATUS_NEEDS_REVIEW = "needs_review"
STATUS_DONE = "done"
# 原样比对确认与已入库的票完全一致（仅文件字节不同），不需要人工核对，保留记录供删除
STATUS_DUPLICATE = "duplicated"
STATUS_FAILED = "failed"
# 税务系统里已开对应红字发票，原票不再有效；终态，OCR/重复识别不会自动覆盖
STATUS_RED_FLUSH = "red_flush"
# 红字发票已与原「已完成」蓝票完全匹配并自动把原票改为已冲红：
# 红字发票本身作为凭据留档，但不在列表/统计/导出中单独显示
STATUS_RED_OFFSET = "red_offset"

STATUS_LABELS = {
    STATUS_QUEUED: "排队中",
    STATUS_PROCESSING: "处理中",
    STATUS_NEEDS_REVIEW: "待核对",
    STATUS_DONE: "已完成",
    STATUS_DUPLICATE: "重复",
    STATUS_FAILED: "失败",
    STATUS_RED_FLUSH: "已冲红",
    STATUS_RED_OFFSET: "红字冲销",
}

# 不在列表中单独展示的内部状态（保留记录与原件，便于追溯）
HIDDEN_STATUSES = {STATUS_RED_OFFSET}

# 允许 PATCH /invoices/:id 修改的 status 白名单（防止前端误传 queued 等内部态）
MANUAL_STATUSES = {
    STATUS_DONE, STATUS_NEEDS_REVIEW, STATUS_DUPLICATE, STATUS_FAILED, STATUS_RED_FLUSH,
}

# 终态：后续 OCR/重复识别不会再自动覆盖其 status，只有人工能改
TERMINAL_STATUSES = {STATUS_DONE, STATUS_DUPLICATE, STATUS_FAILED, STATUS_RED_FLUSH, STATUS_RED_OFFSET}

# 业务类型（销项发票：我们开给客户的票，按开票项目粗分，自动初判 + 人工可改）
# 注意：这不是费用（报销）科目，销项没有差旅/餐饮这类维度。
BIZ_SERVICE = "服务费"
BIZ_GOODS = "货物销售"
BIZ_FREIGHT = "运费"
BIZ_OTHER = "其他"
BIZ_NONE = "未分类"

BIZ_ALL = [
    BIZ_SERVICE,
    BIZ_GOODS,
    BIZ_FREIGHT,
    BIZ_OTHER,
    BIZ_NONE,
]



class Invoice(Base):
    __tablename__ = "invoices"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    # 内部文件名（UUID），原始文件名单独保存，避免路径穿越与重名覆盖
    uid: Mapped[str] = mapped_column(String(36), unique=True, index=True)
    original_name: Mapped[str] = mapped_column(String(255))
    # 上传时文件夹内的相对路径，用于辅助分类
    rel_path: Mapped[str] = mapped_column(String(512), default="")
    storage_path: Mapped[str] = mapped_column(String(512), default="")
    size: Mapped[int] = mapped_column(Integer, default=0)
    sha256: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    mime: Mapped[str] = mapped_column(String(64), default="application/pdf")

    # ── 结构化字段（识别不到就留空）──
    invoice_type: Mapped[str] = mapped_column(String(64), default="")
    invoice_code: Mapped[str] = mapped_column(String(64), default="")
    invoice_no: Mapped[str] = mapped_column(String(64), default="", index=True)
    # 天猫订单号：从文件名前缀解析（订单号_dzfp_发票号码_公司_时间戳.pdf），
    # 不是发票内容里的字段，所以不走 OCR，上传时直接写入，人工可改
    order_no: Mapped[str] = mapped_column(String(64), default="", index=True)
    issue_date: Mapped[date | None] = mapped_column(Date, nullable=True, index=True)
    check_code: Mapped[str] = mapped_column(String(64), default="")
    buyer_name: Mapped[str] = mapped_column(String(255), default="", index=True)
    buyer_tax_id: Mapped[str] = mapped_column(String(64), default="")
    seller_name: Mapped[str] = mapped_column(String(255), default="", index=True)
    seller_tax_id: Mapped[str] = mapped_column(String(64), default="")
    goods: Mapped[str] = mapped_column(String(512), default="")
    amount: Mapped[float | None] = mapped_column(Float, nullable=True)
    tax_amount: Mapped[float | None] = mapped_column(Float, nullable=True)
    total_amount: Mapped[float | None] = mapped_column(Float, nullable=True, index=True)
    tax_rate: Mapped[str] = mapped_column(String(64), default="")
    remark: Mapped[str] = mapped_column(String(512), default="")

    # 业务类型（DB 列名沿用 category，避免不必要的数据迁移）
    category: Mapped[str] = mapped_column(String(32), default=BIZ_NONE, index=True)
    # 人工改过业务类型后，重新识别不再覆盖
    category_manual: Mapped[bool] = mapped_column(Boolean, default=False)

    # ── 处理状态 ──
    status: Mapped[str] = mapped_column(String(24), default=STATUS_QUEUED, index=True)
    error: Mapped[str] = mapped_column(String(512), default="")
    # text=文本层 ocr=OCR mix=混合 none=无文本
    text_source: Mapped[str] = mapped_column(String(16), default="")
    ocr_confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    page_count: Mapped[int] = mapped_column(Integer, default=0)
    # 需要人工确认的字段名（逗号分隔）
    pending_fields: Mapped[str] = mapped_column(String(255), default="")
    reviewed: Mapped[bool] = mapped_column(Boolean, default=False)

    # ── 归属 ──
    owner_id: Mapped[int] = mapped_column(Integer, index=True, default=0)
    owner_name: Mapped[str] = mapped_column(String(64), default="")

    uploaded_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.now, index=True)
    processed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    pages: Mapped[list["InvoicePage"]] = relationship(
        back_populates="invoice", cascade="all, delete-orphan", order_by="InvoicePage.page_no"
    )

    @property
    def status_label(self) -> str:
        return STATUS_LABELS.get(self.status, self.status)


class InvoicePage(Base):
    __tablename__ = "invoice_pages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    invoice_id: Mapped[int] = mapped_column(ForeignKey("invoices.id", ondelete="CASCADE"), index=True)
    page_no: Mapped[int] = mapped_column(Integer, default=1)
    text: Mapped[str] = mapped_column(Text, default="")
    # text / ocr
    source: Mapped[str] = mapped_column(String(16), default="text")
    confidence: Mapped[float | None] = mapped_column(Float, nullable=True)

    invoice: Mapped[Invoice] = relationship(back_populates="pages")


Index("ix_invoice_pages_invoice_page", InvoicePage.invoice_id, InvoicePage.page_no)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    invoice_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    action: Mapped[str] = mapped_column(String(32), index=True)
    user_id: Mapped[int] = mapped_column(Integer, default=0, index=True)
    user_name: Mapped[str] = mapped_column(String(64), default="")
    # 只记录「做了什么」，不落发票正文
    detail: Mapped[str] = mapped_column(String(512), default="")
    ip: Mapped[str] = mapped_column(String(64), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.now, index=True)
