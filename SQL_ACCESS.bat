@echo off
title SQL Access - Flamboyant Database
echo ========================================
echo SQL Access Tool - Flamboyant Database
echo ========================================
cd /d "%~dp0"
echo.
echo Checking Node.js...
node --version
if %ERRORLEVEL% NEQ 0 (
    echo.
    echo ERROR: Node.js is not installed or not in PATH!
    echo Please install Node.js first.
    echo.
    pause
    exit /b 1
)
echo.
echo Starting SQL Access Tool...
echo.
node server/database/sql-access.js
if %ERRORLEVEL% NEQ 0 (
    echo.
    echo ========================================
    echo ERROR: SQL Access Tool failed!
    echo ========================================
    echo.
    echo Possible issues:
    echo 1. Database file not found - run server first to create database
    echo 2. Missing dependencies - run: npm install
    echo.
    pause
)