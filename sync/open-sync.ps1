param([int]$InstallWaitSeconds = 180)

$ErrorActionPreference = 'SilentlyContinue'

$root = Split-Path $PSScriptRoot -Parent
$extDir = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'extension')).TrimEnd('\')
$api = 'http://127.0.0.1:8080'

function Test-Service {
    try {
        Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 "$api/api/health" | Out-Null
        return $true
    } catch {
        return $false
    }
}

function Wait-Service([int]$seconds) {
    for ($i = 0; $i -lt $seconds; $i++) {
        if (Test-Service) { return $true }
        Start-Sleep -Seconds 1
    }
    return (Test-Service)
}

function Find-JstExtension {
    $data = Join-Path $env:LOCALAPPDATA 'Microsoft\Edge\User Data'
    if (-not (Test-Path $data)) { return $null }

    $profiles = Get-ChildItem $data -Directory | Where-Object {
        $_.Name -eq 'Default' -or $_.Name -like 'Profile *'
    }
    foreach ($profile in $profiles) {
        foreach ($name in @('Secure Preferences', 'Preferences')) {
            $file = Join-Path $profile.FullName $name
            if (-not (Test-Path $file)) { continue }
            try { $json = Get-Content $file -Raw -Encoding UTF8 | ConvertFrom-Json } catch { continue }
            $settings = $json.extensions.settings
            if (-not $settings) { continue }
            foreach ($prop in $settings.PSObject.Properties) {
                $item = $prop.Value
                if (-not $item.path) { continue }
                $path = [System.IO.Path]::GetFullPath([string]$item.path).TrimEnd('\')
                if ($path -ieq $extDir) {
                    return [pscustomobject]@{ Id = $prop.Name; State = $item.state; Profile = $profile.Name }
                }
            }
        }
    }
    return $null
}

Write-Host '========================================'
Write-Host '  聚水潭同步：采购价 / 库存'
Write-Host '========================================'
Write-Host ''

# 1. 确保报价系统服务在运行（只启动本系统服务，不启动任何浏览器）
if (-not (Test-Service)) {
    $exe = Join-Path $root 'publish\QuoteSystem.exe'
    if (-not (Test-Path $exe)) {
        Write-Host '[错误] 未找到 publish\QuoteSystem.exe，请先双击「启动系统.bat」。'
        exit 1
    }
    Write-Host '正在启动报价系统服务…'
    Start-Process -FilePath $exe -WorkingDirectory (Join-Path $root 'publish')
    if (-not (Wait-Service 20)) {
        Write-Host '[错误] 报价系统服务没有启动成功，请先双击「启动系统.bat」确认能正常启动。'
        exit 1
    }
}
Write-Host '[OK] 报价系统服务已就绪。'

# 2. 检查扩展是否已安装
$ext = Find-JstExtension

if ($ext -and $ext.State -ne 0) {
    Write-Host "已找到同步扩展（$($ext.Profile)）。"
    exit 0
}

if ($ext -and $ext.State -eq 0) {
    Write-Host '[提示] 同步扩展现在是停用状态，请在地址栏打开 edge://extensions 把它启用后再运行本脚本。'
    exit 1
}

# 3. 未安装：只给文字步骤，不打开任何窗口
Write-Host ''
Write-Host '[首次使用] 需要先安装一次同步扩展（只装这一次，以后不用再装）：'
Write-Host '  1) 在浏览器地址栏输入 edge://extensions 并回车'
Write-Host '  2) 打开页面左下角的「开发人员模式」'
Write-Host '  3) 点「加载解压缩的扩展」'
Write-Host "  4) 选择目录：$extDir"
Write-Host '  5) 装好后回到本窗口，脚本会自动继续'
Write-Host ''

$deadline = [DateTime]::Now.AddSeconds($InstallWaitSeconds)
while ([DateTime]::Now -lt $deadline) {
    Start-Sleep -Seconds 3
    $ext = Find-JstExtension
    if ($ext) { break }
}

if (-not $ext) {
    Write-Host '还没有检测到扩展。按上面的步骤装好后，重新双击「同步聚水潭.bat」。'
    exit 1
}

Write-Host '扩展已安装，准备就绪。'
