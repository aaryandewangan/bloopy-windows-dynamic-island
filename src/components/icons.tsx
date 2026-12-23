import type { ReactNode } from "react";

/**
 * Small stroked icon set shared by every panel. All icons live on a 24x24 grid
 * and use `currentColor`, so sizing and tinting stay in CSS.
 */
export type IconName =
  | "media"
  | "lyrics"
  | "calendar"
  | "weather"
  | "hardware"
  | "game"
  | "camera"
  | "mic"
  | "micOff"
  | "settings"
  | "collapse"
  | "play"
  | "pause"
  | "prev"
  | "next"
  | "refresh"
  | "plus"
  | "trash"
  | "chevronLeft"
  | "chevronRight"
  | "location"
  | "wind"
  | "drop"
  | "thermometer"
  | "bolt"
  | "clock"
  | "cpu"
  | "memory"
  | "disk"
  | "activity"
  | "eye"
  | "palette"
  | "startup"
  | "reset"
  | "info"
  | "alert"
  | "shield"
  | "stop"
  | "timer"
  | "sparkles"
  | "bell"
  | "home"
  | "gpu"
  | "gauge"
  | "layers"
  | "lock"
  | "lockOpen"
  | "pin"
  | "loop"
  | "move"
  | "wifi"
  | "bluetooth"
  | "speaker"
  | "target"
  | "x";

