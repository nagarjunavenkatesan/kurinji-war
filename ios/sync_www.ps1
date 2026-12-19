# Syncs the shared web game bundle (game/www/) into ios/KurinjiWar/www/
# so Android APK and iPhone app stay a 100% identical UI/UX/gameplay clone.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$src = Join-Path $root "game\www"
$dst = Join-Path $PSScriptRoot "KurinjiWar\www"

if (Test-Path $dst) { Remove-Item -Recurse -Force $dst }
Copy-Item -Recurse -Force $src $dst
Write-Host "Synced $src -> $dst"
