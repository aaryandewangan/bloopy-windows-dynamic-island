# Partner Center submission kit — Bloop 3.0.1

Prepared copy for the Microsoft Store listing. Nothing here has been submitted
yet; the owner still needs to paste it into Partner Center and press Submit.

## Package

| Field | Value |
| --- | --- |
| File | `packaging\store\out\Bloop_3.0.1.0_x64.msix` (build with `make-store-msix.ps1`, git-ignored) |
| Size | Fill from the built MSIX output |
| SHA-256 | Fill from the built MSIX output |
| Identity Name | `Bloopy.Bloopy-WindowsDynamicIsland` |
| Publisher | `CN=E5985F27-7CAE-4E6C-9009-845FC95022B9` |
| Version | `3.0.1.0` |
| Display name | `Bloopy - Windows Dynamic Island` |
| Architecture | x64 |
| Minimum Windows | Windows 10 2004 (10.0.19041.0) |

The package is unsigned on purpose; the Store re-signs MSIX submissions.

## Listing fields

**Product name:** Bloopy - Windows Dynamic Island (as reserved in Partner
Center).

**Category:** Personalization (desktop customization / companion). Pick the
closest category Partner Center offers.

**Short description (≤ 256 characters):**

> A local-first desktop companion for Windows 11. Bloop lives at the top of
> your screen, reacts to music, games, notifications, focus and battery, and
> expands into a control panel.

**Description:**

> A little life on your desktop.
>
> Bloop is a local-first desktop companion for Windows 11. It hangs out as a
> small pill at the top of your screen, reacts to what you're doing and what's
> playing, and expands into a control panel when clicked.
>
> Bloop is a little character with eleven feelings and five activities, driven
> by what's actually happening on your PC: music, a running game, a new
> notification, low battery, focus sessions and idle time. Hover it for the
> compact pill with clock, date, weather, media controls and status; click it
> for the full panel.
>
> What's inside:
>
> - Home, Now Playing, Calendar, Focus, Performance, Notifications, Privacy and
>   Settings pages in one panel.
> - Media controls and now-playing artwork through Windows' own media session.
> - Notification reactions and a grouped, snoozable Notifications page when
>   Windows notification access is allowed.
> - Focus timer with Focus, Short break and Long break modes that keeps
>   counting while the island is collapsed.
> - Live audio visualizer and output switcher.
> - Wi-Fi and Bluetooth quick toggles, network speed, Wi-Fi signal and
>   Bluetooth battery levels.
> - Performance stats for CPU, GPU load, RAM, VRAM, disk and games.
> - Optional FPS capture with 1% lows and a frame-time graph using the bundled
>   PresentMon tool over Windows ETW. It is off by default, needs one
>   administrator prompt to opt in, and never hooks or injects into games.
> - Game HUD with per-game stat profiles that can follow the game's monitor.
> - Weather, synced lyrics with a local 14-day cache, and a Bloop character
>   editor.
>
> Private by design: no account, no ads, no analytics, no telemetry and no
> crash uploads. Preferences and notes stay in your AppData folder. The only
> network lookups are weather (your city), lyrics (track metadata to LRCLIB)
> and fallback artwork (title to iTunes Search or TVmaze). Camera and
> microphone previews run locally and are never recorded; the audio visualizer
> is analysed in memory only.
>
> Bloop runs without administrator rights. The only administrator prompt is the
> optional FPS capture opt-in. One copy runs per Windows session, and Quit
> Bloop lives in the tray menu.

**Features (up to 20 bullets):**

- A reactive Bloop character with 11 feelings and 5 activities
- Compact pill with clock, date, weather, media controls and status
- Expanded panel with 8 pages and a Bloop character editor
- Media controls and now-playing artwork from Windows' media session
- Notification reactions, grouping and snoozing (with notification access)
- Focus timer with Focus, Short break and Long break modes
- Live audio visualizer and audio output switcher
- Wi-Fi/Bluetooth toggles, network speed and Bluetooth battery levels
- CPU, GPU, RAM, VRAM and disk performance stats
- Optional FPS capture with 1% lows and frame-time graph (admin opt-in)
- Game HUD with per-game profiles and game-monitor follow
- Synced lyrics with local cache and timing offset
- Local-first: no account, no telemetry, no ads

**Screenshots (1920×1080 PNG, in `store-assets/screenshots/`):**

1. `01-home.png` — Home
2. `02-focus.png` — Focus
3. `03-now-playing.png` — Now Playing
4. `04-performance.png` — Performance
5. `05-frame-times.png` — 1% lows and frame times
6. `06-notifications.png` — Notifications
7. `07-settings.png` — Settings
8. `08-game-hud.png` — Game HUD settings
9. `09-gaming-overlay.png` — Gaming overlay
10. `10-privacy.png` — Privacy page

