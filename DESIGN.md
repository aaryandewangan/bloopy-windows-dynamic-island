---
name: Bloop — Island at Night
description: A dark, island-first multi-page site for Bloop, the local-first companion that lives at the top of your Windows screen.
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

The Bloop website is a dark, island-first multi-page site. The home route (`/`) opens on a night-sky hero in indigo, violet and pink, with a Bloop-style pill navbar floating at the top and a real capture of the Bloop island (the 760 x 420 panel) floating beneath it. Directly under the preview sit glass tabs that cycle through the island's eight views and a one-line blurb; below them sit the eyebrow, a two-line display headline, the Microsoft Store badge CTA, fine print and the tour video. Below the hero, the home route carries a bento "at a glance" grid of the eight captures linking into `/features#<mode>`, a Looks/Privacy promo duo, then the shared final sky band and footer. The full content lives on dedicated routes: `/features` (eight full-bleed 2:1 scenes + six glass "more" cards), `/looks` (Top Notch/Floating duo + chips), `/privacy` (stats strip, outbound manifest, local vault, "never" band, choices), `/faq` (accordion) and `/download` (animated Store badge + release slip); an unknown URL renders the custom 404 inside the same shell.

The visual language is original to Bloop. It borrows the twocode.nl structure - fixed nav, hanging hero island, cycling hero tabs, alternating scenes, duo shots, release slip, FAQ, final band - but uses Bloop's own logo, eyes, colors and copy. The island previews are screenshots of the real Bloop components in `website/public/assets/previews/`; the header logo and slip mark use the real Bloop logo image.

## Routes & page structure

The site is split the way twocode.nl is: a single shell, real routes, and a dedicated page per topic. All routes are static (`next build` prerenders `/`, `/features`, `/looks`, `/privacy`, `/faq`, `/download` and `/_not-found`).

| Route | Content | Source |
|---|---|---|
| `/` | Hero island + tabs/blurb/CTA/video; "At a glance" bento (Home & Music span 3 of 6, the other six cards span 2), link to `/features`; Looks and Privacy promo cards; final band | `src/app/page.tsx` |
| `/features` | `PageHead` + all eight scenes with `id={mode}` (`#home`, `#music`, `#focus`, `#stats`, `#notify`, `#storage`, `#clipboard`, `#calendar`) + "Also on the island" subhead + six `MORE` cards | `src/app/features/page.tsx` |
| `/looks` | `PageHead` + Top Notch/Floating duo + chip row | `src/app/looks/page.tsx` |
| `/privacy` | `PageHead` + `PRIVACY_STATS` strip + outbound manifest (`PRIVACY_LOOKUPS`) + local vault (`PRIVACY_LOCAL`) + `PRIVACY_STAYS` grid + "What we never do" band (`PRIVACY_NEVER`) + choices (`PRIVACY_CHOICES`) + policy footer with PRIVACY.md and issues links | `src/app/privacy/page.tsx` |
| `/faq` | `PageHead` + six-item `<details>` accordion + support/privacy links | `src/app/faq/page.tsx` |
| `/download` | `PageHead` + download panel (animated badge, alt links, ticks) + release slip with hash | `src/app/download/page.tsx` |
| 404 | `PageHead` ("This page drifted off the island.") + Back to home / See features / Download links | `src/app/not-found.tsx` |

