@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title 同步聚水潭
echo.
echo 提示：本窗口会自动读取聚水潭数据，请保持打开。
echo       读取完成后如有变动，会提示「需要人工确认」，确认后才会写入；
echo       取消则本次不写入。
echo.
set "BLOG=%~dp0logs\sync-bat.log"
if not exist "%~dp0logs" mkdir "%~dp0logs"
echo [%date% %time%] bat start >> "%BLOG%"

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0sync\open-sync.ps1"
set "RC=%errorlevel%"
echo [%date% %time%] open-sync exit=%RC% >> "%BLOG%"
if %RC% neq 0 (
  echo.
  pause
  exit /b 1
)

REM ── 提前启动一个后台 VBScript 抢焦点 ──────────────────
REM Node 还在等待浏览器时，Edge 持有前台锁；数据回来后 Edge 释放，
REM 后台 VBScript 每隔 500ms 就尝试一次，确保 bat 窗口在数据到位时能被激活。
REM 用 PowerShell 生成 UTF-16(LE) 编码的 VBScript，避免中文乱码。
set "FOCUS_VBS=%temp%\focus_jst.vbs"
powershell -NoProfile -Command "$t=[char]0x540C+[char]0x6B65+[char]0x805A+[char]0x6C34+[char]0x6F6D; $s = 'Set ws = CreateObject("WScript.Shell")' + [Environment]::NewLine + 'for i = 1 to 80' + [Environment]::NewLine + '  ws.AppActivate "' + $t + '"' + [Environment]::NewLine + '  WScript.Sleep 500' + [Environment]::NewLine + 'next'; [IO.File]::WriteAllText('%FOCUS_VBS%', $s, [Text.Encoding]::Unicode)"
start "" /min cscript //nologo "%FOCUS_VBS%"

node "%~dp0sync\jst-sync.js" %*
set "RC=%errorlevel%"
echo [%date% %time%] node exit=%RC% >> "%BLOG%"
echo.
echo [%date% %time%] pause >> "%BLOG%"
echo 同步结束。请按任意键关闭本窗口。
pause >nul
echo [%date% %time%] end >> "%BLOG%"
