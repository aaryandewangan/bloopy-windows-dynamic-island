# Bloop

<p align="center">
  <img src="store-assets/logo/bloop-logo-300.png" alt="Bloop logo" width="180" />
</p>

> A little life on your desktop.

**Website:** <https://aaryandewangan.github.io/bloopy-windows-dynamic-island/> — features, looks, privacy, FAQ and downloads.

Bloop is an animated desktop companion for Windows 11. It lives in a small
floating pill pinned to the top center of the screen (in the spirit of Apple's
Dynamic Island): a little blob character hangs out there, reacts to what you do
and what's playing, and expands into a control panel when clicked.

**Download:** grab the latest portable build (Windows x64) from
[Releases](https://github.com/aaryandewangan/bloopy-windows-dynamic-island/releases/latest).
Checksums are attached to every release. See [PRIVACY.md](PRIVACY.md),
[SUPPORT.md](SUPPORT.md) and [RELEASING.md](RELEASING.md). The policy and quick
fixes are also published online at
<https://aaryandewangan.github.io/bloopy-windows-dynamic-island/privacy.html>
and
<https://aaryandewangan.github.io/bloopy-windows-dynamic-island/support.html>.

**First run:** Bloop opens a short guided tour covering the island tabs,
controls, the game HUD, alerts and setup (city, temperature unit and launch on
startup). It can be replayed any time from **Settings > Tutorial > Play
tutorial** without resetting your settings. Only one copy runs per Windows
session; launching again simply exits.

## Screenshots

| Home | Focus |
| :---: | :---: |
| ![Home](store-assets/screenshots/01-home.png) | ![Focus](store-assets/screenshots/02-focus.png) |
| **Now Playing** | **Performance** |
| ![Now Playing](store-assets/screenshots/03-now-playing.png) | ![Performance](store-assets/screenshots/04-performance.png) |
| **1% lows & frame times** | **Notifications** |
| ![Frame-time graph](store-assets/screenshots/05-frame-times.png) | ![Notifications](store-assets/screenshots/06-notifications.png) |
| **Make it yours** | **Game HUD settings** |
| ![Settings](store-assets/screenshots/07-settings.png) | ![Game HUD settings](store-assets/screenshots/08-game-hud.png) |
| **Gaming overlay** | **Privacy** |
| ![Gaming overlay](store-assets/screenshots/09-gaming-overlay.png) | ![Privacy](store-assets/screenshots/10-privacy.png) |

*Screenshots use sample data and mock hardware readings.*

## Bloop character and editor

Bloop's mascot is a little character powered by the open-source visi-react
library (MIT). Its feelings are event-driven rather than random: music makes it
delighted, a running game makes it curious (unsure at low FPS), mic or camera
capture makes it curious (disdainful when the mic is muted), low battery makes
it deflated, charging feels warm, a full charge is delightful, a new
notification startles it, and opening the panel earns a warm greeting. Left
alone for a while it drifts from its resting mood through curious (45 s),
docile (2 min), unsure (3.5 min), deflated (5 min) and angry (7 min).

**Settings → Bloop character → Edit Bloop** opens a dedicated Bloop editor page
(not part of the Settings scroll) with a live, box-free preview. It exposes
every character option, saved with the rest of Bloop's settings:

- character: any of the 7 figure presets, 8 heads and 7 bodies (56 combinations),
- resting mood, spikiness (0–100%), ball while working, follow pointer,
- colours: colour-wheel turn, global tint and optional custom palettes for each
  individual feeling,
- preview controls for all 11 feelings, the 5 activities, figure/ball form and
  random gestures, plus reset buttons.

## Features

- **Bloop character** — a visi figure with all eleven feelings (calm, warm,
  curious, unsure, delighted, startled, angry, deflated, docile, disdainful,
  neutral) and five activities, driven by what is happening on your PC plus
  small accent gestures (singing along, listening fidgets, idle fidgets).
- **Compact island (mini, hover pill, game HUD)** — the island hangs flush from
  the top edge of the screen. At rest it is just Bloop: a tiny 52×36 logical px
  character with no pill background. Hover Bloop and it morphs into the full
  compact pill showing a live status line
  (the current track while music plays, the newest notification's heading and
  app while it reacts, or Bloop's mood copy), clock/date/weather, mic/camera
  badges, the activity indicator (equalizer bars while music plays, a pulsing
  dot otherwise), playback controls while a track is loaded (previous,
  play/pause, next and repeat), the lock chip and a **stay visible** pin chip.
  After the pointer leaves, the pill lingers for 5 seconds so it stays readable
  before shrinking back to Bloop; with stay visible on, the pill stays minimized
  on screen until it is unpinned. The pin's neighbour is the **move** handle:
  drag it to reposition the island anywhere on screen (including other
  monitors); the position is saved and used for both compact and expanded
  shapes, and double-clicking the handle snaps it back to top center. The pill
  stretches wider for longer status lines. While a game is running (with **auto game HUD** on) the game overlay replaces the mini Bloop: a live stat card with the game name, session timer, the
  selected performance stats (CPU, GPU, FPS, temp, RAM, VRAM, clock) and a mini graph, shown only while gaming. **No Bloop while gaming** in Settings
  hides the Bloop character completely during a game so only the overlay
  shows, and Bloop returns when you exit. The overlay has its own **move**
  handle (drag anywhere on screen, double-click to reset) and **pin** chip that
  locks it in place; the pin can also be toggled in Settings. **Lock
  pill** in the tray menu (or the lock chip on the pill) makes the compact
  island a click-through overlay so clicks and hovers pass through to whatever
  is behind it; unlocking brings interaction back.
- **Click to expand, click again to collapse** — the window itself tweens
  between the compact island (72×46 logical px as mini Bloop, up to 640×66 as
  a stretched pill/HUD) and the expanded panel (1000×510 including the
  transparent side/bottom margin) with an ease-out resize while staying anchored
  to the top edge of the screen, horizontally centered and always on top. Clicking outside the
  island (focus loss) minimizes it to the stage-1 pill for the hover linger,
  while `Escape` or the close control collapses it to the eyes-only mini. Clicking Bloop makes Bloop
  bounce; hovering it makes Bloop peek.
- **Expanded panel** — hero blob with a live status headline and detail line, a
  battery chip, a media card and a settings row. Pages swap sideways with View
  Transitions (outgoing and incoming pages slide together, with no second
  slide afterwards): use the dots (with hover labels), arrow/PageUp/PageDown/
  Home/End keys, a horizontal swipe with a preview chip of the incoming page
  and velocity-based flick detection, or a
  two-finger horizontal trackpad swipe / Shift+wheel. The Performance page graphs every metric live: CPU, GPU load,
  GPU heat, frame rate, RAM, VRAM, disk usage and game CPU.
- **Media integration (Windows GSMTC)** — reads the system's now-playing
  session (title, artist, album, playing state) once a second and reacts to
  play/pause and track changes. The media card's previous / play-pause / next
  buttons send real requests to the active media app. **Now Playing artwork** —
  the hover pill, Home's Now playing card and the player card show a faded
  background of what is playing: the session's own thumbnail (album cover,
  browser media art) when the app exposes one, otherwise a keyless lookup
  (iTunes Search for songs/movies, TVmaze for TV series). When a session only
  reports a platform name (for example Netflix on Opera reports title
  "Netflix" with no thumbnail), a platform-tinted backdrop with a faint
  watermark is shown instead.
- **Notifications (with app identity)** — when Bloop has a Windows app identity
  and notification access (see *Notifications* below), it watches the Action
  Center and reacts to each new toast with its "Ooh, a ping!" notice for
  ~2.6 seconds. The pill shows the notification's heading and app (for example
  `Priya` / `Windows PowerShell`); the expanded panel's detail line shows
  `app — title`. Only the newest unseen toast fires per poll, and toasts
  already waiting when Bloop starts are ignored.
