@echo off
rem 停止 Deep Agents UI 前后端服务（按端口结束进程）
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":2024" ^| findstr "LISTENING"') do taskkill /pid %%a /f /t
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":3000" ^| findstr "LISTENING"') do taskkill /pid %%a /f /t
echo 服务已停止
pause