#Requires -RunAsAdministrator
# Syntax World ERP: bina kuch type kiye local database setup.
# - Random strong passwords banata hai (postgres + syntax_world_app); kahin print/log nahi karta
# - Passwords: apps\backend\.env, .env.test (git ignored) aur %APPDATA%\postgresql\pgpass.conf (sirf is user ke liye)
# - pg_hba.conf: backup -> 1-2 min sirf localhost trust -> HAMESHA original wapas (finally)
# - Koi database/data delete nahi karta. Existing .env ho toh overwrite nahi karta.
param(
  [string]$DataDir = 'C:\Program Files\PostgreSQL\18\data',
  [string]$Service = 'postgresql-x64-18'
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $root 'apps\backend'
$psql = 'C:\Program Files\PostgreSQL\18\bin\psql.exe'
$hba = Join-Path $DataDir 'pg_hba.conf'
$backup = "$hba.bak-" + (Get-Date -Format 'yyyyMMdd-HHmmss')
$log = Join-Path $env:TEMP 'syntaxworld-pg-auto.log'
function Write-Log([string]$m) { Add-Content -Path $log -Value $m }
Set-Content -Path $log -Value "start $(Get-Date -Format s)"

function New-Hex([int]$bytes) { $b = New-Object byte[] $bytes; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); -join ($b | ForEach-Object { $_.ToString('x2') }) }
function New-B64([int]$bytes) { $b = New-Object byte[] $bytes; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b) }

foreach ($f in '.env', '.env.test') { if (Test-Path (Join-Path $backend $f)) { Write-Log "RESULT: STOPPED - $f pehle se hai, kuch nahi badla"; exit 1 } }

$pgPw = New-Hex 24
$appPw = New-Hex 24
$ok = $false
try {
  Copy-Item $hba $backup
  Write-Log "Backup: $backup"
  $text = [IO.File]::ReadAllText($hba)
  $pattern = '(?m)^(host\s+all\s+all\s+(127\.0\.0\.1/32|::1/128)\s+)scram-sha-256'
  if ([regex]::Matches($text, $pattern).Count -ne 2) { throw "pg_hba.conf mein expected localhost lines nahi mili - kuch nahi badla" }
  [IO.File]::WriteAllText($hba, [regex]::Replace($text, $pattern, '${1}trust'), (New-Object Text.UTF8Encoding $false))
  Restart-Service $Service; Start-Sleep -Seconds 3
  Write-Log "Temporary localhost trust ON"

  # Passwords stdin se jaate hain (command line / process list mein nahi dikhte)
  $sql = @'
\set ON_ERROR_STOP on
DO $$BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'syntax_world_app') THEN
    CREATE ROLE syntax_world_app LOGIN NOSUPERUSER NOCREATEROLE CREATEDB;
  END IF;
END$$;
ALTER ROLE syntax_world_app PASSWORD '__APP__';
ALTER ROLE postgres PASSWORD '__PG__';
'@
  $sql.Replace('__APP__', $appPw).Replace('__PG__', $pgPw) | & $psql -U postgres -h localhost -w -q -f - 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "role/password step fail (psql exit $LASTEXITCODE)" }
  Write-Log "roles + passwords OK"

  $out = & $psql -U postgres -h localhost -w -f (Join-Path $root 'database\sql\000-create-dev-database.sql') 2>&1 | ForEach-Object { "$_" }
  $out | Where-Object { $_ -notmatch 'PASSWORD' } | ForEach-Object { Write-Log "  $_" }
  if ($LASTEXITCODE -ne 0) { throw "database script fail (psql exit $LASTEXITCODE)" }
  $ok = $true
} catch {
  Write-Log "ERROR: $($_.Exception.Message)"
} finally {
  if (Test-Path $backup) {
    Copy-Item $backup $hba -Force
    Restart-Service $Service; Start-Sleep -Seconds 3
    $trust = Select-String -Path $hba -Pattern '^\s*host.*\strust\s*$'
    Write-Log ("pg_hba restored: " + $(if ($trust) { 'NO - trust abhi bhi hai!' } else { 'YES (scram-sha-256)' }))
    Write-Log ("Service: " + (Get-Service $Service).Status)
  }
}

if ($ok) {
  # pgpass.conf: psql bina password poochhe chale (sirf is Windows user ke liye)
  $pgDir = Join-Path $env:APPDATA 'postgresql'
  New-Item -ItemType Directory -Force $pgDir | Out-Null
  $pgpass = Join-Path $pgDir 'pgpass.conf'
  [IO.File]::WriteAllText($pgpass, "localhost:5432:*:postgres:$pgPw`r`nlocalhost:5432:*:syntax_world_app:$appPw`r`n", (New-Object Text.UTF8Encoding $false))
  icacls $pgpass /inheritance:r /grant:r "$($env:USERNAME):F" | Out-Null
  Write-Log "pgpass.conf written (owner-only)"

  foreach ($e in @(@{f='.env'; n='development'; db='syntax_world_erp'; p='4000'}, @{f='.env.test'; n='test'; db='syntax_world_erp_test'; p='4100'})) {
    $content = @"
# Syntax World ERP backend - LOCAL ONLY. Is file ko kabhi commit ya share mat karna.
NODE_ENV=$($e.n)
PORT=$($e.p)
DATABASE_URL=postgresql://syntax_world_app:${appPw}@localhost:5432/$($e.db)?schema=public
JWT_ACCESS_SECRET=$(New-B64 48)
JWT_REFRESH_SECRET=$(New-B64 48)
JWT_ACCESS_EXPIRES_IN=15m
JWT_REFRESH_EXPIRES_IN=30d
CORS_ORIGINS=http://localhost:3001
SWAGGER_ENABLED=true
STORAGE_DRIVER=local
STORAGE_LOCAL_DIR=../../storage
"@
    [IO.File]::WriteAllText((Join-Path $backend $e.f), $content, (New-Object Text.UTF8Encoding $false))
    Write-Log "written: apps\backend\$($e.f)"
  }
  Write-Log "RESULT: OK"
} else {
  Write-Log "RESULT: FAILED"
}
$pgPw = $null; $appPw = $null
