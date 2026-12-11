@echo off
setlocal
chcp 65001 >nul
title FlowTask
where node >nul 2>nul
if errorlevel 1 goto missing_node
node "%~dp0scripts\start.mjs" %*
if not errorlevel 1 exit /b 0
pause
exit /b 1

:missing_node
echo Node.js is required. Please install Node.js and run start.bat again.
pause
exit /b 1
