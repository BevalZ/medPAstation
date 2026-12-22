$ErrorActionPreference = 'Stop'
# Exercise the packaged launcher with an escaped host path and without starting a VM.
$root = Join-Path $env:TEMP ("验收 & tests " + [guid]::NewGuid())
$payload = Join-Path $root 'payload'
try {
    [void][IO.Directory]::CreateDirectory($payload)
    Copy-Item -LiteralPath "$PSScriptRoot/start-sandbox.ps1" -Destination $root
    foreach ($name in 'setup.exe','main.wav','special-demo.wav','hashes.json','isolated-process.ps1','offline-check.ps1') {
        [IO.File]::WriteAllText((Join-Path $payload $name), 'fixture')
    }
    $launcher = Join-Path $root 'start-sandbox.ps1'
    [xml]$xml = & $launcher -ConfigOnly
    $config = $xml.Configuration
    $folders = @($config.MappedFolders.MappedFolder)
    if ($folders.Count -ne 1 -or $folders[0].HostFolder -ne $payload -or
        $folders[0].ReadOnly -ne 'true' -or $folders[0].SandboxFolder -ne 'C:\R05') {
        throw 'Expected just the read-only payload'
    }
    foreach ($name in 'Networking','AudioInput','VideoInput','ClipboardRedirection','PrinterRedirection') {
        if ($config.$name -ne 'Disable') { throw "Unexpected sandbox setting: $name" }
    }
    if (!$config.LogonCommand.Command.EndsWith(' -File C:\R05\offline-check.ps1')) { throw 'Unexpected command' }
    [IO.File]::WriteAllText((Join-Path $payload 'unexpected.txt'), 'fixture')
    $rejected = $false
    try { & $launcher -ConfigOnly } catch { $rejected = $true }
    if (!$rejected) { throw 'Unexpected files would be mounted' }
} finally {
    if (Test-Path -LiteralPath $root) { Remove-Item -LiteralPath $root -Recurse -Force }
}
Write-Host 'Windows Sandbox configuration tests passed'
