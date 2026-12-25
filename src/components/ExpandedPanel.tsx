import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";
import { flushSync } from "react-dom";

import type { HardwareSample } from "../hooks/useBloop";
import type {
  AnimationCommand,
  BatteryInfo,
  BluetoothBattery,
  BloopSettings,
  DeviceInfo,
  EyeVector,
  FocusInfo,
  GameInfo,
  HardwareInfo,
  MediaAction,
  MediaInfo,
  NetworkInfo,
  NotificationEntry,
  NotificationInfo,
} from "../services/bridge";
import type { WeatherState } from "../services/weather";
import { Icon, type IconName } from "./icons";
import type { PageDef } from "./PageSlider";
import { CalendarPanel } from "./panels/CalendarPanel";
import { FocusPanel } from "./panels/FocusPanel";
import { HomePanel } from "./panels/HomePanel";
import { MediaPanel } from "./panels/MediaPanel";
import { NotificationsPanel } from "./panels/NotificationsPanel";
import { PerformancePanel } from "./panels/PerformancePanel";
import { PrivacyPanel } from "./panels/PrivacyPanel";
import { SettingsPanel } from "./panels/SettingsPanel";
import { friendlyAppLabel } from "./panels/shared";
import { VisiEditor } from "./panels/VisiEditor";

type PageId = "home" | "media" | "calendar" | "focus" | "performance" | "notifications" | "privacy" | "settings";

interface PageInfo extends PageDef {
  id: PageId;
  title: string;
  blurb: string;
}

const PAGES: PageInfo[] = [
  { id: "home", label: "Home", title: "Home", blurb: "Time, weather & what's on", icon: "home" },
  { id: "media", label: "Music", title: "Now Playing", blurb: "Player & synced lyrics", icon: "media" },
  { id: "calendar", label: "Calendar", title: "Calendar", blurb: "Month & local notes", icon: "calendar" },
  { id: "focus", label: "Focus", title: "Focus", blurb: "Pomodoro timer & quick toggles", icon: "timer" },
  { id: "performance", label: "Performance", title: "Performance", blurb: "Game HUD & live hardware", icon: "gauge" },
  { id: "notifications", label: "Notifications", title: "Notifications", blurb: "Recent alerts & open app", icon: "bell" },
  { id: "privacy", label: "Privacy", title: "Privacy", blurb: "Camera & microphone check", icon: "shield" },
  { id: "settings", label: "Settings", title: "Settings", blurb: "Look, feel & preferences", icon: "settings" },
];

function appsFor(list: string[], localLive: boolean, localLabel: string): string[] {
  const apps = Array.from(new Set(list.map(friendlyAppLabel)));
  if (localLive && !apps.some((app) => app.toLowerCase().startsWith("bloop"))) {
    apps.unshift(localLabel);
  }
  return apps;
}

interface ExpandedPanelProps {
  command: AnimationCommand;
  media: MediaInfo;
  notification: NotificationInfo;
  notifications: NotificationEntry[];
  battery: BatteryInfo;
  hardware: HardwareInfo;
  hardwareHistory: HardwareSample[];
  game: GameInfo;
  devices: DeviceInfo;
  focus: FocusInfo;
  bluetooth: BluetoothBattery[];
  network: NetworkInfo;
  eye: EyeVector | null;
  settings: BloopSettings;
  weather: WeatherState & { refresh: () => void };
  /** False while the pill is collapsed; panels only mount while expanded. */
  expanded: boolean;
  onControl: (action: MediaAction) => void;
  onMicMuted: (muted: boolean) => void;
  onDismissNotification: (id: string) => void;
  onClearNotifications: () => void;
  onSnoozeNotification: (id: string, minutes: number) => void;
  onUnsnoozeNotification: (id: string) => void;
  onSettings: (patch: Partial<BloopSettings>) => void;
  onCollapse: () => void;
}

type PageDir = "next" | "prev";

/** Minimal typing for the View Transitions API used for page swaps. */
type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => { finished: Promise<void> };
};

/**
 * The expanded island: a left navigation rail and a header with live
 * microphone/camera/battery indicators, above the active side panel. Panels
 * are only mounted while the island is expanded so camera/mic streams and
 * network lookups stop the moment it collapses.
 */