- **Notifications page** — the page right after Performance lists the
  notifications currently in Windows Notification Center, newest first, with
  app badge, title, preview and relative time. Clicking one opens the app that
  sent it (through its Windows AppUserModelId, or its executable for path-style
  ids). Each row has a × button to dismiss just that notification, and
  **Dismiss all** clears the whole list; both remove the toast from the Windows
  Action Center as well.
- **Focus page (Phase 1)** — Pomodoro/countdown timer with Focus, Short break and
  Long break modes, start/pause/resume/reset, editable phase lengths, a gentle
  Web Audio chime and a live countdown chip on the compact pill. The timer runs
  in Rust, so it keeps counting while the island is collapsed. A **Quick
  toggles** card switches Wi-Fi and Bluetooth radios (Windows Radio API), mutes
  the microphone, toggles playback, pins the pill and locks click-through.
- **Live audio visualizer (Media page)** — 16 real spectrum bars captured from
  the default audio output with WASAPI loopback and reduced in Rust; bars stay
  flat during silence. Audio is analysed in memory only and never recorded.
  An **Output** picker on the same page lists active playback devices and
  switches the Windows default output.
- **Network & Bluetooth battery** — live download/upload speed, Wi-Fi SSID and
  signal (or Ethernet) on the Focus page; connected Bluetooth devices with
  battery levels appear as a header chip and tooltip.
