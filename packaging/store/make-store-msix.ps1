# Builds the unsigned MSIX package for a Microsoft Store submission.
#
# The defaults below are the reserved Partner Center identity for the product
# "Bloopy - Windows Dynamic Island" (Store ID 9P4CS1HW65DQ):
#
#   .\packaging\store\make-store-msix.ps1
#   .\packaging\store\make-store-msix.ps1 -MakeAppx "C:\path\to\makeappx.exe"
#
# The identity values come from Partner Center:
#   Product management > App identity  (after reserving the app name).
# Pass -IdentityName / -Publisher / -PublisherDisplayName / -DisplayName to
# override them for a different reservation. The Store re-signs MSIX
# submissions for free, so no certificate is needed here; the package produced
# by this script is unsigned on purpose.
#
# Needs makeappx.exe (from the Windows SDK or the Microsoft.Windows.SDK.BuildTools
# NuGet package). If it is not on PATH or in the default Windows Kits folder,
# pass -MakeAppx <full path to makeappx.exe>.

[CmdletBinding()]
param(
    # Package/Identity/Name
    [string]$IdentityName = "Bloopy.Bloopy-WindowsDynamicIsland",

    # Package/Identity/Publisher
    [string]$Publisher = "CN=E5985F27-7CAE-4E6C-9009-845FC95022B9",

    # Package/Properties/PublisherDisplayName
    [string]$PublisherDisplayName = "Bloopy",

    # Package/Properties/DisplayName, and the app/startup-task display name.
    # Must match the app name reserved in Partner Center.
    [string]$DisplayName = "Bloopy - Windows Dynamic Island",

    [string]$Version = "3.0.1.0",

    [string]$ReleaseDir = "",

    [string]$MakeAppx = ""
)

$ErrorActionPreference = "Stop"

if ($Version -notmatch '^\d+\.\d+\.\d+\.\d+$') {
    throw "Version must have four numeric parts, for example 0.2.0.0."
}
$IdentityName = $IdentityName.Trim()
$Publisher = $Publisher.Trim()
$PublisherDisplayName = $PublisherDisplayName.Trim()
$DisplayName = $DisplayName.Trim()
if (-not $DisplayName) { throw "DisplayName must not be empty." }
if (-not $IdentityName) { throw "IdentityName must not be empty." }
if (-not $Publisher) { throw "Publisher must not be empty." }
if (-not $PublisherDisplayName) { throw "PublisherDisplayName must not be empty." }
if ($Publisher -notmatch '^CN=') {
    Write-Warning "Publisher normally starts with 'CN='. Copy the exact value from Partner Center."
}

$projectRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
if (-not $ReleaseDir) { $ReleaseDir = Join-Path $projectRoot "release" }

$exe = Join-Path $ReleaseDir "Bloop.exe"
if (-not (Test-Path $exe)) {
    throw "Bloop.exe was not found in $ReleaseDir. Build it first with build.cmd."
}

$templatePath = Join-Path $PSScriptRoot "AppxManifest.template.xml"
$assetsDir = Join-Path $projectRoot "packaging\identity\Assets"
if (-not (Test-Path (Join-Path $assetsDir "Square150x150Logo.png"))) {
    throw "Package logo assets are missing from $assetsDir."
}

function Find-MakeAppx {
    if ($MakeAppx) {
        if (Test-Path $MakeAppx) { return (Resolve-Path $MakeAppx).Path }
        throw "makeappx.exe was not found at $MakeAppx."
    }
    $onPath = Get-Command makeappx.exe -ErrorAction SilentlyContinue
    if ($onPath) { return $onPath.Source }

    $kitsBin = Join-Path ${env:ProgramFiles(x86)} "Windows Kits\10\bin"
    if (Test-Path $kitsBin) {
        $candidates = Get-ChildItem $kitsBin -Directory | Sort-Object Name -Descending
        foreach ($kit in $candidates) {
            $candidate = Join-Path $kit.FullName "x64\makeappx.exe"
            if (Test-Path $candidate) { return $candidate }
        }
    }
    return $null
}

$makeAppxPath = Find-MakeAppx
if (-not $makeAppxPath) {
    throw @"
makeappx.exe was not found. It ships with the Windows SDK
(https://developer.microsoft.com/windows/downloads/windows-sdk/). Install the
SDK, or pass the full path with -MakeAppx, then run this script again.
"@
}

$outDir = Join-Path $PSScriptRoot "out"
$stagingDir = Join-Path $outDir "staging"
$outFile = Join-Path $outDir ("Bloop_{0}_x64.msix" -f $Version)

if (Test-Path $stagingDir) { Remove-Item $stagingDir -Recurse -Force }
New-Item -ItemType Directory -Force -Path $stagingDir | Out-Null
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

# XML-escape the values before substituting them into the manifest.
function Escape-Xml([string]$text) {
    [System.Security.SecurityElement]::Escape($text)
}

$manifest = Get-Content $templatePath -Raw
# Drop the explanatory template comment so it does not end up in the package
# (and does not trip the placeholder check below).
$manifest = [regex]::Replace($manifest, '(?s)^\s*<\?xml[^>]*\?>\s*<!--.*?-->\s*', "<?xml version=`"1.0`" encoding=`"utf-8`"?>`r`n")
$manifest = $manifest.Replace("__IDENTITY_NAME__", (Escape-Xml $IdentityName))
$manifest = $manifest.Replace("__PUBLISHER_DN__", (Escape-Xml $Publisher))
$manifest = $manifest.Replace("__PUBLISHER_DISPLAY_NAME__", (Escape-Xml $PublisherDisplayName))
$manifest = $manifest.Replace("__DISPLAY_NAME__", (Escape-Xml $DisplayName))
$manifest = $manifest.Replace("__VERSION__", $Version)
if ($manifest -match '__[A-Z_]+__') {
    throw "The manifest template still contains an unreplaced placeholder."
}

[System.IO.File]::WriteAllText(
    (Join-Path $stagingDir "AppxManifest.xml"),
    $manifest,
    (New-Object System.Text.UTF8Encoding($false)))
Copy-Item $exe (Join-Path $stagingDir "Bloop.exe")
Copy-Item $assetsDir (Join-Path $stagingDir "Assets") -Recurse
$runtimeFiles = @("WebView2Loader.dll", "PresentMon-2.3.1-x64.exe")
foreach ($file in $runtimeFiles) {
    $source = Join-Path $ReleaseDir $file
    if (-not (Test-Path $source)) {
        throw "$file was not found in $ReleaseDir. Rebuild with build.cmd so the runtime files are copied next to Bloop.exe."
    }
    Copy-Item $source (Join-Path $stagingDir $file)
}

Write-Host "Packing $outFile..."
& $makeAppxPath pack /d $stagingDir /p $outFile /o
if ($LASTEXITCODE -ne 0) {
    throw "makeappx failed with exit code $LASTEXITCODE."
}
if (-not (Test-Path $outFile)) {
    throw "makeappx reported success but $outFile was not created."
}

$size = [math]::Round((Get-Item $outFile).Length / 1MB, 1)
Write-Host ""
Write-Host "Built $outFile ($size MB, unsigned)."
Write-Host "Upload it in Partner Center under your Bloop app > Packages."
Write-Host "The Microsoft Store signs MSIX submissions; do not sign it yourself."
Write-Host ""
Write-Host "Manifest identity:"
Write-Host "  Name:      $IdentityName"
Write-Host "  Publisher: $Publisher"
Write-Host "  Version:   $Version"
