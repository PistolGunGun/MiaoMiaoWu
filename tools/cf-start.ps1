# 极简 cloudflared 启动脚本
# 永远不退出（cloudflared 一直活着）
# 输出到 cf-daemon.out.txt，launcher.ps1 轮询读文件拿 URL

$exe = Join-Path (Split-Path -Parent $PSScriptRoot) 'tools\cloudflared.exe'
if (-not (Test-Path $exe)) {
  # 兜底：如果 tools 里没有，再试 Program Files
  $exe = "C:\Program Files (x86)\cloudflared\cloudflared.exe"
}
$root = Split-Path -Parent $PSScriptRoot
$OutFile = Join-Path $root "logs\cf-daemon.out.txt"
$UrlFile = Join-Path $root "logs\tunnel-url.txt"

# 清旧文件
Remove-Item $OutFile -Force -ErrorAction SilentlyContinue
Remove-Item $UrlFile -Force -ErrorAction SilentlyContinue

# 启动 cloudflared，前台 run，stdout+stderr 写文件
# 注意：Out-File 用 utf8 防止中文编码问题
& $exe tunnel --url http://localhost:8080 --no-autoupdate --protocol http2 2>&1 | Out-File -FilePath $OutFile -Encoding UTF8
