@echo off
rem 启动 Deep Agents UI 前后端服务
rem 后端：G:\DeepAgents 中的 LangGraph agent（graph_id = agent），端口 2024
rem 前端：G:\DeepAgentsUi 中的 Next.js，端口 3000

start "DeepAgents-Backend" /min cmd /c "cd /d G:\DeepAgents && G:\DeepAgents\.venv\Scripts\langgraph.exe dev --port 2024 --no-browser --no-reload > G:\DeepAgentsUi\_logs\langgraph.out.log 2>&1"
timeout /t 5 /nobreak >nul
start "DeepAgents-Frontend" /min cmd /c "cd /d G:\DeepAgentsUi && npm run dev -- --port 3000 > G:\DeepAgentsUi\_logs\web.out.log 2>&1"

echo.
echo 服务启动中，请稍候约 20 秒后访问: http://localhost:3000
echo 后端 API: http://127.0.0.1:2024  (Assistant ID: agent)
echo.
pause