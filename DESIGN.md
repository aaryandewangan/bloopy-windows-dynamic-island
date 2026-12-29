---
name: Bloop — Island at Night
description: A dark, island-first landing page for Bloop, the local-first companion that lives at the top of your Windows screen.
colors:
  bg: "#07070a"
  bg-2: "#0d0e14"
  ink: "#f4f5f8"
  ink-2: "rgba(244,245,248,0.74)"
  ink-3: "rgba(244,245,248,0.58)"
  line: "rgba(255,255,255,0.10)"
  accent: "#9db4ff"
  accent-2: "#7c8cff"
  violet: "#b69cff"
  pink: "#ff9ad5"
  mint: "#8ff0d0"
typography:
  display:
    fontFamily: "Schibsted Grotesk Variable, Inter Variable, system-ui, sans-serif"
    fontSize: "clamp(38px, min(5.9vw, 9.8vh), 96px)"
    fontWeight: 500
    lineHeight: 1
    letterSpacing: "-0.045em"
  heading:
    fontFamily: "Schibsted Grotesk Variable, Inter Variable, system-ui, sans-serif"
    fontSize: "clamp(32px, 3.7vw, 52px)"
    fontWeight: 500
    lineHeight: 1.08
    letterSpacing: "-0.028em"
  body:
    fontFamily: "Inter Variable, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "17px"
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: "normal"
  mono:
    fontFamily: "JetBrains Mono Variable, ui-monospace, Consolas, monospace"
    fontSize: "12.5px"
    fontWeight: 500
    lineHeight: 1
    letterSpacing: "0.14em"
rounded:
  panel: "28px"
  panel-lg: "32px"
  card: "22px"
  card-lg: "26px"
  pill: "999px"
spacing:
  xs: "8px"
  sm: "12px"
  md: "22px"
  lg: "34px"
  xl: "56px"
  section: "150px"
components:
  button-primary:
    backgroundColor: "linear-gradient(180deg, #fff 0%, #e6ebff 100%)"
    textColor: "#0d1020"
    typography: "{typography.body}"
    rounded: "{rounded.pill}"
    height: "56px"
    padding: "0 30px"
  button-ghost:
    backgroundColor: "rgba(14,10,34,0.32)"
    textColor: "#ffffff"
    typography: "{typography.body}"
    rounded: "{rounded.pill}"
    height: "56px"
    padding: "0 26px"
  chip:
    backgroundColor: "rgba(255,255,255,0.02)"
    textColor: "{colors.ink-2}"
    typography: "{typography.body}"
    rounded: "{rounded.pill}"
    height: "38px"
    padding: "0 15px"
  card:
    backgroundColor: "linear-gradient(180deg, rgba(255,255,255,0.055), rgba(255,255,255,0.015))"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    padding: "26px"
---

# Design System: Bloop — Island at Night

## Overview

The Bloop website is a dark, island-first landing page. It opens on a night-sky hero in indigo, violet and pink, with the real Bloop island (a 760 × 420 purple-glass panel) hanging from the top edge of the page. Under it sit a two-line display headline, one white pill CTA, and five glass tabs that cycle through the island's views. Below the hero, full-bleed 2:1 feature scenes put gradient light behind the island mock with the copy overlaid on the dimmed side, followed by glass cards, looks mockups, a privacy ledger, a release slip, an FAQ accordion, a final sky band and a multi-column footer.

The visual language is original to Bloop. It borrows the twocode.nl structure — fixed nav, hanging hero island, cycling hero tabs, alternating scenes, duo shots, release slip, FAQ, final band — but uses Bloop's own logo, eyes, colors and copy. The island, the header logo and the slip mark are the only places the real Bloop logo image appears; everything else is type, CSS and the island mock.

## Colors

- **Ground:** `#07070a`; secondary surface `#0d0e14`; scrollbar track `#0b0c11`, thumb `#2a2c3a` → `#444863` on hover.
- **Ink:** `#f4f5f8` for headings and primary text; ink-2 `rgba(244,245,248,.74)` for leads and nav; ink-3 `rgba(244,245,248,.58)` for captions, card copy and footer.
- **Lines:** `rgba(255,255,255,.1)` for borders and dividers; hairline inner rings on cards at `rgba(255,255,255,.09–.13)`.
- **Accent:** Periwinkle `#9db4ff` for kickers, links, focus rings and the copy button; deep accent `#7c8cff` for gradient fills and CTA glow.
- **Island glow:** violet `#b69cff` (graph, ring, toast), pink `#ff9ad5` (sky glow, looks), mint `#8ff0d0` (live dot, app chips).
- **Sky:** hero gradient `#04051a → #0a0d2c → #191450 → #341c5c → #090818`, with blurred blue (`rgba(92,108,255,.55)`), violet (`rgba(154,96,255,.42)`) and rose (`rgba(255,132,160,.34)`) orbs and two dark ridges; star field is six tiled radial-gradient specks masked to fade by 80% height.
- **Scene tones:** indigo, pink, violet, blue and mint radial gradients (`data-tone` on `.scene`), each fading to `#090914`.

