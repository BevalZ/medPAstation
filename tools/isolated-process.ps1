# Use only Windows runtime paths and OS profile settings in the installer and app.
function Start-IsolatedProcess([string]$FilePath, [string]$Arguments = '') {
    $info = [System.Diagnostics.ProcessStartInfo]::new($FilePath, $Arguments)
    $info.WorkingDirectory = Split-Path $FilePath
    $info.UseShellExecute = $false
    $info.EnvironmentVariables.Clear()
    foreach ($name in @('SystemRoot', 'windir', 'SystemDrive', 'ComSpec', 'TEMP', 'TMP',
        'USERPROFILE', 'USERNAME', 'APPDATA', 'LOCALAPPDATA', 'ProgramData', 'ProgramFiles',
        'ProgramFiles(x86)', 'ProgramW6432', 'ALLUSERSPROFILE', 'PUBLIC', 'PROCESSOR_ARCHITECTURE')) {
        $value = [Environment]::GetEnvironmentVariable($name)
        if ($value) { $info.EnvironmentVariables[$name] = $value }
    }
    $info.EnvironmentVariables['PATH'] = "$env:SystemRoot\System32;$env:SystemRoot"
    $info.EnvironmentVariables['WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS'] = '--disable-gpu --force-renderer-accessibility --disable-background-networking'
    foreach ($directory in @($info.WorkingDirectory, "$env:SystemRoot\System32", $env:SystemRoot)) {
        foreach ($tool in @('python.exe', 'python3.exe', 'py.exe', 'dsh.exe')) {
            if (Test-Path (Join-Path $directory $tool)) { throw "Unexpected development runtime: $tool" }
        }
    }
    return [System.Diagnostics.Process]::Start($info)
}
