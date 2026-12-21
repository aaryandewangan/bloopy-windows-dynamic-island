# Registers (or removes) Bloop's app identity for Windows notification access.
#
#   notifications-setup.cmd              register Bloop in release\ (per-user)
#   notifications-setup.cmd status       show whether the identity is registered
#   notifications-setup.cmd unregister   remove the identity again
#
# No administrator rights are needed. Registration is per Windows user and
# works in Developer Mode (Settings > System > For developers). The identity
# points at release\Bloop.exe, so run this again after moving that folder.

[CmdletBinding()]
param(
    [Parameter(Position = 0)]
    [ValidateSet("register", "status", "unregister")]
    [string]$Action = "register",

    [string]$ReleaseDir = ""
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
if (-not $ReleaseDir) { $ReleaseDir = Join-Path $root "release" }
$sourceDir = Join-Path $PSScriptRoot "identity"
$packageName = "Bloop.Desktop"

function Get-BloopPackages {
    @(Get-AppxPackage -Name $packageName -ErrorAction SilentlyContinue)
}

function Show-Status {
    $packages = Get-BloopPackages
    if ($packages.Count -eq 0) {
        Write-Host "Bloop notifications: not set up (no app identity registered)."
        Write-Host "Run notifications-setup.cmd to register $ReleaseDir."
        return $false
    }

    $exe = Join-Path $ReleaseDir "Bloop.exe"
    Write-Host "Bloop notifications: app identity is registered."
    foreach ($pkg in $packages) {
        Write-Host "  Package: $($pkg.PackageFullName)"
        Write-Host "  Version: $($pkg.Version)"
    }
    if (Test-Path $exe) {
        Write-Host "  App:     $exe"
    } else {
        Write-Host "  App:     $exe was not found."
        Write-Host "           If you moved Bloop, re-run notifications-setup.cmd from its new folder."
    }
    Write-Host ""
    Write-Host "Next: start Bloop and choose Allow when Windows asks for notification access."
    Write-Host "If no prompt appears, enable Bloop under Settings > Privacy & security >"
    Write-Host "Notifications > Notification access; Bloop picks it up within a few seconds."
    return $true
}

function Unregister-Identity {
    $packages = Get-BloopPackages
    if ($packages.Count -eq 0) {
        Write-Host "Bloop notifications: nothing to remove (no app identity registered)."
        return
    }
    foreach ($pkg in $packages) {
        Write-Host "Removing $($pkg.PackageFullName)..."
        Remove-AppxPackage -Package $pkg.PackageFullName
    }
    Write-Host "Done. Bloop still runs, just without notification reactions."
}

function Register-Identity {
    $exe = Join-Path $ReleaseDir "Bloop.exe"
    if (-not (Test-Path $exe)) {
        throw "Bloop.exe was not found in $ReleaseDir. Build it first with build.cmd."
    }
    if (-not (Test-Path (Join-Path $sourceDir "AppxManifest.xml"))) {
        throw "Missing packaging files in $sourceDir."
    }

    # The manifest and its logos live in the external location (the folder
    # with Bloop.exe), because Windows resolves them relative to that folder.
    Copy-Item (Join-Path $sourceDir "AppxManifest.xml") (Join-Path $ReleaseDir "AppxManifest.xml") -Force
    Copy-Item (Join-Path $sourceDir "Assets") (Join-Path $ReleaseDir "Assets") -Recurse -Force

    $running = Get-Process -Name "Bloop" -ErrorAction SilentlyContinue
    if ($running) {
        Write-Host "Bloop is running. Quit it from the tray icon first if registration fails."
    }

    # Replace any earlier registration so a moved folder or new build is picked up.
    foreach ($pkg in Get-BloopPackages) {
        Write-Host "Replacing existing registration $($pkg.PackageFullName)..."
        Remove-AppxPackage -Package $pkg.PackageFullName
    }

    $manifest = Join-Path $ReleaseDir "AppxManifest.xml"
    Write-Host "Registering Bloop app identity for $ReleaseDir..."
    try {
        Add-AppxPackage -Register $manifest -ExternalLocation $ReleaseDir
    } catch {
        Write-Host ""
        Write-Host "Registration failed: $($_.Exception.Message)"
        Write-Host ""
        Write-Host "Common fixes:"
        Write-Host "  - Quit Bloop from the tray (right-click > Quit Bloop) and try again."
        Write-Host "  - Make sure Developer Mode is on (Settings > System > For developers)."
        Write-Host "  - Keep Bloop.exe and the release folder where they are; the identity points there."
        throw
    }

    Write-Host ""
    Show-Status | Out-Null
}

switch ($Action) {
    "status" { Show-Status | Out-Null }
    "unregister" { Unregister-Identity }
    "register" { Register-Identity }
}
