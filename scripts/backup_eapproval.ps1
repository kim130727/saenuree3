<#
.SYNOPSIS
    Hanabok Workspace / eapproval 안전 읽기 전용 백업 스크립트
.DESCRIPTION
    기존 SQLite DB(db.sqlite3)와 첨부/워크스페이스 스토리지 파일을 타임스탬프 ZIP으로 백업합니다.
    원본 데이터를 삭제하거나 수정하지 않습니다.
#>
param(
    [string]$OutputDir = "backups"
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$BackendDir = Join-Path $RepoRoot "backend"
$Timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
$BackupBase = Join-Path $RepoRoot $OutputDir
New-Item -ItemType Directory -Force -Path $BackupBase | Out-Null

$ZipPath = Join-Path $BackupBase "church_workspace_backup_$Timestamp.zip"
$ItemsToBackup = @()

$DbFile = Join-Path $BackendDir "db.sqlite3"
if (Test-Path $DbFile) { $ItemsToBackup += $DbFile }

$MediaDir = Join-Path $BackendDir "media"
if (Test-Path $MediaDir) { $ItemsToBackup += $MediaDir }

if ($ItemsToBackup.Count -eq 0) {
    Write-Error "백업할 DB 또는 media 디렉터리를 찾을 수 없습니다."
    exit 1
}

Compress-Archive -Path $ItemsToBackup -DestinationPath $ZipPath -Force
Write-Host "백업 완료: $ZipPath"
