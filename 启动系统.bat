@echo off
chcp 65001 >nul
title 米奇妙妙屋
cd /d "%~dp0"

echo ========================================
echo   米奇妙妙屋 正在启动
echo   浏览器访问：http://localhost:8080
echo   同事访问：  http://本机IP:8080
echo   数据目录：  %~dp0publish\App_Data
echo   关闭此窗口即停止服务
echo ========================================
echo.

rem 服务已在运行：直接打开登录页，不重复启动
powershell -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 http://127.0.0.1:8080/api/health | Out-Null; exit 0 } catch { exit 1 }"
if not errorlevel 1 (
    echo 米奇妙妙屋已经在运行，正在打开登录页...
    start "" "http://localhost:8080"
    timeout /t 3 >nul
    exit /b 0
)

if not exist "%~dp0publish\QuoteSystem.exe" (
    echo 未找到 publish 目录，改为源码方式启动...
    start "" /b powershell -NoProfile -WindowStyle Hidden -Command "for($i=0;$i -lt 60;$i++){ try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 http://127.0.0.1:8080/api/health | Out-Null; Start-Process 'http://localhost:8080'; break } catch { Start-Sleep -Seconds 1 } }"
    dotnet run --project "%~dp0QuoteSystem.csproj"
    goto :end
)

rem 后台等待服务就绪后自动打开登录页
start "" /b powershell -NoProfile -WindowStyle Hidden -Command "for($i=0;$i -lt 40;$i++){ try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 http://127.0.0.1:8080/api/health | Out-Null; Start-Process 'http://localhost:8080'; break } catch { Start-Sleep -Seconds 1 } }"

pushd "%~dp0publish"
QuoteSystem.exe
popd

:end
echo.
echo 服务已停止。
echo 若上方提示端口被占用或程序无法启动，请检查 8080 端口是否被其它程序占用，或被安全软件拦截。
echo 按任意键关闭窗口。
pause >nul
