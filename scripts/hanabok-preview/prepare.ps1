# Run once per clean checkout. Existing trials are preserved.
$ErrorActionPreference = "Stop"
$root = (Resolve-Path "$PSScriptRoot/../..").Path
$trial = Join-Path $root "backups/hb-preview"
if (Test-Path $trial) { throw "Trial exists. Use serve.py to restart, or use a fresh checkout to fetch new versions." }
if ([int](node -p "process.versions.node.split('.')[0]") -lt 22) { throw "Use Node 22 or later for Office tests." }

function Invoke-TrialCommand {
    $arguments = $args[1..($args.Count - 1)]
    & $args[0] @arguments
    if ($LASTEXITCODE) { throw "Failed: $args" }
}

New-Item -ItemType Directory -Path "$trial/host" | Out-Null
Push-Location $trial
try {
    Invoke-TrialCommand git -C $root archive --format=tar -o "$trial/host.tar" HEAD frontend contracts
    Invoke-TrialCommand tar -xf host.tar -C host
    $archives = foreach ($name in "office","erp","members") {
        Push-Location $trial
        try {
            Invoke-TrialCommand git clone --depth 1 --branch main "https://github.com/kim130727/hanabok-$name.git" $name | Out-Host
            Set-Location $name
            Invoke-TrialCommand npm.cmd ci --no-audit --no-fund | Out-Host
            Invoke-TrialCommand npm.cmd run build | Out-Host
            Invoke-TrialCommand npm.cmd test | Out-Host
            Invoke-TrialCommand npm.cmd run build:demo | Out-Host
            Invoke-TrialCommand npm.cmd pack --dry-run | Out-Host
            Invoke-TrialCommand npm.cmd pack --pack-destination .. | Out-Host
            $version = (Get-Content package.json -Encoding utf8 -Raw | ConvertFrom-Json).version
            (Resolve-Path "../hanabok-$name-$version.tgz").Path
        } finally { Pop-Location }
    }
    Set-Location host/frontend
    Invoke-TrialCommand npm.cmd ci --no-audit --no-fund
    Invoke-TrialCommand npm.cmd install --no-audit --no-fund @archives
    & "$PSScriptRoot/build.ps1"
} finally { Pop-Location }

