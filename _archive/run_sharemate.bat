@echo off
echo ==========================================
echo          Starting Sharemate Application
echo ==========================================
echo.
echo Starting Flask Backend...
start cmd /k "echo Starting Flask Backend... && cd backend && python app.py"

echo Starting React Frontend...
start cmd /k "echo Starting React Frontend... && cd frontend && npm run dev"

echo.
echo ==========================================
echo Sharemate is starting!
echo.
echo Backend running on:  http://127.0.0.1:5000
echo Frontend running on: http://localhost:5173
echo.
echo PLEASE USE http://localhost:5173 TO ACCESS THE APP
echo ==========================================
echo.
pause
