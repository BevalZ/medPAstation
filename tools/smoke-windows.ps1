# Exercise the installed build via Windows UI Automation, with no developer tools enabled.
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/isolated-process.ps1"
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName System.Windows.Forms

function Wait-ForControl([string]$label, [switch]$Button) {
    $expected = $label -replace '\s', ''
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        $app.Refresh()
        if ($app.HasExited) { throw "Desktop exited early with code $($app.ExitCode)" }
        if ($app.MainWindowHandle -ne [IntPtr]::Zero) {
            $window = [System.Windows.Automation.AutomationElement]::FromHandle($app.MainWindowHandle)
            $controls = $window.FindAll([System.Windows.Automation.TreeScope]::Descendants,
                [System.Windows.Automation.Condition]::TrueCondition)
            # WebView2 can expose individual React text nodes as adjacent UIA elements.
            $names = [System.Text.StringBuilder]::new()
            foreach ($control in $controls) {
                $name = $control.Current.Name -replace '\s', ''
                if ($Button -and $control.Current.ControlType -eq [System.Windows.Automation.ControlType]::Button -and $name -eq $expected) {
                    return $control
                }
                [void]$names.Append($name)
            }
            if (!$Button -and $names.ToString().Contains($expected)) { return }
        }
        Start-Sleep -Milliseconds 500
    }
    throw 'Expected control did not appear'
}

# Expandable buttons in WebView2 can expose ExpandCollapse instead of Invoke.
function Press-Button([string]$label) {
    $button = Wait-ForControl $label -Button
    $button.SetFocus()
    [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
}

function Select-Wav([string]$path) {
    Press-Button '导入合成 WAV'
    # Use the native Common Item Dialog controls, independent of desktop focus and UI language.
    $window = [System.Windows.Automation.AutomationElement]::FromHandle($app.MainWindowHandle)
    $scope = [System.Windows.Automation.TreeScope]::Descendants
    $dialogClass = [System.Windows.Automation.PropertyCondition]::new(
        [System.Windows.Automation.AutomationElement]::ClassNameProperty, '#32770')
    $id = [System.Windows.Automation.AutomationElement]::AutomationIdProperty
    $type = [System.Windows.Automation.AutomationElement]::ControlTypeProperty
    $fileName = [System.Windows.Automation.AndCondition]::new(
        [System.Windows.Automation.PropertyCondition]::new($id, '1001'),
        [System.Windows.Automation.PropertyCondition]::new($type, [System.Windows.Automation.ControlType]::Edit))
    $open = [System.Windows.Automation.AndCondition]::new(
        [System.Windows.Automation.PropertyCondition]::new($id, '1'),
        [System.Windows.Automation.PropertyCondition]::new($type, [System.Windows.Automation.ControlType]::Button))
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        Start-Sleep -Milliseconds 250
        $dialog = $window.FindFirst($scope, $dialogClass)
        if (!$dialog) { continue }
        $edit = $dialog.FindFirst($scope, $fileName)
        $accept = $dialog.FindFirst($scope, $open)
        if (!$edit -or !$accept) { continue }
        if (!$edit.Current.IsEnabled -or !$accept.Current.IsEnabled) { continue }
        $edit.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).SetValue($path)
        $accept.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
        return
    }
    throw 'Native file picker controls did not appear'
}

$app = Start-IsolatedProcess $env:INSTALLED_DESKTOP
try {
    Wait-ForControl '演示甲：稍后复核。'
    Write-Host 'Installed application loaded its initial document'
    Press-Button '导出预览'
    Wait-ForControl '待核对 1 条'
    Write-Host 'Verified current document preview'
    $tone = (Get-Item 'tones/main.wav').FullName
    $before = (Get-FileHash $tone).Hash
    Select-Wav $tone
    Wait-ForControl '回听本行'
    if ((Get-FileHash $tone).Hash -ne $before) { throw 'Original WAV changed' }
    Write-Host 'Synthetic WAV imported unchanged, preview available without a model'
    $button = Wait-ForControl '运行模拟转写' -Button
    $button.SetFocus()
    [System.Windows.Forms.SendKeys]::SendWait('{DOWN}')
    Wait-ForControl '演示乙：记录完成。'
    Wait-ForControl '尚未导入'
    Press-Button '导出预览'
    Wait-ForControl '待核对 0 条'
    Write-Host 'Keyboard navigation updated the quote'
    $button = Wait-ForControl '运行模拟转写' -Button
    $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
    Wait-ForControl 'mock-special-demo'
    Write-Host 'Mock IPC returned the selected document ID'
    $worker = Get-CimInstance Win32_Process -Filter "ParentProcessId = $($app.Id)" |
        Where-Object { $_.Name -eq 'medpastation-desktop.exe' }
    if (!$worker) { throw 'Expected a managed mock worker' }
    $child = Get-Process -Id $worker.ProcessId
    if (!$app.CloseMainWindow() -or !$app.WaitForExit(10000) -or $app.ExitCode -ne 0) {
        throw 'Desktop did not exit cleanly'
    }
    if (!$child.WaitForExit(5000)) { throw 'Worker outlived its owner' }
    Write-Host 'Desktop closed with exit code 0 and the worker exited'
    $app = Start-IsolatedProcess $env:INSTALLED_DESKTOP
    Wait-ForControl '演示乙：记录完成。'
    Wait-ForControl '已中断'
    $retry = Wait-ForControl '重试模拟转写' -Button
    $retry.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
    Wait-ForControl '模拟完成'
    Write-Host 'Restart restored the selection and interrupted job, explicit retry succeeded'
    if (!$app.CloseMainWindow() -or !$app.WaitForExit(10000) -or $app.ExitCode -ne 0) {
        throw 'Restarted desktop did not exit cleanly'
    }
} catch {
    $app.Refresh()
    if (!$app.HasExited) {
        Write-Host 'Window handle present:' ($app.MainWindowHandle -ne [IntPtr]::Zero)
        Write-Host 'WebView2 process count:' @(Get-Process msedgewebview2 -ErrorAction SilentlyContinue).Count
        if ($app.MainWindowHandle -ne [IntPtr]::Zero) {
            $root = [System.Windows.Automation.AutomationElement]::FromHandle($app.MainWindowHandle)
            Write-Host 'Window class:' $root.Current.ClassName
            $controls = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants,
                [System.Windows.Automation.Condition]::TrueCondition)
            Write-Host 'UI Automation control count:' $controls.Count
        }
    }
    throw
} finally {
    if (!$app.HasExited) { $app.Kill() }
}
