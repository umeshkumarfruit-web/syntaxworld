# Syntax World ERP: apps\backend\.env aur apps\backend\.env.test banata hai (dono git ignored).
# - DB password aap type karte hain (screen par nahi dikhega)
# - JWT secrets yahin random bante hain; kahin print nahi hote
# - File pehle se ho toh bina poochhe overwrite NAHI karta (purani ka backup banta hai)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $root 'apps\backend'

function New-Secret([int]$bytes = 48) {
  $b = New-Object byte[] $bytes
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  [Convert]::ToBase64String($b)
}

function Write-EnvFile([string]$path, [string]$content) {
  if (Test-Path $path) {
    $ans = Read-Host "$path pehle se hai. Overwrite karein? (yes/no)"
    if ($ans -ne 'yes') { "Skip: $path"; return }
    Copy-Item $path "$path.bak-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
  }
  [IO.File]::WriteAllText($path, $content, (New-Object Text.UTF8Encoding $false))
  "Ban gaya: $path"
}

$sec = Read-Host 'syntax_world_app ka DB password (jo 000-create-dev-database.sql mein banaya)' -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
$pwEnc = [Uri]::EscapeDataString([Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr))
[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)

function New-EnvText([string]$envName, [string]$db, [string]$port) {
@"
# Syntax World ERP backend - LOCAL ONLY. Is file ko kabhi commit ya share mat karna.
NODE_ENV=$envName
PORT=$port
DATABASE_URL=postgresql://syntax_world_app:${pwEnc}@localhost:5432/${db}?schema=public
JWT_ACCESS_SECRET=$(New-Secret)
JWT_REFRESH_SECRET=$(New-Secret)
JWT_ACCESS_EXPIRES_IN=15m
JWT_REFRESH_EXPIRES_IN=30d
CORS_ORIGINS=http://localhost:3001
SWAGGER_ENABLED=true
STORAGE_DRIVER=local
STORAGE_LOCAL_DIR=../../storage
PAYMENT_SECRETS_KEY=$(New-Secret 32)
PAYMENTS_LIVE_ENABLED=false
"@
}

Write-EnvFile (Join-Path $backend '.env') (New-EnvText 'development' 'syntax_world_erp' '4000')
Write-EnvFile (Join-Path $backend '.env.test') (New-EnvText 'test' 'syntax_world_erp_test' '4100')
$pwEnc = $null
"(secrets screen par print nahi kiye)"
