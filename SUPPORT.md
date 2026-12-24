# Bloop Support

## Quick fixes

- **FPS shows "—":** enable FPS capture in Settings (one administrator prompt).
  After a Store update, click **Re-enable FPS** if the helper points at the old
  version.
- **Notifications are empty:** allow notification access in Settings, or in
  Windows Settings > Privacy & security > Notifications > Notification access.
  The portable build also needs `notifications-setup.cmd` (Developer Mode).
- **Weather or lyrics missing:** check your internet connection and the city in
  Settings.
- **GPU temperature missing:** GPU temperature needs an NVIDIA GPU with
  `nvidia-smi`; AMD and Intel adapters report load and VRAM through Windows GPU
  counters instead.
- **Bloop disappeared:** look for the tray icon and right-click > Quit Bloop,
  then start Bloop again. Only one copy runs at a time.
- **Pill is locked (clicks pass through):** right-click the tray icon and
  untick "Lock pill".

## Report an issue

Open an issue at
https://github.com/aaryandewangan/bloopy-windows-dynamic-island/issues with
your Windows version, what you did, and what you expected.

Contact: GitHub Issues only (no support inbox or email).

Also online at
<https://aaryandewangan.github.io/bloopy-windows-dynamic-island/support.html>.
