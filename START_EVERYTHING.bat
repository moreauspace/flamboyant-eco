@echo off
title Flamboyant Plastik - Auto Start Everything
color 0A
cd /d "%~dp0"

cls
echo.
echo ================================================================
echo       FLAMBOYANT PLASTIK - AUTO START ALL SERVICES
echo ================================================================
echo.

REM Check Node.js
echo [1/4] Checking Node.js...
node --version >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Node.js is not installed or not in PATH!
    echo Please install Node.js first: https://nodejs.org
    echo.
    pause
    exit /b 1
)
node --version
echo [OK] Node.js found
echo.

REM Check/Install dependencies
echo [2/4] Checking dependencies...
if not exist "node_modules\" (
    echo [INFO] Backend dependencies not found. Installing...
    call npm install
    if %ERRORLEVEL% NEQ 0 (
        echo [ERROR] Failed to install backend dependencies!
        pause
        exit /b 1
    )
    echo [OK] Backend dependencies installed
) else (
    echo [OK] Backend dependencies found
)

if not exist "client\node_modules\" (
    echo [INFO] Frontend dependencies not found. Installing...
    cd client
    call npm install
    if %ERRORLEVEL% NEQ 0 (
        echo [ERROR] Failed to install frontend dependencies!
        cd ..
        pause
        exit /b 1
    )
    cd ..
    echo [OK] Frontend dependencies installed
) else (
    echo [OK] Frontend dependencies found
)
echo.

REM Check database
echo [3/4] Checking database...
if not exist "server\database\flamboyant.db" (
    echo [INFO] Database not found. It will be created automatically when server starts.
) else (
    echo [OK] Database found
)
echo.

REM Start services
echo [4/4] Starting all services...
echo.
echo ================================================================
echo          Starting Backend Server + Frontend Client
echo ================================================================
echo.
echo Backend:  http://localhost:5000
echo Frontend: http://localhost:3000
echo.
echo Services will start in a new window.
echo You can close this window after they start.
echo.
echo Starting in 3 seconds...
timeout /t 3 /nobreak >nul

REM Start using npm run dev (concurrently)
start "Flamboyant - Server + Client" cmd /k "npm run dev"

echo.
echo ================================================================
echo          Services Starting...
echo ================================================================
echo.
echo Both services are starting in a new window.
echo.
echo Please wait for:
echo   - Backend:  http://localhost:5000/api/health
echo   - Frontend: http://localhost:3000
echo.
echo The browser should open automatically for the frontend.
echo.
echo You can close this window now.
echo.
timeout /t 5 /nobreak >nul
