# 米奇妙妙屋托盘启动器
# 作用：后台启动服务 -> 健康检查 -> 自动开浏览器 -> 托盘常驻（打开 / 重启 / 看日志 / 退出）
# 入口：双击「启动米奇妙妙屋.vbs」（不出现黑窗口）
# 说明：本脚本不改动后端与前端业务代码，只负责进程与窗口

param([switch]$NoOpen)   # -NoOpen 仅用于自检，不弹浏览器

$ErrorActionPreference = 'SilentlyContinue'

$Port    = 8080
$Root    = Split-Path $PSScriptRoot -Parent
$Work    = Join-Path $Root 'publish'
$Exe     = Join-Path $Work 'QuoteSystem.exe'
$LogDir  = Join-Path $Root 'logs'
$LogFile = Join-Path $LogDir 'server.log'
$ErrFile = Join-Path $LogDir 'server.err.log'
# 发布锁：publish.ps1 发布期间写入，看门狗见到它就整轮让位（否则会把旧 exe 拉起来抢占 publish 目录）
$PublishLock = Join-Path $LogDir 'publish.lock'
$Api     = "http://127.0.0.1:$Port"
$HomeUrl = "$Api/"

# 闲鱼智能监控：内嵌在配置表页的独立服务（8000），启动失败不影响米奇妙妙屋
$GoofishRoot = 'C:\Users\Administrator\Desktop\闲鱼监控'
$GoofishPy   = Join-Path $GoofishRoot '.venv\Scripts\python.exe'
$GoofishApi  = 'http://127.0.0.1:8000/health'

# 发票管理：自研服务 FastAPI（3490）+ Redis/Celery，内嵌在「发票管理」页
$InvoiceStart = Join-Path $Root 'tools\start-invoice.ps1'
$InvoiceApi   = 'http://127.0.0.1:3490/healthz'

# Cloudflare Quick Tunnel：把 8080 暴露为公网 URL（需要 tools\cloudflared.exe）
$CfDir      = Join-Path $Root 'tools'
$CfExe      = Join-Path $CfDir 'cloudflared.exe'
$CfLog      = Join-Path $LogDir 'cloudflared.log'
$CfErr      = Join-Path $LogDir 'cloudflared.err.log'
$CfUrlFile  = Join-Path $LogDir 'tunnel-url.txt'
$CfEnabled  = (Test-Path $CfExe)
# 隧道守护：cf-watch.ps1 只做「进程没了→补启动 + 指数退避」，避免每 15 秒打 provisioning 触发 429
$CfWatch    = Join-Path $CfDir 'cf-watch.ps1'
$CfLock     = Join-Path $LogDir 'cf-manual.lock'   # 手动启动期间置锁，守护脚本跳过本轮

# ── 服务化托管（WinSW 注册的 Windows 服务）──────────────
# 主站/发票/闲鱼已经注册成 Windows 服务，进程生命周期归服务管理器管。
# 托盘若还自己 Start-Process，就会出现「服务一份 + 托盘一份」抢同一个端口，
# 所以这里只把动作翻译成 Start-Service / Stop-Service，绝不自己拉进程。
$SvcQuote   = 'MiQiQuoteSystem'
$SvcRedis   = 'MiQiRedis'
$SvcInvoice = 'MiQiInvoiceApi'
$SvcWorker  = 'MiQiInvoiceCelery'
$SvcGoofish = 'MiQiGoofish'

function Test-WinSvc([string]$Name) {
  return ($null -ne (Get-Service -Name $Name -ErrorAction SilentlyContinue))
}

function Start-WinSvc([string]$Name) {
  try {
    $s = Get-Service -Name $Name -ErrorAction Stop
    if ($s.Status -ne 'Running') { Start-Service -Name $Name -ErrorAction Stop }
    return $true
  } catch { return $false }
}

function Stop-WinSvc([string]$Name) {
  try {
    Stop-Service -Name $Name -Force -ErrorAction Stop
    return $true
  } catch { return $false }
}