- **Shell (`src/app/layout.tsx`):** skip link, `SiteNav`, `SiteFX`, `<main id="content">{children}<FinalBand /></main>`, `SiteFooter`; imports `globals.css` and `site.css` once. `FinalBand` renders on every route (home, sub-pages, 404), so the Store CTA is always one scroll away.
- **Shared data (`src/lib/content.ts`):** `SCENES`, `MORE`, `PRIVACY_STATS`, `PRIVACY_LOOKUPS`, `PRIVACY_LOCAL`, `PRIVACY_STAYS`, `PRIVACY_NEVER`, `PRIVACY_CHOICES`, `FAQS`, `MODE_TONE` (maps each `IslandMode` to its scene tone). Home glance cards read `ISLAND_MODES` and `PREVIEW_IMAGES` from `IslandMock.tsx`, so labels, blurbs and captures come from one place.
- **Shared components:** `PageHead.tsx` (`.page-head` + `.page-head__bg` sky strip with stars and glows, kicker, `h1`, lead), `FinalBand.tsx` (final sky band + static badge + fine print + `.final__more` route row), `SiteFooter.tsx` (Product: Features/Looks/Download/Release notes; Help: FAQ/Support/Issues/GitHub; Legal: Privacy/Privacy policy/Checksums/Aaryan).
- **Metadata (`src/lib/seo.ts`):** `pageMeta(title, description, path)` returns per-route title, canonical path, OpenGraph and Twitter card so every route ships its own `<title>`, description and canonical URL (`/features`, `/looks`, `/privacy`, `/faq`, `/download`); root metadata stays the site default.
- **Navigation (`SiteNav.tsx`):** `next/link` throughout. Desktop links are `/features`, `/looks`, `/privacy`, `/faq`; the active route gets `aria-current="page"` and the `.links a[aria-current="page"]` highlight. Logo links to `/`. The white Download pill stays the external Microsoft Store listing (`STORE_URL`), while the mobile sheet ends with an internal `/download` link. The sheet closes on link click, on route change (`usePathname` effect), on Escape and when crossing above 1200px.
- **Hash links:** home glance cards link to `/features#music` etc. `SiteFX` scrolls the target on route change using accumulated `offsetTop` minus `scroll-padding-top`, deliberately not `scrollIntoView`, so the 26px `.rv` reveal transform cannot leave the scene 26px too high. `html` uses `scroll-behavior: auto` because Next's route-change scroll runs against the first top-level node; smooth scrolling left sub-pages parked mid-header.
- **Page rhythm:** `.page-head` (padding 168px top / 64px bottom desktop, 140px / 46px at 900px and below) fades into the page ground; `.s.s--page` trims the section offset to 46px desktop / 34px mobile and zeroes the first child's top margin so `duo`, `faq`, scenes and `dl` sit directly under the header; the privacy page's `.pv-stats` strip carries no top margin of its own. `.subhead` adds 64px above the "More in the same glass" block.
- **Home bento + promos:** `.glance` is a 6-column grid; `.gcard` (2 cols) and `.gcard--wide` (3 cols) hold the image in a 760/420 frame with a tone-tinted meta strip, lifting 3px on hover. `.promo-duo` is two equal gradient cards (`.promo--looks`, `.promo--privacy`) with kicker, `h3`, copy, an art strip (real `IslandPill` / eyes tile) and a bottom `.more` link; `.promo .more { margin-top: auto }` pins the link to the card floor. Below 900px the glance grid, promos, duo, privacy manifest rows and download panel all collapse to one column, while the privacy stats strip becomes 2×2 and the stay cards drop 3 → 2 → 1 columns.
- **Legacy page:** `docs/index.html` is an older self-contained GitHub Pages page (cream, ZIP CTA) and is intentionally not part of this Next.js site; leave it untouched unless the Pages target is migrated.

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
- **Mono:** JetBrains Mono Variable 500 for kickers, eyebrow, step progress labels, `scene__num`, slip labels, hash, and footer column heads — 10–12.5px, tracked 0.12–0.16em, uppercase.
- **Rule:** headline case is sentence case, never all-caps; mono is only for labels, numbers and hashes.

## Layout

