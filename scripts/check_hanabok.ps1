# Run from any directory. No package installation, production migration or deployment.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$previousSettings = $env:DJANGO_SETTINGS_MODULE
Push-Location (Join-Path $root "backend")
try {
    $env:DJANGO_SETTINGS_MODULE = "config.settings.local"
    & .\.venv\Scripts\python.exe manage.py test accounts approvals workspace -v 2
    if ($LASTEXITCODE -ne 0) { throw "Workspace regression or contract test failed" }
    & .\.venv\Scripts\python.exe manage.py test erp members -v 2
    if ($LASTEXITCODE -ne 0) { throw "ERP or Members test failed" }
    Set-Location (Join-Path $root "frontend")
    & npm.cmd test
    if ($LASTEXITCODE -ne 0) { throw "Frontend tests failed" }
    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw "Workspace build failed" }
} finally {
    $env:DJANGO_SETTINGS_MODULE = $previousSettings
    Pop-Location
}
