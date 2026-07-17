@echo off
title Flamboyant Plastik Server
echo ========================================
echo Starting Flamboyant Plastik Server...
echo ========================================
cd /d "%~dp0"
echo.
echo Checking Node.js...
node --version
echo.
echo Starting server on port 5000...
echo.
node server/index.js
if %ERRORLEVEL% NEQ 0 (
    echo.
    echo ========================================
    echo ERROR: Server failed to start!
    echo ========================================
    echo.
    echo Possible issues:
    echo 1. Port 5000 is already in use
    echo 2. Database initialization failed
    echo 3. Missing dependencies - run: npm install
    echo.
    pause
)