- Page wrap `min(1200px, 100% - 48px)`, raised to `1400px` at ≥1700px; mobile gutters `16px` at ≤900px; FAQ column `800px`.
- Fixed nav: a floating Bloop-style island pill at top centre (top 14px, 58px tall, full capsule, dark glass gradient with inset 1px ring and 22px backdrop blur), holding the logo mark + wordmark (logo links to `/`), four route links (Features, Looks, Privacy, FAQ) with an active-state highlight, a hairline divider and the white Download pill. The Download pill opens the Microsoft Store listing (`STORE_URL`), not a ZIP; the sheet ends with an internal `/download` route link. It turns `.solid` (darker glass) on scroll past 24px or when the sheet is open. At 1200px and below the links collapse to a round hamburger and `.sheet` becomes a 340px floating panel below the pill, closing on link click, route change, Escape and crossing 1201px.
- Hero: `min-height: max(100vh, 720px)`. The island floats at `top: var(--isl-top)` (88px, 84px at 900px and below) under the nav pill, with the app's 20px expanded corners and the 1px rim light drawn by the `.iu-shot::after` ring at that radius. Island wrapper is `calc(var(--k) * 760px)` wide with a `scale(var(--k))` 760x420 child: `--k` is 0.82 by default, 0.72 at 1360px, 0.58 at 1000px; on 900px and below the island scales 0.74 -> 0.62 (760) -> 0.54 (620) -> 0.46 (520) -> 0.43 (400). The `.hero-tabs` block (tabs + blurb) starts at `calc(var(--isl-top) + var(--k) * 420px + 16px)` (`+12px` on desktop viewports 760px tall or less, `+18px` at 900px and below) so it always sits directly beneath the preview; `.hero-copy` flows right after it with `margin-top: 0`, centred, max-width 640px.
- Hero tabs: one glass pill row of eight buttons (Home, Music, Focus, Stats, Notify, Storage, Clipboard, Calendar) with an inset progress fill; the active tab holds a `rgba(255,255,255,.14)` track while the cycle runs. `.tabs` wraps and centres at 560px and below, where the radius relaxes to 26px. The one-line blurb sits 12px under the row.
- Hero video: `figure.hero-video` sits after the CTA and fine print at the end of the hero copy, below the tabs block; `min(920px, 100%)` wide, 26px rounded frame (20px at 900px), inset ring plus violet-tinted shadow, a 1920x1006 MP4 (`/assets/video/bloop-in-motion.mp4`, 18.3 MB, 24 fps H.264 + AAC) with a 1280px poster JPEG, muted autoplay loop, controls and playsInline. `prefers-reduced-motion` disables autoplay; the video carries a descriptive aria-label.
- Store badges: `.store-badge` wraps the static light SVG badge at 200px wide (55px tall) and lifts 1px on hover; it replaces the old pill CTA in the hero (paired with the glass `View on GitHub` ghost pill) and in the final band. The download panel uses the animated badge inside `.ms-badge`: the official module script boots `<ms-store-badge>` at `size="large"`, which renders at 381x104 on desktop; the component hard-codes `height: 104px`, so `::part(img)` pins width 381px / `max-width: 100%` / `height: auto`, dropping to 280px wide (77px tall) at 900px and below so the badge never widens the panel.
- Sections start at `padding-top: 150px` (`100px` ≤900px). Scenes are `aspect-ratio: 2 / 1`, radius 28px, 63%-wide screen on the right for odd scenes and on the left for even scenes; copy is a 390px column inset 56px from the dimmed side. At ≤900px scenes stack: 16:9 screen on top, copy below at full width (radius 22px). Mock scale `--shot`: 0.78 default, 0.72 ≤1280, 0.66 ≤1080, 0.74 stacked ≤900, 0.62 → 0.56 → 0.48 → 0.44 smaller.
- Cards: 3-column grid with 16px gap (`1fr` ≤900). Looks is a 2-column grid with 22px gap. The privacy page is a stack of full-width blocks — 4-cell stats strip (`2×2` ≤900), single-column manifest rows (index + icon + copy / arrow / sends + hosts until 900), 3-column stay cards (2 ≤900, 1 ≤620), 2-column "never" band (1 ≤900) and 3-column choice cards (1 ≤900). Download panel 1.05fr / 0.95fr with 56px gap and 54px padding, stacked ≤900. Footer 1.35fr + three 1fr columns, 2 columns ≤900 with the brand spanning both. Final band 110px vertical padding, margin-top 150px.

## Elevation & Depth

- Glass is the depth system: translucent white fills (`rgba(255,255,255,.055–.10)`), 1px inner rings, and soft `backdrop-filter: blur()` on the nav, hero tabs, ghost CTA and floating pill.
- Shadows are wide and quiet: island `0 34px 90px -24px rgba(4,3,20,.85)`, scenes `0 40px 100px -50px rgba(0,0,0,.9)`, cards none until hover. Store badges carry their own artwork; the static badges only get a 1px hover lift and a slight brightness lift, and the animated badge's own shadow appears on hover from the web component.
- Sky glows are `filter: blur(90px)` orbs behind the hero content; scene glows are blurred white cores behind the mock.
- Reveal (`SiteFX`): `.js .rv` starts at opacity 0 / translateY 26px and eases in once at 0.9s `cubic-bezier(0.2, 0.7, 0.2, 1)`; `js` class is set inline in `layout.tsx` before paint so un-revealed sections never flash.

## Shapes

