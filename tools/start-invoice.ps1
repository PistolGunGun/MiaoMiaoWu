# 启动「发票管理」自研服务：FastAPI 后端（3490）+ 任务队列（Redis 6390 / Celery，可选）。
# 由托盘启动器与看门狗调用；重复调用会跳过已在运行的实例。
# 说明：Redis 与 Celery 是可选加速件——没有 Redis 时后端会把识别任务降级到进程内线程，
#       上传→识别→入库照常可用，只是并发度低一些。
$ErrorActionPreference = 'SilentlyContinue'
$ScriptDir = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
$Root = Split-Path -Parent $ScriptDir

$App     = Join-Path $Root 'tools\invoice-system'
$Backend = Join-Path $App 'backend'
$Py      = Join-Path $App '.venv\Scripts\python.exe'
$Logs    = Join-Path $App 'data\logs'
$DataDir = Join-Path $App 'data'
# Redis 可执行文件按目录搜索：官方 Windows 包解压后可能多一层版本目录
$RedisExe = Get-ChildItem (Join-Path $App 'tools\redis') -Filter 'redis-server.exe' -Recurse -ErrorAction SilentlyContinue |
  Select-Object -First 1 -ExpandProperty FullName
$HealthUrl = 'http://127.0.0.1:3490/healthz'
New-Item -ItemType Directory -Force -Path $Logs | Out-Null

if (-not (Test-Path $Py)) { exit 1 }

function Test-Port([int]$Port) {
  $client = New-Object Net.Sockets.TcpClient
  try { $client.Connect('127.0.0.1', $Port); return $true } catch { return $false } finally { $client.Dispose() }
}

function Test-Api {
  try { return (Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 $HealthUrl).StatusCode -eq 200 }
  catch { return $false }
}

# ── SQLite 每日备份（保留最近 30 份）──────────────────────
# 只拷主库文件：WAL 模式下未落盘的事务在 -wal 里，冷启动前拷贝足够用于灾难恢复；
# 需要严格一致性的场景请改用在线备份 API 或切 PostgreSQL。
$DbFile = Join-Path $DataDir 'invoice.db'
$BakDir = Join-Path $DataDir 'backups'
New-Item -ItemType Directory -Force -Path $BakDir | Out-Null
if (Test-Path $DbFile) {
  $last = Get-ChildItem $BakDir -Filter 'invoice-*.db' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if (-not $last -or $last.LastWriteTime -lt (Get-Date).AddHours(-24)) {
    # WAL 模式下最近的事务可能还在 -wal 文件里，直接拷 .db 会丢数据；
    # 先用 SQLite 自己做一次 checkpoint，把 WAL 合并回主库再拷贝。
    & $Py -c "import sqlite3,sys; c=sqlite3.connect(sys.argv[1], timeout=10); c.execute('PRAGMA wal_checkpoint(TRUNCATE)'); c.close()" $DbFile 2>$null
    Copy-Item $DbFile (Join-Path $BakDir ('invoice-{0:yyyyMMdd-HHmm}.db' -f (Get-Date))) -Force
    Get-ChildItem $BakDir -Filter 'invoice-*.db' |
      Sort-Object LastWriteTime -Descending | Select-Object -Skip 30 | Remove-Item -Force
  }
}

$env:PYTHONPATH = $Backend
$env:PYTHONIOENCODING = 'utf-8'

# Start-Process 的重定向不支持轮转，长期运行会把日志堆到很大；启动前清掉过大的文件
foreach ($f in 'api.log', 'api.err.log', 'celery.log', 'celery.err.log', 'redis.log', 'redis.err.log') {
  $p = Join-Path $Logs $f
  if ((Test-Path $p) -and ((Get-Item $p).Length -gt 5MB)) {
    Move-Item $p ($p + '.1') -Force
  }
}