- **Audio output switcher** — the Media page lists active output devices by
  name and switches the default playback device for apps, media and games.
- **FPS 1% lows & frame-time graph (Phase 2)** — the PresentMon helper now
  reports a rolling **1% low** (slowest 1% of frames) and a 60-point frame-time
  series. The compact HUD graph switches from CPU/FPS history to real frame
  times (in ms) while capture is active, and Performance shows the 1% low
  alongside FPS. **1% Low** is also a selectable HUD stat.
- **Per-game HUD profiles** — in Performance while a game is running, toggle
  the stats wanted for that executable; the profile is saved by game name and
  overrides the default HUD stats only for that game. Profiles are listed and
  removable in Settings → Game HUD.
- **HUD follows the game's monitor** — with *Show the HUD on the game's screen*
  on, the compact game HUD moves to the top-center of the monitor the game is
  running on and returns to Bloop's saved position when the game exits. Drag
  the HUD to override it for that session (double-click the handle to snap it
  back to the game monitor).
- **AMD / Intel GPU telemetry** — when `nvidia-smi` is absent, GPU 3D load and
  VRAM come from Windows' GPU performance counters (DXGI adapter + PDH), with
  no admin rights. Temperature stays “—” for those adapters because Windows
  doesn't expose it without vendor tools.
- **Lyrics offset & persistent cache** — the synced-lyrics header has −/+ 0.25 s
  sync steppers (saved in settings; + delays highlighting) and fetched LRCLIB
  lyrics are cached locally for 14 days so repeats and offline playback still
  show them.
- **Notification grouping & snooze** — the Notifications page groups alerts by
  app with collapsible count headers. Each notification can be snoozed in Bloop
  for 15 min, 1 hour or 4 hours; it stays in Windows, moves to the Snoozed
  section, and returns automatically or via **Restore**.
- **Battery integration** — polls the power status every 10 seconds. Bloop gets
  sleepy at ≤20% while discharging (and perks up when you plug in / celebrate
  when charging completes). Desktops without a battery simply show an AC chip.
- **Behavior engine** — a pure Rust state machine that prioritises events
  (user interaction > notifications > media > battery/system > spontaneous
  idle animations), enforces per-animation cooldowns and avoids repeating the
  same idle animation twice in a row. While music plays, the idle base is a
  looping groove rather than idle breathing; while the battery is low it is
  the sleepy base state.
- **Settings** — persisted to `%APPDATA%\com.bloop.desktop\settings.json`:
  - six blob accent colours (Mint, Sky, Lilac, Peach, Butter, Rose) or any
    custom button colour (falls back to the accent),
  - island background: surface styles (Glass, Matte, Clear, Midnight, Aurora),
    a custom island colour override, and an island transparency slider
    (0–65% see-through; text and controls stay solid),
  - liveliness (1–5, scales how often spontaneous idle animations happen),
  - `Auto` toggles spontaneous idle animations on/off,
  - `Startup` toggles launch at sign-in. When Bloop is installed as a packaged
    MSIX app it enables/disables the packaged `BloopStartup` startup task
    (which also appears in Settings → Apps → Startup and Task Manager → Startup
    apps); for the portable executable and the local identity setup it
    registers/unregisters the per-user
    `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` value `Bloop` (no
    admin rights needed).
- **Tray icon** — "Quit Bloop" is the way to exit (the island has no title bar
  or close button and does not appear on the taskbar).
- **Accessible + reduced-motion aware** — buttons expose labels and
  `aria-pressed`/`aria-expanded` state, the focused element has a visible ring,
  and CSS animations are effectively disabled when Windows' "reduce motion"
  preference is on.
- **Browser preview** — running the Vite dev server without Tauri opens a mock
  mode with sample data (`Midnight City` / `M83`, 76% battery) so the UI can be
  previewed in any browser.

## Running Bloop

### Standalone executable

Double-click **`release\Bloop.exe`**.

