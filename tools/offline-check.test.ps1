$ErrorActionPreference = 'Stop'
# Dot-sourcing loads the checks without starting an installer or a desktop process.
. "$PSScriptRoot/offline-check.ps1"

function Assert-Rejected([scriptblock]$Action, [string]$Reason) {
    try { & $Action }
    catch {
        if ($_.Exception.Message -notlike "*$Reason*") { throw }
        return
    }
    throw "应当拒绝此输入：$Reason"
}

$guest = @{
    Root = 'C:\R05'
    User = 'WDAGUtilityAccount'
    Architecture = 'AMD64'
    Connected = $false
    Tools = $false
    Existing = $false
}
Assert-R05Guest @guest
foreach ($case in @(
    @('Root', 'C:\R05-other', '沙箱'),
    @('User', 'Administrator', '沙箱'),
    @('Architecture', 'x86', 'x64'),
    @('Connected', $true, '网络'),
    @('Tools', $true, 'Python'),
    @('Existing', $true, '工作区')
)) {
    $invalid = $guest.Clone()
    $invalid[$case[0]] = $case[1]
    Assert-Rejected { Assert-R05Guest @invalid } $case[2]
}

$root = Join-Path $env:TEMP ("验收 & WAV " + [guid]::NewGuid())
$copies = Join-Path $root 'copies'
try {
    [void][IO.Directory]::CreateDirectory($copies)
    $expected = @{}
    foreach ($name in 'setup.exe', 'main.wav', 'special-demo.wav') {
        $path = Join-Path $root $name
        [IO.File]::WriteAllText($path, "合成测试 $name")
        $expected[$name] = (Get-FileHash -LiteralPath $path).Hash
    }
    $hashes = $expected | ConvertTo-Json | ConvertFrom-Json
    Assert-R05Hashes $root $hashes
    Copy-Item "$root/*.wav" -Destination $copies
    Assert-R05Hashes $root $hashes $copies
    Add-Content -LiteralPath (Join-Path $copies 'special-demo.wav') -Value 'changed'
    Assert-Rejected { Assert-R05Hashes $root $hashes $copies } 'SHA-256'
    Assert-R05Hashes $root $hashes
    $hashes.'main.wav' = $null
    Assert-Rejected { Assert-R05Hashes $root $hashes } 'SHA-256'
    $hashes.'main.wav' = $expected['main.wav']
    Add-Content -LiteralPath (Join-Path $root 'setup.exe') -Value 'changed'
    Assert-Rejected { Assert-R05Hashes $root $hashes } 'SHA-256'

    $manifest = Join-Path $root 'manifest.json'
    $record = @{ selection = @{ documentId = 'special-demo' }
                 tones_v1 = @(@{document='main'}, @{document='special-demo'}) }
    $record | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $manifest -Encoding UTF8
    Assert-R05State $manifest
    $record.selection.documentId = 'main'
    $record | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $manifest -Encoding UTF8
    Assert-Rejected { Assert-R05State $manifest } '选择'
    $record.selection.documentId = 'special-demo'
    $record.tones_v1 = @(@{document='special-demo'})
    $record | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $manifest -Encoding UTF8
    Assert-Rejected { Assert-R05State $manifest } '音频'
} finally {
    if (Test-Path -LiteralPath $root) { Remove-Item -LiteralPath $root -Recurse -Force }
}
Write-Host 'R05 离线验收脚本的合成输入测试通过。'