# ── Redis（随包放在 tools\invoice-system\tools\redis，仅监听回环）──
if ((Test-Path $RedisExe) -and -not (Test-Port 6390)) {
  $RedisDir = Split-Path -Parent $RedisExe
  # Start-Process 的 -ArgumentList 不接受数组里的空字符串（--save '' 会让整条命令校验失败、Redis 起不来），
  # 这里改用单字符串传参，让 --save "" 原样交给 Redis 关闭 RDB 持久化。
  Start-Process -FilePath $RedisExe -WorkingDirectory $RedisDir -WindowStyle Hidden `
    -ArgumentList '--port 6390 --bind 127.0.0.1 --appendonly no --save ""' `
    -RedirectStandardOutput (Join-Path $Logs 'redis.log') `
    -RedirectStandardError (Join-Path $Logs 'redis.err.log') | Out-Null
  for ($i = 0; $i -lt 20; $i++) {
    if (Test-Port 6390) { break }
    Start-Sleep -Milliseconds 250
  }
}

# ── 清理重复实例 ────────────────────────────────────────
# 历史上出现过「同一套服务跑两份」：一个用 .venv 的 python、一个用系统 python，
# 结果 3490 被其中一个占着、另一个僵在那，celery 两个 worker 互相抢任务。
# 这里在启动前收敛：uvicorn 只保留占住 3490 的那个，worker 只保留最早的一个。
function Get-AppProcess([string]$Pattern) {
  @(Get-CimInstance Win32_Process -Filter "Name='python.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like $Pattern })
}

$apiProcs = Get-AppProcess '*app.main:app*'
if ($apiProcs.Count -gt 1) {
  $owner = (Get-NetTCPConnection -LocalPort 3490 -State Listen -ErrorAction SilentlyContinue |
    Select-Object -First 1).OwningProcess
  $apiProcs | Where-Object { $_.ProcessId -ne [int]$owner } | ForEach-Object {
    Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
  }
}

$workerProcs = Get-AppProcess '*celery*app.tasks*'
if ($workerProcs.Count -gt 1) {
  $workerProcs | Sort-Object CreationDate | Select-Object -Skip 1 | ForEach-Object {
    Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
  }
}

# ── FastAPI 后端 ─────────────────────────────────────────
if (-not (Test-Api)) {
  # --no-proxy-headers：不要用 X-Forwarded-For 覆盖客户端地址。
  # 手机通过公网隧道访问时主站会带上该头，一旦被覆盖，来源就变成公网 IP，
  # 会被 security 判成「不是本机反代」而拒绝（表现为手机端提示「请通过主站访问」）。
  # 服务只监听 127.0.0.1，真实对端必定是本机反代，不需要也不应该信任转发头。
  Start-Process -FilePath $Py -WorkingDirectory $Backend -WindowStyle Hidden `
    -ArgumentList @('-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', '3490', '--no-proxy-headers', '--log-level', 'info') `
    -RedirectStandardOutput (Join-Path $Logs 'api.log') `
    -RedirectStandardError (Join-Path $Logs 'api.err.log') | Out-Null
}

# ── Celery worker（Windows 只能用 solo 池；Redis 不在就跳过）──
if (Test-Port 6390) {
  $worker = Get-CimInstance Win32_Process -Filter "Name='python.exe'" |
    Where-Object { $_.CommandLine -like '*celery*app.tasks*' }
  if (-not $worker) {
    Start-Process -FilePath $Py -WorkingDirectory $Backend -WindowStyle Hidden `
      -ArgumentList @('-m', 'celery', '-A', 'app.tasks.celery_app', 'worker', '--pool=solo', '--concurrency=1', '--loglevel=info') `
      -RedirectStandardOutput (Join-Path $Logs 'celery.log') `
      -RedirectStandardError (Join-Path $Logs 'celery.err.log') | Out-Null
  }
}

# 后端冷启动要初始化数据库，最多等 30 秒
for ($i = 0; $i -lt 60; $i++) {
  if (Test-Api) { exit 0 }
  Start-Sleep -Milliseconds 500
}
exit 1