# ── 单实例：重复双击只保留一个托盘 ──────────────────────
$created = $false
$mutex = New-Object System.Threading.Mutex($true, 'QuoteSystemTrayLauncher', [ref]$created)
if (-not $created) { exit }

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -Namespace TrayNative -Name IconHelper -MemberDefinition '[DllImport("user32.dll")] public static extern bool DestroyIcon(IntPtr hIcon);'
[System.Windows.Forms.Application]::EnableVisualStyles()

function Test-Health {
  try {
    $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 "$Api/api/health"
    return ($r.StatusCode -eq 200)
  } catch { return $false }
}

# 端口级快速探活（毫秒级）：服务没起时先短路，避免每轮等 HTTP 超时把界面线程卡住
function Test-Port([int]$port, [int]$timeoutMs = 300) {
  $c = $null
  try {
    $c = New-Object System.Net.Sockets.TcpClient
    $ar = $c.BeginConnect('127.0.0.1', $port, $null, $null)
    if (-not $ar.AsyncWaitHandle.WaitOne($timeoutMs)) { return $false }
    $c.EndConnect($ar)
    return $true
  } catch { return $false }
  finally { if ($c) { try { $c.Close() } catch { } } }
}

function Wait-Health([int]$seconds) {
  $deadline = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $deadline) {
    if (Test-Health) { return $true }
    Start-Sleep -Milliseconds 500
  }
  return (Test-Health)
}

function Get-Server { Get-Process QuoteSystem -ErrorAction SilentlyContinue }

function Start-Server {
  if (Test-Health) { return $true }
  if (Test-WinSvc $SvcQuote) {
    [void](Start-WinSvc $SvcQuote)
    return (Wait-Health 60)
  }
  if (-not (Test-Path $Exe)) { return $false }
  if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir -Force | Out-Null }
  try {
    Start-Process -FilePath $Exe -WorkingDirectory $Work -WindowStyle Hidden `
      -RedirectStandardOutput $LogFile -RedirectStandardError $ErrFile | Out-Null
  } catch {
    # 重定向失败时退化为纯隐藏启动
    Start-Process -FilePath $Exe -WorkingDirectory $Work -WindowStyle Hidden | Out-Null
  }
  return (Wait-Health 30)
}

function Stop-Server {
  if (Test-WinSvc $SvcQuote) { [void](Stop-WinSvc $SvcQuote) }
  else { Get-Server | Stop-Process -Force }
  for ($i = 0; $i -lt 24; $i++) {
    if (-not (Get-Server) -and -not (Test-Health)) { return $true }
    Start-Sleep -Milliseconds 250
  }
  return (-not (Get-Server))
}

function Test-Goofish {
  if (-not (Test-Port 8000)) { return $false }
  try {
    $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 $GoofishApi
    return ($r.StatusCode -eq 200)
  } catch { return $false }
}

function Start-Goofish {
  # 服务托管时只 Start-Service，跳过下面按 pid 去重的老逻辑：
  # venv 的 python.exe 会再 fork 一个基础解释器子进程，按「只留端口占用者」去重会误杀父进程。
  if (Test-WinSvc $SvcGoofish) {
    [void](Start-WinSvc $SvcGoofish)
    for ($i = 0; $i -lt 40; $i++) {
      if (Test-Goofish) { return $true }
      Start-Sleep -Milliseconds 500
    }
    return (Test-Goofish)
  }
  # 清理重复实例：历史上出现过「系统 python 与 .venv python 各跑一份」，
  # 白占内存、还可能重复轮询同一批闲鱼数据。只保留占住 8000 的那个。
  $owner = (Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue |
    Select-Object -First 1).OwningProcess
  Get-CimInstance Win32_Process -Filter "Name='python.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like '*src.app*' -and $_.ProcessId -ne [int]$owner } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

  if (Test-Goofish) { return $true }
  if (-not (Test-Path $GoofishPy)) { return $false }
  try {
    $glog = Join-Path $GoofishRoot 'logs\server.log'
    $gerr = Join-Path $GoofishRoot 'logs\server.err.log'
    if (-not (Test-Path (Join-Path $GoofishRoot 'logs'))) {
      New-Item -ItemType Directory -Path (Join-Path $GoofishRoot 'logs') -Force | Out-Null
    }
    Start-Process -FilePath $GoofishPy -ArgumentList '-m','src.app' -WorkingDirectory $GoofishRoot -WindowStyle Hidden `
      -RedirectStandardOutput $glog -RedirectStandardError $gerr | Out-Null
    for ($i = 0; $i -lt 40; $i++) {
      if (Test-Goofish) { return $true }
      Start-Sleep -Milliseconds 500
    }
  } catch { }
  return (Test-Goofish)
}