## Typography

- **Display:** Schibsted Grotesk Variable 500. Hero `clamp(38px, min(5.9vw, 9.8vh), 96px)` at line-height 1, tracking −0.045em, second line in a white → periwinkle → lilac gradient text. Section headings `clamp(32px, 3.7vw, 52px)` at 1.08, −0.028em. Scene titles `clamp(28px, 3.3vw, 46px)` at 1.08. Final band `clamp(36px, 5.2vw, 74px)`.
- **Body:** Inter Variable 400, 17px / 1.6 page default; leads 18px (`16.5px` ≤900px); scene copy 16.5px / 1.55 at `rgba(255,255,255,.82)`; card copy 14.5px in ink-3; chip and figcaption copy 14–15.5px.
- **Mono:** JetBrains Mono Variable 500 for kickers, eyebrow, step progress labels, `scene__num`, slip labels, hash, and footer column heads — 10–12.5px, tracked 0.12–0.16em, uppercase. Code inside the download lead is mono at 0.88em in a soft white chip.
- **Rule:** headline case is sentence case, never all-caps; mono is only for labels, numbers and hashes.

## Layout

- Page wrap `min(1200px, 100% - 48px)`, raised to `1400px` at ≥1700px; mobile gutters `16px` at ≤900px; FAQ column `800px`.
- Fixed nav 72px (64px ≤900px): logo left, links split in two pairs around the centre on >1200px (`flex: 1`, third link `margin-left: auto`), white "Download" pill and hamburger at the right. Links and centre island never collide: the island sits at z-index 60 above the nav on >1200px, and drops below it when the nav collapses to the burger at ≤1200px.
- Hero: `min-height: max(100vh, 720px)`. Island wrapper is `calc(var(--k) * 760px)` wide with a `scale(var(--k))` 760×420 child: `--k` is 0.82 by default, 0.72 at ≤1360px, 0.58 at ≤1000px; on ≤900px the island drops to `top: 64px` and scales 0.74 → 0.62 (≤760) → 0.54 (≤620) → 0.46 (≤520) → 0.43 (≤400). Copy starts at `calc(var(--k) * 420px + 34px)` (plus 64px on mobile), centred, max-width 640px.
- Hero tabs: one glass pill row of five buttons (Home, Music, Focus, Stats, Notify) with an inset progress fill; the active tab holds a `rgba(255,255,255,.14)` track while the cycle runs.
- Sections start at `padding-top: 150px` (`100px` ≤900px). Scenes are `aspect-ratio: 2 / 1`, radius 28px, 63%-wide screen on the right for odd scenes and on the left for even scenes; copy is a 390px column inset 56px from the dimmed side. At ≤900px scenes stack: 16:9 screen on top, copy below at full width (radius 22px). Mock scale `--shot`: 0.78 default, 0.72 ≤1280, 0.66 ≤1080, 0.74 stacked ≤900, 0.62 → 0.56 → 0.48 → 0.44 smaller.
- Cards: 3-column grid with 16px gap (`1fr` ≤900). Looks and privacy are 2-column grids with 22px gap. Download panel 1.05fr / 0.95fr with 56px gap and 54px padding, stacked ≤900. Footer 1.35fr + three 1fr columns, 2 columns ≤900 with the brand spanning both. Final band 110px vertical padding, margin-top 150px.

## Elevation & Depth

- Glass is the depth system: translucent white fills (`rgba(255,255,255,.055–.10)`), 1px inner rings, and soft `backdrop-filter: blur()` on the nav, hero tabs, ghost CTA and floating pill.
- Shadows are wide and quiet: island `0 34px 90px -24px rgba(4,3,20,.85)`, scenes `0 40px 100px -50px rgba(0,0,0,.9)`, cards none until hover, primary CTA `0 10px 40px -6px rgba(124,140,255,.55), 0 0 26px rgba(157,180,255,.35)`.
- Sky glows are `filter: blur(90px)` orbs behind the hero content; scene glows are blurred white cores behind the mock.
- Reveal (`SiteFX`): `.js .rv` starts at opacity 0 / translateY 26px and eases in once at 0.9s `cubic-bezier(0.2, 0.7, 0.2, 1)`; `js` class is set inline in `layout.tsx` before paint so un-revealed sections never flash.

