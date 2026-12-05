$ProjectDir = Split-Path -Parent $PSScriptRoot
$NodePath = (Get-Command node).Source

# Daily Full Pipeline at 16:00 local time
$ActionFull = New-ScheduledTaskAction -Execute $NodePath -Argument "src/cli.mjs --mode=full" -WorkingDirectory $ProjectDir
$TriggerDaily = New-ScheduledTaskTrigger -Daily -At 4:00PM
Register-ScheduledTask -TaskName "YT-Automation-Daily" -Action $ActionFull -Trigger $TriggerDaily -Force

# Hourly Comment Moderation
$ActionMod = New-ScheduledTaskAction -Execute $NodePath -Argument "src/cli.mjs --mode=moderate" -WorkingDirectory $ProjectDir
$TriggerHourly = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Hours 1)
Register-ScheduledTask -TaskName "YT-Automation-Moderate" -Action $ActionMod -Trigger $TriggerHourly -Force

Write-Host "Registered Windows Scheduled Tasks: YT-Automation-Daily and YT-Automation-Moderate"
