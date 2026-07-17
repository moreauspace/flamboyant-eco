@echo off
title Flamboyant Plastik - All-in-One Launcher
color 0A
cd /d "%~dp0"

:MAIN_MENU
cls
echo.
echo ================================================================
echo          FLAMBOYANT PLASTIK - ALL-IN-ONE LAUNCHER
echo ================================================================
echo.
echo  [1] Start Everything (Server + Client) - RECOMMENDED
echo  [2] Start Backend Server Only
echo  [3] Start Frontend Client Only
echo  [4] Open SQL Access Tool
echo  [5] Check Server Status
echo  [6] Install Dependencies
echo  [7] Exit
echo.
echo ================================================================
echo.
set /p choice="Select option (1-7): "

if "%choice%"=="1" goto START_ALL
if "%choice%"=="2" goto START_SERVER
if "%choice%"=="3" goto START_CLIENT
if "%choice%"=="4" goto SQL_ACCESS
if "%choice%"=="5" goto CHECK_STATUS
if "%choice%"=="6" goto INSTALL_DEPS
if "%choice%"=="7" goto EXIT

echo Invalid choice! Please select 1-7.
timeout /t 2 /nobreak >nul
goto MAIN_MENU

:START_ALL
cls
echo.
echo ================================================================
echo          Starting All Services...
echo ================================================================
echo.
echo Checking prerequisites...
echo.

REM Check Node.js
node --version >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Node.js is not installed or not in PATH!
    echo Please install Node.js first.
    echo.
    pause
    goto MAIN_MENU
)

echo [OK] Node.js found
node --version

REM Check if dependencies are installed
if not exist "node_modules\" (
    echo.
    echo [WARNING] Dependencies not installed!
    echo Installing dependencies first...
    call :INSTALL_DEPS_SILENT
)

if not exist "client\node_modules\" (
    echo.
    echo [WARNING] Client dependencies not installed!
    echo Installing client dependencies...
    cd client
    call npm install
    cd ..
)

echo.
echo ================================================================
echo          Starting Backend Server and Frontend Client
echo ================================================================
echo.
echo Backend will run on: http://localhost:5000
echo Frontend will run on: http://localhost:3000
echo.
echo Starting in 3 seconds...
timeout /t 3 /nobreak >nul

REM Use npm run dev which uses concurrently
echo.
echo [INFO] Starting both services using npm run dev...
echo [INFO] This will open in a new window. You can close this window.
echo.
start "Flamboyant - Server + Client" cmd /k "npm run dev"

echo.
echo ================================================================
echo          Services Starting...
echo ================================================================
echo.
echo Both services are starting in a new window.
echo.
echo Please wait for:
echo   - Backend: http://localhost:5000/api/health
echo   - Frontend: http://localhost:3000
echo.
echo The browser should open automatically for the frontend.
echo.
echo Press any key to return to menu...
pause >nul
goto MAIN_MENU

:START_SERVER
cls
echo.
echo ================================================================
echo          Starting Backend Server Only
echo ================================================================
echo.

REM Check Node.js
node --version >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Node.js is not installed!
    pause
    goto MAIN_MENU
)

echo [OK] Node.js found
echo.
echo Starting backend server on port 5000...
echo.
echo Server will run in a new window.
echo You can close this window after server starts.
echo.
timeout /t 2 /nobreak >nul

start "Flamboyant - Backend Server" cmd /k "node server/index.js"

echo.
echo Backend server is starting...
echo Check: http://localhost:5000/api/health
echo.
pause
goto MAIN_MENU

:START_CLIENT
cls
echo.
echo ================================================================
echo          Starting Frontend Client Only
echo ================================================================
echo.

REM Check Node.js
node --version >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Node.js is not installed!
    pause
    goto MAIN_MENU
)

REM Check if client dependencies are installed
if not exist "client\node_modules\" (
    echo [WARNING] Client dependencies not installed!
    echo Installing now...
    cd client
    call npm install
    cd ..
)

echo.
echo Starting React frontend on port 3000...
echo.
echo Frontend will run in a new window.
echo You can close this window after frontend starts.
echo.
timeout /t 2 /nobreak >nul

cd client
start "Flamboyant - React Client" cmd /k "npm start"
cd ..

