"""请求/响应模型（Pydantic v2）。"""

from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, Field, computed_field

from .services.party import PERSON_TAX_LABEL, is_person


class CurrentUser(BaseModel):
    id: int
    name: str = ""
    role: str = "guest"

    @property
    def is_admin(self) -> bool:
        return self.role == "admin"


class UploadResultItem(BaseModel):
    ok: bool
    original_name: str
    invoice_id: int | None = None
    status: str = ""
    message: str = ""
    # 压缩包内文件的字节数（前端展开子行时展示）
    size: int | None = None


class UploadResponse(BaseModel):
    items: list[UploadResultItem]
    accepted: int
    duplicated: int
    failed: int


class PageText(BaseModel):
    page_no: int
    source: str
    confidence: float | None = None
    text: str


class InvoiceOut(BaseModel):
    id: int
    uid: str
    original_name: str
    rel_path: str
    size: int
    sha256: str
    invoice_type: str
    invoice_code: str
    invoice_no: str
    order_no: str
    issue_date: date | None
    check_code: str
    buyer_name: str
    buyer_tax_id: str
    seller_name: str
    seller_tax_id: str
    goods: str
    amount: float | None
    tax_amount: float | None
    total_amount: float | None
    tax_rate: str
    remark: str
    category: str
    category_manual: bool
    status: str
    status_label: str
    error: str
    text_source: str
    ocr_confidence: float | None
    page_count: int
    pending_fields: str
    reviewed: bool
    owner_id: int
    owner_name: str
    uploaded_at: datetime
    processed_at: datetime | None

    model_config = {"from_attributes": True}

    # 个人抬头发票没有税号（派生字段，不入库）
    @computed_field
    @property
    def buyer_is_person(self) -> bool:
        return is_person(self.buyer_name, self.buyer_tax_id)

    @computed_field
    @property
    def buyer_tax_display(self) -> str:
        return PERSON_TAX_LABEL if self.buyer_is_person else self.buyer_tax_id


class InvoiceDetail(InvoiceOut):
    pages: list[PageText] = Field(default_factory=list)
    full_text: str = ""
    # 详情页高亮的命中片段（全文搜索时用）
    matches: list[dict[str, Any]] = Field(default_factory=list)


# 游客是外部只读账号：这些字段在接口层直接置为掩码，前端显示的 **** 只是同一份数据的展示，
# 避免抓包/直接调接口读到真实客户、金额、税号与识别全文。
MASK_TEXT = "****"


def mask_invoice(inv: InvoiceOut, user: CurrentUser) -> InvoiceOut:
    """按账号角色裁剪发票敏感字段；非游客原样返回。"""
    if user.role != "guest":
        return inv
    return inv.model_copy(
        update={
            "original_name": MASK_TEXT,
            "rel_path": MASK_TEXT,
            "invoice_code": MASK_TEXT,
            "invoice_no": MASK_TEXT,
            "order_no": MASK_TEXT if inv.order_no else "",
            "check_code": MASK_TEXT,
            "buyer_name": MASK_TEXT,
            "buyer_tax_id": MASK_TEXT,
            "seller_name": MASK_TEXT,
            "seller_tax_id": MASK_TEXT,
            "goods": MASK_TEXT,
            "amount": None,
            "tax_amount": None,
            "total_amount": None,
            "tax_rate": MASK_TEXT,
            "remark": MASK_TEXT if inv.remark else "",
            "pending_fields": MASK_TEXT if inv.pending_fields else "",
            # 提示里会带原文件名/发票号码，游客同样打码
            "error": MASK_TEXT if inv.error else "",
        }
    )


def mask_detail(detail: InvoiceDetail, user: CurrentUser) -> InvoiceDetail:
    """详情额外包含识别全文与分页文本，游客不返回。"""
    if user.role != "guest":
        return detail
    masked = mask_invoice(detail, user)
    return masked.model_copy(update={"pages": [], "full_text": "", "matches": []})


class InvoiceUpdate(BaseModel):
    """人工修订：只允许改这些字段。"""

    invoice_type: str | None = None
    invoice_code: str | None = None
    invoice_no: str | None = None
    order_no: str | None = None
    issue_date: date | None = None
    check_code: str | None = None
    buyer_name: str | None = None
    buyer_tax_id: str | None = None
    seller_name: str | None = None
    seller_tax_id: str | None = None
    goods: str | None = None
    amount: float | None = None
    tax_amount: float | None = None
    total_amount: float | None = None
    tax_rate: str | None = None
    remark: str | None = None
    category: str | None = None
    reviewed: bool | None = None
    # 手动改状态（后端在 PATCH 里做白名单校验，这里只是字段入口）
    status: str | None = None


class PageMeta(BaseModel):
    page: int = 1
    page_size: int = 20
    total: int
    items: list[InvoiceOut]


class CategoryStat(BaseModel):
    category: str
    count: int
    total_amount: float


class CustomerStat(BaseModel):
    """客户（销项发票的购买方）汇总。"""

    name: str
    tax_id: str = ""
    count: int
    total_amount: float
    last_issue_date: date | None = None

    @computed_field
    @property
    def tax_display(self) -> str:
        return PERSON_TAX_LABEL if is_person(self.name, self.tax_id) else self.tax_id


class BatchMoveReq(BaseModel):
    ids: list[int]
    category: str


class BatchIdsReq(BaseModel):
    ids: list[int]


class HealthOut(BaseModel):
    status: Literal["ok"] = "ok"
    db: bool
    redis: bool
    ocr: bool
    celery_eager: bool
    # worker 心跳：True=队列有人消费；False=worker 挂了（任务会堆积）；
    # None=Redis 不可用，此时不需要 worker
    worker: bool | None = None
