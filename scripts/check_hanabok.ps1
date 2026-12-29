# Run from a clean checkout with the Firestore demo emulator.
$ErrorActionPreference = "Stop"
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    python -m unittest discover -s tests/hanabok -v
    if ($LASTEXITCODE) { throw "Package verification failed" }
    python scripts/hanabok/check_hanabok_ci.py
    if ($LASTEXITCODE) { throw "Web or Firestore validation failed" }
} finally {
    Pop-Location
}