function Test-Invoice {
  if (-not (Test-Port 3490)) { return $false }  try {
    $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 $InvoiceApi
    if ($r.StatusCode -ne 200) { return $false }
    # worker 挂了也要算「不健康」：否则任务会一直堆在 Redis 里，发票永远停在「排队中」。
    # healthz 的 worker 为 null 表示没有 Redis、走线程降级，属于正常情况，不能判失败。
    try {
      $j = $r.Content | ConvertFrom-Json
      if ($j.worker -eq $false) { return $false }
    } catch { }
    return $true
  } catch { return $false }
}

function Start-Invoice {
  if (Test-Invoice) { return $true }
  if (Test-WinSvc $SvcInvoice) {
    [void](Start-WinSvc $SvcRedis)
    [void](Start-WinSvc $SvcInvoice)
    [void](Start-WinSvc $SvcWorker)
    for ($i = 0; $i -lt 40; $i++) {
      if (Test-Invoice) { return $true }
      Start-Sleep -Milliseconds 500
    }
    return (Test-Invoice)
  }
  if (-not (Test-Path $InvoiceStart)) { return $false }
  & $InvoiceStart
  for ($i = 0; $i -lt 40; $i++) {
    if (Test-Invoice) { return $true }
    Start-Sleep -Milliseconds 500
  }
  return (Test-Invoice)
}

# ── 看门狗专用：只负责「点火」，不等结果 ──────────────────
# 原来的 Start-* 会原地等 20~30 秒（Python 服务甚至 30 秒），全部跑在 UI 线程上，
# 期间右键菜单、气泡、状态栏全部卡住。改成异步点火后由下一轮巡检确认结果。

function Start-ServerAsync {
  if (Test-WinSvc $SvcQuote) { return (Start-WinSvc $SvcQuote) }
  if (-not (Test-Path $Exe)) { return $false }
  if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir -Force | Out-Null }
  try {
    Start-Process -FilePath $Exe -WorkingDirectory $Work -WindowStyle Hidden `
      -RedirectStandardOutput $LogFile -RedirectStandardError $ErrFile | Out-Null
  } catch {
    try { Start-Process -FilePath $Exe -WorkingDirectory $Work -WindowStyle Hidden | Out-Null } catch { return $false }
  }
  return $true
}

function Start-GoofishAsync {
  if (Test-WinSvc $SvcGoofish) { return (Start-WinSvc $SvcGoofish) }
  if (Test-Goofish) { return $true }           # 已健康就别重复拉进程
  if (-not (Test-Path $GoofishPy)) { return $false }
  try {
    $glog = Join-Path $GoofishRoot 'logs\server.log'
    $gerr = Join-Path $GoofishRoot 'logs\server.err.log'
    if (-not (Test-Path (Join-Path $GoofishRoot 'logs'))) {
      New-Item -ItemType Directory -Path (Join-Path $GoofishRoot 'logs') -Force | Out-Null
    }
    Start-Process -FilePath $GoofishPy -ArgumentList '-m','src.app' -WorkingDirectory $GoofishRoot -WindowStyle Hidden `
      -RedirectStandardOutput $glog -RedirectStandardError $gerr | Out-Null
    return $true
  } catch { return $false }
}

