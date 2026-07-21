@echo off
setlocal EnableDelayedExpansion
title Flamboyant Plastik - Local Dev (no GitHub pull)
color 0A
cd /d "%~dp0"

cls
echo.
echo ================================================================
echo       FLAMBOYANT PLASTIK - LOCAL DEV
echo ================================================================
echo.
echo   Mode: Development (tanpa pull GitHub)
echo   Backend : http://localhost:5000
echo   Frontend: http://localhost:3000
echo.
echo   Cocok untuk cek perubahan lokal sebelum push.
echo.

REM Cek Node.js
echo [1/4] Checking Node.js...
node --version >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Node.js tidak ditemukan. Install: https://nodejs.org
    pause
    exit /b 1
)
node --version
echo [OK] Node.js found
echo.

REM Dependencies
echo [2/4] Checking dependencies...
if not exist "node_modules\" (
    echo [INFO] Installing backend dependencies...
    call npm install
    if %ERRORLEVEL% NEQ 0 (
        echo [ERROR] Gagal install backend dependencies.
        pause
        exit /b 1
    )
) else (
    echo [OK] Backend dependencies found
)

if not exist "client\node_modules\" (
    echo [INFO] Installing frontend dependencies...
    cd client
    call npm install
    if %ERRORLEVEL% NEQ 0 (
        echo [ERROR] Gagal install frontend dependencies.
        cd ..
        pause
        exit /b 1
    )
    cd ..
) else (
    echo [OK] Frontend dependencies found
)
echo.

REM Database / MySQL (jika .env MySQL)
echo [3/4] Checking database...
if exist ".env" (
    findstr /I "DB_TYPE=mysql DB_HOST=" .env >nul 2>&1
    if %ERRORLEVEL% EQU 0 (
        powershell -NoProfile -Command "try { $c = New-Object Net.Sockets.TcpClient; $c.Connect('127.0.0.1',3306); $c.Close(); exit 0 } catch { exit 1 }" >nul 2>&1
        if !ERRORLEVEL! NEQ 0 (
            echo [INFO] MySQL belum aktif, mencoba start via Laragon...
            if exist "C:\laragon\bin\mysql\mysql-8.4.3-winx64\bin\mysqld.exe" (
                start "" /B "C:\laragon\bin\mysql\mysql-8.4.3-winx64\bin\mysqld.exe" --defaults-file="C:\laragon\bin\mysql\mysql-8.4.3-winx64\my.ini"
                timeout /t 4 /nobreak >nul
            ) else if exist "C:\laragon\laragon.exe" (
                start "" /B "C:\laragon\laragon.exe" start mysql
                timeout /t 5 /nobreak >nul
            )
            powershell -NoProfile -Command "try { $c = New-Object Net.Sockets.TcpClient; $c.Connect('127.0.0.1',3306); $c.Close(); exit 0 } catch { exit 1 }" >nul 2>&1
            if !ERRORLEVEL! NEQ 0 (
                echo [ERROR] MySQL gagal distart. Buka Laragon, klik Start All, lalu jalankan ulang.
                pause
                exit /b 1
            ) else (
                echo [OK] MySQL berhasil distart di port 3306
            )
        ) else (
            echo [OK] MySQL berjalan di port 3306
        )
    ) else (
        echo [INFO] Mode SQLite / konfigurasi non-MySQL
    )
) else (
    echo [INFO] File .env belum ada - menggunakan default/SQLite
)
echo.

REM Bebaskan port 3000/5000 dari proses lama (opsional, aman untuk local test)
echo [4/4] Starting local development...
powershell -NoProfile -WindowStyle Hidden -Command "$ports=3000,5000; foreach($port in $ports){ Get-NetTCPConnection -LocalPort $port -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { if($_ ){ Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue } } }" >nul 2>&1
timeout /t 1 /nobreak >nul

echo.
echo ================================================================
echo   Backend : http://localhost:5000
echo   Frontend: http://localhost:3000  ^<- buka ini untuk cek UI
echo.
echo   Login: purchasing / purchasing123
echo   Tutup jendela ini / tekan Ctrl+C untuk menghentikan.
echo ================================================================
echo.

REM Buka browser setelah delay singkat
start "" cmd /c "timeout /t 8 /nobreak >nul && start http://localhost:3000/login"

REM Jalankan backend + frontend (hot reload) di jendela ini
call npm run dev

echo.
echo [INFO] Local dev dihentikan.
pause
exit /b 0
