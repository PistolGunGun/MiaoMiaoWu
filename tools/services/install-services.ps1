# 米奇妙妙屋 Windows 服务安装器（WinSW 托管）
# 作用：把主站 / Redis / 发票后端 / 发票 worker / 闲鱼监控 注册成开机自启的 Windows 服务，
#       由服务管理器负责「崩溃自动重启」，不再依赖托盘看门狗的 3 次重试上限。
#
# 用法（必须管理员）：
#   powershell -ExecutionPolicy Bypass -File tools\services\install-services.ps1
#   powershell -ExecutionPolicy Bypass -File tools\services\install-services.ps1 -Uninstall
#   powershell -ExecutionPolicy Bypass -File tools\services\install-services.ps1 -NoTray    # 不重启托盘

param(
  [switch]$Uninstall,
  [switch]$NoTray
)

$ErrorActionPreference = 'Stop'
$Dir  = $PSScriptRoot
$Root = Split-Path (Split-Path $Dir -Parent) -Parent
$WinSW = Join-Path $Dir 'WinSW.exe'
$Vbs   = Join-Path $Root '启动米奇妙妙屋.vbs'

# 顺序即启动顺序：Redis -> 后端 -> worker -> 主站 -> 闲鱼 -> 备份 -> 监控
$Ids = @('MiQiRedis', 'MiQiInvoiceApi', 'MiQiInvoiceCelery', 'MiQiQuoteSystem', 'MiQiGoofish', 'MiQiLitestream', 'MiQiUptimeKuma')

function Assert-Admin {
  $p = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
  if (-not $p.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw '需要管理员权限：请右键「Windows PowerShell」→ 以管理员身份运行后重试。'
  }
}

function Test-Svc([string]$Name) { $null -ne (Get-Service -Name $Name -ErrorAction SilentlyContinue) }

# WinSW 约定：exe 与同名的 xml 放在一起。这里用硬链接复制多份 exe，不额外占磁盘。
function Ensure-Exe {
  if (-not (Test-Path $WinSW)) { throw "缺少 WinSW.exe：$WinSW" }
  foreach ($id in $Ids) {
    $exe = Join-Path $Dir "$id.exe"
    if (-not (Test-Path $exe)) {
      New-Item -ItemType HardLink -Path $exe -Target $WinSW | Out-Null
    }
  }
}

# 迁移期收敛：这些服务以前是托盘/脚本拉起的裸进程，装服务前必须先清掉，
# 否则「旧进程占着端口 + 新服务起不来」会一直互相打架。
function Stop-LegacyProcess {
  Get-Process QuoteSystem -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue

  $targets = Get-CimInstance Win32_Process -Filter "Name='python.exe'" -ErrorAction SilentlyContinue |
    Where-Object {
      $_.CommandLine -like '*app.main:app*' -or
      $_.CommandLine -like '*celery*app.tasks*' -or
      $_.CommandLine -like '*src.app*'
    }
  foreach ($t in $targets) { Stop-Process -Id $t.ProcessId -Force -ErrorAction SilentlyContinue }

  # 项目自带的 Redis（只认这个目录，别误杀系统里别的 redis）
  Get-CimInstance Win32_Process -Filter "Name='redis-server.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.ExecutablePath -like '*米奇妙妙屋*redis*' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

  Start-Sleep -Seconds 2
}

function Stop-Tray {
  # 只匹配真正以 -File 方式运行 launcher.ps1 的进程，避免误杀命令行里带这个字样的其它脚本
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -like '*-File*launcher.ps1*' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

Assert-Admin
Ensure-Exe

if ($Uninstall) {
  Stop-Tray
  foreach ($id in $Ids) {
    if (Test-Svc $id) {
      Write-Host "卸载 $id ..." -ForegroundColor Yellow
      Stop-Service -Name $id -Force -ErrorAction SilentlyContinue
      Start-Sleep -Milliseconds 800
      & (Join-Path $Dir "$id.exe") uninstall | Out-Null
    }
  }
  Write-Host '已卸载全部米奇妙妙屋服务（进程不会再自动拉起）。' -ForegroundColor Green
  exit 0
}

Write-Host '== 1/4 停掉托盘与历史裸进程 ==' -ForegroundColor Cyan
Stop-Tray
Stop-LegacyProcess

Write-Host '== 2/4 注册服务 ==' -ForegroundColor Cyan
foreach ($id in $Ids) {
  $exe = Join-Path $Dir "$id.exe"
  if (Test-Svc $id) {
    Stop-Service -Name $id -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 800
    & $exe uninstall | Out-Null
    Start-Sleep -Milliseconds 800
  }
  & $exe install | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "服务 $id 注册失败（WinSW 退出码 $LASTEXITCODE）" }
  Write-Host "  $id 已注册" -ForegroundColor Green
}

Write-Host '== 3/4 启动服务 ==' -ForegroundColor Cyan
foreach ($id in $Ids) {
  try {
    Start-Service -Name $id -ErrorAction Stop
    Write-Host "  $id 已启动" -ForegroundColor Green
  } catch {
    Write-Host "  $id 启动失败：$($_.Exception.Message)" -ForegroundColor Red
  }
  Start-Sleep -Milliseconds 500
}

Write-Host '== 4/4 健康检查 ==' -ForegroundColor Cyan
$checks = @(
  @{ Name = '主站 8080';    Url = 'http://127.0.0.1:8080/api/health' },
  @{ Name = '发票 3490';    Url = 'http://127.0.0.1:3490/healthz' },
  @{ Name = '闲鱼 8000';    Url = 'http://127.0.0.1:8000/health' }
)
$deadline = (Get-Date).AddSeconds(90)
foreach ($c in $checks) {
  $ok = $false
  while ((Get-Date) -lt $deadline) {
    try {
      if ((Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 $c.Url).StatusCode -eq 200) { $ok = $true; break }
    } catch { }
    Start-Sleep -Milliseconds 800
  }
  if ($ok) { Write-Host "  $($c.Name) OK" -ForegroundColor Green }
  else { Write-Host "  $($c.Name) 未就绪" -ForegroundColor Red }
}

if (-not $NoTray) {
  # 托盘只负责图标 / 打开页面 / 公网隧道 / 闲鱼监控 / 发票管理，服务由 Windows 管理
  if (Test-Path $Vbs) { Start-Process wscript.exe -ArgumentList "`"$Vbs`"" }
}

Write-Host ''
Get-Service -Name $Ids | Select-Object Name, Status, StartType | Format-Table -AutoSize
