@echo off
title Flamboyant Plastik - Start All Services
echo ========================================
echo Starting Flamboyant Plastik System
echo ========================================
echo.
cd /d "%~dp0"

echo [1/2] Starting Backend Server...
start "Backend Server" cmd /k "node server/index.js"
timeout /t 3 /nobreak >nul

echo [2/2] Starting Frontend (React)...
cd client
start "React Client" cmd /k "npm start"
cd ..

echo.
echo ========================================
echo Both servers are starting...
echo ========================================
echo.
echo Backend: http://localhost:5000
echo Frontend: http://localhost:3000
echo.
echo Press any key to exit (servers will keep running)...
pause >nul

