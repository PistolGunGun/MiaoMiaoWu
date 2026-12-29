# 发票管理系统（米奇妙妙屋子分区）

**销项发票**存档 / 识别 / 检索系统：把我方开给客户的发票批量归档，按客户、开票年月、金额快速查出来，作为米奇妙妙屋的独立分区运行。

- 主分类维度是**客户（购买方）**，另有业务类型（服务费 / 货物销售 / 运费 / 其他）供粗分与人工修正
- 不是报销系统：没有「差旅/餐饮/办公」这类费用科目，也不跟踪开票后的交付/收款状态

- 前端：Vue 3 + Element Plus + Vite（构建产物由后端静态托管）
- 后端：Python 3.11 + FastAPI + SQLAlchemy 2
- 数据库：默认 SQLite（WAL），可一行环境变量切 PostgreSQL
- 文件存储：服务器本地存储，按「年份/月份/发票类型」分目录，UUID 作为内部文件名
- 文本提取：PyMuPDF（优先文本层）→ pdfplumber 回退 → PaddleOCR（扫描件）
- 任务队列：Celery + Redis；Redis 不可用时自动降级为进程内线程（不会卡上传）
- 部署形态：监听 127.0.0.1:3490，经主站 `EmbedProxy` 的 `/invoice` 同源反代访问，身份由主站注入请求头

## 一、目录结构

```text
tools/invoice-system/
├─ backend/                     # 后端（FastAPI）
│  ├─ requirements.txt          # 依赖清单（已锁 paddle/protobuf/numpy/opencv 兼容组合）
│  └─ app/
│     ├─ main.py                # 应用入口：路由注册 + 前端静态托管
│     ├─ config.py              # 全部配置项（环境变量，不写死密钥）
│     ├─ db.py                  # 引擎/会话，SQLite 开 WAL + busy_timeout
│     ├─ models.py              # invoices / invoice_pages / audit_logs
│     ├─ schemas.py             # Pydantic v2 请求响应模型
│     ├─ security.py            # 身份头解析 + 本人/管理员权限判定
│     ├─ tasks.py               # Celery 应用、broker 探活、线程降级
│     ├─ routers/
│     │  ├─ health.py           # /healthz、/api/me、/api/audit
│     │  ├─ uploads.py          # 上传校验、哈希去重、投递识别、失败重试
│     │  ├─ invoices.py         # 列表筛选/详情/人工修订/删除/操作记录
│     │  ├─ files.py            # PDF 预览、单张下载、ZIP、Excel 导出
│     │  └─ categories.py       # 客户统计、业务类型统计与批量改类型
│     └─ services/
│        ├─ storage.py          # 存储抽象（本地实现 + 对象存储占位）
│        ├─ extract.py          # PyMuPDF 文本层/pdfplumber 回退/页面渲染
│        ├─ ocr.py              # PaddleOCR 懒加载封装
│        ├─ parse.py            # 字段抽取 + 规则分类
│        ├─ pipeline.py         # 上传→文本/OCR→字段→分类→归档 全流程
│        └─ audit.py            # 操作日志（不落发票正文）
├─ frontend/                    # 前端（Vue 3 + Element Plus）
│  ├─ vite.config.js            # base: './'，dev 代理到 3490
│  ├─ index.html                # 首帧前同步主题，避免闪白
│  └─ src/
│     ├─ main.js / App.vue / router.js
│     ├─ api.js                 # axios 实例 + 下载/导出封装
│     ├─ theme.js               # 与主站同步 classic / rog 风格
│     ├─ store.js               # 登录态、状态字典、格式化
│     ├─ styles.css             # 两套风格的变量与 Element Plus 变量覆盖
│     └─ views/{List,Upload,Detail,Customers}.vue
├─ data/                        # 运行时数据（不入库）
│  ├─ invoice.db                # SQLite 主库
│  ├─ uploads/YYYY/MM/类型/      # 原始 PDF 归档
│  ├─ exports/ tmp/ logs/ backups/
│  └─ tmp/sample_invoice_*.pdf  # 测试样例（文本层 / 扫描件 / 办公用品）
├─ docs/                        # 交付文档（见下）
└─ tools/redis/                 # 随包的 Windows 版 Redis（可选）
```

主站相关改动：

```text
Api/EmbedProxy.cs      /invoice → 127.0.0.1:3490，注入 X-QS-User-* 身份头
wwwroot/app.js         发票管理内嵌页地址、标题副标题、内嵌样式（不再注入皮肤）
tools/start-invoice.ps1 启动 Redis + FastAPI + Celery worker + SQLite 每日备份
tools/launcher.ps1     探活改为 3490/healthz，看门狗统一守护
```

## 二、环境配置

