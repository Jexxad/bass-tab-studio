# server.yml's Push-Button must find a button by its accessible name, also when the text on it is shorter.
$ErrorActionPreference = 'Stop'
$workflow = Get-Content -Raw "$PSScriptRoot\..\.github\workflows\server.yml"
Invoke-Expression ([regex]::Match($workflow, '(?s)Add-Type -AssemblyName UIAutomationClient.*?(?=function Test-Port)').Value)

# Windows PowerShell, because its windows are .NET Framework ones like the app's; those of pwsh do not show the bug.
$app = Start-Process powershell -PassThru -NoNewWindow -ArgumentList '-NoProfile', '-EncodedCommand', ([Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes(@'
Add-Type -AssemblyName System.Windows.Forms
$form = New-Object Windows.Forms.Form -Property @{ Text = 'Push-Button test' }
$button = New-Object Windows.Forms.Button -Property @{ Text = 'Show'; AccessibleName = 'Show technical details' }
$button.Add_Click({ [Environment]::Exit(7) })
$form.Controls.Add($button)
[void]$form.ShowDialog()
'@)))
try {
    foreach ($i in 1..50) { Start-Sleep -Milliseconds 200; $app.Refresh(); if ($app.MainWindowTitle -eq 'Push-Button test') { break } }
    if ($app.MainWindowTitle -ne 'Push-Button test') { throw 'The test window did not open' }
    Push-Button 'Show technical details'
    if (-not $app.WaitForExit(5000) -or $app.ExitCode -ne 7) { throw 'The button was not clicked' }
}
finally { if (-not $app.HasExited) { $app.Kill() } }
