@echo off
chcp 65001 >nul
cd /d %~dp0
echo ============================================
echo   骨骼识别推理服务 (FastAPI + MediaPipe)
echo   端口: 8767  （按 Ctrl+C 停止）
echo ============================================
python -m uvicorn app:app --host 0.0.0.0 --port 8767
pause