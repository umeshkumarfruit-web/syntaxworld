# SyntaxWorld: apps\backend\.env banata hai (git ignored).
# - DB password aap type karte hain (screen par nahi dikhega)
# - JWT secrets yahin random bante hain; kahin print nahi hote
# - .env pehle se ho toh bina poochhe overwrite NAHI karta
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root 'apps\backend\.env'

if (Test-Path $envFile) {
  $ans = Read-Host ".env pehle se hai ($envFile). Overwrite karein? (yes/no)"
  if ($ans -ne 'yes') { "Kuch nahi badla."; exit 0 }
  Copy-Item $envFile "$envFile.bak-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
}

function New-Secret([int]$bytes = 48) {
  $b = New-Object byte[] $bytes
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  [Convert]::ToBase64String($b)
}

$sec = Read-Host 'syntaxworld_dev ka DB password (jo 000-create-dev-database.sql mein banaya)' -AsSecureString
$plain = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
$pwEnc = [Uri]::EscapeDataString($plain)

$content = @"
# SyntaxWorld backend - LOCAL DEVELOPMENT ONLY. Is file ko kabhi commit ya share mat karna.
NODE_ENV=development
PORT=3000
API_PREFIX=api/v1
DATABASE_URL=postgresql://syntaxworld_dev:$pwEnc@localhost:5432/syntaxworld_dev?schema=public
JWT_ACCESS_SECRET=$(New-Secret)
JWT_REFRESH_SECRET=$(New-Secret)
JWT_ACCESS_TTL=15m
JWT_REFRESH_TTL_DAYS=30
CORS_ORIGINS=http://localhost:3001
STORAGE_DRIVER=local
STORAGE_LOCAL_DIR=../../storage
"@
[IO.File]::WriteAllText($envFile, $content, (New-Object Text.UTF8Encoding $false))
$plain = $null
"Ban gaya: $envFile  (secrets screen par print nahi kiye)"
