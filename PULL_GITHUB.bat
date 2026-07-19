@echo off
title Flamboyant - Pull dari GitHub
color 0B
cd /d "%~dp0"

REM Panggil dengan: PULL_GITHUB.bat nopause  (dari START_EVERYTHING, tanpa pause di akhir)
set "NOPAUSE=0"
if /I "%~1"=="nopause" set "NOPAUSE=1"

cls
echo.
echo ================================================================
echo       PULL UPDATE DARI GITHUB
echo ================================================================
echo.

git --version >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Git tidak ditemukan. Install Git terlebih dahulu.
    echo         https://git-scm.com/download/win
    if "%NOPAUSE%"=="0" pause
    exit /b 1
)

if not exist ".git" (
    echo [ERROR] Folder ini bukan repository Git.
    if "%NOPAUSE%"=="0" pause
    exit /b 1
)

for /f "delims=" %%B in ('git branch --show-current 2^>nul') do set BRANCH=%%B
if not defined BRANCH set BRANCH=main

echo Repository : %CD%
echo Remote     : origin
echo Branch     : %BRANCH%
echo.

git remote get-url origin 2>nul
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Remote "origin" tidak ditemukan.
    if "%NOPAUSE%"=="0" pause
    exit /b 1
)
echo.

echo [1/3] Cek perubahan lokal...
git status --short
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Gagal membaca status Git.
    if "%NOPAUSE%"=="0" pause
    exit /b 1
)

git diff-index --quiet HEAD -- 2>nul
if %ERRORLEVEL% NEQ 0 (
    echo.
    echo [PERINGATAN] Ada perubahan lokal yang belum di-commit.
    echo              Pull tetap dijalankan; jika gagal, commit/stash dulu.
    echo.
)

echo [2/3] Fetch dari GitHub...
git fetch origin %BRANCH%
if %ERRORLEVEL% NEQ 0 (
    echo.
    echo [ERROR] Fetch gagal. Periksa koneksi internet atau akses GitHub.
    if "%NOPAUSE%"=="0" pause
    exit /b 1
)

echo.
echo [3/3] Pull update...
REM Non-interaktif: jangan buka vim/editor untuk pesan merge
set "GIT_EDITOR=true"
set "GIT_MERGE_AUTOEDIT=no"
git -c core.editor=true -c sequence.editor=true -c merge.autoEdit=no pull --no-edit --no-rebase origin %BRANCH%
if %ERRORLEVEL% EQU 0 goto PULL_OK

echo.
echo [PERINGATAN] Pull gagal ^(konflik / perubahan lokal / branch divergen^).
echo              Menjalankan perbaikan otomatis...
echo.

REM Batalkan merge/rebase yang menggantung (tanpa editor)
git -c core.editor=true merge --abort >nul 2>&1
git -c core.editor=true rebase --abort >nul 2>&1

REM Amankan perubahan lokal ke stash (bisa dikembalikan dengan: git stash pop)
git stash push --include-untracked -m "auto-backup sebelum sinkron GitHub %DATE% %TIME%" >nul 2>&1

REM Samakan paksa dengan versi GitHub
git reset --hard origin/%BRANCH%
if %ERRORLEVEL% NEQ 0 (
    echo.
    echo [ERROR] Perbaikan otomatis gagal.
    echo.
    echo Kemungkinan penyebab:
    echo   - Perlu login GitHub ^(HTTPS^)
    echo   - Branch lokal belum tracking remote
    echo   - Koneksi internet bermasalah
    echo.
    if "%NOPAUSE%"=="0" pause
    exit /b 1
)

echo [OK] Berhasil disinkronkan paksa ke origin/%BRANCH%.
echo      Perubahan lokal ^(jika ada^) diamankan di stash: git stash list

:PULL_OK
echo.
echo ================================================================
echo [OK] Pull berhasil dari GitHub!
echo ================================================================
echo.
git log -1 --oneline
echo.
if "%NOPAUSE%"=="0" pause
exit /b 0
