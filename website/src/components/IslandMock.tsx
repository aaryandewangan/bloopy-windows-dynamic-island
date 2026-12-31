import type { CSSProperties } from "react";
import { asset } from "../lib/site";
import "./island.css";

export type IslandMode =
  | "home"
  | "music"
  | "focus"
  | "stats"
  | "notify"
  | "storage"
  | "clipboard"
  | "calendar";

export const ISLAND_MODES: { id: IslandMode; label: string; blurb: string }[] = [
  { id: "home", label: "Home", blurb: "Clock, weather, music and today's notes" },
  { id: "music", label: "Music", blurb: "Synced lyrics and a 16-band visualizer" },
  { id: "focus", label: "Focus", blurb: "Phases in Rust, with a finish chime you pick" },
  { id: "stats", label: "Stats", blurb: "FPS, 1% lows and frame times from PresentMon" },
  { id: "notify", label: "Notify", blurb: "Grouped alerts with snooze and open" },
  { id: "storage", label: "Storage", blurb: "Shelf files: convert, compress, transfer" },
  { id: "clipboard", label: "Clipboard", blurb: "Copied text, images and files, one drag away" },
  { id: "calendar", label: "Calendar", blurb: "Month view, ICS feeds, notes and reminders" },
];

/** Real captures of the Bloop panel, rendered from the app's own React components. */
export const PREVIEW_IMAGES: Record<IslandMode, string> = {
  home: asset("/assets/previews/home.jpg"),
  music: asset("/assets/previews/music.jpg"),
  focus: asset("/assets/previews/focus.jpg"),
  stats: asset("/assets/previews/stats.jpg"),
  notify: asset("/assets/previews/notify.jpg"),
  storage: asset("/assets/previews/storage.jpg"),
  clipboard: asset("/assets/previews/clipboard.jpg"),
  calendar: asset("/assets/previews/calendar.jpg"),
};

export function Eyes({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" className="eyes-mark">
      <rect x="20" y="14" width="22" height="72" rx="11" fill="currentColor" />
      <rect x="58" y="14" width="22" height="72" rx="11" fill="currentColor" />
    </svg>
  );
}

export function IslandPreview({
  mode,
  className = "",
  style,
  loading = "eager",
}: {
  mode: IslandMode;
  className?: string;
  style?: CSSProperties;
  loading?: "eager" | "lazy";
}) {
  return (
    <div className={`iu-shot ${className}`.trim()} style={style}>
      <img
        src={PREVIEW_IMAGES[mode]}
        alt=""
        width={760}
        height={420}
        loading={loading}
        decoding="async"
        draggable={false}
      />
    </div>
  );
}

export function IslandPill({ className = "", style }: { className?: string; style?: CSSProperties }) {
  return (
    <div className={`iu-pill ${className}`.trim()} style={style} aria-hidden="true">
      <span className="iu-pill__logo">
        <Eyes size={17} />
      </span>
      <span className="iu-pill__word">Bloop</span>
      <span className="iu-pill__state">
        <i />
        Focus · 24:38
      </span>
      <span className="iu-pill__time">21:06</span>
    </div>
  );
}
