<#
  Syntax World - roz raat ka automatic database backup (Windows Task Scheduler)
  - Har raat 02:00 par scripts\backup-db.ps1 chalta hai (pichhle 14 backups rakhta hai)
  - PC us waqt band tha? Agli baar PC chalu hote hi chalega (StartWhenAvailable)
  - Log: database\backups\backup-task.log
  - Dobara chalana safe hai (purana task replace hota hai)

  Chalana (repo root se):
    powershell -ExecutionPolicy Bypass -File scripts\register-backup-task.ps1
  Hatana:
    Unregister-ScheduledTask -TaskName 'SyntaxWorld-DB-Backup' -Confirm:$false
#>
param(
  [string]$At = '02:00',
  [string]$TaskName = 'SyntaxWorld-DB-Backup'
)
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$script = Join-Path $PSScriptRoot 'backup-db.ps1'
$log = Join-Path $root 'database\backups\backup-task.log'
New-Item -ItemType Directory -Force -Path (Split-Path $log) | Out-Null

$cmd = "& '$script' *>> '$log'; if (-not `$?) { exit 1 }"
$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -Command `"$cmd`"" `
  -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -Daily -At $At
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopIfGoingOnBatteries `
  -AllowStartIfOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 1)

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings `
  -Description 'Syntax World ERP: daily PostgreSQL backup (scripts\backup-db.ps1)' -Force | Out-Null

$t = Get-ScheduledTask -TaskName $TaskName
$next = (Get-ScheduledTaskInfo -TaskName $TaskName).NextRunTime
Write-Host "OK: task '$TaskName' ($($t.State)). Agla backup: $next"
Write-Host "Log: $log"