# 发票管理（FastAPI）同理：启动脚本内部顺便拉起 Redis/Celery 并等健康检查，独立进程点火
function Start-InvoiceAsync {
  if (Test-Invoice) { return $true }
  if (Test-WinSvc $SvcInvoice) {
    [void](Start-WinSvc $SvcRedis)
    [void](Start-WinSvc $SvcInvoice)
    [void](Start-WinSvc $SvcWorker)
    return $true
  }
  if (-not (Test-Path $InvoiceStart)) { return $false }
  try {
    Start-Process -FilePath 'powershell.exe' -WindowStyle Hidden `
      -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-File',$InvoiceStart) | Out-Null
    return $true
  } catch { return $false }
}

# ── Cloudflare Quick Tunnel ──────────────────────────────
# 核心教训（今天踩的坑）：
# 1. cloudflared quick tunnel 不能加 RedirectStandardError/Output（会导致进程退出）
# 2. 不能加 --protocol http2 / --logfile（当前版本起即退）
# 3. 最简命令才稳：cloudflared tunnel --url http://localhost:8080 --no-autoupdate
# 4. Start-Process 直接起 cloudflared 经常 provision 失败（可能限流）
# 5. 用 cf-start.ps1（Start-Process 独立 PowerShell 前台 run cloudflared）最稳
# 6. quick tunnel 同一 IP 并发只有 1 个，provision 太频繁会 429 限流

$CfOutFile = Join-Path $Root 'logs\cf-daemon.out.txt'   # cf-start.ps1 的输出文件

function Test-Cloudflared {
  # 方案 A：cloudflared quick tunnel（首选，稳定）
  if (-not $CfEnabled) { return $false }
  if ($null -ne (Get-Process cloudflared -ErrorAction SilentlyContinue)) { return $true }
  # 方案 B：localtunnel 应急（cloudflared 被 429 限流时用）
  # 检测：node 进程 + tunnel-url.txt 里有有效 URL
  $node = Get-Process node -ErrorAction SilentlyContinue
  if ($node -and (Get-TunnelUrl)) {
    try {
      $u = Get-TunnelUrl
      $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 "$u/api/health"
      if ($r.StatusCode -eq 200) { return $true }
    } catch {}
  }
  return $false
}

function Start-Cloudflared {
  if (-not $CfEnabled) { return $false }
  if (Test-Cloudflared) { return $true }

  $cfStart = Join-Path $Root 'tools\cf-start.ps1'
  if (-not (Test-Path $cfStart)) { return $false }

  # 置锁：告诉 cf-watch.ps1 本轮由我负责，别同时去 provision
  try { [System.IO.File]::WriteAllText($CfLock, (Get-Date).ToString('o')) } catch { }

  try {
    # 清旧文件
    if (Test-Path $CfUrlFile) { Remove-Item $CfUrlFile -Force }
    if (Test-Path $CfOutFile) { Remove-Item $CfOutFile -Force }

    # 起 cf-start.ps1（Start-Process 独立进程，里面前台 run cloudflared）
    Start-Process -FilePath 'powershell.exe' -WindowStyle Hidden `
      -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-File',$cfStart) | Out-Null

    # 轮询 out 文件找 URL（最多 60 秒）
    for ($i = 0; $i -lt 60; $i++) {
      Start-Sleep -Milliseconds 1000
      if (Test-Path $CfOutFile) {
        $txt = Get-Content $CfOutFile -ErrorAction SilentlyContinue | Out-String
        if ($txt -match '(https://[^\s`"]+\.trycloudflare\.com)') {
          [System.IO.File]::WriteAllText($CfUrlFile, $Matches[1])
          return $true
        }
        if ($txt -match '429|rate.limit|provisioning failed') {
          return $false  # 限流，等 cf-watch 按退避节奏重试
        }
      }
      if (-not (Test-Cloudflared)) { break }
    }
    return (Test-Cloudflared)
  } finally {
    Remove-Item $CfLock -Force -ErrorAction SilentlyContinue
  }
}

