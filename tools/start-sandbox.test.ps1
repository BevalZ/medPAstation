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
    $folders = $xml.SelectNodes('/Configuration/MappedFolders/MappedFolder')
    if ($folders.Count -ne 1) { throw 'Expected one mapped folder' }
    $folder = $folders.Item(0)
    # The runner TEMP can use an 8.3 alias. Compare canonical filesystem paths.
    $mapped = $folder.SelectSingleNode('HostFolder').InnerText
    if ([IO.Path]::GetFullPath($mapped) -ne [IO.Path]::GetFullPath($payload)) { throw 'Unexpected host directory' }
    if ($folder.SelectSingleNode('ReadOnly').InnerText -ne 'true') { throw 'Expected read-only mapping' }
    if ($folder.SelectSingleNode('SandboxFolder').InnerText -ne 'C:\R05') { throw 'Unexpected guest directory' }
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
