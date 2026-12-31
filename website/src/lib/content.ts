import type { LucideIcon } from "lucide-react";
import {
  Activity,
  Bell,
  BellOff,
  Camera,
  Eraser,
  FileJson,
  Gamepad2,
  Gauge,
  Globe,
  Image as ImageIcon,
  Music2,
  Palette,
  SlidersHorizontal,
  Speaker,
  Timer,
  Volume2,
  Wifi,
} from "lucide-react";
import type { IslandMode } from "../components/IslandMock";

export type Tone = "indigo" | "pink" | "violet" | "blue" | "mint";

/** Matches the scene panels and the home glance cards to the island captures. */
export const MODE_TONE: Record<IslandMode, Tone> = {
  home: "indigo",
  music: "pink",
  focus: "violet",
  stats: "blue",
  notify: "mint",
  storage: "indigo",
  clipboard: "mint",
  calendar: "pink",
};

export const SCENES: {
  n: string;
  mode: IslandMode;
  side: "left" | "right";
  tone: Tone;
  title: [string, string];
  body: string;
}[] = [
  {
    n: "01",
    mode: "home",
    side: "left",
    tone: "indigo",
    title: ["Everything you glance at,", "in one place."],
    body: "Clock, weather, now playing and today's notes in a single 760 × 420 purple-glass panel. No page scroll, no tabs to hunt for.",
  },
  {
    n: "02",
    mode: "music",
    side: "right",
    tone: "pink",
    title: ["Lyrics that", "sing along."],
    body: "Spotify and every other player Windows knows. The line you're hearing sits right under the island, with a 16-band loopback visualizer and a ±0.25 s fine-tune offset.",
  },
  {
    n: "03",
    mode: "focus",
    side: "left",
    tone: "violet",
    title: ["Focus that ends", "on your note."],
    body: "25 / 5 / 15 phases run in Rust, so the timer keeps ticking when the island collapses. Pick Chime, Bell, Warm or Digital — or import your own finish sound.",
  },
  {
    n: "04",
    mode: "stats",
    side: "right",
    tone: "blue",
    title: ["Frame times,", "on top of your game."],
    body: "FPS, 1% lows and a rolling frame-time graph from PresentMon ETW — no game hooks, one Windows prompt when you opt in. Pin the HUD over any game.",
  },
  {
    n: "05",
    mode: "notify",
    side: "left",
    tone: "mint",
    title: ["Notifications,", "without the clutter."],
    body: "Grouped by app with Snooze, Open and Clear all. Snoozing hides the alert in Bloop — Windows still keeps its own copy.",
  },
  {
    n: "06",
    mode: "storage",
    side: "right",
    tone: "indigo",
    title: ["A shelf that holds", "anything you drop."],
    body: "Drop files straight onto the island and they stay on this PC. Convert PDF, DOCX, images and audio, compress the size down, or send a file to your phone with a QR transfer.",
  },
  {
    n: "07",
    mode: "clipboard",
    side: "left",
    tone: "mint",
    title: ["Everything you copied,", "one click away."],
    body: "Text, images and files land in a local clipboard history. Drag any card back out into any app, or save it straight to the shelf — no cloud sync, no account.",
  },
  {
    n: "08",
    mode: "calendar",
    side: "right",
    tone: "pink",
    title: ["Your month, your notes,", "your reminders."],
    body: "Connect a private ICS link or an Outlook calendar to see the month at a glance. Join meetings from the island, add local notes for any day, and get a reminder before events start.",
  },
];