# 启动（或复用）隧道守护脚本；已在跑就不重复起
function Start-CfWatch {
  if (-not $CfEnabled) { return }
  if (-not (Test-Path $CfWatch)) { return }
  $running = Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and ($_.CommandLine -like '*cf-watch.ps1*') }
  if ($running) { return }
  Start-Process -FilePath 'powershell.exe' -WindowStyle Hidden `
    -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-File',$CfWatch) | Out-Null
}

function Stop-CfWatch {
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and ($_.CommandLine -like '*cf-watch.ps1*') } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

function Get-TunnelUrl {
  if (Test-Path $CfUrlFile) {
    return ([System.IO.File]::ReadAllText($CfUrlFile).Trim())
  }
  return $null
}

function Open-App { if (-not $NoOpen) { Start-Process $HomeUrl } }

function Open-Log {
  if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir -Force | Out-Null }
  if (-not (Test-Path $LogFile)) { New-Item -ItemType File -Path $LogFile -Force | Out-Null }
  Start-Process notepad.exe $LogFile
}

function Open-Dir { Start-Process explorer.exe $Work }

function Show-Balloon([string]$Title, [string]$Text, [string]$Kind = 'Info') {
  try {
    $map = @{
      Info  = [System.Windows.Forms.ToolTipIcon]::Info
      Warn  = [System.Windows.Forms.ToolTipIcon]::Warning
      Error = [System.Windows.Forms.ToolTipIcon]::Error
    }
    $notify.ShowBalloonTip(4000, $Title, $Text, $map[$Kind])
  } catch { }
}

# ── 托盘图标：优先使用 miao-logo.png，失败退回自绘「配」 ──
function New-TrayIcon {
  # 优先用米奇妙妙屋 logo 图片
  try {
    $logoPath = Join-Path $Work 'wwwroot\miao-logo.png'
    if (Test-Path $logoPath) {
      $logo = [System.Drawing.Image]::FromFile($logoPath)
      $logoBmp = New-Object System.Drawing.Bitmap(64, 64)
      $logoG = [System.Drawing.Graphics]::FromImage($logoBmp)
      $logoG.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      # 略微放大绘制，避免边缘采样出半透明像素（会在深色背景上形成黑边）
      $logoG.DrawImage($logo, -1, -1, 66, 66)
      $logoG.Dispose(); $logo.Dispose()
      $script:hIcon = $logoBmp.GetHicon()
      $icon = [System.Drawing.Icon]::FromHandle($script:hIcon)
      $logoBmp.Dispose()
      return $icon
    }
  } catch { }
  try {
    $size = 64
    $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    $g.Clear([System.Drawing.Color]::Transparent)

    # 圆角方框（半径 14，视觉与网页里的圆角按钮一致）
    $d = 28
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $path.AddArc(0, 0, $d, $d, 180, 90)
    $path.AddArc($size - $d, 0, $d, $d, 270, 90)
    $path.AddArc($size - $d, $size - $d, $d, $d, 0, 90)
    $path.AddArc(0, $size - $d, $d, $d, 90, 90)
    $path.CloseFigure()

    # 底色取系统主色 #0071e3
    $bg = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 0, 113, 227))
    $g.FillPath($bg, $path)

    # 白色「配」居中
    $font = New-Object System.Drawing.Font('Microsoft YaHei UI', 38, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $fmt = New-Object System.Drawing.StringFormat
    $fmt.Alignment = [System.Drawing.StringAlignment]::Center
    $fmt.LineAlignment = [System.Drawing.StringAlignment]::Center
    $rect = New-Object System.Drawing.RectangleF(0, -2, $size, $size)
    $g.DrawString('配', $font, [System.Drawing.Brushes]::White, $rect, $fmt)

    $script:hIcon = $bmp.GetHicon()
    $icon = [System.Drawing.Icon]::FromHandle($script:hIcon)

    $g.Dispose(); $bmp.Dispose(); $bg.Dispose(); $path.Dispose(); $font.Dispose(); $fmt.Dispose()
    return $icon
  } catch {
    # 绘制失败时退回系统默认图标，不影响功能
    return [System.Drawing.SystemIcons]::Application
  }
}

# ── 托盘图标与菜单 ──────────────────────────────────────
$notify = New-Object System.Windows.Forms.NotifyIcon
$notify.Icon = New-TrayIcon
$notify.Text = '米奇妙妙屋 · 启动中…'
$notify.Visible = $true

$menu = New-Object System.Windows.Forms.ContextMenuStrip
$miOpen    = $menu.Items.Add('打开米奇妙妙屋')
$miTunnel  = $menu.Items.Add('🌐 查看公网地址')
$miRestart = $menu.Items.Add('重启服务')
$miLog     = $menu.Items.Add('查看日志')
$miDir     = $menu.Items.Add('打开程序目录')
[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$miExit    = $menu.Items.Add('退出（停止服务）')
$notify.ContextMenuStrip = $menu

# ── explorer.exe 重启（或资源管理器崩溃）后把图标加回托盘 ──
# 不处理的话，进程还在但托盘图标会永久「消失」，只能手动重启托盘
try {
  if (-not ('TrayIconKeeper' -as [type])) {
    Add-Type -ReferencedAssemblies @('System.Windows.Forms','System.Drawing') -TypeDefinition @'
using System;
using System.Windows.Forms;
public class TrayIconKeeper : IMessageFilter {
    private readonly NotifyIcon _icon;
    private readonly uint _taskbarCreated;
    [System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Auto)]
    private static extern uint RegisterWindowMessage(string lpString);
    public TrayIconKeeper(NotifyIcon icon) {
        _icon = icon;
        _taskbarCreated = RegisterWindowMessage("TaskbarCreated");
    }
    public bool PreFilterMessage(ref Message m) {
        if ((uint)m.Msg == _taskbarCreated) {
            try { _icon.Visible = false; _icon.Visible = true; } catch { }
        }
        return false;
    }
}
'@
  }
  [System.Windows.Forms.Application]::AddMessageFilter((New-Object TrayIconKeeper($notify)))
} catch { }

$miOpen.Add_Click({ Open-App })
$miTunnel.Add_Click({
  $url = Get-TunnelUrl
  if (-not $CfEnabled) {
    [System.Windows.Forms.MessageBox]::Show("未检测到 cloudflared.exe，请放到：`n$CfExe`n`n下载地址：https://github.com/cloudflare/cloudflared/releases/latest", '公网隧道', 'OK', 'Information')
  } elseif (-not (Test-Cloudflared)) {
    [System.Windows.Forms.MessageBox]::Show('公网隧道未启动，请重启托盘后自动拉起。', '公网隧道', 'OK', 'Information')
  } elseif ($url) {
    [System.Windows.Forms.MessageBox]::Show("✅ Tunnel 公网地址：`n`n$url`n`n手机浏览器打开即可访问米奇妙妙屋。`n（电脑开着就行，关机就失效）", '🌐 公网访问', 'OK', 'Information')
  } else {
    [System.Windows.Forms.MessageBox]::Show('Tunnel 正在连接... 请稍等 10-20 秒再试。', '公网隧道', 'OK', 'Information')
  }
})
$miLog.Add_Click({ Open-Log })
$miDir.Add_Click({ Open-Dir })
$miRestart.Add_Click({
  $notify.Text = '米奇妙妙屋 · 重启中…'
  Get-Process cloudflared -ErrorAction SilentlyContinue | Stop-Process -Force
  [void](Stop-Server)
  if (Start-Server) {
    $notify.Text = '米奇妙妙屋 · 运行中'
    # 辅助服务异步点火，别让右键菜单卡在 Python 冷启动上
    [void](Start-GoofishAsync)
    [void](Start-InvoiceAsync)
    if (Test-Path $CfWatch) { Start-CfWatch } else { [void](Start-Cloudflared) }
    # 重置看门狗状态，避免刚重启完又被判成「服务中断」
    $script:svcDown = $false
    $script:svcDeadline = [datetime]::MinValue
    $script:failCount = 0
    Open-App
    Show-Balloon '米奇妙妙屋' '服务已重启。' 'Info'
  } else {
    $notify.Text = '米奇妙妙屋 · 启动失败'
    Show-Balloon '重启失败' "请查看日志：$LogFile" 'Error'
  }
})
$miExit.Add_Click({
  $ans = [System.Windows.Forms.MessageBox]::Show(
    '要停止主站服务并退出托盘吗？' + "`n`n" +
    '（发票/闲鱼等后台服务由 Windows 托管，会继续运行；如需全部停止，请在「服务」里操作）', '米奇妙妙屋',
    [System.Windows.Forms.MessageBoxButtons]::YesNo,
    [System.Windows.Forms.MessageBoxIcon]::Question)
  if ($ans -eq [System.Windows.Forms.DialogResult]::Yes) {
    $notify.Text = '米奇妙妙屋 · 正在停止…'
    Stop-CfWatch
    [void](Stop-Server)
    $notify.Visible = $false
    $notify.Dispose()
    [System.Windows.Forms.Application]::Exit()
  }
})
$notify.Add_DoubleClick({ Open-App })

