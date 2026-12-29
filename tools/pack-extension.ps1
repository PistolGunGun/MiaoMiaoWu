# 打包聚水潭同步扩展为 CRX，并生成 Edge 企业策略用的 update.xml
# 首次运行会生成 sync\extension-key.pem（务必保留，换掉会变成新的扩展 ID）
# 之后每次同步只需重跑本脚本，Edge 会按 update.xml 自动升级

$ErrorActionPreference = 'Stop'

$Root = Split-Path $PSScriptRoot -Parent
$Ext  = Join-Path $Root 'sync\extension'
$Key  = Join-Path $Root 'sync\extension-key.pem'
$Out  = Join-Path $Root 'wwwroot\ext'
$Crx  = Join-Path $Root 'sync\extension.crx'

$edge = @(
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1

if (-not $edge) { throw '没有找到 Edge 或 Chrome，无法打包扩展。' }
if (-not (Test-Path (Join-Path $Ext 'manifest.json'))) { throw 'sync\extension\manifest.json 不存在。' }

Remove-Item $Crx -Force -ErrorAction SilentlyContinue
$packArgs = @("--pack-extension=$Ext")
if (Test-Path $Key) { $packArgs += "--pack-extension-key=$Key" }

Write-Host "使用浏览器：$edge"
Write-Host '正在打包扩展…'
Start-Process -FilePath $edge -ArgumentList $packArgs -Wait

if (-not (Test-Path $Crx)) { throw '打包失败：没有生成 sync\extension.crx（请先完全退出 Edge 后重试）。' }

$pem = Join-Path $Root 'sync\extension.pem'
if (Test-Path $pem) { Move-Item $pem $Key -Force }
if (-not (Test-Path $Key)) { throw '打包后没有找到私钥 extension.pem，无法计算扩展 ID。' }

$version = (Get-Content (Join-Path $Ext 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
$id = (node (Join-Path $PSScriptRoot 'extension-id.js') $Key).Trim()
if ($id -notmatch '^[a-p]{32}$') { throw "扩展 ID 计算失败：$id" }

New-Item -ItemType Directory -Path $Out -Force | Out-Null
Copy-Item $Crx (Join-Path $Out 'quote-sync.crx') -Force

$updateXml = @"
<?xml version='1.0' encoding='UTF-8'?>
<gupdate xmlns='http://www.google.com/update2/response' protocol='2.0'>
  <app appid='$id'>
    <updatecheck codebase='http://127.0.0.1:8080/ext/quote-sync.crx' version='$version' />
  </app>
</gupdate>
"@
[System.IO.File]::WriteAllText((Join-Path $Out 'update.xml'), $updateXml, (New-Object System.Text.UTF8Encoding($false)))
Set-Content -Path (Join-Path $Root 'sync\extension-id.txt') -Value $id -Encoding ASCII

Write-Host ''
Write-Host "打包完成：v$version" -ForegroundColor Green
Write-Host "扩展 ID：$id"
Write-Host '已生成：'
Write-Host '  wwwroot\ext\quote-sync.crx'
Write-Host '  wwwroot\ext\update.xml'
Write-Host ''
Write-Host '下一步：运行 tools\install-extension-policy.ps1（管理员）写入 Edge 企业策略，'
Write-Host '然后执行「发布系统.bat」把这些文件发布到 publish，再重启 Edge。'
