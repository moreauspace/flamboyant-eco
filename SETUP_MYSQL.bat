@echo off
title Flamboyant - Setup MySQL / phpMyAdmin
color 0B
cd /d "%~dp0"

cls
echo.
echo ================================================================
echo       SETUP DATABASE MYSQL (phpMyAdmin)
echo ================================================================
echo.

if not exist ".env" (
    echo [1/4] Membuat file .env dari .env.example ...
    copy /Y ".env.example" ".env" >nul
    echo [OK] File .env dibuat. Edit jika password MySQL bukan kosong.
) else (
    echo [1/4] File .env sudah ada.
)
echo.

echo [2/4] Cek Node.js...
node --version >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Node.js tidak ditemukan!
    pause
    exit /b 1
)
echo [OK] Node.js siap
echo.

echo [3/4] Inisialisasi schema MySQL + migrasi data SQLite...
echo       Pastikan MySQL/XAMPP sudah berjalan!
echo.
call npm run migrate-to-mysql -- --init-schema
if %ERRORLEVEL% NEQ 0 (
    echo.
    echo [ERROR] Migrasi gagal. Alternatif manual:
    echo   1. Buka phpMyAdmin
    echo   2. Import file: server\database\flamboyant_mysql.sql
    echo   3. Jalankan: npm run migrate-to-mysql
    pause
    exit /b 1
)
echo.

echo [4/4] Setup selesai!
echo.
echo ================================================================
echo   Semua data sekarang tersimpan di MySQL (phpMyAdmin)
echo   Database: flamboyant
echo.
echo   Jalankan aplikasi: START_EVERYTHING.bat
echo   Cek koneksi: http://localhost:5000/api/health
echo ================================================================
echo.
pause
