# Builds desktop\out\BassTabStudioServer-Setup.exe. Needs ffmpeg and Inno Setup 6.
$ErrorActionPreference = 'Stop'
$out = "$PSScriptRoot\out"
New-Item -ItemType Directory -Force $out | Out-Null
ffmpeg -v error -y -i "$PSScriptRoot\..\mobile\assets\icon.png" -vf scale=256:256 "$out\app.ico"
& "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /platform:x64 /optimize `
    "/out:$out\BassTabStudioServer.exe" "/win32icon:$out\app.ico" `
    /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Web.Extensions.dll "$PSScriptRoot\ServerApp.cs" "$PSScriptRoot\Controls.cs"
if ($LASTEXITCODE) { throw 'The app did not compile' }
& "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe" /Q "$PSScriptRoot\setup.iss"
if ($LASTEXITCODE) { throw 'The installer did not compile' }
