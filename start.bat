@echo off
setlocal
title CompArch Lab
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Node.js is not installed, and this app needs it.
  echo  Download the LTS version from https://nodejs.org , install it, then run this file again.
  echo.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo.
  echo  First run: installing dependencies. This takes a minute and needs internet...
  echo.
  call npm install
  if errorlevel 1 (
    echo.
    echo  npm install failed. Check your internet connection and try again.
    echo.
    pause
    exit /b 1
  )
)

echo.
echo  Starting CompArch Lab. Your browser will open automatically.
echo  Keep this window open while you use the app. Press Ctrl+C here to stop it.
echo.
call npm run dev -- --open

echo.
echo  CompArch Lab has stopped.
pause
