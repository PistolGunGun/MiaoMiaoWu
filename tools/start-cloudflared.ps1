# 米奇妙妙屋 cloudflared quick tunnel 启动脚本
# 作用：把本机 8080 端口暴露成公网 URL，无需注册 Cloudflare 账号
# 用法：双击运行，或在 launcher.ps1 里调用
# 注意：cloudflared.exe 必须放在 tools\ 目录下

param([switch]$InstallAutoStart)

$ErrorActionPreference = 'SilentlyContinue'

$root    = Split-Path $PSScriptRoot -Parent
$exe     = Join-Path $PSScriptRoot 'cloudflared.exe'
$logDir  = Join-Path $root 'logs'
$logFile = Join-Path $logDir 'cloudflared.log'
$errFile = Join-Path $logDir 'cloudflared.err.log'

if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }

# ── 自检：cloudflared.exe 在不在 ──
if (-not (Test-Path $exe)) {
    Write-Host ""
    Write-Host "❌ 找不到 cloudflared.exe"
    Write-Host ""
    Write-Host "请用浏览器（推荐 Chrome/Edge）打开下面链接下载："
    Write-Host ""
    Write-Host "  https://github.com/cloudflare/cloudflared/releases/latest"
    Write-Host ""
    Write-Host "下载 cloudflared-windows-amd64.exe (约 53MB)"
    Write-Host "下载完后把它重命名为 cloudflared.exe"
    Write-Host "放到: $exe"
    Write-Host ""
    Write-Host "放好后重新运行本脚本就行。"
    Write-Host ""
    pause
    exit 1
}

# ── 停掉可能残留的旧 tunnel ──
Get-Process cloudflared -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Milliseconds 500

# ── 启动 quick tunnel（不需要账号，立刻出 URL）──
Write-Host "=========================================="
Write-Host "  Cloudflare Quick Tunnel 正在启动..."
Write-Host "  本地服务: http://localhost:8080"
Write-Host "=========================================="
Write-Host ""
Write-Host "Tunnel URL 出现后会显示在下面，复制给手机就能访问。"
Write-Host "Ctrl+C 可以停止隧道。"
Write-Host ""

& $exe tunnel --url http://localhost:8080 --no-autoupdate --protocol http2 1>$logFile 2>$errFile