- Pills for every button, tab, chip, tag and count (`999px`); the GitHub CTA stays a glass pill and the Store CTAs are the official 8px-radius badges.
- Island panel: 32px bottom corners, square top, `overflow: hidden`. Collapsed pill: 46px tall, 24px bottom corners, 300px min width. Cards: 22px (privacy rows and choices 24px, stats strip and vault 26px, "never" band 30px, slip 24px). Download panel 32px, final band 32px (26px ≤900px).
- Icon tiles: 38px rounded 12px in cards; on the privacy page 34px rounded 11px (stay cards), 40px rounded 12px (manifest rows and choices) and 42px rounded 12px (local file rows). FAQ toggles are 28px circles with a plus that turns into a minus when open.
- Desktop mockups (`.desk`): 16:10 rounded 24px panels with gradient glow, a dark notch or floating pill (46px tall, 300px min width) at the top centre, and a four-dot dock at the bottom.

## Components

- **Nav (`SiteNav`):** a centred floating Bloop pill fixed 14px from the top; turns `.solid` (darker glass and heavier shadow) on scroll past 24px or when the sheet is open. Desktop links are route `next/link`s (Features, Looks, Privacy, FAQ) with `aria-current="page"` on the active route; the logo returns to `/`, and the Download pill stays the external Store listing. At 1200px and below the links give way to a round hamburger that opens the floating `.sheet` panel under the pill (Features, Looks, Privacy, FAQ, Download → `/download`); the sheet closes on link click, route change, Escape (returns focus to the button) and when the viewport crosses 1201px.
- **Multi-page shell + `PageHead`:** `src/app/layout.tsx` owns the skip link, `SiteNav`, `SiteFX`, `<main id="content">{children}<FinalBand /></main>` and `SiteFooter`; every route exports `pageMeta` for its own title, description and canonical. `PageHead` renders `.page-head`: sky gradient with stars and two glows, top padding 168px, kicker, `h1` `clamp(32px, 5.4vw, 76px)` and lead, fading into `#07070a`. Home adds `.glance` bento cards (8 real captures, Home & Music wide) and `.promo-duo` cards linking to `/looks` and `/privacy`; sub-pages use `.s.s--page` (46px top padding, first child margin zeroed). `SiteFX` re-observes `.rv` on every pathname change and handles `#anchor` landings from the home cards.
- **Hero island (`HeroIsland`):** cycles Home → Music → Focus → Stats → Notify → Storage → Clipboard → Calendar every 6400ms. Each cycle first shows the collapsed pill for the first 10% (`CLOSED_PORTION = 0.1`) then morphs to the full panel. The loop pauses when the hero leaves the viewport or the tab is hidden; `prefers-reduced-motion` pins it open, stops auto-cycling and keeps the tab progress full. Tabs are real buttons with `aria-pressed`; the blurb under them is `aria-live="polite"`. Both live in `.hero-tabs` directly beneath the preview, above the eyebrow and headline. The hero CTA is `StoreBadgeStatic` (`STORE_URL`), with the GitHub ghost pill beside it and the fine print "Free on the Microsoft Store · No account, no telemetry".
- **Island preview (`IslandPreview`, `IslandPill`, `Eyes`, `island.css`):** 760x420 real captures of the Bloop panel (`website/public/assets/previews/`: Home, Music, Focus, Stats, Notify, Storage, Clipboard and Calendar), rendered from the app's own React components with sanitised sample data over a defocused desktop colour field, so the fallback glass refracts teal/violet/rose/amber light the way the native liquid frame does on a real desktop. Captures are 1520x840 JPEGs stored full-bleed (no baked rounded corners or rim, so the 22px glance cards and the 20px `.iu-shot` frame clip cleanly at any scale); the site draws the 1px rim light via `.iu-shot::after` and the drop shadow. The preview is decorative (`aria-hidden`) inside the hero, which carries a descriptive `role="img"` label; the collapsed pill stays CSS at the app's 14px compact radius.
- **Feature scenes (`/features`):** eight numbered scenes (01 Home, 02 Music, 03 Focus, 04 Stats, 05 Notify, 06 Storage, 07 Clipboard, 08 Calendar, each with `id={mode}` so `/features#music` etc. land on the right panel) each with tone gradient, dotted screen backdrop, scaled real panel capture and overlaid copy.
- **More cards:** six glass cards — Camera & mic privacy, Audio output switcher, Weather & network, Quick toggles, Per-game HUD profiles, Make it yours — each with a 38px lucide icon tile.
- **Looks duo:** two desk mockups (Top Notch hanging flush, Floating with backdrop blur) and a chip row for eye tracking, force-minimize chevron, mini music pill, redesigned logo and warm/cool accents.
- **Privacy page (`/privacy`):** editorial full-width blocks grounded in `PRIVACY.md`. `.pv-stats` is a 4-cell glass strip — 3 outbound lookups in accent / 0 accounts / 0 ads or analytics / 0 telemetry or crash uploads in mint — 2×2 ≤900. Outbound manifest `.pv-manifest`: three `.pv-row` cards each with index, icon, title, copy, a circular arrow and a right-hand `dl` with `Sends` tag plus `To` mono host chips (open-meteo.com, get.geojs.io, ipinfo.io / lrclib.net / itunes.apple.com, api.tvmaze.com), followed by a provider IP-log note. Local vault `.pv-vault`: mint "On this PC only / never uploaded" bar and three file rows with mono path chips (`%APPDATA%\com.bloop.desktop\settings.json`, `%LOCALAPPDATA%\Bloop\fps`, `localStorage · bloop.lyrics-cache.v1`), then the six-card `.pv-stays` grid (camera & mic previews, audio visualizer, notifications & media, snooze & focus state, radios/network/GPU, opt-in FPS capture). "What we never do" `.pv-never` band: gradient panel (pink glow left, indigo right, dotted texture) with copy and six pink `CircleSlash` items. "Your choices" `.pv-choices`: three cards — clear local data, revoke notification access, turn off FPS capture (mint/pink/violet icon tiles via `data-tone`). `.pv-foot`: last-updated 23 December 2026, "Read PRIVACY.md" glass CTA and an issues link. All counts, paths, hosts and steps trace to `PRIVACY.md`.
- **Download panel + release slip (`/download`):** `PageHead` carries the "Free on the Store. Yours to keep." headline; the gradient panel below holds the primary CTA as `StoreBadgeAnimated` (module script `https://get.microsoft.com/badge/ms-store-badge.bundled.js` + `<ms-store-badge productid="9P4CS1HW65DQ" window-mode="full" theme="auto" size="large" language="en-us" animation="on">`), alt links (Microsoft Store listing, release notes, source on GitHub, support), three tick rows (Store install requirements, local AppData, opt-in FPS/notifications with bundled PresentMon), and an aside slip: "Release slip / Nº 003", logo tile, portable build/size/OS/release-date facts, SHA-256 field with `CopyHash` (clipboard API + execCommand fallback, 2.2s reset), release-notes link and the signed-Store vs unsigned-portable SmartScreen note. Store ID/URL and all links come from `src/lib/site.ts` (`STORE_ID = 9P4CS1HW65DQ`); the slip references the v3.0.1 portable ZIP hash. Standard ZIP/EXE/MSI download CTAs are gone.
- **FAQ (`/faq`):** native `<details>` accordion, first item open, six questions covering price, network lookups, performance, portable notifications, music players and 3.0.1 changes; links to SUPPORT.md and PRIVACY.md.
- **Final band + footer (`FinalBand`, `SiteFooter`):** rendered by the root layout on every route. Gradient sky band with "Free on the Microsoft Store" copy, one `StoreBadgeStatic` CTA, fine print and a `.final__more` row of internal route links (Features, Looks, Privacy, FAQ, Download); footer columns use route links for Features/Looks/Download/FAQ/Privacy plus external release, support, issues, GitHub, policy, checksum and author links. Fine print (v3.0.1 · Windows 10 & 11 · x64 · Free on the Microsoft Store); footer columns Product / Help / Legal plus a bottom row (© 2026 Bloop, Rust + Tauri 2 · v3.0.1 · Windows x64, "local-first by design"). A skip link precedes the nav.
- **Do / Don't:** keep the dark sky, purple-glass 760×420 island, real Bloop logo assets and the v3.0.1 release facts. Keep every Store badge and listing link on `STORE_ID 9P4CS1HW65DQ` using the official static light SVG or the animated `ms-store-badge` web component; don't swap in custom-drawn badges. Don't add a paid tier, a newsletter or login, Twocode's assets/copy, or light/cream sections. Keep notification lists clean and minimal — the purple-glass panel is the only glassy popup. Privacy copy must trace to `PRIVACY.md`; never invent endpoints, paths, counts or retention windows.
