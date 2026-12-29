# 米奇妙妙屋（MiaoMiaoWu）

内部使用的配置报价、库存、发票管理与飞书机器人系统源码仓库。

> 本仓库只保存**源码、脚本模板与脱敏配置示例**；业务数据库、客户/发票数据、日志、密钥和运行产物均已排除，请勿提交。

## 目录结构

| 路径 | 内容 |
| --- | --- |
| `Program.cs`、`QuoteSystem.csproj`、`appsettings.json` | .NET 10 主站（配置表 / 自配 / 配件库 / 库存 / 权限 / 操作记录 / 代理内嵌页） |
| `Api/`、`Services/`、`Data/` | 主站接口、业务服务、SQLite 访问层（数据库运行时自动建表） |
| `wwwroot/` | 主站前端静态资源（`app.js`、`styles.css`、`theme-rog.css`、帮助页等） |
| `tools/invoice-system/backend/` | 发票管理 FastAPI 后端（上传、PDF/OCR 识别、分类、红冲处理、导出） |
| `tools/invoice-system/frontend/` | 发票管理 Vue 3 + Element Plus 前端源码与依赖配置 |
| `tools/feishu-invoice-bot/` | 飞书机器人（发票入库/查询、AI 群聊、配置存图、库存预警、管理面板） |
| `tools/*.ps1`、`tools/services/` | 托盘启动器、发布、发票/隧道守护脚本及 Windows 服务配置模板 |
| `sync/` | 聚水潭同步脚本与浏览器扩展源码 |
| 根目录 `.bat` / `.vbs` | 本机启动与发布入口 |

## 快速开始

### 1. 主站（.NET 10）

```powershell
dotnet publish QuoteSystem.csproj -c Release -o publish
# 运行 publish\QuoteSystem.exe 或使用 tools\launcher.ps1
```

默认监听 `http://0.0.0.0:8080`，数据库默认在 `App_Data/quotes.db`（首次启动自动初始化）。

### 2. 发票管理系统

```powershell
# 后端（Python 3.11）
cd tools\invoice-system\backend
pip install -r requirements.txt
uvicorn app.main:app --host 127.0.0.1 --port 3490

# 前端
cd ..\frontend
npm ci
npm run build
```

可选 Redis/Celery 加速队列；未启动 Redis 时后端自动降级为进程内线程。详细说明见 `tools/invoice-system/README.md`。

### 3. 飞书机器人 / AI 助手

```powershell
cd tools\feishu-invoice-bot
pip install -r requirements.txt
copy bot.env.example bot.env
# 按本机环境填写 bot.env：飞书应用凭证、DeepSeek Key、告警群/接收人等
python bot.py
```

必须通过 `bot.env` 在本机填写真实凭证；**不要提交 `bot.env`、`state.db`**。管理面板由机器人服务在 `127.0.0.1:8090` 提供，经主站 `/aibot` 反代访问。

### 4. 环境变量模板

- 根目录 `.env.example`：主站、发票后端与机器人常用变量汇总占位
- `tools/feishu-invoice-bot/bot.env.example`：机器人实际读取的 `bot.env` 模板

## 仓库安全边界

以下内容已在 `.gitignore` 中排除，仍需在提交前确认未误加：

- 业务数据：`quotes.db`、`invoice.db`、发票 PDF、`state.db`、`App_Data/`、`publish/App_Data/`、`*.sqlite3`
- 密钥凭据：`bot.env`、各类 `.env`（`.env.example` 除外）、`sync/extension-key.pem`、`*.pem`、`*.key`
- 运行日志：`logs/`、`publish/logs/`（可能含飞书连接 ticket / access_key）
- 运行产物与缓存：`publish/`、`bin/`、`obj/`、`.venv/`、`node_modules/`、`frontend/dist/`、`*.crx`
- 大体积/本机资源：`hypit/`、`extensions/`、`sync/profile/`、`tools/cloudflared.exe`、`ngrok.zip`、`.models/`、`.screenshots/`

## 说明

- 启动/发布脚本和 `tools/services/*.xml` 内包含本机路径示例（如桌面目录），换机器部署时请按实际路径调整。
- 聚水潭同步扩展签名私钥 `sync/extension-key.pem` 未入库，重新打包 CRX 时需使用原私钥，否则扩展 ID 会变化。
- 首次运行主站可用管理员账号登录后台，再按需创建销售、仓管、游客账号。