export const MORE: { Icon: LucideIcon; title: string; text: string }[] = [
  {
    Icon: Camera,
    title: "Camera & mic privacy",
    text: "See which apps are using your camera or microphone from local Windows records, with a one-click mic mute.",
  },
  {
    Icon: Speaker,
    title: "Audio output switcher",
    text: "Jump between active Windows output devices without opening Settings.",
  },
  {
    Icon: Globe,
    title: "Weather & network",
    text: "Your city or an approximate one, seven-day forecasts, live network speed and battery at a glance.",
  },
  {
    Icon: SlidersHorizontal,
    title: "Quick toggles",
    text: "Switch Wi-Fi and Bluetooth radios, mute the mic, toggle playback, pin the pill and lock click-through from one card.",
  },
  {
    Icon: Gamepad2,
    title: "Per-game HUD profiles",
    text: "Pick which stats show while a game is running. Each profile is saved by game and overrides the default HUD only for that game.",
  },
  {
    Icon: Palette,
    title: "Make it yours",
    text: "Six accent colours or your own, five surface styles, a transparency slider and five liveliness levels — all saved on this PC.",
  },
];

/* Privacy page data — every line traces to PRIVACY.md. */

export const PRIVACY_STATS: {
  value: string;
  label: string;
  note: string;
  tone: "out" | "zero";
}[] = [
  {
    value: "3",
    label: "outbound lookups",
    note: "Weather, lyrics and missing artwork — only when you use those features.",
    tone: "out",
  },
  {
    value: "0",
    label: "accounts",
    note: "Nothing to sign into and no profile to keep.",
    tone: "zero",
  },
  {
    value: "0",
    label: "ads or analytics",
    note: "No advertising, no analytics and no selling data.",
    tone: "zero",
  },
  {
    value: "0",
    label: "telemetry or crash uploads",
    note: "Nothing is reported automatically.",
    tone: "zero",
  },
];

export const PRIVACY_LOOKUPS: {
  n: string;
  Icon: LucideIcon;
  title: string;
  body: string;
  tag: string;
  hosts: string[];
}[] = [
  {
    n: "01",
    Icon: Globe,
    title: "Weather",
    body: "Your city, or an approximate city derived from your public IP. IP lookup uses geojs.io, falling back to ipinfo.io; the result is cached locally.",
    tag: "City",
    hosts: ["open-meteo.com", "get.geojs.io", "ipinfo.io"],
  },
  {
    n: "02",
    Icon: Music2,
    title: "Lyrics",
    body: "The playing track's title, artist and album. Returned lyrics are cached locally so the same track does not need fetching again.",
    tag: "Track info",
    hosts: ["lrclib.net"],
  },
  {
    n: "03",
    Icon: ImageIcon,
    title: "Artwork",
    body: "Only when the playing app provides no artwork: the song, show or movie title is sent to the iTunes Search API or TVmaze.",
    tag: "Title",
    hosts: ["itunes.apple.com", "api.tvmaze.com"],
  },
];

export const PRIVACY_LOCAL: {
  Icon: LucideIcon;
  path: string;
  label: string;
  text: string;
}[] = [
  {
    Icon: FileJson,
    path: "%APPDATA%\\com.bloop.desktop\\settings.json",
    label: "Preferences & settings",
    text: "Look, weather city, calendar notes, game HUD settings, Bloop character, onboarding state, lyrics offset, per-game HUD profiles, notification preferences and the game-HUD monitor option.",
  },
  {
    Icon: Gamepad2,
    path: "%LOCALAPPDATA%\\Bloop\\fps",
    label: "Optional FPS helper",
    text: "Temporary status files — FPS, 1% low and recent frame times — written only while the optional FPS helper is running.",
  },
  {
    Icon: Music2,
    path: "localStorage · bloop.lyrics-cache.v1",
    label: "Offline lyrics",
    text: "Fetched lyrics are cached locally for up to 14 days so repeats work offline. The cache never leaves your PC.",
  },
];

