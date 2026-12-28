$ErrorActionPreference = "Stop"
$trial = Join-Path $PSScriptRoot "../../backups/hb-preview"
Push-Location $trial
try {
    $revisions = @{}
    foreach ($name in "office","erp","members") {
        $package = Get-Content -Encoding utf8 -Raw "$name/package.json" | ConvertFrom-Json
        $archive = "hanabok-$name-$($package.version).tgz"
        $installed = Get-Content -Encoding utf8 -Raw "host/frontend/node_modules/@hanabok/$name/package.json" | ConvertFrom-Json
        $commit = git -C $name rev-parse HEAD
        if (!$commit -or $package.name -ne "@hanabok/$name" -or $installed.version -ne $package.version) { throw "Package mismatch: $name" }
        $revisions[$name] = @{commit=$commit; version=$installed.version; sha256=(Get-FileHash $archive).Hash}
    }
    Set-Location host/frontend
    $revisions | ConvertTo-Json | Set-Content src/revisions.json -Encoding ascii
    Copy-Item "$PSScriptRoot/index.html" .
    Copy-Item "$PSScriptRoot/preview.*" src/
    npm.cmd test
    if ($LASTEXITCODE) { throw "Host tests failed" }
    npm.cmd run build
    if ($LASTEXITCODE) { throw "Preview build failed" }
} finally { Pop-Location }
