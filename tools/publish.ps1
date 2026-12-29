# 一键发布：编译后端 -> 停旧服务 -> 覆盖 publish -> 重启服务
# 用法：双击根目录「发布系统.bat」；或 powershell -File tools\publish.ps1
# 仅发布不重启：powershell -File tools\publish.ps1 -NoStart
#
# 托盘处理策略（本次改动）：
#   不再强杀 launcher.ps1（会导致托盘图标消失），改为写「发布锁」logs\publish.lock。
#   托盘的看门狗每轮巡检见到锁就整轮让位，不会把旧 exe 拉起来。
#   发布结束（成功或失败）都会在 finally 里删锁。

param([switch]$NoStart)

$ErrorActionPreference = 'Stop'

$Root = Split-Path $PSScriptRoot -Parent
$Work = Join-Path $Root 'publish'
$Vbs  = Join-Path $Root '启动米奇妙妙屋.vbs'
$Api  = 'http://127.0.0.1:8080'
$LogDir = Join-Path $Root 'logs'
$Lock = Join-Path $LogDir 'publish.lock'

function Step($text) { Write-Host ''; Write-Host "== $text ==" -ForegroundColor Cyan }

# 托盘是否在跑（只匹配真正执行 launcher.ps1 的进程，排除自己）
function Get-TrayProcesses {
  return @(Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -like '*-File*launcher.ps1*' })
}

# 托盘没在跑时补拉一份；已在跑就什么都不做（图标不闪）
function Ensure-Tray {
  if ((Get-TrayProcesses).Count -gt 0) {
    Write-Host '托盘已在运行，保持不动' -ForegroundColor Green
    return $true
  }
  for ($i = 0; $i -lt 3; $i++) {
    if (Test-Path $Vbs) { Start-Process wscript.exe -ArgumentList "`"$Vbs`"" }
    Start-Sleep -Seconds 3
    if ((Get-TrayProcesses).Count -gt 0) { return $true }
  }
  return $false
}

try {
  Step '0/4 写入发布锁（托盘看门狗本轮让位）'
  if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir -Force | Out-Null }
  [System.IO.File]::WriteAllText($Lock, (Get-Date).ToString('o') + "`nPID=$PID")
  Write-Host "锁文件：$Lock" -ForegroundColor Yellow

  Step '1/4 停止旧服务'
  # 主站已由 Windows 服务托管时必须走 Stop-Service：
  # 直接杀进程会被服务的「失败自动重启」当成崩溃，几秒后就把旧 exe 拉起来，publish 目录被占用。
  $SvcName = 'MiQiQuoteSystem'
  $Svc = Get-Service -Name $SvcName -ErrorAction SilentlyContinue
  if ($Svc) {
    Stop-Service -Name $SvcName -Force -ErrorAction SilentlyContinue
    Write-Host "已停止服务 $SvcName" -ForegroundColor Yellow
  } else {
    Get-Process QuoteSystem -ErrorAction SilentlyContinue | Stop-Process -Force
  }
  for ($i = 0; $i -lt 24; $i++) {
    if (-not (Get-Process QuoteSystem -ErrorAction SilentlyContinue)) { break }
    Start-Sleep -Milliseconds 250
  }

  Step '2/4 编译并发布'
  & dotnet publish (Join-Path $Root 'QuoteSystem.csproj') -c Release -o $Work --nologo
  if ($LASTEXITCODE -ne 0) { throw '编译失败，publish 未更新（服务当前已停止）。' }

  Step '3/4 校验发布文件'
  foreach ($f in @('QuoteSystem.exe', 'wwwroot\index.html', 'wwwroot\app.js', 'wwwroot\styles.css')) {
    if (-not (Test-Path (Join-Path $Work $f))) { throw "发布缺少文件：$f" }
  }
  Write-Host '文件校验通过' -ForegroundColor Green

  if ($NoStart) {
    Write-Host '已发布（-NoStart：未重启服务）' -ForegroundColor Yellow
    exit 0
  }

  Step '4/4 重启服务'
  $deadline = (Get-Date).AddSeconds(60)

  if ($Svc) {
    # 服务托管：先起服务确认健康，再确保托盘在场（托盘若一直在跑则不动它）
    try { Start-Service -Name $SvcName -ErrorAction Stop } catch {
      throw "服务 $SvcName 启动失败：$($_.Exception.Message)"
    }
    while ((Get-Date) -lt $deadline) {
      try {
        if ((Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 "$Api/api/health").StatusCode -eq 200) { break }
      } catch { }
      Start-Sleep -Milliseconds 700
    }
    if (-not (Ensure-Tray)) {
      Write-Host '警告：托盘未能启动，请手动双击「启动米奇妙妙屋.vbs」' -ForegroundColor Yellow
    }
    try {
      if ((Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 "$Api/api/health").StatusCode -eq 200) {
        Write-Host '发布完成，服务已启动：http://localhost:8080' -ForegroundColor Green
        exit 0
      }
    } catch { }
    throw '服务 60 秒内未就绪，请查看 logs\MiQiQuoteSystem.err.log。'
  }

  if (-not (Ensure-Tray)) {
    Write-Host '警告：托盘未能启动，请手动双击「启动米奇妙妙屋.vbs」' -ForegroundColor Yellow
  }
  while ((Get-Date) -lt $deadline) {
    try {
      $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 "$Api/api/health"
      if ($r.StatusCode -eq 200) {
        Write-Host '发布完成，服务已启动：http://localhost:8080' -ForegroundColor Green
        exit 0
      }
    } catch { }
    Start-Sleep -Milliseconds 700
  }
  throw '服务 60 秒内未就绪，请查看 logs\server.err.log。'
}
finally {
  # 无论成功失败都解锁，避免看门狗永久让位
  Remove-Item $Lock -Force -ErrorAction SilentlyContinue
}
