# Aide 2: run every check. Nothing gets committed while this fails.
#   .\check.ps1
$ErrorActionPreference = 'Stop'
$failed = @()

Write-Host '== Server tests' -ForegroundColor Cyan
Push-Location (Join-Path $PSScriptRoot 'server')
try {
    if (-not (Test-Path '.venv\Scripts\python.exe')) { throw 'No server\.venv yet. Create it: python -m venv .venv; .venv\Scripts\python -m pip install -e ".[dev]"' }
    & .\.venv\Scripts\python.exe -m pytest -q
    if ($LASTEXITCODE) { $failed += 'server tests' }
} finally { Pop-Location }

# The web app's checks (types, unit tests) join here once web/ exists (phase 1).
if (Test-Path (Join-Path $PSScriptRoot 'web\package.json')) {
    Write-Host '== Web checks' -ForegroundColor Cyan
    Push-Location (Join-Path $PSScriptRoot 'web')
    try { npm run check; if ($LASTEXITCODE) { $failed += 'web checks' } } finally { Pop-Location }
}

if ($failed) { Write-Host "FAILED: $($failed -join ', ')" -ForegroundColor Red; exit 1 }
Write-Host 'All checks passed.' -ForegroundColor Green
