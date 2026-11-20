<#
  Syntax World - database backup (pg_dump, custom format, compressed)
  - Password nahi maangta: %APPDATA%\postgresql\pgpass.conf use hota hai (auto-setup ne banaya)
  - Backup: database\backups\<db>-<yyyyMMdd-HHmmss>.dump  (git mein nahi jaata)
  - Sirf padhta hai - database mein kuch nahi badalta

  Chalana (repo root se):
    powershell -ExecutionPolicy Bypass -File scripts\backup-db.ps1
    powershell -ExecutionPolicy Bypass -File scripts\backup-db.ps1 -Database syntax_world_erp_test -Keep 5
#>
param(
  [string]$Database = 'syntax_world_erp',
  [string]$User = 'syntax_world_app',
  [string]$DbHost = 'localhost',
  [int]$Port = 5432,
  [int]$Keep = 14   # sabse purane backups is ginti ke baad hatao (0 = kabhi mat hatao)
)
$ErrorActionPreference = 'Stop'

if ($Database -notmatch '^[a-z0-9_]{1,63}$') { throw "Database naam sahi nahi: $Database" }
$bin = Get-ChildItem 'C:\Program Files\PostgreSQL\*\bin\pg_dump.exe' -ErrorAction SilentlyContinue |
  Sort-Object FullName -Descending | Select-Object -First 1
if (-not $bin) { throw 'pg_dump.exe nahi mila (PostgreSQL install check karein)' }
$pgRestore = Join-Path $bin.DirectoryName 'pg_restore.exe'

$root = Split-Path -Parent $PSScriptRoot
$dir = Join-Path $root 'database\backups'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$file = Join-Path $dir "$Database-$stamp.dump"

$env:PGPASSFILE = Join-Path $env:APPDATA 'postgresql\pgpass.conf'
Write-Host "Backup: $Database -> $file"
& $bin.FullName -w -h $DbHost -p $Port -U $User -d $Database -Fc --no-owner --no-privileges -f $file
if ($LASTEXITCODE -ne 0) { if (Test-Path $file) { Remove-Item $file }; throw "pg_dump fail (exit $LASTEXITCODE)" }

# Backup sach mein padha ja sakta hai? (table of contents list)
$entries = & $pgRestore -l $file | Where-Object { $_ -match ' TABLE DATA ' }
if ($LASTEXITCODE -ne 0) { throw 'Backup file kharab lag rahi hai (pg_restore -l fail)' }
$sizeKb = [math]::Round((Get-Item $file).Length / 1KB, 1)
Write-Host "OK: $sizeKb KB, $(@($entries).Count) tables ka data"

if ($Keep -gt 0) {
  Get-ChildItem $dir -Filter "$Database-*.dump" | Sort-Object Name -Descending |
    Select-Object -Skip $Keep | ForEach-Object { Write-Host "Purana backup hataya: $($_.Name)"; Remove-Item $_.FullName }
}
Write-Host 'Yaad rakhein: backup ki ek copy PC ke BAHAR bhi rakhein (pen drive / Google Drive).'
