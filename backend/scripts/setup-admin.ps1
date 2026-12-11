$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
Write-Host 'Crear la primera cuenta de la aplicacion (no es la cuenta root de MySQL).'
$env:ADMIN_NAME = Read-Host 'Nombre'
$env:ADMIN_EMAIL = Read-Host 'Correo para ingresar'
$secure = Read-Host 'Contrasena de la aplicacion (minimo 12 caracteres)' -AsSecureString
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
    $env:ADMIN_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
    node scripts/create-admin.js
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo crear la cuenta.' }
} finally {
    Remove-Item Env:ADMIN_NAME, Env:ADMIN_EMAIL, Env:ADMIN_PASSWORD -ErrorAction SilentlyContinue
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
}
