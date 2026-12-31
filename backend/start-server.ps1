# Installs what the server needs on the first run, then starts it. Run it through start-server.bat.
# Plain ASCII on purpose: Windows PowerShell 5.1 misreads UTF-8 scripts.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$port = 8000

function Update-Path {
    $env:Path = @(
        [Environment]::GetEnvironmentVariable('Path', 'Machine')
        [Environment]::GetEnvironmentVariable('Path', 'User')
        "$env:LOCALAPPDATA\Microsoft\WinGet\Links"
    ) -join ';'
}

function Install-Tool($name, $package, [scriptblock]$isInstalled) {
    if (& $isInstalled) { return }
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
        throw "Install 'App Installer' from the Microsoft Store, then run this again."
    }
    Write-Host "Installing $name..."
    winget install --id $package --exact --source winget --accept-source-agreements --accept-package-agreements
    Update-Path
    if (-not (& $isInstalled)) { throw "$name could not be installed." }
}

function Invoke-Uv {
    uv @args
    if ($LASTEXITCODE) { throw 'The installation failed. Check your internet connection and disk space, then run this again.' }
}

try {
    if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) {
        throw "Port $port is already in use. The server may already be running in another window."
    }
    Install-Tool 'uv' 'astral-sh.uv' { Get-Command uv -ErrorAction SilentlyContinue }
    Install-Tool 'ffmpeg' 'Gyan.FFmpeg' { Get-Command ffmpeg -ErrorAction SilentlyContinue }
    # PyTorch needs it, and a fresh Windows does not have it.
    Install-Tool 'Microsoft C++ runtime' 'Microsoft.VCRedist.2015+.x64' { Test-Path "$env:SystemRoot\System32\vcruntime140_1.dll" }

    # The marker is written last, so an interrupted or outdated install is finished on the next run.
    $python = "$PSScriptRoot\.venv\Scripts\python.exe"
    $marker = "$PSScriptRoot\.venv\installed.txt"
    $wanted = (Get-FileHash requirements.txt).Hash
    if (-not (Test-Path $marker) -or (Get-Content $marker) -ne $wanted) {
        Write-Host 'Setting up the server. This downloads several GB and only happens once.'
        if (-not (Test-Path $python)) { Invoke-Uv venv --python 3.11 --clear .venv }
        # Picks the PyTorch build that matches this PC's graphics card, or the CPU one.
        Invoke-Uv pip install --python $python --torch-backend auto -r requirements.txt
        Set-Content $marker $wanted
    }

    $addresses = Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway } | ForEach-Object { $_.IPv4Address.IPAddress }
    Write-Host ''
    Write-Host 'Starting. When it says "Application startup complete", open the app and tap Find my PC.' -ForegroundColor Green
    Write-Host 'If Windows asks about the firewall, choose Allow.'
    foreach ($ip in $addresses) { Write-Host "Address to type by hand: http://${ip}:$port" }
    Write-Host 'Keep this window open while importing. Close it to stop the server.'
    Write-Host ''
    & $python -m uvicorn main:app --host 0.0.0.0 --port $port
}
catch {
    Write-Host ''
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
}
