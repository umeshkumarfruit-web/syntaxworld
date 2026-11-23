# Phase 9: apps\backend\.env aur .env.test mein PAYMENT_SECRETS_KEY jodta hai (agar pehle se nahi hai).
# - 32 random bytes (base64). Screen par print NAHI hota.
# - Pehle se key ho toh kuch nahi badalta (purani key badalne se saved gateway secrets padhe nahi jayenge).
# - Har file ka backup banta hai.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $root 'apps\backend'

function New-Key {
  $b = New-Object byte[] 32
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  [Convert]::ToBase64String($b)
}

foreach ($name in '.env', '.env.test') {
  $path = Join-Path $backend $name
  if (-not (Test-Path $path)) { "Nahi mili: $path (pehle scripts\setup-backend-env.ps1 chalayein)"; continue }
  $text = [IO.File]::ReadAllText($path)
  if ($text -match '(?m)^PAYMENT_SECRETS_KEY=') { "Pehle se hai, kuch nahi badla: $path"; continue }
  Copy-Item $path "$path.bak-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
  $add = "`n# Phase 9: payment gateway secrets encryption key. Kabhi share ya commit mat karna.`nPAYMENT_SECRETS_KEY=$(New-Key)`nPAYMENTS_LIVE_ENABLED=false`n"
  if (-not $text.EndsWith("`n")) { $add = "`n" + $add }
  [IO.File]::AppendAllText($path, $add, (New-Object Text.UTF8Encoding $false))
  "Jod diya: $path"
}
"(key screen par print nahi ki)"