# ── 首次启动流程 ────────────────────────────────────────
function Start-Bootstrap {
  if (Test-Health) {
    $notify.Text = '米奇妙妙屋 · 运行中'
    [void](Start-GoofishAsync)
    [void](Start-InvoiceAsync)
    [void](Start-Cloudflared)
    Start-CfWatch
    Open-App
    if ($CfEnabled) {
      $url = Get-TunnelUrl
      if ($url) { Show-Balloon '🌐 公网访问' $url 'Info' }
    }
    return
  }
  Show-Balloon '米奇妙妙屋' '正在启动服务…' 'Info'
  if (Start-Server) {
    $notify.Text = '米奇妙妙屋 · 运行中'
    [void](Start-GoofishAsync)
    [void](Start-InvoiceAsync)
    [void](Start-Cloudflared)
    Start-CfWatch
    Open-App
    Show-Balloon '米奇妙妙屋' "已启动：$HomeUrl" 'Info'
    if ($CfEnabled) {
      # 不再 sleep 等地址：拿到了就弹，没拿到交给看门狗在地址变化时弹
      $url = Get-TunnelUrl
      if ($url) { Show-Balloon '🌐 公网访问' $url 'Info' }
    }
  } else {
    $notify.Text = '米奇妙妙屋 · 启动失败'
    Show-Balloon '启动失败' "请查看日志：$LogFile" 'Error'
  }
}