export function ExpandedPanel({
  command,
  media,
  notifications,
  battery,
  hardware,
  hardwareHistory,
  game,
  devices,
  focus,
  bluetooth,
  network,
  eye,
  settings,
  weather,
  expanded,
  onControl,
  onMicMuted,
  onDismissNotification,
  onClearNotifications,
  onSnoozeNotification,
  onUnsnoozeNotification,
  onSettings,
  onCollapse,
}: ExpandedPanelProps) {
  const [active, setActive] = useState<PageId>("home");
  // "none" means the View Transitions API is animating the swap, so the keyed
  // `.page-stage` slide animation must stay off (otherwise the new page would
  // slide a second time once the transition finishes).
  const [slideDir, setSlideDir] = useState<PageDir | "none">("none");
  const [cameraLive, setCameraLive] = useState(false);
  const [micLive, setMicLive] = useState(false);
  const [dragPeek, setDragPeek] = useState<{
    dir: PageDir;
    label: string;
    icon: IconName;
    progress: number;
  } | null>(null);
  // Settings → visi character opens this dedicated page instead of adding a
  // long form to the Settings scroll view.
  const [visiEditorOpen, setVisiEditorOpen] = useState(false);
  const showingEditor = active === "settings" && visiEditorOpen;
  const gameWasActive = useRef(false);
  const activeIndex = Math.max(0, PAGES.findIndex((page) => page.id === active));
  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;
  const countRef = useRef(PAGES.length);
  countRef.current = PAGES.length;

  // Pages swap horizontally (right to left going forward, left to right back).
  // When the browser supports the View Transitions API the outgoing and
  // incoming pages animate together on their own snapshots; otherwise the
  // keyed `.page-stage` slide animation is the fallback.
  const showingEditorRef = useRef(showingEditor);
  showingEditorRef.current = showingEditor;
  const vtSeq = useRef(0);
  const goToIndex = useCallback((target: number, dir?: PageDir) => {
    const count = countRef.current;
    const wrapped = ((target % count) + count) % count;
    const current = activeIndexRef.current;
    if (wrapped === current) return;
    const step = (wrapped - current + count) % count;
    const direction: PageDir = dir ?? (step <= Math.floor(count / 2) ? "next" : "prev");
    const commit = (animateWithKeyframes: boolean) => {
      setVisiEditorOpen(false);
      setSlideDir(animateWithKeyframes ? direction : "none");
      setActive(PAGES[wrapped].id);
    };
    const doc = document as ViewTransitionDocument;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (showingEditorRef.current || !doc.startViewTransition || reduced) {
      commit(true);
      return;
    }
    const root = document.documentElement;
    const seq = ++vtSeq.current;
    root.dataset.pageDir = direction;
    const cleanup = () => {
      if (vtSeq.current !== seq) return;
      delete root.dataset.pageDir;
    };
    try {
      const transition = doc.startViewTransition(() => {
        flushSync(() => commit(false));
      });
      transition.finished.then(cleanup, cleanup);
    } catch {
      cleanup();
      commit(true);
    }
  }, []);

  const goToId = useCallback(
    (id: string) => {
      const index = PAGES.findIndex((page) => page.id === id);
      if (index >= 0) goToIndex(index);
    },
    [goToIndex],
  );

  // Collapsing the island leaves the visi editor so the next open starts on Settings.
  useEffect(() => {
    if (!expanded) setVisiEditorOpen(false);
  }, [expanded]);

  // Auto-open the Performance page when a game starts (or when Bloop is
  // opened while one is already running).
  useEffect(() => {
    if (game.active && settings.auto_game_hud) {
      if (!gameWasActive.current || expanded) goToIndex(PAGES.findIndex((page) => page.id === "performance"), "next");
    }
    gameWasActive.current = game.active;
  }, [game.active, settings.auto_game_hud, expanded, goToIndex]);

  // Arrow keys flip pages while the island is open (not inside the visi editor).
  useEffect(() => {
    if (!expanded || showingEditor) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        typeof target.closest === "function" &&
        target.closest("input, textarea, select")
      ) {
        return;
      }
      if (event.key === "ArrowRight" || event.key === "PageDown") {
        event.preventDefault();
        goToIndex(activeIndexRef.current + 1, "next");
      } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        goToIndex(activeIndexRef.current - 1, "prev");
      } else if (event.key === "Home") {
        event.preventDefault();
        goToIndex(0, "prev");
      } else if (event.key === "End") {
        event.preventDefault();
        goToIndex(countRef.current - 1, "next");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded, showingEditor, goToIndex]);

  // Horizontal swipe / drag on the page swaps pages (right to left forward).
  // While dragging, the page follows the pointer and a chip previews the page
  // that will be swapped in; a quick flick swaps even on a short distance.
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    x: number;
    y: number;
    axis: "x" | "y" | null;
    id: number;
    startedAt: number;
  } | null>(null);
  useEffect(() => {
    if (!expanded) return;
    const onMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || event.pointerId !== drag.id) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (drag.axis === null && (Math.abs(dx) > 9 || Math.abs(dy) > 9)) {
        drag.axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? "x" : "y";
      }
      const stage = stageRef.current;
      if (drag.axis === "x" && stage) {
        stage.style.transform = `translateX(${(dx * 0.55).toFixed(1)}px) rotate(${(dx * 0.014).toFixed(2)}deg)`;
        stage.style.opacity = String(Math.max(0.42, 1 - Math.abs(dx) / 460));
        const dir: PageDir = dx < 0 ? "next" : "prev";
        const count = PAGES.length;
        const target =
          PAGES[(activeIndexRef.current + (dir === "next" ? 1 : count - 1)) % count];
        setDragPeek({
          dir,
          label: target.label,
          icon: target.icon,
          progress: Math.min(1, Math.abs(dx) / 96),
        });
      }
    };
    const onUp = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || event.pointerId !== drag.id) return;
      dragRef.current = null;
      const dx = event.clientX - drag.x;
      const elapsed = Math.max(1, performance.now() - drag.startedAt);
      const velocity = dx / elapsed;
      const stage = stageRef.current;
      if (stage) {
        stage.style.transform = "";
        stage.style.opacity = "";
      }
      setDragPeek(null);
      const flick = Math.abs(dx) > 24 && Math.abs(velocity) > 0.42;
      if (drag.axis === "x" && (Math.abs(dx) > 56 || flick)) {
        if (dx < 0) goToIndex(activeIndexRef.current + 1, "next");
        else goToIndex(activeIndexRef.current - 1, "prev");
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [expanded, goToIndex]);

  // Trackpad two-finger horizontal swipe (or Shift + wheel) flips pages.
  const wheelRef = useRef({ acc: 0, last: 0, lockUntil: 0 });
  const onViewportWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    if (showingEditor) return;
    const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY) * 1.1;
    const shiftWheel = event.shiftKey && Math.abs(event.deltaY) > 0;
    if (!horizontal && !shiftWheel) return;
    const delta = horizontal ? event.deltaX : event.deltaY;
    const now = performance.now();
    const wheel = wheelRef.current;
    if (now < wheel.lockUntil) {
      event.preventDefault();
      return;
    }
    if (now - wheel.last > 280) wheel.acc = 0;
    wheel.last = now;
    wheel.acc += delta;
    if (Math.abs(wheel.acc) >= 48) {
      event.preventDefault();
      const dir: PageDir = wheel.acc > 0 ? "next" : "prev";
      wheel.acc = 0;
      wheel.lockUntil = now + 520;
      goToIndex(activeIndexRef.current + (dir === "next" ? 1 : -1), dir);
    }
  };

  const micOn = devices.microphone || micLive;
  const micMuted = devices.mic_muted === true;
  const camOn = devices.camera || cameraLive;
  const micApps = appsFor(devices.microphone_apps, micLive, "Bloop (this test)");
  const camApps = appsFor(devices.camera_apps, cameraLive, "Bloop (this preview)");
  const micTitle = micOn
    ? `Microphone in use${micApps.length ? `: ${micApps.join(", ")}` : ""}`
    : "Microphone is not in use";
  const camTitle = camOn
    ? `Camera in use${camApps.length ? `: ${camApps.join(", ")}` : ""}`
    : "Camera is not in use";

  const activePage = PAGES.find((page) => page.id === active) ?? PAGES[0];
  const headerBlurb = showingEditor
    ? "Settings / Bloop character · live preview & every option"
    : activePage.blurb;
  const headerTitle = showingEditor ? "Bloop editor" : activePage.title;

  const startSwipe = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (showingEditor || event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest("input, textarea, select, button, a, [data-no-swipe]")) return;
    dragRef.current = {
      x: event.clientX,
      y: event.clientY,
      axis: null,
      id: event.pointerId,
      startedAt: performance.now(),
    };
  };

  let panelContent = null;
  if (expanded) {
    switch (active) {
      case "home":
        panelContent = (
          <HomePanel
            command={command}
            media={media}
            battery={battery}
            hardware={hardware}
            devices={devices}
            game={game}
            weather={weather}
            settings={settings}
            eye={settings.eye_tracking ? eye : null}
            onOpenPage={goToId}
            onControl={onControl}
          />
        );
        break;
      case "media":
        panelContent = (
          <MediaPanel
            command={command}
            media={media}
            eye={settings.eye_tracking ? eye : null}
            settings={settings}
            onSettings={onSettings}
            onControl={onControl}
          />
        );
        break;
      case "calendar":
        panelContent = <CalendarPanel settings={settings} onSettings={onSettings} />;
        break;
      case "focus":
        panelContent = (
          <FocusPanel
            focus={focus}
            settings={settings}
            onSettings={onSettings}
            devices={devices}
            media={media}
            network={network}
            onControl={onControl}
            onMicMuted={onMicMuted}
          />
        );
        break;
      case "performance":
        panelContent = (
          <PerformancePanel
            hardware={hardware}
            history={hardwareHistory}
            game={game}
            battery={battery}
            settings={settings}
            onSettings={onSettings}
          />
        );
        break;
      case "notifications":
        panelContent = (
          <NotificationsPanel
            notifications={notifications}
            onDismiss={onDismissNotification}
            onClearAll={onClearNotifications}
            onSnooze={onSnoozeNotification}
            onUnsnooze={onUnsnoozeNotification}
          />
        );
        break;
      case "privacy":
        panelContent = (
          <PrivacyPanel
            devices={devices}
            onCameraLive={setCameraLive}
            onMicLive={setMicLive}
          />
        );
        break;
      case "settings":
        panelContent = (
          <SettingsPanel
            settings={settings}
            onSettings={onSettings}
            micMuted={devices.mic_muted}
            onMicMuted={onMicMuted}
            onOpenVisiEditor={() => setVisiEditorOpen(true)}
          />
        );
        break;
      default:
        panelContent = null;
    }
  }

  return (
    <div className="panel" data-no-toggle>
      <section className="panel__main">
        <header className="panel__header">
          <nav className="tabbar" aria-label="Bloop pages">
            {PAGES.map((page, index) => {
              const selected = !showingEditor && index === activeIndex;
              return (
                <button
                  key={page.id}
                  type="button"
                  className="tabpill"
                  data-active={selected}
                  aria-label={page.title}
                  aria-current={selected ? "page" : undefined}
                  title={page.title}
                  onClick={() => goToIndex(index)}
                >
                  <Icon name={page.icon} size={14} />
                  {selected && <span className="tabpill__label">{page.label}</span>}
                </button>
              );
            })}
          </nav>
          <div className="panel__heading-group">
            {showingEditor && (
              <button
                type="button"
                className="icon-btn panel__back"
                aria-label="Back to Settings"
                title="Back to Settings"
                onClick={() => setVisiEditorOpen(false)}
              >
                <Icon name="chevronLeft" size={17} />
              </button>
            )}
            <div className="panel__heading">
              <span className="panel__eyebrow">{headerBlurb}</span>
              <h1 className="panel__title">{headerTitle}</h1>
            </div>
          </div>
          <div className="panel__status">
            <button
              type="button"
              className="status-pill status-pill--action"
              data-active={micOn && !micMuted}
              data-muted={micMuted}
              data-kind="mic"
              aria-pressed={micMuted}
              title={micMuted ? "Microphone muted — click to unmute" : `${micTitle} — click to mute`}
              aria-label={micMuted ? "Unmute microphone" : "Mute microphone"}
              onClick={() => onMicMuted(!micMuted)}
            >
              <Icon name={micMuted ? "micOff" : "mic"} size={13} />
              <span className="status-pill__label">{micMuted ? "Mic off" : "Mic"}</span>
              <span className="status-pill__dot" aria-hidden="true" />
            </button>
            <span
              className="status-pill"
              data-active={camOn}
              data-kind="camera"
              title={camTitle}
              aria-label={camTitle}
            >
              <Icon name="camera" size={13} />
              <span className="status-pill__label">Cam</span>
              <span className="status-pill__dot" aria-hidden="true" />
            </span>
            {bluetooth.length > 0 && (() => {
              const lowest = [...bluetooth].sort((a, b) => a.percent - b.percent)[0];
              const all = bluetooth.map((d) => `${d.name} ${d.percent}%`).join(" · ");
              return (
                <span
                  className="status-pill status-pill--bt"
                  data-active={lowest.percent > 20}
                  data-kind="bluetooth"
                  title={`Bluetooth battery — ${all}`}
                  aria-label={`Bluetooth battery: ${all}`}
                >
                  <Icon name="bluetooth" size={12} />
                  <span className="status-pill__label status-pill__label--bt">
                    {lowest.name} {lowest.percent}%
                  </span>
                </span>
              );
            })()}
            <BatteryChip battery={battery} />
            <button
              type="button"
              className="icon-btn panel__collapse"
              aria-label="Collapse Bloop"
              title="Collapse (Esc)"
              onClick={onCollapse}
            >
              <Icon name="collapse" size={18} />
            </button>
          </div>
        </header>

        <div
          className={`panel__viewport${dragPeek ? " panel__viewport--swiping" : ""}`}
          onPointerDown={showingEditor ? undefined : startSwipe}
          onWheel={onViewportWheel}
        >
          {dragPeek && (
            <div
              className="page-peek"
              data-dir={dragPeek.dir}
              style={{ "--peek": dragPeek.progress } as CSSProperties}
              aria-hidden="true"
            >
              <Icon name={dragPeek.dir === "next" ? "chevronRight" : "chevronLeft"} size={12} />
              <span className="page-peek__icon"><Icon name={dragPeek.icon} size={13} /></span>
              <span className="page-peek__label">{dragPeek.label}</span>
            </div>
          )}
          <div
            className={`panel__body${showingEditor ? " panel__body--editor" : ""}`}
            role="region"
            aria-label={headerTitle}
            id={showingEditor ? "bloop-panel-visi-editor" : `bloop-panel-${active}`}
          >
            {showingEditor ? (
              <div className="page-stage" key="visi-editor" data-dir="next">
                <VisiEditor
                  settings={settings}
                  onSettings={onSettings}
                  onBack={() => setVisiEditorOpen(false)}
                  eye={settings.eye_tracking ? eye : null}
                />
              </div>
            ) : (
              <div className="page-stage" key={active} data-dir={slideDir} ref={stageRef}>
                {panelContent}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

function BatteryChip({ battery }: { battery: BatteryInfo }) {
  const { percent, charging, low, ac_online } = battery;

  if (percent === null) {
    return (
      <span
        className="battery"
        data-level="ac"
        title={ac_online ? "Running on AC power" : "No battery detected"}
      >
        <Icon name="bolt" size={12} className="battery__bolt" />
        <span className="battery__label">{ac_online ? "AC" : "—"}</span>
      </span>
    );
  }

  const level = charging ? "charging" : low ? "low" : "ok";
  const label = `${percent}%${charging ? " · charging" : low ? " · low battery" : ""}`;
  const fill = Math.max(8, Math.min(100, percent));

  return (
    <span className={`battery battery--${level}`} data-level={level} title={label}>
      {charging ? (
        <Icon name="bolt" size={12} className="battery__bolt" />
      ) : (
        <span className="battery__icon" aria-hidden="true">
          <i style={{ width: `${fill}%` }} />
        </span>
      )}
      <span className="battery__label">{percent}%</span>
    </span>
  );
}
