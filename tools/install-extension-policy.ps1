# 写入 Edge 企业策略：强制安装并自动更新聚水潭同步扩展
# 需要管理员权限；扩展 ID 默认读取 sync\extension-id.txt（由 pack-extension.ps1 生成）

param(
  [string]$Id = '',
  [string]$UpdateUrl = 'http://127.0.0.1:8080/ext/update.xml'
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path $PSScriptRoot -Parent

if (-not $Id) {
  $idFile = Join-Path $Root 'sync\extension-id.txt'
  if (Test-Path $idFile) { $Id = (Get-Content $idFile -Raw).Trim() }
}
if ($Id -notmatch '^[a-p]{32}$') { throw '扩展 ID 无效，请先运行 tools\pack-extension.ps1 打包扩展。' }

$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw '需要管理员权限：请右键以管理员身份运行 PowerShell 后再执行本脚本。'
}

$key = 'HKLM:\SOFTWARE\Policies\Microsoft\Edge\ExtensionInstallForcelist'
if (-not (Test-Path $key)) { New-Item -Path $key -Force | Out-Null }
Set-ItemProperty -Path $key -Name '1' -Value "$Id;$UpdateUrl" -Type String

Write-Host '已写入 Edge 企业策略：' -ForegroundColor Green
Get-ItemProperty -Path $key | Select-Object -Property '1' | Format-List
Write-Host "扩展 ID：$Id"
Write-Host "更新地址：$UpdateUrl"
Write-Host ''
Write-Host '请完全退出 Edge 后重新打开；扩展会被自动安装并按 update.xml 自动更新。'