# 进入消息循环后再启动，避免托盘图标卡住
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 300
$timer.Add_Tick({
  $timer.Stop()
  Start-Bootstrap
})
$timer.Start()

# 看门狗：服务意外退出（进程消失 / 端口不通）时自动拉起；连续失败 3 次就停止重试
# 原则：这一轮只做「毫秒级探活 + 异步点火」，绝不在 UI 线程上 sleep 等待，
#       结果交给下一轮巡检确认，右键菜单/气泡就不会被卡住
$script:failCount = 0
$script:svcDown     = $false
$script:svcStopped  = $false
$script:svcDeadline = [datetime]::MinValue   # 点火后的观察截止时刻；MinValue 表示当前没有在观察
$script:nextGoofish = [datetime]::MinValue
$script:nextInvoice = [datetime]::MinValue
$script:nextTunnel  = [datetime]::MinValue
$script:nextSvcRestart = [datetime]::MinValue
$script:lastTunnelUrl = Get-TunnelUrl

$watch = New-Object System.Windows.Forms.Timer
$watch.Interval = 15000
$watch.Add_Tick({
  $now = Get-Date

  # 发布锁在场：publish.ps1 正在停服务/覆盖文件/重启服务，本轮不做任何点火，
  # 否则会把旧 exe 拉起来抢 publish 目录，或者和服务重启撞车
  if (Test-Path $PublishLock) { return }

  # ── 辅助服务：闲鱼监控 8000 / 发票管理 ──
  # 冷却期内不重复点火，避免服务本身起不来时每 15 秒刷一次进程
  if (-not $script:svcStopped) {
    if ((Test-Path $GoofishPy) -and -not (Test-Goofish) -and $now -ge $script:nextGoofish) {
      $script:nextGoofish = $now.AddSeconds(90)
      [void](Start-GoofishAsync)
    }
    if ((Test-Path $InvoiceStart) -and -not (Test-Invoice) -and $now -ge $script:nextInvoice) {
      $script:nextInvoice = $now.AddSeconds(180)
      [void](Start-InvoiceAsync)
    }
  }

  # ── 公网隧道：交给 cf-watch.ps1 指数退避，这里只保证守护在场 ──
  if ($CfEnabled) {
    if ($now -ge $script:nextTunnel) {
      $script:nextTunnel = $now.AddSeconds(60)
      if (Test-Path $CfWatch) {
        Start-CfWatch
      } elseif ($null -eq (Get-Process cloudflared -ErrorAction SilentlyContinue)) {
        [void](Start-Cloudflared)   # 守护脚本缺失时才退回阻塞式启动
      }
    }
    $curUrl = Get-TunnelUrl
    if ($curUrl -and $curUrl -ne $script:lastTunnelUrl) {
      $script:lastTunnelUrl = $curUrl
      Show-Balloon '🌐 Tunnel 已重建' $curUrl 'Info'
    }
  }

  # ── 主服务 8080 ──
  if (Test-Health) {
    $script:svcDeadline = [datetime]::MinValue
    $script:failCount = 0
    if ($script:svcDown) {
      $script:svcDown = $false
      $notify.Text = '米奇妙妙屋 · 已自动恢复'
      Show-Balloon '米奇妙妙屋' '服务曾中断，已自动恢复。' 'Warning'
    }
    return
  }

  # 服务托管：只做状态兜底 —— 服务停了就启动；服务显示 Running 但健康探不通（疑似卡死）就重启服务。
  # 这样不再有「连续 3 次失败就放弃」的死角，也不会和服务自己的自动重启抢进程。
  if (Test-WinSvc $SvcQuote) {
    $svc = Get-Service -Name $SvcQuote -ErrorAction SilentlyContinue
    if ($svc -and $svc.Status -ne 'Running') {
      [void](Start-WinSvc $SvcQuote)
      $script:svcDown = $true
      $notify.Text = '米奇妙妙屋 · 服务启动中…'
      return
    }
    if ($now -ge $script:nextSvcRestart) {
      $script:nextSvcRestart = $now.AddSeconds(120)
      Restart-Service -Name $SvcQuote -Force -ErrorAction SilentlyContinue
      $script:svcDown = $true
      $notify.Text = '米奇妙妙屋 · 服务重启中…'
    }
    return
  }

  # 上一轮已点火，还在 45 秒观察窗口内：继续等，别重复启动
  if ($script:svcDeadline -ne [datetime]::MinValue) {
    if ($now -lt $script:svcDeadline) { return }
    $script:svcDeadline = [datetime]::MinValue
    $script:failCount++
    $notify.Text = '米奇妙妙屋 · 启动失败 ' + $script:failCount + '/3'
  }

  if ($script:failCount -ge 3) {
    $watch.Stop()
    $script:svcStopped = $true
    $notify.Text = '米奇妙妙屋 · 已停止（需手动检查）'
    Show-Balloon '米奇妙妙屋' '连续 3 次启动失败，已停止自动重试。请检查数据库或磁盘后再启动。' 'Error'
    return
  }

  if (Start-ServerAsync) {
    $script:svcDown = $true
    $script:svcDeadline = $now.AddSeconds(45)
    $notify.Text = '米奇妙妙屋 · 启动中…'
  } else {
    $script:failCount++
  }
})
$watch.Start()

[System.Windows.Forms.Application]::Run()

# 释放自绘图标句柄
try { if ($script:hIcon) { [void][TrayNative.IconHelper]::DestroyIcon($script:hIcon) } } catch { }
