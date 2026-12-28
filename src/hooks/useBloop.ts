import { useCallback, useEffect, useRef, useState } from "react";

import {
  bridge,
  DEFAULT_DEVICES,
  DEFAULT_EYE,
  DEFAULT_FOCUS,
  DEFAULT_GAME,
  DEFAULT_NETWORK,
  DEFAULT_HARDWARE,
  DEFAULT_SETTINGS,
  IS_MOCK,
  type AnimationCommand,
  type BatteryInfo,
  type BluetoothBattery,
  type BloopSettings,
  type FocusInfo,
  type NetworkInfo,
  type DeviceInfo,
  type EyeVector,
  type GameInfo,
  type HardwareInfo,
  type MediaAction,
  type MediaInfo,
  type NotificationEntry,
  type NotificationInfo,
} from "../services/bridge";
import { useWeather } from "./useWeather";
import { useCalendarReminders } from "./useCalendarReminders";

const FALLBACK_COMMAND: AnimationCommand = {
  state: "idle",
  animation: "breathe",
  priority: 6,
  duration_ms: 3600,
  nonce: 0,
};

const DEFAULT_MEDIA: MediaInfo = {
  has_session: false,
  playing: false,
  title: "",
  artist: "",
  album: "",
  position_ms: 0,
  duration_ms: 0,
  source_app: "",
  media_type: "unknown",
  repeat: "none",
  thumbnail: "",
};

const DEFAULT_NOTIFICATION: NotificationInfo = {
  app: "",
  title: "",
  body: "",
  logo: "",
};

const DEFAULT_NOTIFICATIONS: NotificationEntry[] = [];

/** A notification that just arrived live; `seq` bumps once per arrival event. */
export interface NotificationPing {
  seq: number;
  info: NotificationInfo;
  receivedAt: number;
}

const DEFAULT_BATTERY: BatteryInfo = {
  percent: null,
  charging: false,
  low: false,
  ac_online: false,
};

export interface HardwareSample {
  cpu_percent: number;
  memory_percent: number;
  gpu_percent: number | null;
  gpu_temp_c: number | null;
  vram_percent: number | null;
  vram_used_mb: number | null;
  fps: number | null;
  fps_low: number | null;
  disk_percent: number;
  game_cpu_percent: number | null;
}

/** Builds one history sample from a live hardware snapshot. */
export function hardwareSample(hardware: HardwareInfo, gameCpuPercent: number | null): HardwareSample {
  const vramPercent =
    hardware.gpu_mem_used_mb != null && hardware.gpu_mem_total_mb
      ? Math.max(0, Math.min(100, (hardware.gpu_mem_used_mb / hardware.gpu_mem_total_mb) * 100))
      : null;
  return {
    cpu_percent: hardware.cpu_percent,
    memory_percent: hardware.memory_percent,
    gpu_percent: hardware.gpu_percent,
    gpu_temp_c: hardware.gpu_temp_c,
    vram_percent: vramPercent,
    vram_used_mb: hardware.gpu_mem_used_mb,
    fps: hardware.fps ?? null,
    fps_low: hardware.fps_low ?? null,
    disk_percent: hardware.disk_percent,
    game_cpu_percent: gameCpuPercent,
  };
}

/** About 90 seconds of history at the hardware poll interval. */
const HISTORY_LIMIT = 60;

/** Minimum gap between hover reactions so sweeping across the pill stays calm. */
const HOVER_THROTTLE_MS = 700;

/**
 * Owns all island state: the behavior engine's current animation command,
 * media/battery/notification snapshots, live hardware/device/cursor feeds,
 * weather, user settings and the expand/collapse state that stays in sync with
 * the Rust window tween.
 */