全部配置走环境变量，**代码里不含任何密码或密钥**：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `INVOICE_HOST` / `INVOICE_PORT` | `127.0.0.1` / `3490` | 服务监听（只监听回环，对外走主站反代） |
| `INVOICE_DATABASE_URL` | `sqlite:///data/invoice.db` | 切 PG 示例见下 |
| `INVOICE_DATA_DIR` | `tools/invoice-system/data` | 数据根目录 |
| `INVOICE_FRONTEND_DIST` | `tools/invoice-system/frontend/dist` | 前端构建产物目录 |
| `INVOICE_MAX_UPLOAD_MB` | `50` | 单文件上限（MB） |
| `INVOICE_MAX_BATCH_FILES` | `500` | 单批文件数上限 |
| `INVOICE_REDIS_URL` | `redis://127.0.0.1:6390/0` | Celery broker / result backend |
| `INVOICE_CELERY_EAGER` | `0` | `1` 时任务同步执行（仅调试） |
| `INVOICE_OCR_ENABLED` | `1` | 关掉则只跑文本层 |
| `INVOICE_OCR_MIN_TEXT_CHARS` | `80` | 文本层少于该字数判定为扫描件 |
| `INVOICE_OCR_DPI` | `200` | 渲染 PDF 页给 OCR 的分辨率 |
| `INVOICE_OCR_LOW_CONFIDENCE` | `0.75` | 低于该平均置信度标记「待核对」 |
| `INVOICE_TRUST_PROXY` | `1` | `1` 只信任回环来源；独立部署走网关时设 `0` |
| `INVOICE_SELF_SUBJECTS` | 空 | 我方开票主体名称（逗号分隔，可多家）。填了以后若识别结果把买卖方搞反（购买方命中主体名单），会自动交换并标记待确认 |

切换 PostgreSQL：

```bash
pip install "psycopg[binary]"
set INVOICE_DATABASE_URL=postgresql+psycopg://invoice:你的密码@127.0.0.1:5432/invoice
```

建表 DDL 见 [docs/SCHEMA.sql](docs/SCHEMA.sql)。

## 三、本地运行

```powershell
# 1) 后端依赖（首次）
cd tools\invoice-system
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt

# 2) 启动后端（开发时带 --reload）
cd backend
..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 3490 --reload

# 3) 前端（改了前端才需要）
cd ..\frontend
npm install --registry=https://registry.npmmirror.com
npm run dev      # http://127.0.0.1:5490（已代理 /api 到 3490，自带管理员身份头）
npm run build    # 产出 dist，后端会自动托管

# 4) 一键起全部（Redis + 后端 + Celery worker，与托盘一致）
powershell -NoProfile -ExecutionPolicy Bypass -File tools\start-invoice.ps1
```

访问方式：

- 主站内：登录米奇妙妙屋 → 顶部导航「发票管理」→ `/invoice/`
- 本机直连：`http://127.0.0.1:3490/`，直连时**必须**带身份头，例如
  `curl -H "X-QS-User-Id: 1" -H "X-QS-User-Role: admin" http://127.0.0.1:3490/api/me`

## 四、页面

| 页面 | 路由 | 内容 |
| --- | --- | --- |
| 发票列表 | `#/list` | 客户/关键词搜索、发票类型 + 业务类型 + 状态 + 日期 + 金额筛选、表格（客户 / 我方主体 / 价税合计 / 业务类型）、批量下载、导出、批量改类型、排序分页 |
| 上传发票 | `#/upload` | 选择文件夹 / 多选 PDF / 拖拽目录，相对路径保留，逐文件进度与失败原因、重试 |
| 发票详情 | `#/detail/:id` | 左 PDF 预览，右结构化字段（可编辑并保存）、逐页识别文字与关键词高亮跳页、文件信息与操作记录 |
| 客户统计 | `#/customers` | 按客户汇总张数与累计金额、最近开票日期，点进去看该客户全部发票；顶部是业务类型分布 |

## 五、权限模型

- 服务不实现登录。主站在反代 `/invoice` 前已校验 `qs_token`，并把 `X-QS-User-Id / X-QS-User-Name / X-QS-User-Role` 注入上游请求。
- 后端只接受回环来源的请求（`INVOICE_TRUST_PROXY=1`），并丢弃客户端自带的同名身份头，防止伪造。
- **销项发票是公司内部共享档案**：除游客（`guest`）外，所有账号都能查看全部发票并上传、下载、导出、改字段、改业务类型，不再按上传人隔离。
- **删除（单张与批量）只允许管理员**——删除会连带删掉原始 PDF，误删无法恢复。
- 全站操作日志 `/api/audit` 仅管理员可查；所有上传/查看/下载/修改/删除都写 `audit_logs`，`detail` 只记录动作，不落发票正文。


## 六、数据与备份

- 原始 PDF 只写一次，永不修改：先落 `uploads/_incoming/<uuid>.pdf`，识别完成后移动到 `uploads/YYYY/MM/<发票类型>/<uuid>.pdf`。
- 下载接口直接回原始文件，因此「下载内容 == 上传内容」。
- `tools/start-invoice.ps1` 每次启动检查 `data/backups/`，超过 24 小时就复制一份 `invoice-YYYYMMDD-HHmm.db`，只保留最近 30 份。
- 异地备份：把 `data/backups` 与 `data/uploads` 一起同步即可；两者配合才能完整恢复。

## 七、交付文档

| 文档 | 内容 |
| --- | --- |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | 处理流程、状态机、目录/表设计取舍 |
| [docs/SCHEMA.sql](docs/SCHEMA.sql) | SQLite 与 PostgreSQL 建表语句 |
| [docs/API.md](docs/API.md) | 全部接口、参数、返回示例 |
| [docs/docker-compose.yml](docs/docker-compose.yml) | PG + Redis + API + Worker + Nginx |
| [docs/nginx.conf](docs/nginx.conf) | 独立部署的反代示例 |
| [docs/test-plan.md](docs/test-plan.md) | 上传/OCR/分类/搜索/下载/导出测试步骤 |
| [docs/troubleshooting.md](docs/troubleshooting.md) | 常见报错与排查 |
