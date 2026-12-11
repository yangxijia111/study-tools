@echo off
chcp 65001 >nul
title 注册 FlowTask 10:00 每日自动备份计划任务

echo =======================================================
echo   FlowTask 待办清单 - 注册 Windows 10:00 每日自动备份
echo =======================================================
echo.

set "TASK_NAME=FlowTask_DailyBackup_10AM"
set "VBS_PATH=%~dp0scripts\run_backup_silent.vbs"

echo 正在向 Windows 任务计划程序注册每日 10:00 备份任务...
echo 任务名称: %TASK_NAME%
echo 执行脚本: %VBS_PATH%
echo.

schtasks /create /tn "%TASK_NAME%" /tr "wscript.exe \"%VBS_PATH%\"" /sc daily /st 10:00 /f

if %errorlevel% equ 0 (
    echo.
    echo =======================================================
    echo [成功] 计划任务已成功注册！
    echo 每天上午 10:00 将自动调用静默进程执行备份（无黑框闪烁）。
    echo 无论是否打开网页，都会准时备份至 backups/ 文件夹。
    echo =======================================================
) else (
    echo.
    echo [提示] 注册失败，请右键选择【以管理员身份运行】重试。
)

echo.
pause
