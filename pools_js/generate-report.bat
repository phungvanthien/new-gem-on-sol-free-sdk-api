@echo off
echo =========================================
echo Generating Gem Analysis Report
echo =========================================
echo.

cd /d "%~dp0"

echo Running report generator...
npx tsx generateGemReport.ts

echo.
echo Report generation completed!
pause
