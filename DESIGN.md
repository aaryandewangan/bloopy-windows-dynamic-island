---
name: Bloop — Riso Daybook
description: An editorial print daybook for Bloop, the local-first companion that lives at the top of your Windows screen.
colors:
  paper: "#f2ecdf"
  paper-deep: "#e9e1d1"
  paper-bright: "#faf6ec"
  ink: "#181510"
  ink-2: "#2a251d"
  muted: "#57524a"
  faint: "#6b665c"
  orange: "#ef4b24"
  orange-text: "#b03a16"
  blue: "#5f8dc4"
  pink: "#e7a2d4"
  olive: "#8b8a3a"
  olive-deep: "#74732c"
  lilac: "#c9b3ee"
  mint: "#b9e5cf"
  mint-app: "#b9f5d8"
typography:
  display:
    fontFamily: "Schibsted Grotesk Variable, Helvetica Neue, Arial, sans-serif"
    fontSize: "clamp(2.95rem, 6.2vw, 6rem)"
    fontWeight: 800
    lineHeight: 0.86
    letterSpacing: "-0.056em"
  heading:
    fontFamily: "Schibsted Grotesk Variable, Helvetica Neue, Arial, sans-serif"
    fontSize: "clamp(2.45rem, 5.1vw, 4.9rem)"
    fontWeight: 800
    lineHeight: 0.9
    letterSpacing: "-0.055em"
  body:
    fontFamily: "Schibsted Grotesk Variable, Helvetica Neue, Arial, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.55
    letterSpacing: "normal"
  mono:
    fontFamily: "JetBrains Mono Variable, Consolas, ui-monospace, monospace"
    fontSize: "0.65rem"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "0.1em"
rounded:
  sm: "3px"
  md: "7px"
  pill: "999px"
  circle: "50%"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "56px"
  page: "clamp(20px, 3.8vw, 56px)"
  section: "clamp(78px, 10.5vw, 148px)"
components:
  button-primary:
    backgroundColor: "{colors.orange}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    height: "46px"
    padding: "0 18px"
  button-plain:
    backgroundColor: "{colors.paper-bright}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    height: "46px"
    padding: "0 18px"
  tag:
    backgroundColor: "{colors.paper-bright}"
    textColor: "{colors.ink}"
    typography: "{typography.mono}"
    rounded: "{rounded.pill}"
    padding: "4px 10px 3px"
  slip:
    backgroundColor: "{colors.paper-bright}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "22px 24px 20px"
  notch:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    rounded: "0 0 26px 26px"
    height: "54px"
    width: "880px"
---

# Design System: Bloop — Riso Daybook

## Overview

The Bloop website is a warm risograph daybook, not a software landing page. It pairs one giant extra-bold grotesk headline with one vermilion word, a live clock masthead, six flat-ink Bloop poster panels along a sideways rail, and a thin orange time rail that tracks horizontal position. Bloop's real dark notch navbar hangs from the top edge as the only app chrome. Every illustration is authored SVG (no screenshots); every demo number is labelled sample data.

## Colors

- **Ground:** warm cream `#f2ecdf` with a fixed multiply paper-grain layer; deeper paper `#e9e1d1` for scrollbars, bright `#faf6ec` for the release slip.
- **Ink:** `#181510` for type, rules, borders and print offset shadows; ink-2 `#2a251d` for slip hash text.
- **Text neutrals:** muted `#57524a` (6.58:1 on paper) and faint `#6b665c` (4.85:1) for captions and fine print.
- **Accent:** vermilion `#ef4b24` for large display words, rails, tags and the primary button; orange-text `#b03a16` (5.15:1) for small orange labels such as times and slip edition. Ink on orange is 4.94:1.
## Typography

- **Display:** Schibsted Grotesk Variable 800. Hero `clamp(2.95rem, 6.2vw, 6rem)`, line-height 0.86, tracking −0.056em, two lines with one vermilion word. Section headings `clamp(2.45rem, 5.1vw, 4.9rem)` at 0.9 line-height; privacy `clamp(2.2rem, 5.6vw, 5.4rem)`; download `clamp(2.8rem, 6.2vw, 6rem)`.
- **Body:** Schibsted Grotesk Variable 400; intro `clamp(0.95rem, 1.04vw, 1.04rem)` at 1.56; row copy 13px at 1.5; slip copy 11–12px.
- **Mono:** JetBrains Mono Variable 500–700 for masthead meta, times, pill tags, rail ticks, slip labels and colophon — 8–10.5px, tracked 0.04–0.1em uppercase. SVG art labels share `.art-mono`.
- **Rule:** headlines never use all-caps; mono is never used for sentences; the logo image is the only raster in the site chrome.

