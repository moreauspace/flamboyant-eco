@echo off
setlocal EnableDelayedExpansion
title Flamboyant Plastik - Launcher
color 0A
cd /d "%~dp0"

REM "postpull" = launcher sudah di-restart setelah pull (jalankan versi terbaru file ini)
if /I "%~1"=="postpull" goto AFTER_PULL

REM Jika server sudah berjalan di port 5000 DAN frontend build ada,
REM jangan restart — cukup buka browser.
call :IS_SERVER_RUNNING
if !ERRORLEVEL! EQU 0 (
    if exist "client\build\index.html" (
        cls
        echo.
        echo ================================================================
        echo       FLAMBOYANT PLASTIK - LAUNCHER
        echo ================================================================
        echo.
        echo [OK] Server sudah berjalan di port 5000.
        echo      Membuka browser: http://localhost:5000
        echo      Program/server tidak di-restart.
        echo.
        start "" "http://localhost:5000"
        timeout /t 3 /nobreak >nul
        exit
    )
    echo [PERINGATAN] Port 5000 aktif tapi client\build\index.html tidak ada.
    echo              Server lama akan dihentikan, lalu build + start ulang.
    echo.
)

cls
echo.
echo ================================================================
echo       FLAMBOYANT PLASTIK - LAUNCHER
echo ================================================================
echo.

REM Selalu pull update dari GitHub dulu sebelum start
echo [0] Pull update dari GitHub...
echo.
if exist "PULL_GITHUB.bat" (
    call "%~dp0PULL_GITHUB.bat" nopause
    if !ERRORLEVEL! NEQ 0 (
        echo.
        echo [ERROR] Pull dari GitHub gagal. Perbaiki dulu sebelum menjalankan aplikasi.
        pause
        exit /b 1
    )
) else (
    echo [INFO] PULL_GITHUB.bat tidak ditemukan - lanjut tanpa pull.
)
echo.

REM File bat ini bisa ikut ter-update saat pull, jadi jalankan ulang
REM versi terbarunya agar sisa script yang dieksekusi selalu yang baru.
start "" cmd /c ""%~f0" postpull"
exit

:AFTER_PULL
REM Safety: jika server sudah hidup DAN build ada, jangan restart
call :IS_SERVER_RUNNING
if !ERRORLEVEL! EQU 0 (
    if exist "client\build\index.html" (
        cls
        echo.
        echo ================================================================
        echo       FLAMBOYANT PLASTIK - LAUNCHER
        echo ================================================================
        echo.
        echo [OK] Server sudah berjalan di port 5000.
        echo      Membuka browser: http://localhost:5000
        echo      Program/server tidak di-restart.
        echo.
        start "" "http://localhost:5000"
        timeout /t 3 /nobreak >nul
        exit
    )
    echo [PERINGATAN] Port 5000 aktif tapi client\build\index.html tidak ada.
    echo              Server lama akan dihentikan, lalu build + start ulang.
    echo.
)

cls
echo.
echo ================================================================
echo       FLAMBOYANT PLASTIK - LAUNCHER
echo ================================================================
echo.
echo   Mode otomatis: LAN / WiFi ^(port 5000^)
echo   Akses dari komputer lain di WiFi yang sama.
echo.
echo Melanjutkan dalam 2 detik...
timeout /t 2 /nobreak >nul
goto LAN_MODE

REM ================================================================
REM  Cek apakah server sudah listening di port 5000
REM  exit /b 0 = sudah jalan, exit /b 1 = belum
REM ================================================================
:IS_SERVER_RUNNING
powershell -NoProfile -Command "try { $c = New-Object Net.Sockets.TcpClient; $c.Connect('127.0.0.1',5000); $c.Close(); exit 0 } catch { exit 1 }" >nul 2>&1
exit /b %ERRORLEVEL%

REM ================================================================
REM  Pemeriksaan umum
REM ================================================================
:COMMON_CHECKS
echo.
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

echo [3/4] Checking database...
if exist ".env" (
    findstr /I "DB_TYPE=mysql DB_HOST=" .env >nul 2>&1
    if %ERRORLEVEL% EQU 0 (
        echo [OK] Mode MySQL / phpMyAdmin ^(.env^)
        call :ENSURE_MYSQL
        if %ERRORLEVEL% NEQ 0 (
            echo [ERROR] MySQL tidak berjalan di port 3306.
            echo         Buka Laragon lalu Start All, atau jalankan MySQL manual.
            pause
            exit /b 1
        )
        echo      Pastikan MySQL/XAMPP/Laragon tetap berjalan saat pakai aplikasi.
    ) else (
        echo [INFO] Mode SQLite ^(flamboyant.db^)
        echo      Untuk phpMyAdmin, jalankan SETUP_MYSQL.bat
    )
) else (
    echo [INFO] File .env belum ada - menggunakan SQLite
    echo      Untuk phpMyAdmin, jalankan SETUP_MYSQL.bat
)
echo.
exit /b 0

