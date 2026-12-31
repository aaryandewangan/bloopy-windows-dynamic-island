# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Windows 10/11 desktop users who want a glanceable companion at the top of the
screen while working, listening to music, or gaming. They interact briefly:
hover or click the island, read what matters, and get back to their task.

Website visitors: Windows users who want a dynamic island for their desktop and
are deciding whether Bloop is worth installing. Primary action on the site: get
Bloop from the Microsoft Store (product ID `9P4CS1HW65DQ`).

## Product Purpose

Bloop is a local-first dynamic-island companion: a small floating pill with a
living character (Bloop) that shows time, weather, media, calendar notes,
notifications, privacy and performance status, and expands into a full control
panel. Success is a calm, honest, glanceable surface with no accounts, ads or
telemetry.

The website exists to turn a Windows visitor into a Microsoft Store install
from a position of trust: show the real product, state only true capabilities,
and make the Store badge the obvious next step.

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
repository as the Tauri app. The Microsoft Store listing and GitHub source are
the proof assets. The site uses real captures of the Bloop UI (rendered from the app's own React components with sanitised sample data) in `website/public/assets/previews/`; Store screenshots stay in `store-assets/screenshots/` for the release/Store. All site download CTAs are official Microsoft Store badges: static light SVG in the hero and final band, animated `ms-store-badge` in the Download panel; the release slip keeps the portable ZIP SHA-256 for reference.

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
- Current public release: v3.0.1 (Microsoft Store product `9P4CS1HW65DQ`, MSIX
  3.0.1.0; portable x64 ZIP kept for checksum reference; Store kit in
  `packaging/store/`). Privacy: camera/mic previews are local-only, audio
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
- Real releases: https://github.com/aaryandewangan/bloopy-windows-dynamic-island/releases
  and Microsoft Store product `9P4CS1HW65DQ`
  (https://apps.microsoft.com/detail/9P4CS1HW65DQ). Local v3.0.1 `release/`
  holds the portable ZIP and SHA256SUMS; the Store MSIX is 3.0.1.0 (unsigned).
- Store identity: name `Bloopy.Bloopy-WindowsDynamicIsland`, publisher
  `CN=E5985F27-7CAE-4E6C-9009-845FC95022B9`, PFN
  `Bloopy.Bloopy-WindowsDynamicIsland_v7y9c8e86cm44`.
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
  things before describing it; the Store badge is always one clear step away.

## Home page intent

Home keeps a **balanced daily glance**: Bloop character, clock, weather, now
playing, today's notes and compact system/device chips, with a calm hierarchy
and enough breathing room to fill the 720x480 panel without scrolling.
