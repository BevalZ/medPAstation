# Exercise the installed build via Windows UI Automation, with no developer tools enabled.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName System.Windows.Forms

function Wait-ForControl([string]$label) {
    $condition = [System.Windows.Automation.PropertyCondition]::new(
        [System.Windows.Automation.AutomationElement]::NameProperty, $label)
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        $app.Refresh()
        if ($app.HasExited) { throw "Desktop exited early with code $($app.ExitCode)" }
        if ($app.MainWindowHandle -ne [IntPtr]::Zero) {
            $window = [System.Windows.Automation.AutomationElement]::FromHandle($app.MainWindowHandle)
            $control = $window.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $condition)
            if ($control) { return $control }
        }
        Start-Sleep -Milliseconds 500
    }
    throw 'Expected control did not appear'
}

$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--disable-gpu --force-renderer-accessibility'
$app = Start-Process -FilePath $env:INSTALLED_DESKTOP -PassThru
try {
    $null = Wait-ForControl '普通文档 · 第 1 行'
    Write-Host 'Installed application loaded its initial document'
    $button = Wait-ForControl '运行模拟转写'
    $button.SetFocus()
    [System.Windows.Forms.SendKeys]::SendWait('{DOWN}')
    $null = Wait-ForControl '特别录音 · 第 1 行'
    Write-Host 'Keyboard navigation updated the quote'
    $button = Wait-ForControl '运行模拟转写'
    $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
    $null = Wait-ForControl '模拟任务编号 · mock-special-demo'
    Write-Host 'Mock IPC returned the selected document ID'
    if (!$app.CloseMainWindow() -or !$app.WaitForExit(10000) -or $app.ExitCode -ne 0) {
        throw 'Desktop did not exit cleanly'
    }
    Write-Host 'Desktop closed with exit code 0'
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
