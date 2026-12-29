@echo off
chcp 65001 >nul
title 发布米奇妙妙屋
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\publish.ps1" %*
echo.
pause
