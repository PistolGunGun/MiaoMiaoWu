"""运行配置。

所有可变项都从环境变量读取，代码里不写死数据库密码、API 密钥等敏感信息；
默认值只面向本机单实例开发/内网部署场景。
"""

import os
from pathlib import Path

# backend/ 目录
BASE_DIR = Path(__file__).resolve().parent.parent
# tools/invoice-system/ 目录
PROJECT_DIR = BASE_DIR.parent


def _env_path(name: str, default: Path) -> Path:
    return Path(os.environ.get(name, str(default))).expanduser().resolve()


DATA_DIR = _env_path("INVOICE_DATA_DIR", PROJECT_DIR / "data")
UPLOAD_DIR = DATA_DIR / "uploads"
EXPORT_DIR = DATA_DIR / "exports"
TMP_DIR = DATA_DIR / "tmp"
LOG_DIR = DATA_DIR / "logs"
FRONTEND_DIST = _env_path("INVOICE_FRONTEND_DIST", PROJECT_DIR / "frontend" / "dist")

for _d in (UPLOAD_DIR, EXPORT_DIR, TMP_DIR, LOG_DIR):
    _d.mkdir(parents=True, exist_ok=True)

# 默认 SQLite（WAL）。换成 PostgreSQL 时设置 INVOICE_DATABASE_URL 即可，
# 例如 postgresql+psycopg://invoice:******@127.0.0.1:5432/invoice
DATABASE_URL = os.environ.get(
    "INVOICE_DATABASE_URL", f"sqlite:///{(DATA_DIR / 'invoice.db').as_posix()}"
)

# 上传限制
MAX_UPLOAD_MB = int(os.environ.get("INVOICE_MAX_UPLOAD_MB", "50"))
MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024
# 单批最多文件数，避免一次拖入上万文件把队列打满
MAX_BATCH_FILES = int(os.environ.get("INVOICE_MAX_BATCH_FILES", "500"))
# ZIP 压缩包解包限制：包内 PDF 数量、解压后总大小（防 zip 炸弹）
MAX_ARCHIVE_FILES = int(os.environ.get("INVOICE_MAX_ARCHIVE_FILES", "200"))
MAX_ARCHIVE_MB = int(os.environ.get("INVOICE_MAX_ARCHIVE_MB", "300"))
MAX_ARCHIVE_BYTES = MAX_ARCHIVE_MB * 1024 * 1024

# 任务队列
REDIS_URL = os.environ.get("INVOICE_REDIS_URL", "redis://127.0.0.1:6390/0")
CELERY_TASK_ALWAYS_EAGER = os.environ.get("INVOICE_CELERY_EAGER", "0") == "1"

# 文本提取 / OCR
OCR_ENABLED = os.environ.get("INVOICE_OCR_ENABLED", "1") == "1"
# PDF 自带文本层少于该字数时，判定为扫描件并转 OCR
OCR_MIN_TEXT_CHARS = int(os.environ.get("INVOICE_OCR_MIN_TEXT_CHARS", "80"))
OCR_DPI = int(os.environ.get("INVOICE_OCR_DPI", "200"))
# OCR 结果平均置信度低于该值标记为低置信度（待核对）
OCR_LOW_CONFIDENCE = float(os.environ.get("INVOICE_OCR_LOW_CONFIDENCE", "0.75"))

# 服务监听（只监听回环，外部统一经主站 /invoice 反代进来）
HOST = os.environ.get("INVOICE_HOST", "127.0.0.1")
PORT = int(os.environ.get("INVOICE_PORT", "3490"))
# 只信任来自本机反代注入的身份头，防止外部直接伪造
TRUST_PROXY_HEADERS = os.environ.get("INVOICE_TRUST_PROXY", "1") == "1"

# 允许的 PDF 特征头（真实文件格式校验）
PDF_MAGIC = b"%PDF-"

# 我方开票主体名称（逗号分隔，可留空）。
# 主体可能不止一家，所以只作为「防错校验」用：如果识别结果里购买方命中了主体名单、
# 销售方却没有，说明买卖方抽反了，pipeline 会自动交换并标记待人工确认。
SELF_SUBJECTS = [s.strip() for s in os.environ.get("INVOICE_SELF_SUBJECTS", "").split(",") if s.strip()]

