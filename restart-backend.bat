@echo off
title Restart Backend - CV. Flamboyant Plastik
cd /d "%~dp0"

echo ========================================
echo   Restart Backend Server
echo   CV. Flamboyant Plastik
echo ========================================
echo.

set "PORT=5000"
if exist ".env" (
  for /f "usebackq tokens=1,* delims==" %%A in (`findstr /b /i "PORT=" ".env" 2^>nul`) do (
    set "PORT=%%B"
  )
)

echo [1/2] Menghentikan proses di port %PORT%...
set "KILLED=0"
for /f "tokens=5" %%P in ('netstat -ano ^| findstr /r ":%PORT% .*LISTENING"') do (
  taskkill /F /PID %%P >nul 2>&1
  if not errorlevel 1 set "KILLED=1"
)

if "%KILLED%"=="1" (
  echo       Backend lama berhasil dihentikan.
) else (
  echo       Tidak ada backend yang berjalan di port %PORT%.
)

echo.
echo [2/2] Menjalankan backend...
timeout /t 2 /nobreak >nul
echo.

if not exist "node_modules\" (
  echo node_modules belum ada. Jalankan: npm install
  pause
  exit /b 1
)

npm run server

if errorlevel 1 (
  echo.
  echo Gagal menjalankan backend.
  pause
  exit /b 1
)