export function useBloop() {
  const [command, setCommand] = useState<AnimationCommand>(FALLBACK_COMMAND);
  const [media, setMedia] = useState<MediaInfo>(DEFAULT_MEDIA);
  const [notification, setNotification] = useState<NotificationInfo>(DEFAULT_NOTIFICATION);
  const [notifications, setNotifications] = useState<NotificationEntry[]>(DEFAULT_NOTIFICATIONS);
  // Only live arrival events write this, never the initial snapshot, so the
  // in-panel toast announces new notifications without replaying old ones.
  const [notificationPing, setNotificationPing] = useState<NotificationPing | null>(null);
  const [battery, setBattery] = useState<BatteryInfo>(DEFAULT_BATTERY);
  const [hardware, setHardware] = useState<HardwareInfo>(DEFAULT_HARDWARE);
  const [hardwareHistory, setHardwareHistory] = useState<HardwareSample[]>([]);
  const [game, setGame] = useState<GameInfo>(DEFAULT_GAME);
  const [devices, setDevices] = useState<DeviceInfo>(DEFAULT_DEVICES);
  // The eye vector arrives at display cadence. Keeping it in a ref and telling
  // subscribers directly avoids re-rendering the whole island per sample; Orb
  // smooths the stream on its own rAF loop.
  const eyeRef = useRef<EyeVector>(DEFAULT_EYE);
  const eyeListenersRef = useRef<Set<(eye: EyeVector) => void>>(new Set());
  const publishEye = useCallback((next: EyeVector) => {
    eyeRef.current = next;
    eyeListenersRef.current.forEach((listener) => listener(next));
  }, []);
  const subscribeEye = useCallback((listener: (eye: EyeVector) => void) => {
    eyeListenersRef.current.add(listener);
    listener(eyeRef.current);
    return () => {
      eyeListenersRef.current.delete(listener);
    };
  }, []);
  const [focus, setFocus] = useState<FocusInfo>(DEFAULT_FOCUS);
  const [bluetooth, setBluetooth] = useState<BluetoothBattery[]>([]);
  const [network, setNetwork] = useState<NetworkInfo>(DEFAULT_NETWORK);
  const [settings, setSettings] = useState<BloopSettings>(DEFAULT_SETTINGS);
  const [expanded, setExpandedState] = useState(false);
  // Increments when the expanded panel collapses because the window lost focus,
  // so the island can land on the stage-1 pill instead of the eyes-only mini.
  const [focusLossTick, setFocusLossTick] = useState(0);
  const [ready, setReady] = useState(false);

  const expandedRef = useRef(false);
  const expandedTouchedRef = useRef(false);
  /** Set by panels that need focus elsewhere (Store file drags) without collapsing. */
  const blurHoldRef = useRef(false);
  const lastHoverRef = useRef(0);
  const notificationSeqRef = useRef(0);
  const focusDeadlineRef = useRef<number | null>(null);
  const settingsRef = useRef(settings);
  const settingsSeq = useRef(0);
  const gameRef = useRef(game);
  gameRef.current = game;
  const weather = useWeather(settings);
  const { reminder: calendarReminder, dismissReminder: dismissCalendarReminder } = useCalendarReminders(settings);

  /** Mirrors an expand/collapse decision to the Rust window tween. */
  const applyExpanded = useCallback((next: boolean) => {
    if (expandedRef.current === next) return;
    expandedTouchedRef.current = true;
    expandedRef.current = next;
    setExpandedState(next);
    void bridge.setExpanded(next).catch((error) => {
      console.error("Bloop: could not resize the island", error);
    });
  }, []);

  /** Click on the pill: bounce, and toggle between compact and expanded. */
  const toggle = useCallback(() => {
    applyExpanded(!expandedRef.current);
    void bridge.interaction("clicked").catch((error) => {
      console.error("Bloop: interaction failed", error);
    });
  }, [applyExpanded]);

  // Initial sync: subscribe first so no event is missed, then ask for a
  // snapshot. A field that already received a live event is not overwritten by
  // the (possibly slightly older) snapshot.
  useEffect(() => {
    document.documentElement.classList.toggle("is-mock", IS_MOCK);

    let disposed = false;
    const unsubscribers: Array<() => void> = [];
    const live = {
      command: false,
      media: false,
      notification: false,
      notifications: false,
      battery: false,
      hardware: false,
      game: false,
      devices: false,
      eye: false,
      focus: false,
      bluetooth: false,
      network: false,
      settings: false,
    };

    const start = async () => {
      try {
        const [
          offCommand,
          offMedia,
          offNotification,
          offNotifications,
          offBattery,
          offHardware,
          offGame,
          offDevices,
          offEye,
          offFocus,
          offBluetooth,
          offNetwork,
          offSettings,
          offHotkey,
        ] = await Promise.all([
          bridge.onCommand((next) => {
            live.command = true;
            if (!disposed) setCommand(next);
          }),
          bridge.onMedia((next) => {
            live.media = true;
            if (!disposed) setMedia(next);
          }),
          bridge.onNotification((next) => {
            live.notification = true;
            if (disposed) return;
            setNotification(next);
            const seq = ++notificationSeqRef.current;
            setNotificationPing({ seq, info: next, receivedAt: Date.now() });
          }),
          bridge.onNotifications((next) => {
            live.notifications = true;
            if (!disposed) setNotifications(next);
          }),
          bridge.onBattery((next) => {
            live.battery = true;
            if (!disposed) setBattery(next);
          }),
          bridge.onHardware((next) => {
            live.hardware = true;
            if (disposed) return;
            setHardware(next);
            setHardwareHistory((previous) =>
              [
                ...previous,
                hardwareSample(next, gameRef.current.active ? gameRef.current.cpu_percent : null),
              ].slice(-HISTORY_LIMIT),
            );
          }),
          bridge.onGame((next) => {
            live.game = true;
            if (!disposed) setGame(next);
          }),
          bridge.onDevices((next) => {
            live.devices = true;
            if (!disposed) setDevices(next);
          }),
          bridge.onEye((next) => {
            live.eye = true;
            if (!disposed) publishEye(next);
          }),
          bridge.onFocus((next) => {
            live.focus = true;
            focusDeadlineRef.current = next.running ? Date.now() + next.remaining_secs * 1000 : null;
            if (!disposed) setFocus(next);
          }),
          bridge.onBluetooth((next) => {
            live.bluetooth = true;
            if (!disposed) setBluetooth(next);
          }),
          bridge.onNetwork((next) => {
            live.network = true;
            if (!disposed) setNetwork(next);
          }),
          bridge.onSettings((next) => {
            live.settings = true;
            settingsRef.current = next;
            if (!disposed) setSettings(next);
          }),
          bridge.onHotkey(() => {
            // The global hotkey summons Bloop from any app: same toggle as a
            // click, even while the compact pill is locked click-through.
            if (!disposed) toggle();
          }),
        ]);
        unsubscribers.push(
          offCommand,
          offMedia,
          offNotification,
          offNotifications,
          offBattery,
          offHardware,
          offGame,
          offDevices,
          offEye,
          offFocus,
          offBluetooth,
          offNetwork,
          offSettings,
          offHotkey,
        );
        if (disposed) return;

        const snapshot = await bridge.getSnapshot();
        if (disposed) return;
        if (!live.command && snapshot.command) setCommand(snapshot.command);
        if (!live.media) setMedia(snapshot.media);
        if (!live.notification) setNotification(snapshot.notification);
        if (!live.notifications) setNotifications(snapshot.notifications);
        if (!live.battery) setBattery(snapshot.battery);
        if (!live.hardware) {
          setHardware(snapshot.hardware);
          const sample = hardwareSample(
            snapshot.hardware,
            snapshot.game.active ? snapshot.game.cpu_percent : null,
          );
          if (IS_MOCK) {
            // Browser preview only: seed a readable history so the graph is populated on load.
            const clamp = (v: number, min = 0, max = 100) => Math.max(min, Math.min(max, v));
            const seeded = Array.from({ length: 45 }, (_, i) => {
              const wave = Math.sin(i * 0.55) * 0.5 + Math.sin(i * 0.21 + 1.3) * 0.5;
              return {
                ...sample,
                cpu_percent: Math.round(clamp(sample.cpu_percent + wave * 9 + Math.sin(i * 0.27) * 4) * 10) / 10,
                memory_percent: Math.round(clamp(sample.memory_percent + wave * 2.2) * 10) / 10,
                gpu_percent:
                  sample.gpu_percent != null
                    ? Math.round(clamp(sample.gpu_percent + Math.cos(i * 0.42) * 11 + wave * 5) * 10) / 10
                    : null,
                fps:
                  sample.fps != null
                    ? Math.round(Math.max(30, sample.fps + Math.sin(i * 0.8) * 12 + Math.cos(i * 0.31) * 6))
                    : null,
                fps_low:
                  sample.fps_low != null
                    ? Math.round(Math.max(20, sample.fps_low + Math.sin(i * 0.7 + 0.8) * 8))
                    : null,
              };
            });
            setHardwareHistory([...seeded, sample]);
          } else {
            setHardwareHistory([sample]);
          }
        }
        if (!live.game) setGame(snapshot.game);
        if (!live.devices) setDevices(snapshot.devices);
        if (!live.eye) publishEye(snapshot.eye);
        if (!live.focus) {
          setFocus(snapshot.focus);
          focusDeadlineRef.current = snapshot.focus.running
            ? Date.now() + snapshot.focus.remaining_secs * 1000
            : null;
        }
        if (!live.bluetooth) setBluetooth(snapshot.bluetooth);
        if (!live.network) setNetwork(snapshot.network);
        // An edit made before the snapshot landed is newer than the snapshot.
        if (!live.settings && settingsSeq.current === 0) {
          settingsRef.current = snapshot.settings;
          setSettings(snapshot.settings);
        }
        if (!expandedTouchedRef.current) {
          expandedRef.current = snapshot.expanded;
          setExpandedState(snapshot.expanded);
        }
        setReady(true);
      } catch (error) {
        console.error("Bloop: could not connect to the backend", error);
        if (!disposed) setReady(true);
      }
    };

    void start();
    return () => {
      disposed = true;
      unsubscribers.forEach((off) => off());
    };
  }, []);

  // Turning eye tracking off centers the pupils immediately instead of
  // waiting for the watcher's next reset event.
  useEffect(() => {
    if (!settings.eye_tracking) publishEye(DEFAULT_EYE);
  }, [settings.eye_tracking, publishEye]);

  // Browser preview has no Rust cursor watcher, so mimic it with pointer moves
  // relative to the previewed window. In Tauri the backend owns the eye vector.
  useEffect(() => {
    if (!IS_MOCK || !settings.eye_tracking) return;
    const onMove = (event: PointerEvent) => {
      const centerX = window.innerWidth / 2;
      const centerY = window.innerHeight / 2;
      const x = Math.max(-1, Math.min(1, (event.clientX - centerX) / Math.max(1, centerX)));
      const y = Math.max(-1, Math.min(1, (event.clientY - centerY) / Math.max(1, centerY)));
      publishEye({ x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 });
    };
    window.addEventListener("pointermove", onMove);
    return () => window.removeEventListener("pointermove", onMove);
  }, [settings.eye_tracking, publishEye]);

  /** Hovering the compact pill earns a curious little peek. */
  const hover = useCallback(() => {
    if (expandedRef.current) return;
    const now = Date.now();
    if (now - lastHoverRef.current < HOVER_THROTTLE_MS) return;
    lastHoverRef.current = now;
    void bridge.interaction("hovered").catch((error) => {
      console.error("Bloop: interaction failed", error);
    });
  }, []);

  const control = useCallback((action: MediaAction) => {
    void bridge.mediaControl(action).catch((error) => {
      console.error("Bloop: media control failed", error);
    });
  }, []);

  /** Mutes or unmutes the default Windows microphone, optimistically. */
  const setMicMuted = useCallback((muted: boolean) => {
    setDevices((prev) => (prev.mic_muted === muted ? prev : { ...prev, mic_muted: muted }));
    void bridge.setMicMuted(muted).catch((error) => {
      console.error("Bloop: microphone mute failed", error);
    });
  }, []);

  /** Dismisses one notification, optimistically removing it from the list. */
  const dismissNotification = useCallback((id: string) => {
    setNotifications((prev) => prev.filter((entry) => entry.id !== id));
    void bridge
      .dismissNotification(id)
      .then((list) => setNotifications(list))
      .catch((error) => console.error("Bloop: could not dismiss notification", error));
  }, []);

  /** Dismisses every notification. */
  const clearNotifications = useCallback(() => {
    setNotifications([]);
    void bridge
      .clearNotifications()
      .then((list) => setNotifications(list))
      .catch((error) => console.error("Bloop: could not clear notifications", error));
  }, []);

  /** Snoozes one notification in Bloop for `minutes` (stays in Windows). */
  const snoozeNotification = useCallback((id: string, minutes: number) => {
    const until = Date.now() + Math.max(1, minutes) * 60_000;
    setNotifications((prev) =>
      prev.map((entry) => (entry.id === id ? { ...entry, snoozed_until_ms: until } : entry)),
    );
    void bridge
      .snoozeNotification(id, minutes)
      .then((list) => setNotifications(list))
      .catch((error) => console.error("Bloop: could not snooze notification", error));
  }, []);

  /** Brings a snoozed notification back to the active list. */
  const unsnoozeNotification = useCallback((id: string) => {
    setNotifications((prev) =>
      prev.map((entry) => (entry.id === id ? { ...entry, snoozed_until_ms: 0 } : entry)),
    );
    void bridge
      .unsnoozeNotification(id)
      .then((list) => setNotifications(list))
      .catch((error) => console.error("Bloop: could not restore notification", error));
  }, []);

  /** Optimistically applies a settings patch, rolling back if saving fails.
   * Resolves with the backend's verdict so callers that need to surface a
   * rejection (a taken hotkey) can; fire-and-forget callers ignore it. */
  const updateSettings = useCallback((patch: Partial<BloopSettings>): Promise<{ ok: boolean; error?: string }> => {
    const seq = ++settingsSeq.current;
    const previous = settingsRef.current;
    const optimistic = { ...previous, ...patch };
    settingsRef.current = optimistic;
    setSettings(optimistic);

    return bridge
      .updateSettings(optimistic)
      .then((saved) => {
        // Rapid edits (sliders) can finish out of order; only the newest reply wins.
        if (seq === settingsSeq.current) {
          settingsRef.current = saved;
          setSettings(saved);
        }
        return { ok: true };
      })
      .catch((error) => {
        if (seq === settingsSeq.current) {
          console.error("Bloop: could not save settings", error);
          settingsRef.current = previous;
          setSettings(previous);
        }
        const message = typeof error === "string" ? error : error instanceof Error ? error.message : "Could not save settings.";
        return { ok: false, error: message };
      });
  }, []);

  const setBlurHold = useCallback((hold: boolean) => {
    blurHoldRef.current = hold;
  }, []);

  // Clicking outside the island moves focus away from the window; Escape also
  // collapses. Store disables blur-collapse while a file is dragged in from
  // Explorer, otherwise the panel unmounts before the native drop arrives.
  // Escape and the close button always collapse.
  useEffect(() => {
    const collapse = () => {
      if (expandedRef.current) applyExpanded(false);
    };
    const collapseOnBlur = () => {
      if (blurHoldRef.current || !expandedRef.current) return;
      applyExpanded(false);
      setFocusLossTick((tick) => tick + 1);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") collapse();
    };
    window.addEventListener("blur", collapseOnBlur);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("blur", collapseOnBlur);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [applyExpanded]);

  // Local countdown fallback: the timer keeps ticking from the deadline even
  // if a backend focus event is delayed or missed.
  useEffect(() => {
    const tick = window.setInterval(() => {
      const deadline = focusDeadlineRef.current;
      if (deadline == null) return;
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setFocus((prev) => {
        if (!prev.running) return prev;
        if (left === prev.remaining_secs) return prev;
        if (left === 0) {
          focusDeadlineRef.current = null;
          return {
            ...prev,
            remaining_secs: 0,
            running: false,
            paused: false,
            finished: true,
            completed: prev.completed + (prev.kind === "focus" ? 1 : 0),
          };
        }
        return { ...prev, remaining_secs: left };
      });
    }, 200);
    return () => window.clearInterval(tick);
  }, []);

  const applyFocus = useCallback((next: FocusInfo) => {
    focusDeadlineRef.current = next.running ? Date.now() + next.remaining_secs * 1000 : null;
    setFocus(next);
    return next;
  }, []);
  const focusStart = useCallback(
    (kind: FocusInfo["kind"], minutes: number) => bridge.focusStart(kind, minutes).then(applyFocus),
    [applyFocus],
  );
  const focusPause = useCallback(() => bridge.focusPause().then(applyFocus), [applyFocus]);
  const focusResume = useCallback(() => bridge.focusResume().then(applyFocus), [applyFocus]);
  const focusReset = useCallback(() => bridge.focusReset().then(applyFocus), [applyFocus]);

  return {
    command,
    focusStart,
    focusPause,
    focusResume,
    focusReset,
    media,
    notification,
    notifications,
    notificationPing,
    battery,
    hardware,
    hardwareHistory,
    game,
    devices,
    eye: eyeRef.current,
    subscribeEye,
    focus,
    bluetooth,
    network,
    settings,
    weather,
    calendarReminder,
    dismissCalendarReminder,
    expanded,
    focusLossTick,
    ready,
    toggle,
    hover,
    setBlurHold,
    control,
    setMicMuted,
    dismissNotification,
    clearNotifications,
    snoozeNotification,
    unsnoozeNotification,
    updateSettings,
  };
}
