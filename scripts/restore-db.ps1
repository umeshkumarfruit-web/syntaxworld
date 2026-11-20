<#
  Syntax World - backup ko restore karna (SAFE MODE)
  - Hamesha ek NAYE database mein restore hota hai. Pehle se maujood database ko
    yeh script kabhi overwrite / drop NAHI karti.
  - Restore ke baad row counts dikhati hai. Sab theek lage toh apps\backend\.env mein
    DATABASE_URL ka database naam badal kar naye DB par switch karein.

  Chalana (repo root se):
    powershell -ExecutionPolicy Bypass -File scripts\restore-db.ps1 -File database\backups\syntax_world_erp-20261120-180000.dump -TargetDatabase syntax_world_erp_restored
#>
param(
  [Parameter(Mandatory = $true)][string]$File,
  [Parameter(Mandatory = $true)][string]$TargetDatabase,
  [string]$User = 'syntax_world_app',
  [string]$DbHost = 'localhost',
  [int]$Port = 5432
)
$ErrorActionPreference = 'Stop'

if ($TargetDatabase -notmatch '^[a-z0-9_]{1,63}$') { throw "Database naam sahi nahi: $TargetDatabase" }
if (-not (Test-Path $File -PathType Leaf)) { throw "Backup file nahi mili: $File" }
$bin = Get-ChildItem 'C:\Program Files\PostgreSQL\*\bin\pg_restore.exe' -ErrorAction SilentlyContinue |
  Sort-Object FullName -Descending | Select-Object -First 1
if (-not $bin) { throw 'pg_restore.exe nahi mila' }
$psql = Join-Path $bin.DirectoryName 'psql.exe'
$env:PGPASSFILE = Join-Path $env:APPDATA 'postgresql\pgpass.conf'

$exists = & $psql -w -h $DbHost -p $Port -U $User -d postgres -At -c "select 1 from pg_database where datname = '$TargetDatabase'"
if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL se connect nahi hua' }
if ($exists -eq '1') {
  throw "Database '$TargetDatabase' pehle se hai. Safety ke liye restore sirf NAYE naam par hota hai."
}

Write-Host "Naya database bana raha hoon: $TargetDatabase"
& $psql -w -h $DbHost -p $Port -U $User -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE $TargetDatabase OWNER $User"
if ($LASTEXITCODE -ne 0) { throw 'CREATE DATABASE fail' }

Write-Host "Restore: $File -> $TargetDatabase"
& $bin.FullName -w -h $DbHost -p $Port -U $User -d $TargetDatabase --no-owner --no-privileges --exit-on-error $File
if ($LASTEXITCODE -ne 0) { throw "pg_restore fail (exit $LASTEXITCODE). Naya DB '$TargetDatabase' adhoora ho sakta hai - use istemaal na karein." }

Write-Host 'Restore ho gaya. Kuch zaroori tables ki ginti:'
& $psql -w -h $DbHost -p $Port -U $User -d $TargetDatabase -c @"
select 'institutes' as table_name, count(*) from institutes union all
select 'branches', count(*) from branches union all
select 'users', count(*) from users union all
select 'payments', count(*) from payments union all
select 'audit_logs', count(*) from audit_logs union all
select '_prisma_migrations', count(*) from _prisma_migrations;
"@
