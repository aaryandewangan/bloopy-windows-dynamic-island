# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Windows 10/11 desktop users who want a glanceable companion at the top of the
screen while working, listening to music, or gaming. They interact briefly:
hover or click the island, read what matters, and get back to their task.

Website visitors: Windows users who want a dynamic island for their desktop and
are deciding whether Bloop is worth downloading. Primary action on the site:
download the Windows build.

## Product Purpose

Bloop is a local-first dynamic-island companion: a small floating pill with a
living character (Bloop) that shows time, weather, media, calendar notes,
notifications, privacy and performance status, and expands into a full control
panel. Success is a calm, honest, glanceable surface with no accounts, ads or
telemetry.

The website exists to turn a Windows visitor into a download from a position of
trust: show the real product, state only true capabilities, and make the
download obvious.

## Positioning

A character-led Windows dynamic island: the mascot is always present, reacts to
real system events (music, game, battery, mic/camera, notifications), and the
same island morphs from mini character to pill to HUD to full panel. Values are
honest: unavailable data shows an em dash with a reason, never invented.

## Operating Context

The island hangs flush from the top edge of the screen. Hover reveals a compact
pill, click (or auto for first run) opens a 720x480 logical panel with eight
pages: Home, Now Playing, Calendar, Focus, Performance, Notifications, Privacy
and Settings. Home is the default landing page and the daily overview.

The marketing website lives in `website/` (Next.js App Router) inside the same
repository as the Tauri app. The public GitHub release and product truth are the
proof assets. The site uses authored illustrations of Bloop, not screenshots
(store screenshots stay in `store-assets/screenshots/` for the release/Store).

## Capabilities and Constraints

Local-first; no admin rights at runtime; no game hooking/injection; single
instance; settings and notes in local AppData; network lookups only for weather,
lyrics and artwork. The expanded panel has a dark translucent surface with
accent colour, user-selectable surface styles (glass, matte, clear, midnight,
aurora), and must fit 720x480 logical px without page scroll except long lists.
The optional FPS helper (one UAC prompt to opt in) uses PresentMon ETW for FPS,
1% lows and frame times; the Focus timer and game HUD run in Rust so they keep
working while collapsed; per-game HUD profiles and the follow-game-monitor
overlay are opt-out preferences; lyrics are cached locally; notifications are
grouped and can be snoozed in Bloop without touching Windows.

Website constraints:
- Never fabricate claims, testimonials, benchmarks, user counts, or reviews.
- Demo/preview data that is illustrative must be honest about being a preview;
  performance figures shown in the site preview are illustrative of the app UI,
  not measured claims.
- Current public release: v3.0.0 (portable x64 ZIP, NSIS setup EXE and MSI;
  Store kit prepared at 3.0.0.0). Privacy: camera/mic previews are local-only, audio
  visualizer stays in memory, notification text is never sent, snooze is
  in-app only.
- Resolved (2026-12-24 user redesign): single editorial "Riso Daybook" page in
  cream/ink/vermilion with illustrated Bloop panels, no screenshots, Bloop notch
  navbar kept; download CTA primary.

## Brand Commitments

Name: Bloop (mascot always called Bloop; publisher Bloopy). Character: mascot
with event-driven feelings. Voice: warm, concise, playful but calm.
Existing assets: `store-assets/logo/bloop-logo-1024.png`, `bloop-logo-300.png`,
app icon, ten real screenshots from the 0.2.0 capture pass in
`store-assets/screenshots/` (not used on the website).
The user cited https://skiper-ui.com/v1/skiper1 and
https://www.vengenceui.com/components as the interaction-quality bar, rejected
the earlier dark-glass site as "AI slop", and pinned a new visual reference:
"Morning, Mostly." editorial print (cream newsprint, heavy grotesk + one orange
word, horizontal illustrated panels, time rail). Bloop companion is the focus,
the Bloop dynamic-island notch is the navbar, and screenshots are not used.
Build path recorded in `.impeccable/config.json`: code (image generation failed).

## Evidence on Hand

- Working app with real feeds (GSMTC media, Open-Meteo weather, local notes,
  hardware counters, game detection, devices). Sample data in browser mock only.
- Real release: https://github.com/aaryandewangan/bloopy-windows-dynamic-island/releases/tag/v3.0.0
  with `Bloop-3.0.0-portable-x64.zip`, `Bloop_3.0.0_x64-setup.exe`,
  `Bloop_3.0.0_x64-en-US.msi`, SHA256SUMS.
- Store package manifest ready at `3.0.0.0`; MSIX not yet built/uploaded or
  published in Microsoft Store.
- No user testimonials, press coverage, measured benchmark claims, or pricing
  exist. Do not invent them.
- Website preview mock data (city, song, notification names, frame-rate numbers)
  is illustrative UI copy, not real user data or validated benchmarks.

## Product Principles

- Glance first: the most useful facts readable in one look, no clutter.
- Honest by design: show "—" and a reason when data is unavailable.
- Local and quiet: no accounts, ads or telemetry; nothing shouts for attention.
- Character with restraint: Bloop is present and alive, but content leads.
- For the website: the product is the hero. Show the real island doing real
  things before describing it; the download is always one clear step away.

## Home page intent

Home keeps a **balanced daily glance**: Bloop character, clock, weather, now
playing, today's notes and compact system/device chips, with a calm hierarchy
and enough breathing room to fill the 720x480 panel without scrolling.
