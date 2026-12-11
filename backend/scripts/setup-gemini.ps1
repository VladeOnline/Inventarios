param([switch]$FromClipboard)

$ErrorActionPreference = 'Stop'
$envPath = Join-Path (Split-Path $PSScriptRoot -Parent) '.env'
if (-not (Test-Path -LiteralPath $envPath)) { throw 'No se encontro backend/.env.' }
$pointer = [IntPtr]::Zero
try {
    if ($FromClipboard) {
        $key = Get-Clipboard -Raw
        if ($null -eq $key) { throw 'No hay texto en el portapapeles. Copia la clave y vuelve a intentar.' }
        $key = $key.Trim()
    } else {
        $secure = Read-Host 'Pega la clave API de Gemini (no se mostrara)' -AsSecureString
        $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
        $key = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer).Trim()
    }
    # Accept printable key formats while preventing dotenv quoting or line injection.
    if ($key -notmatch '^[\x21-\x7E]{20,250}$' -or $key -match '["\\]') {
        Write-Host "Diagnostico: longitud $($key.Length); contiene espacios o caracteres de control: $($key -match '[\s\x00-\x1F\x7F]')."
        throw 'No se puede guardar el texto como clave. Copia solo la clave desde Google AI Studio; no compartas su contenido.'
    }
    $content = [IO.File]::ReadAllText($envPath)
    if ($content -match '(?m)^GEMINI_API_KEY=') { $content = [regex]::Replace($content, '(?m)^GEMINI_API_KEY=.*$', "GEMINI_API_KEY=`"$key`"") }
    else { $content += "`r`nGEMINI_API_KEY=`"$key`"`r`n" }
    [IO.File]::WriteAllText($envPath, $content, (New-Object Text.UTF8Encoding($false)))
    Write-Host 'Clave guardada localmente. Reinicia el backend para utilizarla.'
} finally {
    $key = $null
    if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
}
