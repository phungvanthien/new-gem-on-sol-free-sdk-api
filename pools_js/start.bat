@echo off
echo ========================================
echo Starting Solana New Pools Watcher
echo ========================================
echo.

cd /d "%~dp0"

REM Check if .env file exists
if not exist .env (
    echo ERROR: .env file not found!
    echo Please copy env.example to .env and fill in your credentials.
    pause
    exit /b 1
)

REM Check if BOT_TOKEN and CHANNEL_ID are set (not using example values)
findstr /C:"BOT_TOKEN=123456789" .env >nul 2>&1
if %errorlevel% == 0 (
    echo WARNING: BOT_TOKEN still has example value!
    echo Please update BOT_TOKEN in .env file with your real Telegram bot token.
    echo.
)

findstr /C:"CHANNEL_ID=-1001234567890" .env >nul 2>&1
if %errorlevel% == 0 (
    echo WARNING: CHANNEL_ID still has example value!
    echo Please update CHANNEL_ID in .env file with your real Telegram channel ID.
    echo.
)

echo Starting application...
echo.

npm run dev

pause
