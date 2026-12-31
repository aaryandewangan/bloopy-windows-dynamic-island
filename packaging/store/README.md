# Shipping Bloop through the Microsoft Store

This folder turns the portable `release\Bloop.exe` into the unsigned MSIX
package you upload to the Microsoft Store. That is the route that makes Bloop's
notification reactions work **for everyone** who installs it:

- Windows only lets an app read other apps' notifications (`UserNotificationListener`)
  when the app has a **package identity** and declares the
  `userNotificationListener` capability.
- A Store-installed MSIX gets a real, signed package identity on every user's
  PC automatically — no Developer Mode, no "install this certificate first",
  no per-user `Add-AppxPackage -Register` step.
- MSIX submissions are re-signed by the Store for free. You do **not** need to
  buy a code-signing certificate (that is only needed for EXE/MSI Store
  submissions, which are not used here).

The local setup in `packaging\identity\` remains for development only; sparse
packages like that are not directly Store-submittable.

## Files

| File | Purpose |
| --- | --- |
| `AppxManifest.template.xml` | MSIX manifest template. Placeholders are filled from your Partner Center app identity. Declares `runFullTrust`, `userNotificationListener`, the `radios` device capability (Wi-Fi/Bluetooth toggles), and the `BloopStartup` startup task. |
| `make-store-msix.ps1` | Copies the release exe, logos and filled-in manifest into `out\staging\`, then runs `makeappx.exe` to produce `out\Bloop_<version>_x64.msix`. |
| `out\` | Generated (git-ignored): staging folder and unsigned `.msix`. |

## What you need first

Only you can create this account; the code side is already done.

1. A Microsoft account and a free (or current-price) **Partner Center developer
   registration** for the Microsoft Store. Individual registration may involve
   a one-time fee and identity verification — check Microsoft's current
   instructions on the Partner Center signup page.
2. In Partner Center: **Apps and features → New product → MSIX or PWA app**,
   reserve a name (for example *Bloop*; if taken, pick another available name).
3. Open the reserved app's **Product management → App identity** page and copy
   these three values:
   - **Package/Identity/Name** — looks like `12345Publisher.Bloop`
   - **Package/Identity/Publisher** — looks like `CN=1a2b3c4d-...`
   - **Publisher display name**

The Publisher value is tied to your developer account. It must be copied
exactly; a manifest built with a different publisher will be rejected by the
Store.

## Build the package

The script already defaults to the reserved Partner Center identity for
**Bloopy - Windows Dynamic Island** (Store ID `9P4CS1HW65DQ`):
`Bloopy.Bloopy-WindowsDynamicIsland` / `CN=E5985F27-7CAE-4E6C-9009-845FC95022B9` /
`Bloopy` / display name `Bloopy - Windows Dynamic Island`, version `3.0.1.0`.

```powershell
# from the project root, after .\build.cmd has produced release\Bloop.exe
.\packaging\store\make-store-msix.ps1
# if makeappx.exe is not on PATH or in Windows Kits:
.\packaging\store\make-store-msix.ps1 -MakeAppx "C:\path\to\makeappx.exe"
```

- Requires `makeappx.exe` from the Windows SDK (or the
  `Microsoft.Windows.SDK.BuildTools` NuGet package; its `bin\10.0.*\x64\`
  folder has a working `makeappx.exe`). The script looks on `PATH` and in
  `%ProgramFiles(x86)%\Windows Kits\10\bin\*\x64\`; if yours is elsewhere, pass
  `-MakeAppx "C:\path\to\makeappx.exe"`.
- `-Version 3.0.1.0` is the default. For every later submission, pass a higher
  version (for example `-Version 3.0.2.0`); the Store rejects a version that is
  not greater than the last published one.
- Pass `-IdentityName`, `-Publisher`, `-PublisherDisplayName` or `-DisplayName`
  only to override the reserved identity (for example for a different
  reservation). `-DisplayName` is used for `Properties/DisplayName` and both
  `VisualElements`/`StartupTask` display names.
- The output `out\Bloop_<version>_x64.msix` is unsigned on purpose. Upload it
  as-is; the Store signs it during publishing.

## Submit

1. In Partner Center, open the reserved app → **Packages → Upload package** and
   choose `packaging\store\out\Bloop_<version>_x64.msix`.
2. Fill in the Store listing (description, screenshots, category, age rating,
   support/privacy details). Prepared copy and direct answers are in
   [`listing.md`](listing.md); use the hosted privacy policy
   <https://aaryandewangan.github.io/bloopy-windows-dynamic-island/privacy.html>
   and support page
   <https://aaryandewangan.github.io/bloopy-windows-dynamic-island/support.html>.
3. Submit for certification. After it is published, anyone can install Bloop
   from the Store; the Store handles updates.

## What happens after install

- The first launch asks for notification access ("Allow Bloop to access your
  notifications?"). Once allowed, Bloop reacts to new toasts. If no prompt is
  shown, turn Bloop on under **Settings → Privacy & security → Notifications →
  Notification access**.
- **Startup** in Bloop's settings uses the packaged `BloopStartup` startup task,
  so it appears in **Settings → Apps → Startup** / **Task Manager → Startup
  apps**, where Windows users can also turn it off themselves. `launch_on_startup`
  is reconciled with the real task state on every launch: migrated settings
  that had startup enabled turn the Store task on; turning Bloop off from
  Windows Settings/Task Manager shows as off in Bloop, and turning it on there
  shows as on.
- **Real FPS capture** (optional, Settings → Game overlay) still needs one
  administrator prompt to register the elevated `BloopFpsHelper` logon task.
  In the Store build that task is registered against the fixed system
  `powershell.exe`; its inline command resolves the installed Bloop package
  by family name with `Get-AppxPackage` at each logon and runs that install's
  `Bloop.exe --fps-helper`. Store updates change the versioned `WindowsApps`
  folder, so the task survives updates without another prompt. The helper
  holds a per-session mutex so the wrapper task cannot stack duplicates.
- **Upgrading from a portable copy:** both builds share
  `%APPDATA%\com.bloop.desktop`, so settings carry over. On first Store launch
  Bloop removes the portable `HKCU\...\Run\Bloop` value (Store startup uses
  `BloopStartup`), and a Store launch takes over from a still-running portable
  `Bloop.exe` (or a previous Store version left running after an update):
  newer instances are asked to exit through a session event, and an older
  build from a different executable path is terminated. Uninstall the portable
  copy afterwards to avoid having two Bloop installs.

## Status / what is not verified yet

- `out\Bloop_3.0.1.0_x64.msix` is **built** (18.18 MB / 19,063,179 bytes,
  SHA-256 `E1AA117375885FFD4EBD2810A4832D1023154689993E1E756203D3D0313D948E`)
  with the reserved Partner Center identity: Name
  `Bloopy.Bloopy-WindowsDynamicIsland`, Publisher
  `CN=E5985F27-7CAE-4E6C-9009-845FC95022B9`, Publisher display name `Bloopy`,
  Display name `Bloopy - Windows Dynamic Island`, Version 3.0.1.0, x64.
  The package is unsigned on purpose. It has **not been uploaded or certified**
  in Partner Center yet and must not be described as Store-available until
  certification passes. If the package is rebuilt, update the size and SHA-256
  in `listing.md` (the catalogue file list and manifest stay identical, but the
  zip timestamps change the hash).
- The packaged `StartupTask` code path in `src-tauri\src\integrations\startup.rs`
  (including launch-time reconciliation) is written but has only been
  exercised through its fallback (portable / local sparse builds use the
  per-user `Run` key). Verify it after installing a Store-signed build.
- The Store FPS launcher task (`powershell.exe` resolving the package by
  family name), the helper mutex, and Store/portable single-instance takeover
  have only been statically verified; smoke-test them on a signed Store build:
  enable FPS, game HUD shows FPS, sign out/in, update the package and confirm
  the task keeps working, then try launching Store Bloop while a portable copy
  is running.
- WebView2 Runtime is not bundled in the MSIX. Windows 11 and updated Windows
  10 include the Evergreen runtime; a clean Windows 10 LTSC image may need the
  runtime installed first (same dependency as the portable build).
- Store certification may ask for a written justification for full-trust
  desktop apps / notification access; the prepared text is in
  [`listing.md`](listing.md). Bloop is a tray companion that reacts to
  notifications; it never hooks games or sends notification text off the PC.
