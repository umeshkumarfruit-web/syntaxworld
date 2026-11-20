#Requires -RunAsAdministrator
# Syntax World ERP: bhoola hua 'postgres' password safe tarike se reset karta hai, phir DB + .env banata hai.
# 1) pg_hba.conf ka backup  2) sirf localhost (127.0.0.1 / ::1) ke liye 1-2 minute 'trust'
# 3) aap naya postgres password type karte hain  4) 000-create-dev-database.sql chalta hai
# 5) pg_hba.conf HAMESHA original par wapas (finally)  6) setup-backend-env.ps1
# Koi database/data delete nahi hota. Passwords kahin log nahi hote.
param(
  [string]$DataDir = 'C:\Program Files\PostgreSQL\18\data',
  [string]$Service = 'postgresql-x64-18'
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$psql = 'C:\Program Files\PostgreSQL\18\bin\psql.exe'
$hba = Join-Path $DataDir 'pg_hba.conf'
$backup = "$hba.bak-" + (Get-Date -Format 'yyyyMMdd-HHmmss')
$log = Join-Path $env:TEMP 'syntaxworld-pg-reset.log'
function Write-Log([string]$m) { Write-Host $m; Add-Content -Path $log -Value $m }
Set-Content -Path $log -Value "start $(Get-Date -Format s)"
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

  Write-Host ""
  Write-Host "=== 1/2: 'postgres' ka NAYA password do baar type karein (screen par nahi dikhega) ===" -ForegroundColor Cyan
  & $psql -U postgres -h localhost -w -c "\password postgres"
  if ($LASTEXITCODE -ne 0) { throw "postgres password set nahi hua (psql exit $LASTEXITCODE)" }
  Write-Log "postgres password updated"

  Write-Host ""
  Write-Host "=== 2/2: database + app user (syntax_world_app ka password poochega) ===" -ForegroundColor Cyan
  & $psql -U postgres -h localhost -w -f (Join-Path $root 'database\sql\000-create-dev-database.sql')
  if ($LASTEXITCODE -ne 0) { throw "database script fail (psql exit $LASTEXITCODE)" }
  Write-Log "databases + role OK"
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
  Write-Host ""
  Write-Host "=== .env files: syntax_world_app ka password ek baar aur ===" -ForegroundColor Cyan
  & (Join-Path $PSScriptRoot 'setup-backend-env.ps1')
  Write-Log ("env files: .env=" + (Test-Path (Join-Path $root 'apps\backend\.env')) + " .env.test=" + (Test-Path (Join-Path $root 'apps\backend\.env.test')))
  Write-Log "RESULT: OK"
} else {
  Write-Log "RESULT: FAILED - upar ka ERROR dekhein"
}
Read-Host "Enter dabayein window band karne ke liye"
