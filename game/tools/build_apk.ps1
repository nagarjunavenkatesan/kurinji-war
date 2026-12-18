#Requires -Version 5.1
<#
.SYNOPSIS
    Build dist\KurinijiWar-Game-1.0.0.apk from source.
    Run from repo root:  powershell -ExecutionPolicy Bypass -File "game\tools\build_apk.ps1"
#>
Set-StrictMode -Off
$ErrorActionPreference = 'Stop'

# -- paths -------------------------------------------------------------------
$ROOT        = Resolve-Path "$PSScriptRoot\..\.."
$GAME        = Join-Path $ROOT "game"
$ANDROID     = Join-Path $GAME "android"
$SRC         = Join-Path $ANDROID "src"
$RES         = Join-Path $ANDROID "res"
$MANIFEST    = Join-Path $ANDROID "AndroidManifest.xml"
$WWW         = Join-Path $GAME "www"

$SDK         = "C:\Users\HP\AppData\Local\Android\Sdk"
$BTOOL       = "$SDK\build-tools\36.1.0"
$PLATFORM    = "$SDK\platforms\android-36"
$ANDROID_JAR = "$PLATFORM\android.jar"

$JAVA_HOME   = "C:\Users\HP\.jdks\jbr-21.0.11"
$JAVAC       = "$JAVA_HOME\bin\javac.exe"

$AAPT2       = "$BTOOL\aapt2.exe"
$D8_BAT      = "$BTOOL\d8.bat"
$ZIPALIGN    = "$BTOOL\zipalign.exe"
$APKSIGNER   = "$BTOOL\apksigner.bat"

$KEYSTORE    = Join-Path $ROOT "work\kuriniji-war.keystore"
$KEY_ALIAS   = "kuriniji"
$KEY_PASS    = "kurinijiwar"

$DIST        = Join-Path $ROOT "dist"
$APK_OUT     = "$DIST\KurinijiWar-Game-1.0.0.apk"
$BUILD       = Join-Path $ROOT "build\game"

$env:JAVA_HOME = $JAVA_HOME
$env:Path      = "$JAVA_HOME\bin;$env:Path"

# -- helpers ------------------------------------------------------------------
function Step([string]$msg) { Write-Host "`n-- $msg" -ForegroundColor Cyan }
function OK  ([string]$msg) { Write-Host "   OK: $msg" -ForegroundColor Green }
function Fail([string]$msg) { Write-Host "   FAIL: $msg" -ForegroundColor Red; throw $msg }

# -- verify tools -------------------------------------------------------------
Step "Checking tools"
foreach ($f in $AAPT2, $ANDROID_JAR, $JAVAC, $KEYSTORE) {
    if (-not (Test-Path $f)) { Fail "Not found: $f" }
}
OK "All tools present"

# -- clean build dirs ----------------------------------------------------------
Step "Clean build dirs"
if (Test-Path $BUILD) { Remove-Item -Recurse -Force $BUILD }
foreach ($d in @(
    "$BUILD\compiled_res",
    "$BUILD\gen",
    "$BUILD\classes",
    "$BUILD\dex",
    $DIST
)) { New-Item -ItemType Directory -Path $d -Force | Out-Null }
OK "Build dirs ready under $BUILD"

