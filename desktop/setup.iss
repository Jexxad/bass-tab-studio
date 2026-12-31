[Setup]
AppId={{6B0C0D0E-6C53-4B6B-9E0F-5A2C1D7F3B11}
AppName=Bass Tab Studio Server
AppVersion=1.1.0
AppPublisher=Jexxad
AppMutex=BassTabStudioServer.Running
AppPublisherURL=https://github.com/Jexxad/bass-tab-studio
DefaultDirName={autopf}\Bass Tab Studio Server
; Per user: no administrator rights needed.
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
DisableProgramGroupPage=yes
LicenseFile=..\LICENSE
SetupIconFile=out\app.ico
UninstallDisplayIcon={app}\BassTabStudioServer.exe
OutputDir=out
OutputBaseFilename=BassTabStudioServer-Setup
WizardStyle=modern

[Files]
Source: "out\BassTabStudioServer.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "fonts\*"; DestDir: "{app}\fonts"; Flags: ignoreversion
Source: "..\backend\main.py"; DestDir: "{app}\backend"; Flags: ignoreversion
Source: "..\backend\pipeline.py"; DestDir: "{app}\backend"; Flags: ignoreversion
Source: "..\backend\fretboard_solver.py"; DestDir: "{app}\backend"; Flags: ignoreversion
Source: "..\backend\exporters.py"; DestDir: "{app}\backend"; Flags: ignoreversion
Source: "..\backend\requirements.txt"; DestDir: "{app}\backend"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\Bass Tab Studio Server"; Filename: "{app}\BassTabStudioServer.exe"
Name: "{autodesktop}\Bass Tab Studio Server"; Filename: "{app}\BassTabStudioServer.exe"; Tasks: desktopicon

[Tasks]
Name: desktopicon; Description: "Create a desktop shortcut"

[Run]
Filename: "{app}\BassTabStudioServer.exe"; Description: "Start the server now"; Flags: nowait postinstall skipifsilent

; Everything the app installed for itself, and the audio kept for finished imports. Songs on the phone are separate copies.
[UninstallDelete]
Type: filesandordirs; Name: "{localappdata}\BassTabStudio"
Type: filesandordirs; Name: "{app}\backend"