All screenshots use sample data and mock hardware readings; the Store listing
caption should not present them as measured results. Upload the PNGs directly;
keep the same order as the README gallery if captions are added.

**Store logos:** `store-assets/logo/bloop-logo-1024.png` and the assets already
packed inside the MSIX (`packaging/store/out/staging/Assets/`).

**Privacy policy URL:**
`https://aaryandewangan.github.io/bloopy-windows-dynamic-island/privacy.html`

**Support URL:**
`https://aaryandewangan.github.io/bloopy-windows-dynamic-island/support.html`

**Additional help / feedback:** GitHub Issues only —
`https://github.com/aaryandewangan/bloopy-windows-dynamic-island/issues`.
There is no support email inbox; do not invent one.

**Website:** none deployed yet. Do not link the uncommitted `website/` build
until it is hosted.

## Age rating (IARC questionnaire notes)

Answer honestly from the app's actual features: no violence, blood, gore,
sexual content, nudity, profanity, drugs, gambling, ads, in-app purchases or
social/user-generated content. Bloop does not let users communicate with each
other and does not share location with other users. Weather uses a city the
user picks (or approximate city for the weather lookup only). The expected
result is an Everyone / PEGI 3-type rating, but use the rating Partner Center
assigns after the questionnaire.

## Product declarations / data

- **Data collected by the publisher:** none. No account, analytics, telemetry,
  crash uploads, advertising or selling data.
- **Network requests made by features:** weather uses a city name (or
  approximate city from public IP) with Open-Meteo; IP geolocation uses
  get.geojs.io with ipinfo.io fallback; lyrics send track metadata to LRCLIB;
  fallback artwork sends a title to the iTunes Search API or TVmaze. These
  requests contain no identifiers, history or device IDs. See the privacy
  policy for the exact wording.
- **Local storage:** preferences and notes in `%APPDATA%\com.bloop.desktop\`
  and temporary FPS status files in `%LOCALAPPDATA%\Bloop\fps`.
- **Camera / microphone:** the Privacy page tests run entirely on the PC; the
  preview is never recorded, saved or uploaded. The optional audio visualizer
  analyses 16 volume bands in memory only.
- **Notifications:** read through `UserNotificationListener` with the user's
  permission. Notification text is never sent anywhere; grouping and snoozing
  happen on the PC.
- **FPS capture:** optional and off by default; one administrator prompt; uses
  PresentMon ETW; no game hooks or injection.
- **No admin rights at runtime** except the optional FPS helper opt-in.

## Capability justifications (if certification asks)

- **`runFullTrust`:** Bloop is a Win32/Tauri desktop companion that docks an
  always-on-top borderless window to the top of the screen and needs local
  access to Windows APIs for media sessions, notifications, audio loopback,
  radios, power/battery, performance counters and the tray icon.
- **`userNotificationListener`:** lets Bloop show the user's notifications in
  its Notifications page and react to new toasts. The data stays on the PC and
  the user must grant notification access; the app does not read notification
  content without that permission.

## Notes for certification testers

1. Install the MSIX from the Store; launch **Bloop**. The first run opens a
   short welcome to pick a city, accent colour, surface style, and optionally
   enable notification access. No account or sign-in is required.
2. Bloop appears as a small character at the top centre of the primary
   display. Hover it for the compact pill; click it for the expanded panel;
   press `Escape` or click outside to collapse.
3. To test notifications: allow notification access when prompted (or turn on
   Bloop under Settings → Privacy & security → Notifications → Notification
   access), then send a test toast (for example with PowerShell). The
   Notifications page lists current toasts.
4. To test FPS capture: open Settings and enable FPS capture; accept the single
   administrator prompt. PresentMon is bundled. This is optional and off by
   default; declining it leaves the rest of the app fully functional.
5. Quit Bloop from the tray icon (right-click → Quit Bloop). Launching again
   while it is running exits quietly by design; it does not open a second copy.
6. Real hardware readings replace sample values in the installed app; the
   README screenshots were taken with sample data. If no NVIDIA GPU is present,
   GPU temperature shows `—` deliberately instead of inventing a number.

## Owner checklist (manual Partner Center steps)

- [ ] Upload `packaging\store\out\Bloop_3.0.1.0_x64.msix`.
- [ ] Paste listing copy, features, screenshots, logos and links above.
- [ ] Confirm the privacy policy and support URLs open in a browser.
- [ ] Complete the age-rating questionnaire.
- [ ] Complete product declarations / data questions accurately.
- [ ] Submit for certification; only after it passes describe Bloop as
      available in the Microsoft Store.
- [ ] After install from the Store, verify the packaged `BloopStartup` task
      under Settings → Apps → Startup and update `packaging/store/README.md`.