REM ================================================================
REM  Pastikan MySQL (Laragon/XAMPP) listening di 3306
REM ================================================================
:ENSURE_MYSQL
powershell -NoProfile -Command "try { $c = New-Object Net.Sockets.TcpClient; $c.Connect('127.0.0.1',3306); $c.Close(); exit 0 } catch { exit 1 }" >nul 2>&1
if %ERRORLEVEL% EQU 0 (
    echo [OK] MySQL sudah berjalan di port 3306
    exit /b 0
)

echo [INFO] MySQL belum aktif. Mencoba menyalakan...

REM Laragon MySQL 8.4
if exist "C:\laragon\bin\mysql\mysql-8.4.3-winx64\bin\mysqld.exe" (
    start "" /B "C:\laragon\bin\mysql\mysql-8.4.3-winx64\bin\mysqld.exe" --defaults-file="C:\laragon\bin\mysql\mysql-8.4.3-winx64\my.ini"
    goto WAIT_MYSQL
)

REM Laragon MySQL generic (folder versi apa pun)
for /d %%D in ("C:\laragon\bin\mysql\mysql-*") do (
    if exist "%%D\bin\mysqld.exe" if exist "%%D\my.ini" (
        start "" /B "%%D\bin\mysqld.exe" --defaults-file="%%D\my.ini"
        goto WAIT_MYSQL
    )
)

REM XAMPP
if exist "C:\xampp\mysql_start.bat" (
    call "C:\xampp\mysql_start.bat"
    goto WAIT_MYSQL
)
if exist "D:\xampp\mysql_start.bat" (
    call "D:\xampp\mysql_start.bat"
    goto WAIT_MYSQL
)

echo [ERROR] Laragon/XAMPP MySQL tidak ditemukan.
exit /b 1

:WAIT_MYSQL
echo       Menunggu MySQL siap...
for /L %%I in (1,1,30) do (
    powershell -NoProfile -Command "try { $c = New-Object Net.Sockets.TcpClient; $c.Connect('127.0.0.1',3306); $c.Close(); exit 0 } catch { exit 1 }" >nul 2>&1
    if !ERRORLEVEL! EQU 0 (
        echo [OK] MySQL siap di port 3306
        exit /b 0
    )
    timeout /t 1 /nobreak >nul
)
echo [ERROR] Timeout menunggu MySQL di port 3306
exit /b 1

REM ================================================================
REM  Mode 1: Development (opsional ? jalankan dengan argumen "dev")
REM ================================================================
:DEV_MODE
call :COMMON_CHECKS
if %ERRORLEVEL% NEQ 0 exit /b 1

echo [4/4] Starting development mode...
echo.
echo ================================================================
echo          MODE DEVELOPMENT - Backend + Frontend
echo ================================================================
echo.
echo Backend:  http://localhost:5000
echo Frontend: http://localhost:3000
echo.
echo Akses dari komputer lain ^(kurang stabil, gunakan mode LAN^):
node -e "const {getLanIpv4Addresses}=require('./server/utils/lan');getLanIpv4Addresses().forEach(ip=>console.log('  http://'+ip+':3000'));"
echo.
echo Starting in 3 seconds...
timeout /t 3 /nobreak >nul

REM Tutup proses Node lama + bebaskan port 3000/5000
powershell -NoProfile -WindowStyle Hidden -Command "$ports=3000,5000; foreach($port in $ports){ Get-NetTCPConnection -LocalPort $port -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { if($_ ){ Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue } } }; Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -match 'server\\\\index\\.js|nodemon|react-scripts|Project Stok Flamboyant' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }" >nul 2>&1
timeout /t 1 /nobreak >nul

node server\scripts\start-hidden.js dev
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Gagal menjalankan aplikasi di background.
    echo         Cek log di folder logs\
    pause
    exit /b 1
)

