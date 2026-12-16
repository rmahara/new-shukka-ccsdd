@echo off
rem Start the shukka web system (production mode). Run from anywhere; double-click is fine.
rem Settings: use .env.local if it exists (see .env.example). Otherwise defaults below are used.
setlocal
cd /d "%~dp0"

if not exist ".env.local" (
  if "%DATABASE_PATH%"=="" set "DATABASE_PATH=%~dp0data\shukka.db"
  if "%LOG_DIR%"=="" set "LOG_DIR=%~dp0logs"
)
if "%PORT%"=="" set "PORT=3000"
if not exist "data" mkdir "data"

if not exist "node_modules" (
  echo [1/2] Installing dependencies...
  call npm ci
  if errorlevel 1 goto :fail
)
if not exist ".next\BUILD_ID" (
  echo [2/2] Building...
  call npm run build
  if errorlevel 1 goto :fail
)

echo Starting on http://localhost:%PORT%  (close this window or press Ctrl+C to stop)
start "" /b cmd /c "timeout /t 6 /nobreak >nul & start http://localhost:%PORT%"
call npx next start -p %PORT%
if errorlevel 1 goto :fail
exit /b 0

:fail
echo.
echo Failed. See the messages above.
pause
exit /b 1