export const PRIVACY_STAYS: { Icon: LucideIcon; title: string; text: string }[] = [
  {
    Icon: Camera,
    title: "Camera & mic previews",
    text: "Privacy tests run on this PC only — never recorded, saved or uploaded. The preview stops when you leave the page.",
  },
  {
    Icon: Volume2,
    title: "Audio visualizer",
    text: "WASAPI loopback only while the Media page is open; samples become 16 volume bands in memory, then are discarded.",
  },
  {
    Icon: Bell,
    title: "Notifications & media",
    text: "Read through Windows' own APIs with your permission. Notification text is never sent anywhere, and grouping happens on this PC.",
  },
  {
    Icon: Timer,
    title: "Snooze & focus state",
    text: "Snoozing only hides an alert in Bloop. It stays in the Windows Action Center and returns when the snooze ends or Bloop restarts.",
  },
  {
    Icon: Wifi,
    title: "Radios, network & GPU",
    text: "Output switcher, Wi-Fi and Bluetooth toggles, SSID and signal, network speed, Bluetooth battery, GPU load and VRAM (nvidia-smi or Windows GPU counters) are read locally. None of it is sent.",
  },
  {
    Icon: Gauge,
    title: "FPS capture · opt-in",
    text: "One admin prompt installs a per-user logon task that runs bundled PresentMon 2.3.1 for the running game over Windows ETW. Bloop never hooks or injects into games; FPS data stays on your PC.",
  },
];

export const PRIVACY_NEVER: string[] = [
  "No account",
  "No telemetry",
  "No crash uploads",
  "No advertising",
  "No selling data",
  "No access to files beyond Bloop's own settings",
];

export const PRIVACY_CHOICES: {
  n: string;
  Icon: LucideIcon;
  tone: "mint" | "pink" | "violet";
  title: string;
  body: string;
}[] = [
  {
    n: "01",
    Icon: Eraser,
    tone: "mint",
    title: "Clear local data",
    body: "Clear weather and lyrics data by clearing the app's local data or uninstalling Bloop. Local files are removed when you uninstall.",
  },
  {
    n: "02",
    Icon: BellOff,
    tone: "pink",
    title: "Revoke notification access",
    body: "Windows Settings › Privacy & security › Notifications. Bloop reads Windows notifications only with your permission.",
  },
  {
    n: "03",
    Icon: Activity,
    tone: "violet",
    title: "Turn off FPS capture",
    body: "FPS capture is optional and off by default. Disable it any time in Settings — the helper task is removed.",
  },
];

export const FAQS: { q: string; a: string }[] = [
  {
    q: "Is Bloop really free?",
    a: "Yes. Every feature ships in the free download — no account, no subscription, no ads and nothing to unlock. The source is on GitHub under the same release tag.",
  },
  {
    q: "What does Bloop send to the internet?",
    a: "Only three lookups, and only when you use those features: weather (Open-Meteo, with geojs.io or ipinfo.io for an approximate city), lyrics (LRCLIB) and missing artwork (iTunes Search or TVmaze). Everything else stays on your PC.",
  },
  {
    q: "Will it slow my PC or my game down?",
    a: "The island only redraws when something changes, and at rest it barely touches your processor. FPS capture is opt-in and reads PresentMon ETW events — Bloop does not hook or inject into games.",
  },
  {
    q: "Do notifications work in the portable build?",
    a: "Yes, after a one-time setup: turn on Windows Developer Mode, run notifications-setup.cmd from the ZIP, then allow access when Bloop asks. If you only want the island, skip it — Bloop works without notifications.",
  },
  {
    q: "Which music players does it work with?",
    a: "Anything Windows exposes through its media controls — Spotify, desktop players and most browsers. Lyrics come from LRCLIB with a ±0.25 s offset control, and the 16-band visualizer reads WASAPI loopback audio.",
  },
  {
    q: "What is new in 3.0.1?",
    a: "A guided first-run tour you can replay any time from Settings, plus Store-ready fixes for FPS capture, launch on startup and single-instance handoff. It keeps everything from 3.0: Top Notch and Floating styles, focus finish chimes with custom sound import, synced karaoke lyrics, calendar reminders, PDF → DOCX / compress / convert / transfer tools, and the new Bloop mark.",
  },
];