It is a self-contained release build (the frontend is embedded; no Node, dev
server or console window is needed) and does not require administrator rights.
Keep the files `build.cmd` places beside it together when moving or sharing
Bloop: `Bloop.exe`, `WebView2Loader.dll` (lets Bloop start on PCs that do not
already have another app's copy on PATH) and `PresentMon-2.3.1-x64.exe` (for
optional FPS capture). Move the folder anywhere you like — if you enable
`Startup`, Bloop registers the location it was launched from, so turn `Startup`
on after moving the folder.

The blob, media controls, battery reactions, expanded panel, settings and tray
icon work straight from the exe. **Notification reactions** additionally need a
Windows app identity (see *Notifications and app identity* below).

### From source

One-time: Node.js 20.19+ (or 22.12+) and the Rust toolchain.

```powershell
npm install
.\dev.cmd      # development: Vite hot reload + debug Rust build
.\build.cmd    # release: produces release\Bloop.exe
```

`dev.cmd` and `build.cmd` also set the GNU-toolchain environment variables this
machine needs (see below).

## Notifications and app identity

Windows only lets an app read other apps' toast notifications through the
`UserNotificationListener` API, and only when the app has a **package identity**
and declares the `userNotificationListener` capability. A plain unpackaged
`Bloop.exe` has no identity, so without the steps below Bloop still runs
normally but does not react to notifications; it writes one line
`notifications: off (Bloop has no app identity here; ...)` to stderr.

### Local / portable setup on this PC

1. Turn on Developer Mode (Settings → System → For developers). It is required
   to register a sparse package without a certificate.
