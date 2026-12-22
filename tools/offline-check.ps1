$ErrorActionPreference = 'Stop'

function Assert-R05Guest([string]$Root, [string]$User, [string]$Architecture,
                         [bool]$Connected, [bool]$Tools, [bool]$Existing) {
    if ($Root -ne 'C:\R05' -or $User -ne 'WDAGUtilityAccount') {
        throw '仅可在 Windows 沙箱的 C:\R05 中启动。'
    }
    if ($Architecture -ne 'AMD64') { throw '需要 Windows x64。' }
    if ($Connected) { throw '检测到活动网络，请关闭沙箱并核对网络设置。' }
    if ($Tools) { throw '检测到 Python 或 DSH，无法进行干净环境验收。' }
    if ($Existing) { throw '发现已有安装或工作区，请重新打开干净沙箱。' }
}

function Assert-R05Hashes([string]$Root, $Hashes, [string]$Copies) {
    foreach ($name in 'setup.exe', 'main.wav', 'special-demo.wav') {
        $path = Join-Path $Root $name
        if ($Hashes.$name -isnot [string] -or (Get-FileHash -LiteralPath $path).Hash -cne $Hashes.$name) {
            throw '验收包 SHA-256 不匹配。'
        }
        if ($Copies -and $name -ne 'setup.exe') {
            $copy = Join-Path $Copies $name
            if ((Get-FileHash -LiteralPath $copy).Hash -cne $Hashes.$name) {
                throw '来宾音频副本 SHA-256 不匹配。'
            }
        }
    }
}

function Assert-R05State([string]$Manifest) {
    $state = Get-Content -LiteralPath $Manifest -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($state.selection.documentId -ne 'special-demo') { throw '未保存特别录音的选择。' }
    $docs = @($state.tones_v1.document)
    if ($docs.Count -ne 2 -or $docs -notcontains 'main' -or $docs -notcontains 'special-demo') {
        throw '缺少两份音频的独立绑定。'
    }
}

function Test-R05Network {
    foreach ($adapter in [Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
        if ($adapter.NetworkInterfaceType -ne 'Loopback' -and $adapter.OperationalStatus -eq 'Up') {
            return $true
        }
    }
    return $false
}

function Confirm-R05Session([string]$Binary, [string]$Manifest, [string]$Steps) {
    Write-Host $Steps
    $app = Start-IsolatedProcess $Binary
    $answer = Read-Host '请逐项核对。全部符合后关闭工作站，回到此窗口输入 YES，其他输入停止验收'
    if ($answer -ne 'YES') { throw '人工验收未通过。' }
    if (!$app.WaitForExit(10000) -or $app.ExitCode -ne 0) { throw '工作站未正常退出。' }
    Assert-R05State $Manifest
    if (Test-R05Network) { throw '验收期间检测到活动网络。' }
}

# Dot-sourcing exposes only the checks to Windows PowerShell tests.
if ($MyInvocation.InvocationName -eq '.') { return }

$target = Join-Path $env:LOCALAPPDATA 'medPAstation'
$workspace = Join-Path $env:LOCALAPPDATA 'com.medpastation.desktop\demo-v1'
$manifest = Join-Path $workspace 'manifest.json'
$guest = @{
    Root = $PSScriptRoot
    User = [Security.Principal.WindowsIdentity]::GetCurrent().Name.Split('\')[-1]
    Architecture = $env:PROCESSOR_ARCHITECTURE
    Connected = Test-R05Network
    Tools = [bool](Get-Command python.exe, python3.exe, py.exe, dsh.exe -CommandType Application -ErrorAction SilentlyContinue)
    Existing = (Test-Path -LiteralPath $target) -or (Test-Path -LiteralPath $workspace)
}
Assert-R05Guest @guest
. "$PSScriptRoot\isolated-process.ps1"
$hashes = Get-Content -LiteralPath "$PSScriptRoot\hashes.json" -Raw -Encoding UTF8 | ConvertFrom-Json
Assert-R05Hashes $PSScriptRoot $hashes

# Use writable guest copies so the host's read-only mapping cannot mask a write attempt.
$copies = Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'R05-WAV'
New-Item -ItemType Directory -Path $copies | Out-Null
foreach ($name in 'main.wav', 'special-demo.wav') {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination $copies
    (Get-Item -LiteralPath (Join-Path $copies $name)).IsReadOnly = $false
}
Write-Host '开始在断网沙箱中安装，请稍候。'
$setup = Start-IsolatedProcess "$PSScriptRoot\setup.exe" "/S /D=$target"
if (!$setup.WaitForExit(240000) -or $setup.ExitCode -ne 0) { throw '离线安装超时或失败。' }
$binary = Join-Path $target 'medpastation-desktop.exe'
Confirm-R05Session $binary $manifest @'
1. 确认「演示数据 / 模拟处理」。请只从桌面的 R05-WAV 文件夹导入。
2. 普通文档导入 main.wav，点第 2 行，听到较低提示音（440 Hz，800–1600 ms）。
   试暂停、拖动、继续回听。导出预览应为相符 1 条、待核对 1 条。
3. 切换到特别录音，确认尚未导入。导入 special-demo.wav，点第 1 行，
   听到较高提示音（660 Hz，0–900 ms）。预览应为相符 1 条、待核对 0 条。
4. 停留在特别录音，等待位置已保存。
'@
Confirm-R05Session $binary $manifest @'
重启后应自动回到特别录音。直接回听较高提示音，切回普通文档回听较低提示音，
两篇均无需重新导入。最后切到特别录音，等待位置已保存。
'@
Assert-R05Hashes $PSScriptRoot $hashes $copies
Write-Host 'R05 沙箱验收通过。请在关闭沙箱前记录以下结果。'
Write-Host 'Windows x64' ([Environment]::OSVersion.VersionString)
Write-Host '安装器 SHA-256' $hashes.'setup.exe'
Write-Host '自动核验：断网预检、离线安装、两次正常退出、音频绑定、选择、源音与副本哈希。'
Write-Host '人工确认：两种提示音、回听控制、两篇预览、重启后恢复。'
