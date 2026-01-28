@echo off
echo =========================================
echo Collect new pools → confirm cycle
echo =========================================

cd /d "%~dp0"

echo Collecting new pools via npm run dev (keep bot running separately)
echo Waiting 30 minutes before running confirmation check...
timeout /t 1800 >nul

echo.
echo Running confirmation check for Dashboard channel (-1003502670290)...
npx tsx checkTrackedGems.ts -1003502670290

echo.
echo Cycle complete. Confirmed gems posted to Smart_money_channel_id=-1003627676906.
