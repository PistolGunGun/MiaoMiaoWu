# cloudflared quick tunnel 轻量守护：只在进程消失时补启动，失败指数退避
# 与 cf-daemon.ps1 的区别：启动时不动已有隧道，不做公网健康轮询，避免触发限流

param(
  [string]$Exe         = (Join-Path (Split-Path $PSScriptRoot -Parent) 'tools\cloudflared.exe'),
  [string]$UrlFile     = (Join-Path (Split-Path $PSScriptRoot -Parent) 'logs\tunnel-url.txt'),
  [string]$RunLog      = (Join-Path (Split-Path $PSScriptRoot -Parent) 'logs\cf-run.log'),
  [string]$WatchLog    = (Join-Path (Split-Path $PSScriptRoot -Parent) 'logs\cf-watch.log'),
  [string]$LockFile    = (Join-Path (Split-Path $PSScriptRoot -Parent) 'logs\cf-manual.lock'),
  [int]$CheckInterval  = 30,
  [int]$BackoffInit    = 600,
  [int]$BackoffMax     = 1800
)

$ErrorActionPreference = 'Continue'

function Write-Log($msg) {
  $dir = Split-Path $WatchLog -Parent
  if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  Add-Content -Path $WatchLog -Value "[$((Get-Date).ToString('yyyy-MM-dd HH:mm:ss'))] $msg" -Encoding UTF8
}

function Get-Cloudflared { Get-Process cloudflared -ErrorAction SilentlyContinue }

# 启动一次 cloudflared，成功则从日志里抓 URL 写入 UrlFile
function Start-Tunnel {
  if (Test-Path $RunLog) { Remove-Item $RunLog -Force -ErrorAction SilentlyContinue }

  $a = @('tunnel','--url','http://localhost:8080','--no-autoupdate','--protocol','http2','--logfile',$RunLog)
  Start-Process -FilePath $Exe -ArgumentList $a -WindowStyle Hidden | Out-Null
  Start-Sleep -Seconds 5

  if (-not (Get-Cloudflared)) {
    $tail = if (Test-Path $RunLog) { Get-Content $RunLog -Tail 30 | Out-String } else { '' }
    if ($tail -match '429|rate.?limit|provisioning failed') { return 'ratelimited' }
    return 'dead'
  }

  # 等 URL 出现，最多 60 秒
  $waited = 0
  while ($waited -lt 60) {
    Start-Sleep -Seconds 5
    $waited += 5
    if (-not (Get-Cloudflared)) { return 'dead' }
    if (Test-Path $RunLog) {
      $tail = Get-Content $RunLog -Tail 50 | Out-String
      if ($tail -match '(https://[^\s`"]+\.trycloudflare\.com)') {
        [System.IO.File]::WriteAllText($UrlFile, $Matches[1])
        return $Matches[1]
      }
    }
  }
  return 'nourl'
}

Write-Log "========== 守护启动 =========="
$proc = Get-Cloudflared
if ($proc) {
  Write-Log "已有 cloudflared 在跑 (PID=$($proc.Id))，进入观察模式"
} else {
  Write-Log "未发现 cloudflared，稍后补启动"
}

$backoff = $BackoffInit

while ($true) {
  Start-Sleep -Seconds $CheckInterval

  if (Get-Cloudflared) {
    $backoff = $BackoffInit   # 活着就重置退避
    continue
  }

  Write-Log "检测到 cloudflared 不在，尝试启动（下次失败退避 $($backoff)s）"

  # 托盘正在手动启动隧道时让路，避免两边同时 provision 触发 429
  if (Test-Path $LockFile) {
    $age = ((Get-Date) - (Get-Item $LockFile).LastWriteTime).TotalSeconds
    if ($age -lt 120) {
      Write-Log "托盘正在启动隧道（锁 $([int]$age)s），本轮跳过"
      continue
    }
    Remove-Item $LockFile -Force -ErrorAction SilentlyContinue   # 超过 2 分钟的残留锁直接清掉
  }

  # 本地服务不通就先别急着拿公网地址
  $localOk = $true
  try { Invoke-WebRequest 'http://127.0.0.1:8080/api/health' -UseBasicParsing -TimeoutSec 5 | Out-Null }
  catch { $localOk = $false }

  if (-not $localOk) {
    # 本地服务多半正在重启：短等再探，不要按退避睡十几分钟，否则重启一次公网就断很久
    Write-Log "本地 8080 未响应，20 秒后再探"
    Start-Sleep -Seconds 20
    continue
  }

  $r = Start-Tunnel
  switch -Wildcard ($r) {
    'ratelimited' { Write-Log "❌ 仍被限流(429)，退避 $($backoff)s" }
    'dead'        { Write-Log "❌ 启动后立即退出，退避 $($backoff)s" }
    'nourl'       { Write-Log "⚠️ 进程在但 60 秒内没拿到 URL，退避 $($backoff)s" }
    default       { Write-Log "✅ 已恢复，公网地址 $r"; $backoff = $BackoffInit; continue }
  }

  Start-Sleep -Seconds $backoff
  $backoff = [Math]::Min($backoff * 2, $BackoffMax)
}