## Layout

- Page max `1440px`, gutters `clamp(20px, 3.8vw, 56px)`. Hero: masthead row (brand left, live clock right), then a 2-column lead `1.32fr / 0.68fr` aligned to the bottom, stacking to 1 column at ≤980px. No centred hero.
- Moments rail: full-bleed horizontal scroller with `--page-pad` inset, gap `clamp(18px, 2vw, 30px)`, panels fixed `clamp(224px, 20.4vw, 302px)` wide at 3:4 (about four panels plus a peek at 1440). Caption sits below each art panel; time rail and arrow pair sit in `.day-foot`.
- Sections below the rail: pages ledger is a 2-column ruled list (1 column ≤820px); privacy is a full-bleed orange poster with a 2-column grid (stacked ≤900px); download grid `1.05fr / 0.95fr` (stacked ≤1080px) with the tilted release slip; colophon 3 columns (2 at ≤900, 1 at ≤640).
- Fixed notch: 308×42 collapsed, 880×54 open desktop; on ≤720px the open drawer is 96px tall. Masthead gains 48px top padding ≤760px so it clears the notch.

## Elevation & Depth

- Flat print hierarchy: no glass blur, no gradients. Elevation is a hard ink offset shadow: 4px/4px on buttons and 10px/10px orange on the slip, 8px/8px ink on hovered art, 5px/5px ink on the privacy stamp.
- The paper-grain layer is fixed at z-index 90 with `mix-blend-mode: multiply`, opacity 0.2; it never blocks pointers. The notch sits above at z-index 120 with a drop-shadow filter rather than a box shadow.
- Windows and cards do not exist as a motif; sections are typographic rules, flat ink blocks and the single paper slip.

## Shapes

- Sharp editorial geometry: buttons 3px radius with 2px ink border; slip 2px ink border, square corners; panels are square-cornered 3:4 rectangles; tags are pills (999px); icon badges and arrow buttons are circles; the notch has 0 top radius and 22–26px bottom radius. Rules are 1.5–2px.

## Components

- **Notch navbar (`IslandNav`):** fixed top-centre; compact face shows logo, Bloop, pulsing mint dot + current-section state and chevron. Hover/focus/click opens to brand, Today/Rituals/Pages/Privacy/Download, GitHub icon and mint Download button; scroll-spy picks the last section whose top passed 180px. A clipped dark skin (`clip-path` inset, no layout animation) morphs between 308×42 and 880×54; Escape/outside click closes; mobile opens as a two-row 96px drawer.
- **Masthead clock (`MastheadClock`):** live local time in orange-text plus a time-of-day Bloop note; falls back to 07:15 / "Bloop is up." before hydration.
- **Day strip (`DayStrip`):** six poster panels (Home, Music, Focus, Play, Alerts, Private) with flat-ink Bloop SVG scenes (`MomentArt` + `BloopFigure`). Drag with pointer, native touch scroll, arrow buttons, keyboard ArrowLeft/Right/Home/End on the rail, and timeline ticks that scroll to `index / 5`. Pupils track the pointer via `--eye-x/--eye-y`; each Bloop bobs on a staggered 4.8s loop.
- **Time rail:** thin base rule with orange progress fill and dot, tick marks, and six time buttons; first/last labels align to the ends. Prev/next circles disable at the ends.
- **Pages ledger:** eight numbered rows (01–08) with a tone dot per page, rules and two-column reading order.
- **Privacy poster:** orange full-bleed band; inverted "Almost nothing." block; two ruled columns (3 lookups vs 5 stays) with paper pill counts/tags; tilted paper "Nothing to sell." stamp with smiling Bloop; PRIVACY.md link.
- **Release slip + copy:** tilted bright-paper slip with Bloop roundel, build/size/OS facts, SHA-256 field with copy button (clipboard API + execCommand fallback), release-notes link and Store-pending note. Download CTAs are orange print buttons with ink offset shadows.
- **Do / Don't:** keep the cream-ink-orange print world, the illustrated Bloop, the notch navbar and the time rail. Don't add screenshots, app-window mockups, dark glass cards, glow gradients, eyebrow kickers above headings, testimonials or Store-live claims.
