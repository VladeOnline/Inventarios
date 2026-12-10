$ErrorActionPreference = 'Stop'
$envPath = Join-Path (Split-Path $PSScriptRoot -Parent) '.env'
if (-not (Test-Path -LiteralPath $envPath)) { throw 'No se encontro backend/.env.' }
$secure = Read-Host 'Pega la clave API de Gemini (no se mostrara)' -AsSecureString
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
    $key = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
    if ($key -notmatch '^[A-Za-z0-9_-]{20,250}$') { throw 'La clave tiene un formato inesperado; revisala e intentalo de nuevo.' }
    $content = [IO.File]::ReadAllText($envPath)
    if ($content -match '(?m)^GEMINI_API_KEY=') { $content = [regex]::Replace($content, '(?m)^GEMINI_API_KEY=.*$', "GEMINI_API_KEY=`"$key`"") }
    else { $content += "`r`nGEMINI_API_KEY=`"$key`"`r`n" }
    [IO.File]::WriteAllText($envPath, $content, (New-Object Text.UTF8Encoding($false)))
    Write-Host 'Clave guardada localmente. Reinicia el backend para utilizarla.'
} finally {
    $key = $null
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
}
