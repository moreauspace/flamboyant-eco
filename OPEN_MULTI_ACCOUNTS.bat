@echo off
echo ========================================
echo Multi-Account Test Launcher
echo CV. Flamboyant Plastik
echo ========================================
echo.
echo Choose an option:
echo 1. Open React test page (recommended)
echo 2. Open standalone HTML page
echo.
set /p choice="Enter choice (1 or 2): "

if "%choice%"=="1" (
    echo.
    echo Opening React test page at http://localhost:3000/test-accounts
    echo Make sure React dev server is running!
    echo.
    start "" "http://localhost:3000/test-accounts"
) else if "%choice%"=="2" (
    echo.
    echo Opening standalone HTML test launcher...
    echo.
    cd /d "%~dp0"
    start "" "test-multi-accounts.html"
) else (
    echo Invalid choice. Opening React test page by default...
    start "" "http://localhost:3000/test-accounts"
)

echo.
echo Test launcher opened!
echo.
echo Make sure:
echo 1. Backend server is running on port 5000
echo 2. Frontend (React) is running on port 3000
echo.
pause
