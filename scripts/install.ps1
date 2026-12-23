# Install or update Aide 2 on this computer. Run it with install.cmd (double-click).
#   - checks Python and Node (offers to install them with winget if missing)
#   - sets up the server's Python environment and builds the app
#   - brings your Aide 1 data over the first time (Aide 1 itself is never changed)
#   - adds "Aide" and "Stop Aide" to the Start menu, and (if you say yes) starts Aide when you log in
#   - starts Aide in the background and opens it
# No admin rights needed. Nothing is installed outside this folder except the shortcuts
# (and Python/Node, only if you agree).
#   .\install.ps1 -Yes        answer yes to every question (no prompts)
#   .\install.ps1 -NoStart    set up only, don't start Aide at the end
param([switch]$Yes, [switch]$NoStart)
$ErrorActionPreference = 'Stop'
$Root = Split-Path $PSScriptRoot -Parent
$Server = Join-Path $Root 'server'
$Web = Join-Path $Root 'web'
$Venv = Join-Path $Server '.venv'
$Py = Join-Path $Venv 'Scripts\python.exe'
$PyW = Join-Path $Venv 'Scripts\pythonw.exe'

function Step($text) { Write-Host "`n== $text" -ForegroundColor Cyan }
function Ok($text) { Write-Host "   $text" -ForegroundColor Green }
function Note($text) { Write-Host "   $text" -ForegroundColor Yellow }
function Fail($text) { Write-Host "`n$text" -ForegroundColor Red; exit 1 }
function Ask($question) {
    if ($Yes) { return $true }
    $a = Read-Host "   $question [Y/n]"
    return ($a -eq '' -or $a -match '^(y|yes)$')
}
function Refresh-Path {
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}
function Has-Winget { return [bool](Get-Command winget -ErrorAction SilentlyContinue) }

# Finds a real Python 3.12+ (not the Microsoft Store placeholder). Returns the command to run it, or $null.
function Find-Python {
    $candidates = @(@('py', '-3.13'), @('py', '-3.12'), @('py', '-3'), @('python'), @('python3'))
    foreach ($c in $candidates) {
        if (-not (Get-Command $c[0] -ErrorAction SilentlyContinue)) { continue }
        $rest = @($c | Select-Object -Skip 1)
        try {
            # No double quotes in the code: Windows PowerShell 5.1 strips them before Python sees it.
            $v = & $c[0] @rest -c 'import sys; print(sys.version_info[0] * 100 + sys.version_info[1])' 2>$null
        } catch { continue }
        if ($LASTEXITCODE -eq 0 -and $v -match '^\d+$' -and [int]$v -ge 312) { return , $c }
    }
    return $null
}

function Node-Major {
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) { return 0 }
    $v = (& node --version) -replace '^v', ''
    return [int]($v.Split('.')[0])
}

function File-Hash($paths) {
    $text = ($paths | ForEach-Object { (Get-FileHash $_).Hash }) -join ''
    $bytes = [Text.Encoding]::UTF8.GetBytes($text)
    return [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($bytes)) -replace '-', ''
}

function Make-Shortcut($path, $target, $arguments, $workdir, $description) {
    $shell = New-Object -ComObject WScript.Shell
    $lnk = $shell.CreateShortcut($path)
    $lnk.TargetPath = $target
    $lnk.Arguments = $arguments
    $lnk.WorkingDirectory = $workdir
    $lnk.Description = $description
    $lnk.Save()
}

Write-Host 'Aide 2 setup' -ForegroundColor Green
Write-Host "Folder: $Root"

# ---------------------------------------------------------------- Python
Step 'Python'
$python = Find-Python
if (-not $python) {
    Note 'Python 3.12 or newer is needed and was not found.'
    if ((Has-Winget) -and (Ask 'Install Python 3.13 now with winget?')) {
        winget install --id Python.Python.3.13 -e --accept-package-agreements --accept-source-agreements
        Refresh-Path
        $python = Find-Python
    }
    if (-not $python) {
        Fail ("Install Python from https://www.python.org/downloads/ (tick 'Add python.exe to PATH'), " +
              "then run install.cmd again.")
    }
}
$pyRest = @($python | Select-Object -Skip 1)
Ok ("Found " + (& $python[0] @pyRest --version))

# ---------------------------------------------------------------- Node (only to build the app)
Step 'Node.js (builds the app)'
if ((Node-Major) -lt 20) {
    Note 'Node.js 20 or newer is needed to build the app and was not found.'
    if ((Has-Winget) -and (Ask 'Install Node.js LTS now with winget?')) {
        winget install --id OpenJS.NodeJS.LTS -e --accept-package-agreements --accept-source-agreements
        Refresh-Path
    }
    if ((Node-Major) -lt 20) {
        Fail 'Install Node.js LTS from https://nodejs.org/, then run install.cmd again.'
    }
}
Ok ("Found Node " + (& node --version))

