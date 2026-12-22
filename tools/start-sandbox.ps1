param([switch]$ConfigOnly)
$ErrorActionPreference = 'Stop'

$payload = Join-Path $PSScriptRoot 'payload'
$expected = 'setup.exe','main.wav','special-demo.wav','hashes.json','isolated-process.ps1','offline-check.ps1'
$files = @(Get-ChildItem -LiteralPath $payload -Force)
if ((Get-Item -LiteralPath $payload).Attributes -band [IO.FileAttributes]::ReparsePoint) {
    throw '请将验收包解压到独立的本地文件夹。'
}
if ($files.Count -ne $expected.Count) { throw '请检查验收包是否完整，payload 目录只应包含六个文件。' }
foreach ($file in $files) {
    if ($file.PSIsContainer -or $file.Name -notin $expected -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw '验收包中存在额外文件、子目录或链接。请重新解压。'
    }
}

$escaped = [Security.SecurityElement]::Escape($payload)
$config = @"
<Configuration>
  <Networking>Disable</Networking>
  <AudioInput>Disable</AudioInput>
  <VideoInput>Disable</VideoInput>
  <ClipboardRedirection>Disable</ClipboardRedirection>
  <PrinterRedirection>Disable</PrinterRedirection>
  <MappedFolders>
    <MappedFolder>
      <HostFolder>$escaped</HostFolder>
      <SandboxFolder>C:\R05</SandboxFolder>
      <ReadOnly>true</ReadOnly>
    </MappedFolder>
  </MappedFolders>
  <LogonCommand>
    <Command>powershell.exe -NoProfile -NoExit -ExecutionPolicy Bypass -File C:\R05\offline-check.ps1</Command>
  </LogonCommand>
</Configuration>
"@
if ($ConfigOnly) { return $config }
$sandbox = Join-Path $env:SystemRoot 'System32\WindowsSandbox.exe'
if (!(Test-Path -LiteralPath $sandbox)) { throw '需要在已启用 Windows 沙箱的 Windows x64 电脑上运行。' }
$path = Join-Path $PSScriptRoot 'medPAstation.wsb'
if (Test-Path -LiteralPath $path) {
    if ([IO.File]::ReadAllText($path) -cne $config) { throw '已有不同的沙箱配置。请将验收包解压到空目录。' }
} else {
    [IO.File]::WriteAllText($path, $config, [Text.Encoding]::UTF8)
}
Start-Process -FilePath $sandbox -ArgumentList ('"' + $path + '"')
