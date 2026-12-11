@echo off
chcp 65001 >nul
title 注销 FlowTask 10:00 每日自动备份计划任务

set "TASK_NAME=FlowTask_DailyBackup_10AM"

echo 正在注销 Windows 任务计划程序中的任务: %TASK_NAME%...
schtasks /delete /tn "%TASK_NAME%" /f

if %errorlevel% equ 0 (
    echo [成功] 任务已成功删除。
) else (
    echo [提示] 未找到该任务或删除失败。
)

pause
