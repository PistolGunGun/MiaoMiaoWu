# 注册「聚水潭自动同步」计划任务：每天 08:00–20:00 每小时静默同步一次
# 用法：
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\install-auto-sync.ps1
#   自定义时间：... -Times '09:30','15:00'
#   删除任务：  ... -Remove

param(
  [string[]]$Times = @('08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00',
                       '15:00', '16:00', '17:00', '18:00', '19:00', '20:00'),
  [switch]$Remove
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path $PSScriptRoot -Parent
$TaskName = '聚水潭自动同步'

if ($Remove) {
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
  Write-Host '已删除计划任务「聚水潭自动同步」。' -ForegroundColor Yellow
  exit 0
}

$vbs = Join-Path $PSScriptRoot 'sync-auto.vbs'
if (-not (Test-Path $vbs)) { throw '缺少 tools\sync-auto.vbs。' }

$node = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
if (-not $node) { throw '未找到 node.exe，请确认 Node.js 已安装并加入 PATH。' }

$action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument "`"$vbs`"" -WorkingDirectory $Root

$triggers = @()
foreach ($t in $Times) {
  $at = [datetime]::ParseExact($t, 'HH:mm', $null)
  $triggers += New-ScheduledTaskTrigger -Daily -At $at
}

$settings = New-ScheduledTaskSettingsSet `
  -MultipleInstances IgnoreNew `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 20) `
  -StartWhenAvailable `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries

$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $triggers -Settings $settings -Principal $principal -Force | Out-Null

$task = Get-ScheduledTask -TaskName $TaskName
$info = Get-ScheduledTaskInfo -TaskName $TaskName

Write-Host ''
Write-Host '已注册计划任务：' -ForegroundColor Green
$task | Select-Object TaskName, State | Format-Table -AutoSize
Write-Host ("每天运行时间：" + ($Times -join '、'))
Write-Host ("下一次运行：" + $info.NextRunTime)
Write-Host ''
Write-Host '说明：需要保持电脑开机且聚水潭在 Edge 中处于登录状态；'
Write-Host '      同步日志见 logs\sync-run.log 与 logs\sync-bat.log。'
