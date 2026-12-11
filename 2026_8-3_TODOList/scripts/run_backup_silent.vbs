' Silent launcher for FlowTask 10:00 Daily Backup
' Runs backup_task.mjs in the background without any command prompt window flashing.

Dim fso, shell, scriptDir, targetScript, cmd
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
targetScript = fso.BuildPath(scriptDir, "backup_task.mjs")

cmd = "node """ & targetScript & """"

' 0 = Hide window, False = Do not wait for completion
shell.Run cmd, 0, False