# -- 1. aapt2 compile ----------------------------------------------------------
Step "aapt2 compile resources"
# aapt2 compile only understands XML and image files inside res/ folders
# Feed each file individually; ignore errors on files it can't handle (e.g. raw/)
$compiled = 0
foreach ($f in (Get-ChildItem -Recurse -File $RES)) {
    $ext = $f.Extension.ToLower()
    # only xml and image files are compilable
    if ($ext -notin @('.xml', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.9.png')) { continue }
    $relDir = $f.DirectoryName.Substring($RES.Length).TrimStart('\', '/')
    $outDir = "$BUILD\compiled_res\$relDir"
    if (-not (Test-Path $outDir)) { New-Item -ItemType Directory -Path $outDir -Force | Out-Null }
    $result = & $AAPT2 compile "$($f.FullName)" -o $outDir 2>&1
    if ($LASTEXITCODE -eq 0) { $compiled++ }
    # else: silently skip (e.g. raw/ folder files, adaptive XML with partial refs)
}
$flatFiles = @(Get-ChildItem -Recurse -File "$BUILD\compiled_res" | Where-Object { $_.Extension -eq '.flat' })
OK "Compiled $compiled files, $($flatFiles.Count) .flat outputs"
if ($flatFiles.Count -eq 0) { Fail "No .flat files produced - aapt2 compile failed entirely" }

# -- 2. aapt2 link -------------------------------------------------------------
Step "aapt2 link"
$linkedApk = "$BUILD\linked.apk"
# build args array - & operator passes each element as a separate arg (handles spaces)
$linkArgs = @(
    'link',
    '-o', $linkedApk,
    '-I', $ANDROID_JAR,
    '--manifest', $MANIFEST,
    '--java', "$BUILD\gen",
    '--auto-add-overlay',
    '--min-sdk-version',   '24',
    '--target-sdk-version','34',
    '--version-code',      '1',
    '--version-name',      '1.0.0'
) + ($flatFiles | ForEach-Object { $_.FullName })

Write-Host "   > aapt2 link ($($flatFiles.Count) flats)" -ForegroundColor DarkGray
& $AAPT2 @linkArgs
if ($LASTEXITCODE -ne 0) { Fail "aapt2 link failed (exit $LASTEXITCODE)" }
OK "aapt2 link -> linked.apk"

# -- 3. javac ------------------------------------------------------------------
Step "javac"
$javaSrc  = @()
$javaSrc += @(Get-ChildItem -Recurse -File "$BUILD\gen" | Where-Object { $_.Extension -eq '.java' } | ForEach-Object { $_.FullName })
$javaSrc += @(Get-ChildItem -Recurse -File $SRC         | Where-Object { $_.Extension -eq '.java' } | ForEach-Object { $_.FullName })
if ($javaSrc.Count -eq 0) { Fail "No .java sources found" }
OK "Found $($javaSrc.Count) Java source files"

# For small source counts, pass files directly as args (no @file needed)
Write-Host "   > javac ($($javaSrc.Count) files)" -ForegroundColor DarkGray
$javacArgs = @('--release', '8',
    '-classpath', $ANDROID_JAR,
    '-d', "$BUILD\classes") + $javaSrc
& $JAVAC @javacArgs
if ($LASTEXITCODE -ne 0) { Fail "javac failed (exit $LASTEXITCODE)" }
OK "javac complete"

# -- 4. d8 ---------------------------------------------------------------------
Step "d8 (dex)"
$classFiles = @(Get-ChildItem -Recurse -File "$BUILD\classes" | Where-Object { $_.Extension -eq '.class' } | ForEach-Object { $_.FullName })
if ($classFiles.Count -eq 0) { Fail "No .class files found" }

# d8 is a .bat - invoke via cmd /c to pick up java from PATH
$d8ArgStr = "--output `"$BUILD\dex`" --min-api 24 --lib `"$ANDROID_JAR`" " + (($classFiles | ForEach-Object { "`"$_`"" }) -join ' ')
Write-Host "   > d8 $($classFiles.Count) class files" -ForegroundColor DarkGray
cmd /c "`"$D8_BAT`" $d8ArgStr"
if ($LASTEXITCODE -ne 0) { Fail "d8 failed (exit $LASTEXITCODE)" }
OK "d8 -> classes.dex"

# -- 5. assemble APK -----------------------------------------------------------
Step "Assemble APK (inject dex + assets/www)"
$dexFile     = "$BUILD\dex\classes.dex"
if (-not (Test-Path $dexFile)) { Fail "classes.dex missing" }
$unsignedApk = "$BUILD\unsigned.apk"
Copy-Item $linkedApk $unsignedApk -Force

Add-Type -AssemblyName System.IO.Compression.FileSystem

$zip = [System.IO.Compression.ZipFile]::Open($unsignedApk, 'Update')
try {
    # --- add classes.dex
    $existing = $zip.Entries | Where-Object { $_.FullName -eq 'classes.dex' }
    foreach ($e in @($existing)) { $e.Delete() }
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
        $zip, $dexFile, 'classes.dex',
        [System.IO.Compression.CompressionLevel]::Fastest) | Out-Null

    # --- add assets/www/**
    $wwwLen = $WWW.Length
    foreach ($f in (Get-ChildItem -Recurse -File $WWW)) {
        $rel   = $f.FullName.Substring($wwwLen).TrimStart('\', '/').Replace('\', '/')
        $entry = "assets/www/$rel"
        $ex    = $zip.Entries | Where-Object { $_.FullName -eq $entry }
        foreach ($e2 in @($ex)) { $e2.Delete() }
        # store uncompressed (Android assets accessed via AssetManager must not be compressed
        # for files > 1 MB; using NoCompression is safe for all sizes)
        [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
            $zip, $f.FullName, $entry,
            [System.IO.Compression.CompressionLevel]::NoCompression) | Out-Null
    }
    $wwwCount = (Get-ChildItem -Recurse -File $WWW).Count
    OK "Injected dex + $wwwCount web assets"
} finally {
    $zip.Dispose()
}

# -- 6. zipalign ---------------------------------------------------------------
Step "zipalign"
$alignedApk = "$BUILD\aligned.apk"
if (Test-Path $alignedApk) { Remove-Item $alignedApk }
& $ZIPALIGN -f -p 4 $unsignedApk $alignedApk
if ($LASTEXITCODE -ne 0) { Fail "zipalign failed (exit $LASTEXITCODE)" }
OK "zipalign complete"

# -- 7. apksigner --------------------------------------------------------------
Step "apksigner (v1+v2+v3)"
if (Test-Path $APK_OUT) { Remove-Item $APK_OUT }

# apksigner is also a .bat
$signerArgStr = "sign" `
    + " --ks `"$KEYSTORE`"" `
    + " --ks-key-alias $KEY_ALIAS" `
    + " --ks-pass pass:$KEY_PASS" `
    + " --key-pass pass:$KEY_PASS" `
    + " --v1-signing-enabled true" `
    + " --v2-signing-enabled true" `
    + " --v3-signing-enabled true" `
    + " --out `"$APK_OUT`"" `
    + " `"$alignedApk`""

cmd /c "`"$APKSIGNER`" $signerArgStr"
if ($LASTEXITCODE -ne 0) { Fail "apksigner failed (exit $LASTEXITCODE)" }
OK "Signed -> $APK_OUT"

# -- 8. report -----------------------------------------------------------------
Step "Build complete"
$apkInfo = Get-Item $APK_OUT
$sha256  = (Get-FileHash $APK_OUT -Algorithm SHA256).Hash.ToLower()
$sizeMB  = [math]::Round($apkInfo.Length / 1MB, 2)
Write-Host ""
Write-Host "   APK    : $APK_OUT" -ForegroundColor Yellow
Write-Host "   Size   : $sizeMB MB ($($apkInfo.Length) bytes)" -ForegroundColor Yellow
Write-Host "   SHA256 : $sha256" -ForegroundColor Yellow
Write-Host ""
Write-Host "== KurinijiWar-Game-1.0.0.apk ready ==" -ForegroundColor Green
