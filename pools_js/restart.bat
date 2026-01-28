@echo off
echo =========================================
echo Clearing cache and restarting...
echo =========================================
echo.

cd /d "%~dp0"

REM Clear tsx cache
if exist node_modules\.cache (
    echo Clearing cache...
    rmdir /s /q node_modules\.cache
    echo Cache cleared!
) else (
    echo No cache found.
)

echo.
echo Starting application...
echo.

npm run dev

pause
