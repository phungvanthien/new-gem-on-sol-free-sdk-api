@echo off
echo =========================================
echo Checking All Tracked Gems
echo =========================================
echo.

cd /d "%~dp0"

echo Running manual gem check...
npx tsx checkTrackedGems.ts

echo.
echo Check completed!
pause
