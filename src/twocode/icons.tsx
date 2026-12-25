import type { ReactNode } from "react";
export const ICONS: Record<string, ReactNode> = {
home: <><path d="M3.5 10.5 12 3.5l8.5 7" /><path d="M5.5 9v10.5a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V9" /><path d="M9.8 20.5v-5.6h4.4v5.6" /></>,
sparkle: <path d="M12 2.8c.7 4.9 3 7.2 7.9 7.9-4.9.7-7.2 3-7.9 7.9-.7-4.9-3-7.2-7.9-7.9 4.9-.7 7.2-3 7.9-7.9Z" />,
music: <><path d="M9 18.5V5.6l10-2.1v13" /><circle cx="6.4" cy="18.4" r="2.8" /><circle cx="16.4" cy="16.3" r="2.8" /></>,
live: <><rect x="3" y="6.5" width="18" height="11" rx="5.5" /><path d="M9.6 10v4M14.4 10v4" /></>,
timer: <><circle cx="12" cy="13.2" r="7.7" /><path d="M12 9.2v4.4l2.7 1.7M9.2 2.6h5.6" /></>,
moon: <path d="M19.8 14.6A8.2 8.2 0 0 1 9.4 4.2a8.3 8.3 0 1 0 10.4 10.4Z" />,
tray: <><path d="M4 13.5 6.2 5a2 2 0 0 1 2-1.5h7.6a2 2 0 0 1 2 1.5L20 13.5v4a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5v-4Z" /><path d="M4 13.5h4.5l1 2.2h5l1-2.2H20" /></>,
clipboard: <><rect x="5" y="4.5" width="14" height="16" rx="2.5" /><path d="M9 4.5V3h6v1.5M8.5 10h7M8.5 14h5" /></>,
note: <><path d="M6 3.5h9l3.5 3.5v13.5H6z" /><path d="M15 3.5V7h3.5M9 11h6M9 14.5h6" /></>,
calendar: <><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" /><path d="M3.5 9.5h17M8 3v3M16 3v3" /></>,
mail: <><rect x="3" y="5.5" width="18" height="13" rx="3" /><path d="m4 8 8 5.5L20 8" /></>,
more: <><circle cx="5" cy="12" r="1.4" fill="currentColor" /><circle cx="12" cy="12" r="1.4" fill="currentColor" /><circle cx="19" cy="12" r="1.4" fill="currentColor" /></>,
play: <path d="M8 5.2v13.6L19 12Z" fill="currentColor" stroke="none" />,
pause: <><rect x="6.5" y="5" width="3.6" height="14" rx="1.2" fill="currentColor" stroke="none" /><rect x="13.9" y="5" width="3.6" height="14" rx="1.2" fill="currentColor" stroke="none" /></>,
prev: <><path d="M6 5v14M18 6l-9 6 9 6Z" fill="currentColor" stroke="none" /></>,
next: <><path d="M18 5v14M6 6l9 6-9 6Z" fill="currentColor" stroke="none" /></>,
repeat: <><path d="M17 3.5 20 6.5l-3 3M4 12V9.5A3 3 0 0 1 7 6.5h13M7 20.5 4 17.5l3-3M20 12v2.5a3 3 0 0 1-3 3H4" /></>,
refresh: <><path d="M20 11a8 8 0 0 0-14.5-4L4 9M4 5v4h4M4 13a8 8 0 0 0 14.5 4L20 15M20 19v-4h-4" /></>,
speaker: <><path d="M4 9.5h3.5L12 5.5v13L7.5 14.5H4Z" /><path d="M15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" /></>,
mic: <><rect x="8.5" y="3" width="7" height="11" rx="3.5" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" /></>,
camera: <><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h2L10 4h4l1.5 2h2A2.5 2.5 0 0 1 20 8.5v8A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5Z" /><circle cx="12" cy="12.5" r="3.3" /></>,
battery: <><rect x="2.5" y="7.5" width="17" height="9" rx="2.5" /><path d="M22 10.5v3" /></>,
up: <path d="m6 14.5 6-6 6 6" />,
down: <path d="m6 9.5 6 6 6-6" />,
left: <path d="m14.5 6-6 6 6 6" />,
right: <path d="m9.5 6 6 6-6 6" />,
lock: <><rect x="5" y="10.5" width="14" height="10" rx="2.5" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /></>,
pin: <><path d="M9 3.5h6l-1 6 3 3H7l3-3Z" /><path d="M12 12.5V21" /></>,
move: <><path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3" /></>,
close: <path d="M6 6l12 12M18 6 6 18" />,
check: <path d="m4.5 12.5 5 5 10-11" />,
plus: <path d="M12 5v14M5 12h14" />,
minus: <path d="M5 12h14" />,
bell: <><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2.5h-15Z" /><path d="M10 21a2.2 2.2 0 0 0 4 0" /></>,
test: <><path d="M9 3h6M10 3v6.2L4.8 18a2 2 0 0 0 1.8 3h10.8a2 2 0 0 0 1.8-3L14 9.2V3" /><path d="M7.5 15h9" /></>,
trash: <><path d="M4.5 7h15M9 7V4.5h6V7M6.5 7l.8 12.5h9.4L17.5 7M10 11v5M14 11v5" /></>,
shield: <><path d="M12 3 4.5 6v6c0 4.5 3 7.7 7.5 9 4.5-1.3 7.5-4.5 7.5-9V6Z" /><path d="m9 12 2.2 2.2L15.2 10" /></>,
gauge: <><path d="M4 17a8 8 0 1 1 16 0" /><path d="m12 14 4-5" /><circle cx="12" cy="14" r="1.3" fill="currentColor" /></>,
bolt: <path d="M13.5 2.5 5 13.5h6l-1 8 9-11.5h-6Z" />,
copy: <><rect x="8.5" y="8.5" width="11" height="12" rx="2.5" /><path d="M15.5 8.5V6a2.5 2.5 0 0 0-2.5-2.5H6A2.5 2.5 0 0 0 3.5 6v8A2.5 2.5 0 0 0 6 16.5h2.5" /></>,
send: <path d="M21 3 3 10.5l7.5 3L14 21Z" />,
performance: <><path d="M3 13h3.5l2.6-7.5 4.2 13 2.7-8 1.6 2.5H21" /></>,
stop: <rect x="6.5" y="6.5" width="11" height="11" rx="2.5" fill="currentColor" stroke="none" />,
alert: <><path d="M12 3.5 21 19.5H3Z" /><path d="M12 9.5v4.5M12 17h.01" /></>,
};
export function TCIcon({ name, size = 22, className = "" }: { name: string; size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name] ?? ICONS.home}
    </svg>
  );
}