## Shapes

- Pills for every button, tab, chip, tag and count (`999px`); the primary CTA sheen is a skewed gradient strip.
- Island panel: 32px bottom corners, square top, `overflow: hidden`. Collapsed pill: 46px tall, 24px bottom corners, 300px min width. Cards: 22px (26px for the privacy columns and 24px for the slip). Download panel 32px, final band 32px (26px ≤900px).
- Icon tiles: 38px rounded 12px in cards, 30–32px rounded 9–10px in the privacy list, 48px rounded 16px for the stamp face. FAQ toggles are 28px circles with a plus that turns into a minus when open.
- Desktop mockups (`.desk`): 16:10 rounded 24px panels with gradient glow, a dark notch or floating pill (46px tall, 300px min width) at the top centre, and a four-dot dock at the bottom.

## Components

- **Nav (`SiteNav`):** fixed; turns `.solid` on scroll past 24px or when the sheet is open; hamburger opens the full-width `.sheet` under the nav, closes on link click, Escape (returns focus to the button) and when the viewport crosses 1201px.
- **Hero island (`HeroIsland`):** cycles Home → Music → Focus → Stats → Notify every 6400ms. Each cycle first shows the collapsed pill for the first 10% (`CLOSED_PORTION = 0.1`) then morphs to the full panel. The loop pauses when the hero leaves the viewport or the tab is hidden; `prefers-reduced-motion` pins it open, stops auto-cycling and keeps the tab progress full. Tabs are real buttons with `aria-pressed`; the blurb under them is `aria-live="polite"`.
- **Island mock (`IslandMock`, `IslandPill`, `Eyes`, `island.css`):** 760×420 panel with purple-gradient glass, header (logo mark, "Bloop", live clock pill) and one of five views — Home (greeting, three cards, today strip), Music (M83 art, seek bar, three lyric lines with the middle one glowing, transport, 16-bar visualizer), Focus (timer ring, four finish-sound pills with Chime active, custom-import drop zone listing MP3/WAV/M4A/OGG/FLAC, three stat tiles), Stats (FPS 144, 1% low 96, frame time 6.9ms, frame-time graph, CPU/GPU/RAM meters), Notify (three clean rows: Slack, Discord, Outlook with Snooze/Open and Clear all). It is decorative (`aria-hidden`) inside the hero, which carries a descriptive `role="img"` label.
- **Feature scenes:** five numbered scenes (01 Home, 02 Music, 03 Focus, 04 Stats, 05 Notify) each with tone gradient, dotted screen backdrop, scaled island mock and overlaid copy.
- **More cards:** six glass cards — Calendar & reminders, Camera & mic privacy, File toolbench, Clipboard helpers, Audio output switcher, Weather & network — each with a 38px lucide icon tile.
- **Looks duo:** two desk mockups (Top Notch hanging flush, Floating with backdrop blur) and a chip row for eye tracking, force-minimize chevron, mini music pill, redesigned logo and warm/cool accents.
- **Privacy ledger:** two glass columns. "Leaves your PC · 3 lookups" (Weather → Open-Meteo with geojs.io/ipinfo.io, Lyrics → LRCLIB, Artwork → iTunes Search/TVmaze) with tone tags and the "Nothing to sell." stamp; "Stays on your PC · always" lists five stay-on-device items. Footer link to PRIVACY.md.
- **Download panel + release slip:** gradient panel with the primary CTA, alt links (installer .exe, MSI, SHA256SUMS.txt, source), three tick rows, and an aside slip: "Release slip / Nº 003", logo tile, build/size/OS/release-date facts, SHA-256 field with `CopyHash` (clipboard API + execCommand fallback, 2.2s reset), release-notes link and the unsigned/SmartScreen note. All URLs come from `src/lib/site.ts` and point at the real v3.0.0 assets.
- **FAQ:** native `<details>` accordion, first item open, six questions covering price, network lookups, performance, portable notifications, music players and 3.0.0 changes; links to SUPPORT.md and PRIVACY.md.
- **Final band + footer:** gradient sky band with one CTA and fine print; footer columns Product / Help / Legal plus a bottom row (© 2026 Bloop, Rust + Tauri 2 · v3.0.0 · Windows x64, "local-first by design"). A skip link precedes the nav.
- **Do / Don't:** keep the dark sky, purple-glass 760×420 island, real Bloop logo assets and the v3.0.0 release facts. Don't add a Microsoft Store live claim, a paid tier, a newsletter or login, Twocode's assets/copy, or light/cream sections. Keep notification lists clean and minimal — the purple-glass panel is the only glassy popup.
