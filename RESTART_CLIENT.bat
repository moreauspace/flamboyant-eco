@echo off
title Restart React Client
echo ========================================
echo Restarting React Development Server...
echo ========================================
echo.
echo Stopping any running React servers...
taskkill /F /IM node.exe /FI "WINDOWTITLE eq *react-scripts*" 2>nul
timeout /t 2 /nobreak >nul
echo.
echo Starting React dev server...
cd /d "%~dp0client"
call npm start
pause