echo.
echo Frontend is starting...
echo Check: http://localhost:3000
echo.
echo NOTE: Make sure backend server is running on port 5000!
echo.
pause
goto MAIN_MENU

:SQL_ACCESS
cls
echo.
echo ================================================================
echo          Opening SQL Access Tool
echo ================================================================
echo.

REM Check Node.js
node --version >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Node.js is not installed!
    pause
    goto MAIN_MENU
)

REM Check if database exists
if not exist "server\database\flamboyant.db" (
    echo [WARNING] Database not found!
    echo Please start the server first to create the database.
    echo.
    pause
    goto MAIN_MENU
)

echo.
echo Opening SQL Access Tool...
echo.
echo This will open in a new window.
echo.
timeout /t 2 /nobreak >nul

start "Flamboyant - SQL Access" cmd /k "node server/database/sql-access.js"

echo.
echo SQL Access Tool is opening...
echo.
pause
goto MAIN_MENU

:CHECK_STATUS
cls
echo.
echo ================================================================
echo          Checking Server Status
echo ================================================================
echo.

REM Check if Node.js is installed
node --version >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [X] Node.js: NOT INSTALLED
    echo.
    pause
    goto MAIN_MENU
) else (
    echo [OK] Node.js: INSTALLED
    node --version
)

echo.

REM Check if dependencies are installed
if exist "node_modules\" (
    echo [OK] Backend dependencies: INSTALLED
) else (
    echo [X] Backend dependencies: NOT INSTALLED
)

if exist "client\node_modules\" (
    echo [OK] Frontend dependencies: INSTALLED
) else (
    echo [X] Frontend dependencies: NOT INSTALLED
)

echo.

REM Check if database exists
if exist "server\database\flamboyant.db" (
    echo [OK] Database: EXISTS
    for %%A in ("server\database\flamboyant.db") do echo      Size: %%~zA bytes
) else (
    echo [X] Database: NOT FOUND (will be created on first server start)
)

echo.

REM Check if server is running (port 5000)
echo Checking if backend server is running on port 5000...
curl -s http://localhost:5000/api/health >nul 2>&1
if %ERRORLEVEL% EQU 0 (
    echo [OK] Backend Server: RUNNING on http://localhost:5000
) else (
    echo [X] Backend Server: NOT RUNNING
)

echo.

REM Check if frontend is running (port 3000)
echo Checking if frontend is running on port 3000...
curl -s http://localhost:3000 >nul 2>&1
if %ERRORLEVEL% EQU 0 (
    echo [OK] Frontend: RUNNING on http://localhost:3000
) else (
    echo [X] Frontend: NOT RUNNING
)

echo.
echo ================================================================
echo.
pause
goto MAIN_MENU

:INSTALL_DEPS
cls
echo.
echo ================================================================
echo          Installing Dependencies
echo ================================================================
echo.
echo This will install all dependencies for backend and frontend.
echo This may take a few minutes...
echo.
set /p confirm="Continue? (Y/N): "
if /i not "%confirm%"=="Y" goto MAIN_MENU

echo.
echo [1/2] Installing backend dependencies...
call npm install
if %ERRORLEVEL% NEQ 0 (
    echo.
    echo [ERROR] Failed to install backend dependencies!
    pause
    goto MAIN_MENU
)

echo.
echo [2/2] Installing frontend dependencies...
cd client
call npm install
if %ERRORLEVEL% NEQ 0 (
    echo.
    echo [ERROR] Failed to install frontend dependencies!
    cd ..
    pause
    goto MAIN_MENU
)
cd ..

echo.
echo ================================================================
echo          Dependencies Installed Successfully!
echo ================================================================
echo.
pause
goto MAIN_MENU

:INSTALL_DEPS_SILENT
echo Installing backend dependencies...
call npm install >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Failed to install backend dependencies!
    return
)
echo [OK] Backend dependencies installed
goto :eof

:EXIT
cls
echo.
echo ================================================================
echo          Thank you for using Flamboyant Launcher!
echo ================================================================
echo.
echo NOTE: If you started any services, they are still running.
echo Close their windows to stop them.
echo.
timeout /t 2 /nobreak >nul
exit
