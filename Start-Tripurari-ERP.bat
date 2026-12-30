@echo off
title Tripurari Travels ERP
color 0B
cd /d "%~dp0"

echo ============================================
echo         TRIPURARI TRAVELS ERP
echo ============================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js is not installed on this laptop.
  echo Please install Node.js LTS from: https://nodejs.org/
  echo After installing, double-click this file again.
  echo.
  pause
  exit /b 1
)

if not exist "node_modules\.bin\tsx.cmd" (
  echo First-time setup: Installing required packages...
  echo Please wait 1-3 minutes with internet connected.
  echo.
  call npm install --legacy-peer-deps --no-audit --no-fund
  if errorlevel 1 (
    echo.
    echo [ERROR] Package installation failed. Check internet connection and try again.
    pause
    exit /b 1
  )
)

echo.
echo Starting Tripurari Travels ERP on http://localhost:3000 ...
echo Keep this black window open while using the software.
echo Close this window when you are done working.
echo.

start "" /b cmd /c "timeout /t 5 /nobreak >nul && start http://localhost:3000"
call npm run dev

echo.
echo Server stopped.
pause
