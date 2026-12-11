# Configura una base local nueva de desarrollo. No imprime ni guarda la clave root.
$ErrorActionPreference = 'Stop'
$mysql = 'C:\Program Files\MySQL\MySQL Server 8.4\bin\mysql.exe'
$envPath = Join-Path (Split-Path $PSScriptRoot -Parent) '.env'
if (-not (Test-Path -LiteralPath $mysql)) { throw 'No se encontro el cliente MySQL 8.4.' }
if (-not (Test-Path -LiteralPath $envPath)) { throw 'No se encontro backend/.env; copia primero .env.example a .env.' }
Write-Host 'Se creara la base local agricola_rancho_grande y el usuario rg_app. Ambos deben ser nuevos.'
$secure = Read-Host 'Escribe la contrasena de root de MySQL (no se mostrara)' -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
    $env:MYSQL_PWD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
    $bytes = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    $appPassword = -join ($bytes | ForEach-Object { $_.ToString('x2') })
    $sql = @"
CREATE DATABASE ``agricola_rancho_grande`` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'rg_app'@'localhost' IDENTIFIED BY '$appPassword';
GRANT ALL PRIVILEGES ON ``agricola_rancho_grande``.* TO 'rg_app'@'localhost';
"@
    $sql | & $mysql --protocol=TCP --host=127.0.0.1 --user=root --default-character-set=utf8mb4
    if ($LASTEXITCODE -ne 0) { throw 'MySQL no pudo preparar la base. Revisa el mensaje anterior; no se cambio el archivo .env.' }
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    $jwtSecret = -join ($bytes | ForEach-Object { $_.ToString('x2') })
    $content = [IO.File]::ReadAllText($envPath)
    $content = [regex]::Replace($content, '(?m)^DATABASE_URL=.*$', 'DATABASE_URL="mysql://rg_app:' + $appPassword + '@localhost:3306/agricola_rancho_grande"')
    if ($content -notmatch '(?m)^DATABASE_URL=') { $content += "`r`nDATABASE_URL=`"mysql://rg_app:$appPassword@localhost:3306/agricola_rancho_grande`"`r`n" }
    if ($content -match '(?m)^JWT_SECRET=') { $content = [regex]::Replace($content, '(?m)^JWT_SECRET=.*$', 'JWT_SECRET="' + $jwtSecret + '"') }
    else { $content += "`r`nJWT_SECRET=`"$jwtSecret`"`r`n" }
    [IO.File]::WriteAllText($envPath, $content, (New-Object Text.UTF8Encoding($false)))
    Write-Host 'Base y usuario creados. La configuracion se guardo en backend/.env. No compartas ese archivo.'
} finally {
    Remove-Item Env:MYSQL_PWD -ErrorAction SilentlyContinue
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
}