2. From the project folder run `notifications-setup.cmd`. It copies
   `AppxManifest.xml` and `Assets\` into `release\` and registers
   `release\Bloop.exe` as a sparse package named `Bloop.Desktop` that points at
   that folder and declares the `runFullTrust` and `userNotificationListener`
   capabilities. No administrator rights are needed; registration is per
   Windows user.
3. Start Bloop. On first use Windows asks for notification access — choose
   **Allow**. If no prompt appears, enable Bloop under **Settings → Privacy &
   security → Notifications → Notification access**; Bloop notices the change
   within about 5 seconds without a restart.
4. Trigger a new Windows toast — any app that shows a normal banner works, or
   send one from PowerShell:

   ```powershell
   [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
   [Windows.UI.Notifications.ToastNotification, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
   [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
   $xml = New-Object Windows.Data.Xml.Dom.XmlDocument
   $xml.LoadXml('<toast><visual><binding template="ToastGeneric"><text>Priya</text><text>Call me when you are free</text></binding></visual></toast>')
   $toast = New-Object Windows.UI.Notifications.ToastNotification $xml
   $appId = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
   [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show($toast)
   ```

   Bloop reacts within ~2 seconds (pill: `Priya` / `Windows PowerShell`).

Manage the registration with:

```powershell
.\notifications-setup.cmd status        # shows package name, version, app path
.\notifications-setup.cmd unregister    # removes the identity; Bloop keeps working
```

The registration is tied to the folder `release\`. If you move or delete it,
run `notifications-setup.cmd` again from the project root (the script also
accepts `-ReleaseDir <folder>` through
`packaging\notifications-setup.ps1`).

### For all users (Microsoft Store MSIX)

The public distribution route is the **Microsoft Store**: the Store installs a
signed MSIX package with a real package identity on every user's PC, so end
users need no Developer Mode, no setup script and no certificate — only the
one-time "Allow" prompt for notification access. The Store re-signs MSIX
submissions for free, so no code-signing certificate purchase is needed.

The 3.0.1.0 MSIX is built locally with the Windows SDK `makeappx.exe` from
the Partner Center identity
(`packaging\store\out\Bloop_3.0.1.0_x64.msix`, git-ignored, unsigned); it is
**not yet uploaded or certified** in Partner Center. The manifest template,
`make-store-msix.ps1` pack script, submission checklist and step-by-step
Partner Center instructions are in
[`packaging/store/README.md`](packaging/store/README.md) and
[`packaging/store/listing.md`](packaging/store/listing.md). The Store MSIX also
switches the `Startup` setting to the packaged `BloopStartup` startup task;
that branch is written but has not yet been exercised in a real packaged
install from the Store.

## Toolchain on this machine (GNU fallback)

This machine has no MSVC C++ build tools installed, so the project is built with
Rust's GNU toolchain (`stable-x86_64-pc-windows-gnu`). MSVC is the officially
supported Tauri toolchain; the GNU setup below is verified to compile, link and
launch Bloop here, but it is not an official Tauri configuration.

One-time setup (already done on this machine):

1. `rustup toolchain install stable-x86_64-pc-windows-gnu --profile minimal`
2. WinLibs MinGW-w64 (GCC + binutils) unpacked to
   `%USERPROFILE%\.bloop-tools\mingw64`

Because the project path contains a space (`Dynamic Island`), MinGW's `windres`
fails if the build directory contains the space. Setting `CARGO_TARGET_DIR` to a
space-free location avoids the problem. `dev.cmd` and `build.cmd` already do
this; for manual `cargo` commands:

```powershell
$env:Path = "$env:USERPROFILE\.cargo\bin;$env:USERPROFILE\.bloop-tools\mingw64\bin;$env:Path"
$env:CARGO_TARGET_DIR = "$env:USERPROFILE\.bloop-target"
$env:RUSTUP_TOOLCHAIN = "stable-x86_64-pc-windows-gnu"
```

Under MinGW the linker prints a benign
`multiple non-default manifests` warning; the resulting executable works.

### Recommended long-term setup (MSVC)

Install the "Desktop development with C++" workload from Visual Studio Build
Tools, keep the default `stable-x86_64-pc-windows-msvc` toolchain, and drop the
GNU environment variables above.

## Tests

67 Rust unit tests cover settings persistence/sanitising (including Bloop
character options), notification matching (newest-unseen selection, silent
first poll, reused ids, readable app-id fallback, newest-first list cap) and
click-to-open app resolution (AppsFolder AUMIDs, path-style ids, missing ids),
media and battery transition detection, layout dimensions, FPS helper parsing
and device detection.

```powershell
# from src-tauri, with the environment variables above set
cargo test
```

Frontend type-checking runs as part of `npm run build` (`tsc && vite build`).

## Project layout

```
src/                            React + TypeScript frontend
  App.tsx                       Renders <Island />
  components/
    Island.tsx                  Island shell: compact/expanded layers, click/hover wiring
    Blob.tsx                    Bloop mascot host (visi canvas + effect glyphs)
    ExpandedPanel.tsx           Hero status, battery chip, media card, settings row
    ActivityIndicator.tsx       Equalizer bars / pulsing dot
  hooks/useBloop.ts             State, Tauri event subscriptions, optimistic settings, blur/Escape
  services/bridge.ts            Typed invoke/event bridge + in-memory browser mock
  services/copy.ts              Status headline/detail copy per animation, media, notification, battery
  animations/blob.css           Blob keyframes for every animation, notes/zzz/bubble, reduced motion
  styles/global.css             Transparent document reset, theme variables
  styles/island.css             Pill, compact & expanded layouts, controls
src-tauri/
  tauri.conf.json               Window + bundle configuration
  capabilities/default.json     Tauri permissions for the island window
  src/
    main.rs / lib.rs            Entry point, setup, tray icon, run-loop events, invoke handlers
    island.rs                   Window placement, DPI scaling, expand/collapse tween
    core/config.rs              Layout constants + settings persistence (source of truth)
    core/events.rs              ActivityEvent enum
    core/state.rs               AppState + Snapshot shared with the frontend
    behavior/                   Behavior engine, personality rules, priorities, RNG, animation types
    integrations/media.rs       GSMTC watcher + playback control
    integrations/notifications.rs  Windows toast watcher (UserNotificationListener)
    integrations/battery.rs     GetSystemPowerStatus watcher + transition detection
    integrations/startup.rs     Launch at sign-in: packaged StartupTask or per-user Run key
    commands/                   Tauri commands: get_snapshot, interaction, set_expanded,
                                media_control, update_settings
    platform/windows.rs         DWM corner-rounding opt-out, show-without-activating
packaging/
  identity/                     Sparse package manifest + logos (local notification identity)
  notifications-setup.ps1       Register / status / unregister the local identity
  store/                        Microsoft Store MSIX manifest template, pack script, guide, listing kit
notifications-setup.cmd         Shortcut to packaging\notifications-setup.ps1
website/                        Next.js 16 multi-page site (home, features, looks, privacy, faq, download)
docs/                           GitHub Pages output: static export of website/ plus the legacy privacy.html and support.html
store-assets/                   Logo and 1920x1080 Store/README screenshots (not used on the website)
```

`src-tauri/src/core/config.rs` is the source of truth for logical layout
dimensions; the CSS mirrors them (see the comments in `src/styles/global.css`
and `island.css`). Keep both in sync when changing the layout.

## Website

The public site lives at <https://aaryandewangan.github.io/bloopy-windows-dynamic-island/>
(GitHub Pages, served from `docs/` on `main`). It is a Next.js app in `website/`.

```powershell
cd website
npm install
npm run dev          # local preview on http://localhost:3000
npm run build:pages  # static export under /bloopy-windows-dynamic-island, synced into docs/
```

`npm run build:pages` is the only deploy step: commit the refreshed `docs/`
folder and push to `main`. Pages rebuilds automatically. The export keeps the
legacy `docs/privacy.html` and `docs/support.html` pages so the URLs linked from
`PRIVACY.md` keep working. Do not edit `docs/` by hand.

## Known limitations

These are honest gaps, not hidden placeholders:

- **Notification reactions need an app identity.** Reading other apps' toasts
  only works when Bloop has a package identity with the `userNotificationListener`
  capability and the user has allowed notification access. Locally that means
  `notifications-setup.cmd` plus Developer Mode (sparse package, per user,
  points at `release\`). For everyone else it means installing the Microsoft
  Store build. The 3.0.1.0 MSIX is built and ready to upload with the reserved
  Partner Center identity, but it has **not been uploaded or certified** in
  Partner Center yet; until it is published, the portable and installer builds
  are the public downloads.
- **Notification limits.** Only toast notifications are read
  (`NotificationKinds::Toast`), not tiles or badges. The Action Center is polled
  every 2 seconds, so a reaction can lag by up to ~2 s. If several toasts arrive
  within one poll, Bloop reacts once to the newest unseen one. Toasts already
  present when Bloop starts are recorded silently and ignored. Bloop reacts and
  lists notifications; clicking one on the Notifications page opens the app that
  sent it, but Bloop cannot focus that exact toast, trigger its
  Conversation/action buttons, dismiss it or reply to it, and the reaction
  lasts ~2.6 seconds. The `app — title` detail is only visible if the
  panel was already expanded: clicking the pill during a notice triggers the
  higher-priority user bounce instead. Live tests used `ToastGeneric` toasts
  only; the legacy `ToastText02`/`ToastText01` fallback in the reader is
  implemented but has not been verified against a live legacy toast. When an
  app exposes no display name, Windows returns its AppUserModelId; Bloop
  shortens that to the executable name (`powershell`, not `Windows PowerShell`).
- **No download-completion source.** The engine has a "celebrate" hook for it,
  but no browser/download integration exists yet.
- **Album art / scrubber.** GSMTC exposes album-art thumbnails as WinRT
  streams; the media card currently shows a generated note tile instead of the
  cover image. There is no progress bar. Without an active session the card
  shows "Nothing playing" with disabled controls.
- **Polling, not push.** Media is polled once per second, notifications every
  two seconds and battery every 10 seconds, so a reaction can lag a real change
  by up to those intervals.
- **Media controls are best effort.** Some apps ignore or reject GSMTC
  play/pause/skip requests; errors are logged to the console and the UI simply
  reflects whatever state the system reports next.
- **No battery / desktops.** Machines without a battery show an `AC` chip and
  never fire battery reactions (verified logic; this laptop reports a real
  battery).
- **Transparent margin is hit-testable.** The 10 px transparent padding around
  the pill (for the shadow) belongs to the window and intercepts clicks inside
  the window rectangle rather than clicking through to what's underneath.
  True click-through would need a per-pixel hit-test region.
- **Primary monitor only.** Bloop pins itself to the top center of the primary
  monitor and re-centers when the display scale factor changes, but there is no
  tray option to move it to another monitor.
- **Public build still unsigned; Store package pending.** `build.cmd` produces
  a portable `release\Bloop.exe` (`--no-bundle`), so SmartScreen may warn. The
  unsigned Store MSIX is built locally from the 3.0.1.0 manifest
  (`packaging\store\out\Bloop_3.0.1.0_x64.msix`) and is waiting for Partner
  Center upload and certification. The packaged `StartupTask` branch in
  `integrations/startup.rs` (used by an MSIX install) is written but has only
  been exercised through its Run-key fallback in unpackaged and sparse-identity
  runs; it is not yet verified against a real packaged install. The GNU
  toolchain used here is an unofficial Tauri configuration (see above).
- **Browser preview is mock-only.** In a plain browser the bridge substitutes
  sample data; only the Tauri window talks to the real backend.