const ICONS: Record<IconName, ReactNode> = {
  media: (
    <>
      <path d="M9 18V5l11-2v13" />
      <circle cx="6" cy="18" r="3" />
      <circle cx="17" cy="16" r="3" />
    </>
  ),
  lyrics: (
    <>
      <path d="M4 6h16M4 11h10M4 16h12" />
      <path d="M17 14.5V9l4-1v5.5" />
      <circle cx="15.4" cy="14.8" r="1.7" />
    </>
  ),
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="3" />
      <path d="M8 3v4M16 3v4M3 10h18" />
    </>
  ),
  weather: (
    <>
      <path d="M17.5 18H7a4 4 0 0 1-.6-7.95A5.5 5.5 0 0 1 17.3 9.2 4.5 4.5 0 0 1 17.5 18Z" />
    </>
  ),
  hardware: (
    <>
      <rect x="6" y="6" width="12" height="12" rx="2.2" />
      <path d="M9 2.5v3M15 2.5v3M9 18.5v3M15 18.5v3M2.5 9h3M2.5 15h3M18.5 9h3M18.5 15h3" />
      <rect x="9.5" y="9.5" width="5" height="5" rx="1" />
    </>
  ),
  game: (
    <>
      <path d="M7.5 7.5h9a4.6 4.6 0 0 1 4.5 3.7l.6 4.1a2.5 2.5 0 0 1-4.4 1.9l-1.4-1.9H8.2l-1.4 1.9a2.5 2.5 0 0 1-4.4-1.9l.6-4.1a4.6 4.6 0 0 1 4.5-3.7Z" />
      <path d="M6.2 10.5h3.2M7.8 9v3" />
      <circle cx="15.6" cy="11" r=".7" fill="currentColor" stroke="none" />
      <circle cx="17.5" cy="12.9" r=".7" fill="currentColor" stroke="none" />
    </>
  ),
  camera: (
    <>
      <path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a1 1 0 0 1 1-1Z" />
      <circle cx="12" cy="13" r="3.2" />
    </>
  ),
  mic: (
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3M8.5 21h7" />
    </>
  ),
  micOff: (
    <>
      <path d="M9 9v2a3 3 0 0 0 5.1 2.1M15 9.3V6a3 3 0 0 0-5.8-1.1" />
      <path d="M5 11a7 7 0 0 0 11.2 5.6M19 11a7 7 0 0 1-.6 2.8M12 18v3M8.5 21h7M4 4l16 16" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.12-1.56 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.65 8.8a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.01A1.7 1.7 0 0 0 10 3.09V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.01c.23.67.82 1.13 1.52 1.16H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1.03Z" />
    </>
  ),
  collapse: <path d="m6 15 6-6 6 6" />,
  play: <path d="M8 5.5v13a1 1 0 0 0 1.52.85l10.2-6.5a1 1 0 0 0 0-1.7L9.52 4.65A1 1 0 0 0 8 5.5Z" fill="currentColor" stroke="none" />,
  pause: (
    <>
      <rect x="6.5" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none" />
      <rect x="13.5" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  prev: (
    <>
      <rect x="5" y="6" width="2.6" height="12" rx="1.2" fill="currentColor" stroke="none" />
      <path d="M18.4 6.4v11.2a.9.9 0 0 1-1.4.75L9.2 12.75a.9.9 0 0 1 0-1.5L17 5.65a.9.9 0 0 1 1.4.75Z" fill="currentColor" stroke="none" />
    </>
  ),
  next: (
    <>
      <rect x="16.4" y="6" width="2.6" height="12" rx="1.2" fill="currentColor" stroke="none" />
      <path d="M5.6 6.4v11.2a.9.9 0 0 0 1.4.75l7.8-5.6a.9.9 0 0 0 0-1.5L7 5.65a.9.9 0 0 0-1.4.75Z" fill="currentColor" stroke="none" />
    </>
  ),
  refresh: (
    <>
      <path d="M20 11a8 8 0 0 0-14.3-4.9L4 8" />
      <path d="M4 4v4h4" />
      <path d="M4 13a8 8 0 0 0 14.3 4.9L20 16" />
      <path d="M20 20v-4h-4" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  trash: (
    <>
      <path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M10 11v5M14 11v5" />
    </>
  ),
  chevronLeft: <path d="m15 6-6 6 6 6" />,
  chevronRight: <path d="m9 6 6 6-6 6" />,
  location: (
    <>
      <path d="M12 21s7-5.5 7-11a7 7 0 1 0-14 0c0 5.5 7 11 7 11Z" />
      <circle cx="12" cy="10" r="2.6" />
    </>
  ),
  wind: <path d="M3 8h10a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h7a2.5 2.5 0 1 1-2.5 2.5" />,
  drop: <path d="M12 3s6 6.2 6 10.5a6 6 0 0 1-12 0C6 9.2 12 3 12 3Z" />,
  thermometer: <path d="M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0Z" />,
  bolt: <path d="M13.2 2 4.6 13.4h6l-1 8.6 9-12.2h-6.2L13.2 2Z" fill="currentColor" stroke="none" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.2 2" />
    </>
  ),
  cpu: (
    <>
      <rect x="6" y="6" width="12" height="12" rx="2.2" />
      <rect x="9.5" y="9.5" width="5" height="5" rx="1" />
      <path d="M9 2.5v3M15 2.5v3M9 18.5v3M15 18.5v3M2.5 9h3M2.5 15h3M18.5 9h3M18.5 15h3" />
    </>
  ),
  memory: (
    <>
      <rect x="2.5" y="7" width="19" height="10" rx="2.2" />
      <path d="M6.5 11v2M10.5 11v2M14.5 11v2M18.5 11v2" />
    </>
  ),
  disk: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="3.5" />
      <circle cx="12" cy="12" r="3.2" />
      <circle cx="12" cy="12" r=".6" fill="currentColor" stroke="none" />
    </>
  ),
  activity: <path d="M3 12h4l2.5-6 5 12L17 12h4" />,
  eye: (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  palette: (
    <>
      <path d="M12 3a9 9 0 1 0 0 18c1.4 0 2-.9 2-1.8 0-.8-.3-1.3-.3-1.9 0-.7.6-1.3 1.5-1.3H17a4 4 0 0 0 4-4c0-5-4-9-9-9Z" />
      <circle cx="7.5" cy="11" r="1" fill="currentColor" stroke="none" />
      <circle cx="10.5" cy="7.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="15" cy="8" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  startup: (
    <>
      <path d="M12 3v9" />
      <path d="M6.3 6.8a8 8 0 1 0 11.4 0" />
    </>
  ),
  reset: (
    <>
      <path d="M4 4v5h5" />
      <path d="M4.6 15a8 8 0 1 0 1.6-8.3L4 9" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6M12 7.5h.01" />
    </>
  ),
  alert: (
    <>
      <path d="M12 3 2.8 19a1.5 1.5 0 0 0 1.3 2.2h15.8a1.5 1.5 0 0 0 1.3-2.2L12 3Z" />
      <path d="M12 9v4M12 17h.01" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3 4 6v6c0 5 3.4 8.2 8 9 4.6-.8 8-4 8-9V6l-8-3Z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  stop: <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none" />,
  timer: (
    <>
      <circle cx="12" cy="13" r="8" />
      <path d="M12 9v4l2.5 1.5M9 2h6" />
    </>
  ),
  sparkles: (
    <path d="m12 3 1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6L12 3ZM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15ZM5 14l.7 1.8 1.8.7-1.8.7L5 19l-.7-1.8-1.8-.7 1.8-.7L5 14Z" />
  ),
  bell: (
    <path d="M18 8a6 6 0 1 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10.3 21a2 2 0 0 0 3.4 0" />
  ),
  home: (
    <>
      <path d="M3.5 10.5 12 3.5l8.5 7" />
      <path d="M5.5 9.5V20h13V9.5" />
      <path d="M10 20v-5h4v5" />
    </>
  ),
  gpu: (
    <>
      <rect x="3.5" y="6" width="17" height="12" rx="3" />
      <circle cx="9.5" cy="12" r="2.6" />
      <circle cx="9.5" cy="12" r=".5" fill="currentColor" stroke="none" />
      <path d="M15 10h2.5M15 12h2.5M15 14h2.5" />
    </>
  ),
  gauge: (
    <>
      <path d="M4 17a8.5 8.5 0 1 1 16 0" />
      <path d="m12 14 4-5" />
      <circle cx="12" cy="14.5" r="1.4" fill="currentColor" stroke="none" />
      <path d="M4 20h16" />
    </>
  ),
  layers: (
    <>
      <path d="m12 3 9 5-9 5-9-5 9-5Z" />
      <path d="m3 13 9 5 9-5" />
      <path d="m3 17 9 5 9-5" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="11" width="14" height="9.5" rx="2.4" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
      <circle cx="12" cy="15.6" r="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  lockOpen: (
    <>
      <rect x="5" y="11" width="14" height="9.5" rx="2.4" />
      <path d="M8 11V8a4 4 0 0 1 7.5-2" />
      <circle cx="12" cy="15.6" r="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  pin: (
    <>
      <path d="M9 3.5h6l-1 6 3.5 3v2H6.5v-2L10 9.5 9 3.5Z" />
      <path d="M12 14.5V21" />
    </>
  ),
  loop: (
    <>
      <path d="m16.5 2.5 3 3-3 3" />
      <path d="M4 10.5V9a3.5 3.5 0 0 1 3.5-3.5h12" />
      <path d="m7.5 21.5-3-3 3-3" />
      <path d="M20 13.5V15a3.5 3.5 0 0 1-3.5 3.5h-12" />
    </>
  ),
  move: (
    <>
      <path d="M12 3v18M3 12h18" />
      <path d="m9 6 3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3" />
    </>
  ),
  wifi: (
    <>
      <path d="M2.5 8.5a14 14 0 0 1 19 0" />
      <path d="M5.5 12a9.5 9.5 0 0 1 13 0" />
      <path d="M8.5 15.5a5 5 0 0 1 7 0" />
      <circle cx="12" cy="19" r="1.1" fill="currentColor" stroke="none" />
    </>
  ),
  bluetooth: <path d="m7 7 10 10-5 4V3l5 4L7 17" />,
  speaker: (
    <>
      <path d="M4 9.5h3l5-4v13l-5-4H4Z" />
      <path d="M15.5 9a4.2 4.2 0 0 1 0 6M18.2 6.3a8 8 0 0 1 0 11.4" />
    </>
  ),
  target: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="4.2" />
      <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  x: <path d="M6 6l12 12M18 6 6 18" />,
};

export function Icon({
  name,
  size = 18,
  className,
  strokeWidth = 1.8,
}: {
  name: IconName;
  size?: number;
  className?: string;
  strokeWidth?: number;
}) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {ICONS[name]}
    </svg>
  );
}