# ---------------------------------------------------------------- Stop a running Aide 2 (an update replaces its files)
if (Test-Path $Py) {
    Push-Location $Server
    try { & $Py -m aide.launch --stop --no-browser 2>$null | Out-Null } catch { } finally { Pop-Location }
}

# ---------------------------------------------------------------- Server environment
Step 'Server'
if (-not (Test-Path $Py)) {
    Note 'Creating the Python environment (first time only)...'
    & $python[0] @pyRest -m venv $Venv
    if ($LASTEXITCODE) { Fail 'Could not create the Python environment.' }
}
$stamp = Join-Path $Venv '.aide-installed'
$want = File-Hash @((Join-Path $Server 'pyproject.toml'))
if (-not (Test-Path $stamp) -or (Get-Content $stamp) -ne $want) {
    Note 'Installing packages (a minute or two the first time)...'
    & $Py -m pip install --disable-pip-version-check -q --upgrade pip
    & $Py -m pip install --disable-pip-version-check -q -e $Server
    if ($LASTEXITCODE) { Fail 'Installing the server packages failed (see the messages above). Check your internet connection and try again.' }
    Set-Content $stamp $want
}
Ok 'Server ready.'

# ---------------------------------------------------------------- The app
Step 'App'
Push-Location $Web
try {
    $stampWeb = Join-Path $Web 'node_modules\.aide-installed'
    $wantWeb = File-Hash @((Join-Path $Web 'package-lock.json'))
    if (-not (Test-Path $stampWeb) -or (Get-Content $stampWeb) -ne $wantWeb) {
        Note 'Installing app packages...'
        npm.cmd ci --no-audit --no-fund --loglevel=error
        if ($LASTEXITCODE) { Fail 'Installing the app packages failed (see above).' }
        Set-Content $stampWeb $wantWeb
    }
    Note 'Building the app...'
    npm.cmd run build --silent
    if ($LASTEXITCODE) { Fail 'Building the app failed (see above).' }
} finally { Pop-Location }
Ok 'App built.'

# ---------------------------------------------------------------- Your Aide 1 data (first time only)
Step 'Your data'
$aide2Db = Join-Path $Server 'data\aide.db'
$aide1Db = Join-Path $Root 'aide-backend\aide.db'
if (Test-Path $aide2Db) {
    Ok 'Aide 2 already has your data. (Not imported again.)'
} elseif (Test-Path $aide1Db) {
    if (Ask 'Bring your Aide 1 replies, tasks and settings over? (Aide 1 is only read, never changed.)') {
        Push-Location $Server
        try { & $Py -m aide.import_aide1 (Join-Path $Root 'aide-backend') } finally { Pop-Location }
        if ($LASTEXITCODE) { Note 'The import did not finish (see above). Aide 2 still works; Settings > Setup shows how to try again.' }
    }
} else {
    Ok 'No Aide 1 data found: starting fresh.'
}

# ---------------------------------------------------------------- Shortcuts
Step 'Shortcuts'
$programs = [Environment]::GetFolderPath('Programs')
Make-Shortcut (Join-Path $programs 'Aide.lnk') $PyW '-m aide.launch' $Server 'Open Aide (starts it if needed)'
Make-Shortcut (Join-Path $programs 'Stop Aide.lnk') $PyW '-m aide.launch --stop' $Server 'Stop Aide running in the background'
Ok 'Start menu: "Aide" and "Stop Aide".'

$startupLnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'Aide.lnk'
if (Test-Path $startupLnk) {
    Make-Shortcut $startupLnk $PyW '-m aide.launch --no-browser' $Server 'Start Aide in the background'
    Ok 'Aide starts when you log in (already on; delete the Aide shortcut in shell:startup to turn it off).'
} elseif (Ask 'Start Aide quietly in the background when you log in?') {
    Make-Shortcut $startupLnk $PyW '-m aide.launch --no-browser' $Server 'Start Aide in the background'
    Ok 'Aide will start when you log in.'
} else {
    Ok 'Not starting at log-in. (Run install.cmd again to change this.)'
}

# ---------------------------------------------------------------- Claude key reminder
if (-not [Environment]::GetEnvironmentVariable('ANTHROPIC_API_KEY', 'User') -and -not $env:ANTHROPIC_API_KEY) {
    Note "`nNo Claude key yet: drafts will be simple ones until you add it. Settings > Setup shows how."
}

# ---------------------------------------------------------------- Start
if ($NoStart) {
    Write-Host "`nDone. Open Aide from the Start menu." -ForegroundColor Green
    exit 0
}
Step 'Starting Aide'
Push-Location $Server
try { & $Py -m aide.launch } finally { Pop-Location }
if ($LASTEXITCODE) {
    Note 'Aide did not start (a message box should have said why). Logs: server\data\logs\aide.log'
    exit 1
}
Write-Host "`nDone. Aide is running in the background at http://127.0.0.1:8000" -ForegroundColor Green
Write-Host 'Open it any time from the Start menu ("Aide"); stop it with "Stop Aide". You can close this window.'