echo.
echo ================================================================
echo          Services Starting...
echo ================================================================
echo.
echo   - Backend:  http://localhost:5000/api/health
echo   - Frontend: http://localhost:3000
echo.
echo Aplikasi berjalan di background tanpa jendela Node/CMD.
echo Jika gagal, cek file log di folder logs\
echo Jendela launcher ini akan tertutup otomatis.
echo.
timeout /t 5 /nobreak >nul
exit

REM ================================================================
REM  Mode 2: LAN / WiFi (default)
REM ================================================================
:LAN_MODE
call :COMMON_CHECKS
if %ERRORLEVEL% NEQ 0 exit /b 1

echo [4/4] Starting LAN mode...
echo.
echo ================================================================
echo          MODE LAN - Akses WiFi (satu port: 5000)
echo ================================================================
echo.

echo Mengizinkan Node.js di Windows Firewall...
for /f "delims=" %%N in ('where node 2^>nul') do set NODE_EXE=%%N
if defined NODE_EXE (
    netsh advfirewall firewall add rule name="Flamboyant Node.js LAN" dir=in action=allow program="%NODE_EXE%" enable=yes profile=private >nul 2>&1
)
netsh advfirewall firewall add rule name="Flamboyant Port 5000 TCP" dir=in action=allow protocol=TCP localport=5000 enable=yes profile=private >nul 2>&1
echo [OK] Firewall rule ditambahkan ^(jika belum ada^)
echo.

echo Build frontend...
REM CI=true membuat warning jadi error di mesin lain — paksa non-CI
set "CI="
set "GENERATE_SOURCEMAP=false"
if not exist "client\build\index.html" (
    echo [INFO] client\build belum ada — build wajib dijalankan.
)
call npm run build:client
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Build frontend gagal!
    echo         Pastikan folder client\node_modules ada ^(cd client ^&^& npm install^).
    pause
    exit /b 1
)
if not exist "client\build\index.html" (
    echo [ERROR] Build selesai tapi client\build\index.html tetap tidak ditemukan.
    echo         Jalankan manual: npm run build:client
    pause
    exit /b 1
)
echo [OK] Frontend build siap: client\build\index.html
echo.

echo ================================================================
echo   Buka di komputer LAIN ^(WiFi sama^):
node -e "const {getLanIpv4Addresses}=require('./server/utils/lan');getLanIpv4Addresses().forEach(ip=>console.log('    http://'+ip+':5000'));"
echo.
echo   Di komputer server sendiri:
echo     http://localhost:5000
echo.
echo   Jika masih tidak bisa:
echo   - Pastikan kedua PC di WiFi yang SAMA ^(bukan guest WiFi^)
echo   - Matikan AP Isolation / Client Isolation di router
echo   - Coba ping IP server dari komputer lain
echo ================================================================
echo.

REM Tutup proses Node lama + bebaskan port 3000/5000
powershell -NoProfile -WindowStyle Hidden -Command "$ports=3000,5000; foreach($port in $ports){ Get-NetTCPConnection -LocalPort $port -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { if($_ ){ Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue } } }; Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -match 'server\\\\index\\.js|nodemon|react-scripts|Project Stok Flamboyant' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }" >nul 2>&1
timeout /t 1 /nobreak >nul

node server\scripts\start-hidden.js lan
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Gagal menjalankan aplikasi di background.
    echo         Cek log di folder logs\
    pause
    exit /b 1
)
echo [OK] Aplikasi berjalan di background tanpa jendela Node/CMD.
echo.
echo Menunggu server siap, lalu membuka browser...
set "APP_URL=http://localhost:5000/login"
set "SERVER_READY=0"
for /L %%I in (1,1,60) do (
    if "!SERVER_READY!"=="0" (
        powershell -NoProfile -Command "try { $c = New-Object Net.Sockets.TcpClient; $c.Connect('127.0.0.1',5000); $c.Close(); exit 0 } catch { exit 1 }" >nul 2>&1
        if !ERRORLEVEL! EQU 0 (
            set "SERVER_READY=1"
        ) else (
            timeout /t 1 /nobreak >nul
        )
    )
)
if "!SERVER_READY!"=="1" (
    echo [OK] Server siap. Membuka !APP_URL! ...
) else (
    echo [PERINGATAN] Server belum merespons. Browser tetap dibuka - refresh jika perlu.
    echo              Cek file log di folder logs\ jika halaman tidak muncul.
)
start "" "!APP_URL!"
echo.
echo Jendela launcher ini akan tertutup otomatis.
timeout /t 4 /nobreak >nul
exit
