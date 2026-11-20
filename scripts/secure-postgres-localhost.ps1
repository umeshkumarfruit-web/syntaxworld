#Requires -RunAsAdministrator
# SyntaxWorld: PostgreSQL ko sirf is PC (localhost) par sunne do.
# Kya karta hai: postgresql.conf ka backup -> sirf listen_addresses line badalta hai -> service restart -> verify.
# Kuch delete nahi karta. Wapas jaana ho toh backup file ko postgresql.conf par copy karke service restart karein.
param(
  [string]$DataDir = 'C:\Program Files\PostgreSQL\18\data',
  [string]$Service = 'postgresql-x64-18',
  [string]$Log = (Join-Path $env:TEMP 'syntaxworld-pg-secure.log')
)
$ErrorActionPreference = 'Stop'
Start-Transcript -Path $Log -Force | Out-Null
try {
  $conf = Join-Path $DataDir 'postgresql.conf'
  $backup = "$conf.bak-" + (Get-Date -Format 'yyyyMMdd-HHmmss')
  Copy-Item $conf $backup
  "Backup: $backup"

  $text = [IO.File]::ReadAllText($conf)
  $pattern = "(?m)^[ \t]*listen_addresses[ \t]*=[^\r\n]*"
  if (-not [regex]::IsMatch($text, $pattern)) { throw "listen_addresses line nahi mili - kuch nahi badla" }
  $new = [regex]::Replace($text, $pattern, "listen_addresses = 'localhost'`t`t# SyntaxWorld: sirf is PC se (pehle '*' tha)")
  [IO.File]::WriteAllText($conf, $new, (New-Object Text.UTF8Encoding $false))
  "Updated: " + (Select-String -Path $conf -Pattern '^\s*listen_addresses' | ForEach-Object { $_.Line })

  Restart-Service $Service
  Start-Sleep -Seconds 3
  "Service: " + (Get-Service $Service).Status
  Get-NetTCPConnection -LocalPort 5432 -State Listen | ForEach-Object { "Listening: $($_.LocalAddress):5432" }
  "RESULT: OK"
} catch {
  "RESULT: ERROR - $($_.Exception.Message)"
} finally {
  Stop-Transcript | Out-Null
}
