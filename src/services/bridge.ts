import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";

/**
 * Typed bridge between the React UI and the Rust backend.
 *
 * Every command, event and payload type here mirrors the serde definitions in
 * `src-tauri/src`. When the frontend runs in a plain browser (`npm run dev`
 * opened in Chrome/Edge rather than through Tauri) the bridge falls back to a
 * small in-memory mock so the interface can be previewed without the backend.
 */

export type Mood = "idle" | "happy" | "music" | "curious" | "sleepy" | "surprised" | "working";

/** Mirrors `behavior::animation::AnimationCommand`. */
export interface AnimationCommand {
  state: Mood;
  animation: string;
  priority: number;
  /** The engine's planned duration. The UI loops the animation until a new
   *  command arrives, which the engine guarantees when this one expires. */
  duration_ms: number;
  nonce: number;
}

/** Mirrors `integrations::media::MediaInfo`. */
export interface MediaInfo {
  has_session: boolean;
  playing: boolean;
  title: string;
  artist: string;
  album: string;
  position_ms: number;
  duration_ms: number;
  /** AppUserModelId of the owning app (Spotify, browser, ...). */
  source_app: string;
  /** `music`, `video`, `image` or `unknown`. */
  media_type: string;
  /** `none`, `track` or `list` repeat mode. */
  repeat: string;
  /** Session artwork as an image data URL, or empty when none is exposed. */
  thumbnail: string;
}

/** Mirrors `integrations::notifications::NotificationInfo`. */
export interface NotificationInfo {
  app: string;
  title: string;
  body: string;
}

/** Mirrors `integrations::notifications::NotificationEntry`. */
export interface NotificationEntry {
  id: string;
  /** Windows AppUserModelId of the app that posted it, when available. */
  app_id: string;
  app: string;
  title: string;
  body: string;
  /** UNIX epoch milliseconds; 0 when Windows did not report a time. */
  created_at_ms: number;
  /** UNIX ms until which Bloop hides this notification; 0 when not snoozed. */
  snoozed_until_ms: number;
}

/** Mirrors `integrations::battery::BatteryInfo`. */
export interface BatteryInfo {
  percent: number | null;
  charging: boolean;
  low: boolean;
  ac_online: boolean;
}

/** Mirrors `integrations::hardware::HardwareInfo`. */
export interface HardwareInfo {
  cpu_percent: number;
  logical_cores: number;
  memory_percent: number;
  memory_used_mb: number;
  memory_total_mb: number;
  disk_percent: number;
  disk_free_gb: number;
  disk_total_gb: number;
  disk_label: string;
  uptime_secs: number;
  gpu_name: string;
  gpu_percent: number | null;
  gpu_temp_c: number | null;
  gpu_mem_used_mb: number | null;
  gpu_mem_total_mb: number | null;
  /** `nvidia-smi`, `windows-counters`, or empty when no GPU telemetry exists. */
  gpu_source: string;
  /** Live frame rate from the optional PresentMon capture helper. */
  fps?: number | null;
  /** 1% low FPS: slowest 1% of frames in the recent capture window. */
  fps_low?: number | null;
  /** Recent frame times in milliseconds (oldest to newest) for the graph. */
  frame_times_ms?: number[];
}

/** Mirrors `integrations::game::GameInfo`. */
export interface GameInfo {
  active: boolean;
  name: string;
  exe: string;
  pid: number;
  started_at_ms: number;
  detected_at_ms: number;
  fullscreen: boolean;
  cpu_percent: number;
  /** Bounding monitor of the game window in physical pixels (0 when unknown). */
  monitor_left: number;
  monitor_top: number;
  monitor_width: number;
  monitor_height: number;
}

export type SurfaceStyle = "glass" | "matte" | "clear" | "midnight" | "aurora";
export type UiStyle = "twocode" | "veylit";
export type HudStat = "cpu" | "gpu" | "fps" | "fps_low" | "temp" | "ram" | "vram" | "clock";
export const HUD_STATS: { id: HudStat; label: string }[] = [
  { id: "cpu", label: "CPU" },
  { id: "gpu", label: "GPU" },
  { id: "fps", label: "FPS" },
  { id: "fps_low", label: "1% Low" },
  { id: "temp", label: "Heat" },
  { id: "ram", label: "RAM" },
  { id: "vram", label: "VRAM" },
  { id: "clock", label: "Clock" },
];

/** Mirrors `integrations::devices::DeviceInfo`. */
export interface DeviceInfo {
  microphone: boolean;
  camera: boolean;
  microphone_apps: string[];
  camera_apps: string[];
  /** True when the default Windows microphone is muted; null if unavailable. */
  mic_muted: boolean | null;
}

/** Mirrors `integrations::cursor::EyeVector`. */
export interface EyeVector {
  x: number;
  y: number;
  /** Cursor X in CSS pixels relative to the island window (global cursor). */
  px?: number | null;
  /** Cursor Y in CSS pixels relative to the island window (global cursor). */
  py?: number | null;
}

/** Mirrors `core::config::CalendarNote`. */
export interface CalendarNote {
  date: string;
  text: string;
}

export type WeatherUnit = "celsius" | "fahrenheit";

/** Names shipped by visi-react 0.2.0 (see `FIGURE_NAMES`/`HEAD_NAMES`/`BODY_NAMES`). */
export type VisiHead = "small" | "capsule" | "big" | "block" | "pebble" | "drop" | "dome" | "loaf";
export type VisiBody = "mountain" | "column" | "square" | "longneck" | "slight" | "shrug" | "taper";
export type VisiFeeling =
  | "calm"
  | "warm"
  | "curious"
  | "unsure"
  | "delighted"
  | "startled"
  | "angry"
  | "deflated"
  | "docile"
  | "disdainful"
  | "neutral";

/** Mirrors `core::config::VisiSettings`: every option `createVisi` takes. */
export interface VisiSettings {
  head: VisiHead;
  body: VisiBody;
  resting_mood: VisiFeeling;
  spikiness: number;
  ball_while_working: boolean;
  follow_pointer: boolean;
  colour_turn: number;
  /** Hex tint; empty means no tint. */
  colour_tint: string;
  /** Optional custom palettes: 2+ hex colours per feeling, crown to base. */
  feeling_colours: Partial<Record<VisiFeeling, string[]>>;
}

export const DEFAULT_VISI_SETTINGS: VisiSettings = {
  head: "big",
  body: "slight",
  resting_mood: "calm",
  spikiness: 0.34,
  ball_while_working: false,
  follow_pointer: false,
  colour_turn: 0,
  colour_tint: "",
  feeling_colours: {},
};

/** Mirrors `core::config::BloopSettings`. */
export interface BloopSettings {
  spontaneous_enabled: boolean;
  /** False until the first-run welcome has been finished or skipped. */
  onboarding_completed: boolean;
  frequency: number;
  accent: string;
  launch_on_startup: boolean;
  eye_tracking: boolean;
  compact_show_clock: boolean;
  compact_show_weather: boolean;
  /** When true, clicking the collapsed pill does not expand it. */
  compact_locked: boolean;
  /** Keep the full compact pill visible instead of shrinking to mini Bloop. */
  compact_pinned: boolean;
  focus_minutes: number;
  short_break_minutes: number;
  long_break_minutes: number;
  focus_sound: boolean;
  weather_location: string;
  weather_unit: WeatherUnit;
  calendar_notes: CalendarNote[];
  /** Google Calendar secret iCal link; empty when not connected. */
  google_calendar_url: string;
  surface_style: SurfaceStyle;
  ui_style: UiStyle;
  /** Opacity of the island's background surface, 0.35 to 1.0. */
  island_opacity: number;
  /** Custom hex colour for buttons/controls; empty uses `accent`. */
  button_color: string;
  /** Custom hex colour for the island surface; empty uses `surface_style`. */
  island_color: string;
  /** Physical x of the point the island stays centered on; null = top-center. */
  island_anchor_x: number | null;
  /** Physical y of the island window top edge; null = work-area top. */
  island_anchor_y: number | null;
  /** Hide Bloop completely while a game is running; only the overlay shows. */
  game_hide_bloop: boolean;
  /** Pin the game overlay in place (no dragging or expanding until unpinned). */
  game_overlay_pinned: boolean;
  auto_game_hud: boolean;
  game_hud_stats: HudStat[];
  /** Per-game stat overrides keyed by executable stem (lowercase, no .exe). */
  game_hud_profiles: Record<string, HudStat[]>;
  /** Show the HUD on the monitor the running game is on. */
  game_overlay_follow_game: boolean;
  /** Lyrics timing offset in ms; positive values delay lyric highlighting. */
  lyrics_offset_ms: number;
  visi: VisiSettings;
}

export const DEFAULT_SETTINGS: BloopSettings = {
  spontaneous_enabled: true,
  onboarding_completed: false,
  frequency: 3,
  accent: "#5CDB9E",
  launch_on_startup: false,
  eye_tracking: true,
  compact_show_clock: true,
  compact_show_weather: true,
  compact_locked: false,
  compact_pinned: false,
  focus_minutes: 25,
  short_break_minutes: 5,
  long_break_minutes: 15,
  focus_sound: true,
  weather_location: "",
  weather_unit: "celsius",
  calendar_notes: [],
  google_calendar_url: "",
  surface_style: "glass",
  ui_style: "twocode",
  island_opacity: 1,
  button_color: "",
  island_color: "",
  island_anchor_x: null,
  island_anchor_y: null,
  auto_game_hud: true,
  game_hide_bloop: false,
  game_overlay_pinned: false,
  game_hud_stats: ["fps", "temp", "ram", "vram", "clock"],
  game_hud_profiles: {},
  game_overlay_follow_game: true,
  lyrics_offset_ms: 0,
  visi: {
    ...DEFAULT_VISI_SETTINGS,
    feeling_colours: {},
  },
};

export const DEFAULT_HARDWARE: HardwareInfo = {
  cpu_percent: 0,
  logical_cores: 0,
  memory_percent: 0,
  memory_used_mb: 0,
  memory_total_mb: 0,
  disk_percent: 0,
  disk_free_gb: 0,
  disk_total_gb: 0,
  disk_label: "C:",
  uptime_secs: 0,
  gpu_name: "",
  gpu_percent: null,
  gpu_temp_c: null,
  gpu_mem_used_mb: null,
  gpu_mem_total_mb: null,
  gpu_source: "",
  fps: null,
  fps_low: null,
  frame_times_ms: [],
};

export const DEFAULT_GAME: GameInfo = {
  active: false,
  name: "",
  exe: "",
  pid: 0,
  started_at_ms: 0,
  detected_at_ms: 0,
  fullscreen: false,
  cpu_percent: 0,
  monitor_left: 0,
  monitor_top: 0,
  monitor_width: 0,
  monitor_height: 0,
};

export const DEFAULT_DEVICES: DeviceInfo = {
  microphone: false,
  camera: false,
  microphone_apps: [],
  camera_apps: [],
  mic_muted: null,
};

/** Mirrors `integrations::fps::FpsCaptureStatus`. */
export interface FpsCaptureStatus {
  installed: boolean;
  /** The helper task still points at an older Bloop.exe (e.g. after an update). */
  task_stale: boolean;
  helper_running: boolean;
  fps: number | null;
  fps_low: number | null;
  error: string | null;
}

export const DEFAULT_FPS_CAPTURE: FpsCaptureStatus = {
  installed: false,
  task_stale: false,
  helper_running: false,
  fps: null,
  fps_low: null,
  error: null,
};

export const DEFAULT_EYE: EyeVector = { x: 0, y: 0 };

/** Mirrors `core::state::Snapshot`. */
export interface Snapshot {
  command: AnimationCommand | null;
  media: MediaInfo;
  notification: NotificationInfo;
  notifications: NotificationEntry[];
  battery: BatteryInfo;
  hardware: HardwareInfo;
  game: GameInfo;
  devices: DeviceInfo;
  eye: EyeVector;
  settings: BloopSettings;
  expanded: boolean;
  focus: FocusInfo;
  bluetooth: BluetoothBattery[];
  network: NetworkInfo;
}

export type MediaAction = "toggle" | "next" | "prev" | "repeat";
export type InteractionKind = "clicked" | "hovered";

export const EVENT_COMMAND = "bloop://command";
export const EVENT_MEDIA = "bloop://media";
export const EVENT_NOTIFICATION = "bloop://notification";
export const EVENT_NOTIFICATIONS = "bloop://notifications";
export const EVENT_BATTERY = "bloop://battery";
export const EVENT_HARDWARE = "bloop://hardware";
export const EVENT_GAME = "bloop://game";
export const EVENT_DEVICES = "bloop://devices";
export const EVENT_EYE = "bloop://eye";
export const EVENT_SETTINGS = "bloop://settings";
export const EVENT_FOCUS = "bloop://focus";
export const EVENT_BLUETOOTH = "bloop://bluetooth";
export const EVENT_NETWORK = "bloop://network";
export const EVENT_VISUALIZER = "bloop://visualizer";
export const EVENT_VISUALIZER_ERROR = "bloop://visualizer-error";

/** Mirrors `integrations::focus::FocusInfo`. */
export interface FocusInfo {
  kind: "focus" | "short" | "long";
  running: boolean;
  total_secs: number;
  remaining_secs: number;
  completed: number;
  finished: boolean;
}

export const DEFAULT_FOCUS: FocusInfo = {
  kind: "focus",
  running: false,
  total_secs: 1500,
  remaining_secs: 1500,
  completed: 0,
  finished: false,
};

/** One file kept in the local Store. */
export interface StoredFile {
  id: string;
  name: string;
  path: string;
  size: number;
  kind: string;
  stored_at_ms: number;
}

/** Mirrors `integrations::bluetooth::BluetoothBattery`. */
export interface BluetoothBattery {
  name: string;
  percent: number;
}

/** Mirrors `integrations::network::NetworkInfo`. */
export interface NetworkInfo {
  available: boolean;
  is_wifi: boolean;
  ssid: string;
  signal: number | null;
  down_bps: number;
  up_bps: number;
}

export const DEFAULT_NETWORK: NetworkInfo = {
  available: false,
  is_wifi: false,
  ssid: "",
  signal: null,
  down_bps: 0,
  up_bps: 0,
};

/** Mirrors `integrations::radios::RadioInfo`. */
export interface RadioInfo {
  kind: "wifi" | "bluetooth";
  name: string;
  state: "on" | "off" | "disabled" | "unknown";
  available: boolean;
}

/** Mirrors `integrations::audio::OutputDevice`. */
export interface OutputDevice {
  id: string;
  name: string;
  is_default: boolean;
}

export function formatRate(bytesPerSec: number): string {
  if (bytesPerSec < 1024) return `${Math.round(bytesPerSec)} B/s`;
  if (bytesPerSec < 1024 * 1024) return `${Math.round(bytesPerSec / 1024)} KB/s`;
  return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`;
}

/** True when the UI is hosted by Tauri rather than a normal browser tab. */
export const IS_MOCK = !isTauri();

// ---------------------------------------------------------------------------
// Browser-preview mock
// ---------------------------------------------------------------------------

const MOCK_HARDWARE: HardwareInfo = {
  cpu_percent: 18.4,
  logical_cores: 12,
  memory_percent: 56.2,
  memory_used_mb: 9216,
  memory_total_mb: 16384,
  disk_percent: 67.4,
  disk_free_gb: 152.3,
  disk_total_gb: 476.9,
  disk_label: "C:",
  uptime_secs: 14520,
  gpu_name: "NVIDIA GeForce RTX 3050 Ti Laptop GPU",
  gpu_percent: 51,
  gpu_temp_c: 72,
  gpu_mem_used_mb: 3241,
  gpu_mem_total_mb: 4096,
  gpu_source: "nvidia-smi",
  fps: 118,
  fps_low: 94,
  frame_times_ms: Array.from({ length: 48 }, (_, i) => 6.5 + Math.abs(Math.sin(i * 0.7)) * 1.8),
};

const mockState = {
  settings: { ...DEFAULT_SETTINGS } as BloopSettings,
  media: {
    has_session: true,
    playing: true,
    title: "Midnight City",
    artist: "M83",
    album: "Hurry Up, We're Dreaming",
    position_ms: 42_000,
    duration_ms: 243_000,
    source_app: "SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify",
    media_type: "music",
    repeat: "none",
    thumbnail: "",
  } as MediaInfo,
  notification: { app: "", title: "", body: "" } as NotificationInfo,
  notifications: [] as NotificationEntry[],
  battery: { percent: 76, charging: false, low: false, ac_online: false } as BatteryInfo,
  hardware: { ...MOCK_HARDWARE },
  game: { ...DEFAULT_GAME } as GameInfo,
  devices: { ...DEFAULT_DEVICES } as DeviceInfo,
  eye: { ...DEFAULT_EYE },
  focus: { ...DEFAULT_FOCUS } as FocusInfo,
  nonce: 0,
};

const mockQuery =
  typeof location !== "undefined" ? new URLSearchParams(location.search) : new URLSearchParams();
const mockStartedAt = Date.now() - 42 * 60 * 1000;
if (mockQuery.has("game")) {
  mockState.game = {
    active: true,
    name: "Path of Exile 2",
    exe: "pathofexilesteam",
    pid: 7352,
    started_at_ms: mockStartedAt,
    detected_at_ms: mockStartedAt,
    fullscreen: true,
    cpu_percent: 43,
    monitor_left: 0,
    monitor_top: 0,
    monitor_width: 1920,
    monitor_height: 1080,
  };
}

if (mockQuery.has("notifications")) {
  const now = Date.now();
  const entry = (
    id: string,
    app: string,
    app_id: string,
    title: string,
    body: string,
    ageMs: number,
  ): NotificationEntry => ({
    id,
    app_id,
    app,
    title,
    body,
    created_at_ms: now - ageMs,
    snoozed_until_ms: 0,
  });
  mockState.notifications = [
    entry("1:1", "Slack", "com.slack", "Design standup", "Starts in 10 minutes — join #design.", 60_000),
    entry("2:2", "Slack", "com.slack", "Maya", "Can you review the new onboarding copy?", 6 * 60_000),
    entry("3:3", "Discord", "com.discord", "Aaryan", "gg, one more game?", 14 * 60_000),
    entry("4:4", "Slack", "com.slack", "#releases", "Bloop 0.2.0 is live.", 25 * 60_000),
  ];
}

const mockListeners = {
  command: new Set<(command: AnimationCommand) => void>(),
  media: new Set<(media: MediaInfo) => void>(),
  notification: new Set<(notification: NotificationInfo) => void>(),
  notifications: new Set<(notifications: NotificationEntry[]) => void>(),
  battery: new Set<(battery: BatteryInfo) => void>(),
  hardware: new Set<(hardware: HardwareInfo) => void>(),
  game: new Set<(game: GameInfo) => void>(),
  devices: new Set<(devices: DeviceInfo) => void>(),
  eye: new Set<(eye: EyeVector) => void>(),
  focus: new Set<(focus: FocusInfo) => void>(),
  settings: new Set<(settings: BloopSettings) => void>(),
};

let mockBaseTimer: ReturnType<typeof setTimeout> | undefined;
let mockTicker: ReturnType<typeof setInterval> | undefined;
let mockFocusTicker: ReturnType<typeof setInterval> | undefined;
const mockStoredFiles: StoredFile[] = [];
const mockStoreUrls = new Map<string, string>();

function sortedMockStore() {
  return [...mockStoredFiles].sort((a, b) => b.stored_at_ms - a.stored_at_ms || b.id.localeCompare(a.id));
}

function mockGoogleCalendarIcs() {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = (d: Date) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
  const event = (uid: string, title: string, offset: number, h: number, min: number, dur: number, loc: string, extra = "") => {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, h, min, 0);
    const end = new Date(start.getTime() + dur * 60_000);
    return ["BEGIN:VEVENT", `UID:${uid}`, `DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`, `SUMMARY:${title}`, `LOCATION:${loc}`, extra, "END:VEVENT"].filter(Boolean);
  };
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Bloop Sample//EN",
    ...event("sample-1", "Design sync", 0, 10, 30, 45, "Google Meet"),
    ...event("sample-2", "1:1 with Maya", 0, 16, 0, 30, "Room 4"),
    ...event("sample-3", "Release review", 2, 14, 0, 60, "Google Meet"),
    ...event("sample-4", "Sprint planning", 4, 11, 0, 60, "Room 2"),
    ...event("sample-5", "Team standup", 1, 9, 30, 20, "Google Meet", "RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR;COUNT=15"),
    "END:VCALENDAR",
  ].join("\r\n");
}

function emitMockFocus() {
  mockListeners.focus.forEach((listener) => listener({ ...mockState.focus }));
}

function ensureMockFocusTicker() {
  if (!IS_MOCK || mockFocusTicker !== undefined) return;
  mockFocusTicker = setInterval(() => {
    const f = mockState.focus;
    if (!f.running || f.remaining_secs <= 0) return;
    f.remaining_secs -= 1;
    if (f.remaining_secs === 0) {
      f.running = false;
      f.finished = true;
      if (f.kind === "focus") f.completed += 1;
    }
    emitMockFocus();
  }, 1000);
}

function mockFocusStart(kind: FocusInfo["kind"], minutes: number): FocusInfo {
  if (kind !== "focus" && kind !== "short" && kind !== "long") {
    throw new Error(`unknown timer kind: ${kind}`);
  }
  const total = Math.max(1, Math.min(180, Math.round(minutes) || 1)) * 60;
  mockState.focus = {
    kind,
    running: true,
    total_secs: total,
    remaining_secs: total,
    completed: mockState.focus.completed,
    finished: false,
  };
  ensureMockFocusTicker();
  emitMockFocus();
  return { ...mockState.focus };
}

function mockFocusPause(): FocusInfo {
  const f = mockState.focus;
  if (f.running) {
    f.running = false;
    f.remaining_secs = Math.max(1, f.remaining_secs);
    emitMockFocus();
  }
  return { ...f };
}

function mockFocusResume(): FocusInfo {
  const f = mockState.focus;
  if (!f.running && !f.finished && f.remaining_secs > 0) {
    f.running = true;
    ensureMockFocusTicker();
    emitMockFocus();
  }
  return { ...f };
}

function mockFocusReset(): FocusInfo {
  const f = mockState.focus;
  f.running = false;
  f.finished = false;
  f.remaining_secs = f.total_secs;
  emitMockFocus();
  return { ...f };
}

function ensureMockTicker() {
  if (!IS_MOCK || mockTicker !== undefined) return;
  mockTicker = setInterval(() => {
    const hw = mockState.hardware;
    const cpu = Math.max(3, Math.min(92, hw.cpu_percent + (Math.random() - 0.48) * 9));
    const memory = Math.max(20, Math.min(95, hw.memory_percent + (Math.random() - 0.5) * 0.8));
    mockState.hardware = {
      ...hw,
      cpu_percent: Math.round(cpu * 10) / 10,
      memory_percent: Math.round(memory * 10) / 10,
      memory_used_mb: Math.round((memory / 100) * hw.memory_total_mb),
      uptime_secs: hw.uptime_secs + 2,
    };
    mockListeners.hardware.forEach((listener) => listener({ ...mockState.hardware }));
  }, 1500);
}

function emitMockCommand(command: Omit<AnimationCommand, "nonce">) {
  mockState.nonce += 1;
  const full: AnimationCommand = { ...command, nonce: mockState.nonce };
  mockListeners.command.forEach((listener) => listener(full));
}

/** Schedules the return to the resting state after a mock reaction. */
function scheduleMockBase(delayMs: number) {
  if (mockBaseTimer !== undefined) clearTimeout(mockBaseTimer);
  mockBaseTimer = setTimeout(() => {
    if (mockState.media.playing) {
      emitMockCommand({ state: "music", animation: "groove", priority: 4, duration_ms: 3600 });
    } else {
      emitMockCommand({ state: "idle", animation: "breathe", priority: 6, duration_ms: 3600 });
    }
  }, delayMs);
}

async function subscribe<T>(
  event: string,
  listeners: Set<(payload: T) => void>,
  listener: (payload: T) => void,
): Promise<() => void> {
  if (IS_MOCK) {
    ensureMockTicker();
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }
  const unlisten: UnlistenFn = await listen<T>(event, (message) => listener(message.payload));
  return () => unlisten();
}

export const bridge = {
  async getSnapshot(): Promise<Snapshot> {
    if (!IS_MOCK) return invoke<Snapshot>("get_snapshot");
    ensureMockTicker();
    return {
      command: { state: "music", animation: "groove", priority: 4, duration_ms: 3600, nonce: 0 },
      media: { ...mockState.media },
      notification: { ...mockState.notification },
      notifications: [...mockState.notifications],
      battery: { ...mockState.battery },
      hardware: { ...mockState.hardware },
      game: { ...mockState.game },
      devices: { ...mockState.devices },
      eye: { ...mockState.eye },
      settings: { ...mockState.settings },
      expanded: false,
      focus: { ...mockState.focus },
      bluetooth: [],
      network: { ...DEFAULT_NETWORK },
    };
  },

  async focusStatus(): Promise<FocusInfo> {
    if (IS_MOCK) return { ...mockState.focus };
    return invoke<FocusInfo>("focus_status");
  },
  async focusStart(kind: FocusInfo["kind"], minutes: number): Promise<FocusInfo> {
    if (IS_MOCK) return mockFocusStart(kind, minutes);
    return invoke<FocusInfo>("focus_start", { kind, minutes });
  },
  async focusPause(): Promise<FocusInfo> {
    if (IS_MOCK) return mockFocusPause();
    return invoke<FocusInfo>("focus_pause");
  },
  async focusResume(): Promise<FocusInfo> {
    if (IS_MOCK) return mockFocusResume();
    return invoke<FocusInfo>("focus_resume");
  },
  async focusReset(): Promise<FocusInfo> {
    if (IS_MOCK) return mockFocusReset();
    return invoke<FocusInfo>("focus_reset");
  },
  /** Fetches the Google Calendar ICS text through the local Rust backend. */
  async fetchGoogleCalendar(url: string): Promise<string> {
    if (IS_MOCK) return mockGoogleCalendarIcs();
    return invoke<string>("fetch_google_calendar", { url });
  },
  async storeList(): Promise<StoredFile[]> {
    if (IS_MOCK) return sortedMockStore();
    return invoke<StoredFile[]>("store_list");
  },
  async storeAddFiles(paths: string[]): Promise<StoredFile[]> {
    if (IS_MOCK) return [];
    return invoke<StoredFile[]>("store_add_files", { paths });
  },
  /** Browser-preview only: keeps dropped File objects in memory. */
  async storeAddBrowserFiles(files: File[]): Promise<StoredFile[]> {
    if (!IS_MOCK) return [];
    const now = Date.now();
    const added: StoredFile[] = [];
    files.forEach((file, index) => {
      const id = `mock-${now}-${index}-${file.name}`;
      const url = URL.createObjectURL(file);
      mockStoreUrls.set(id, url);
      const dot = file.name.lastIndexOf(".");
      const entry: StoredFile = {
        id,
        name: file.name || "file",
        path: url,
        size: file.size,
        kind: dot > 0 ? file.name.slice(dot + 1).toLowerCase() : "",
        stored_at_ms: now + index,
      };
      mockStoredFiles.push(entry);
      added.push(entry);
    });
    return added;
  },
  async storeRemove(id: string): Promise<StoredFile[]> {
    if (IS_MOCK) {
      const url = mockStoreUrls.get(id);
      if (url) URL.revokeObjectURL(url);
      mockStoreUrls.delete(id);
      const index = mockStoredFiles.findIndex((entry) => entry.id === id);
      if (index >= 0) mockStoredFiles.splice(index, 1);
      return sortedMockStore();
    }
    return invoke<StoredFile[]>("store_remove", { id });
  },
  async storeDragOut(id: string): Promise<void> {
    if (IS_MOCK) return;
    await invoke("store_drag_out", { id });
  },
  /** Browser-preview object URL used for HTML5 drag-out. */
  storeMockUrl(id: string): string | null {
    return IS_MOCK ? mockStoreUrls.get(id) ?? null : null;
  },
  async audioOutputs(): Promise<OutputDevice[]> {
    if (IS_MOCK) return [{ id: "mock", name: "Speakers (Mock Audio)", is_default: true }];
    return invoke<OutputDevice[]>("audio_outputs");
  },
  async setAudioOutput(id: string): Promise<OutputDevice[]> {
    if (IS_MOCK) return [{ id, name: "Speakers (Mock Audio)", is_default: true }];
    return invoke<OutputDevice[]>("set_audio_output", { id });
  },
  async radiosStatus(): Promise<RadioInfo[]> {
    if (IS_MOCK) return [
      { kind: "wifi", name: "Wi-Fi", state: "on", available: true },
      { kind: "bluetooth", name: "Bluetooth", state: "on", available: true },
    ];
    return invoke<RadioInfo[]>("radios_status");
  },
  async setRadio(kind: RadioInfo["kind"], on: boolean): Promise<RadioInfo[]> {
    if (IS_MOCK) return [{ kind, name: kind, state: on ? "on" : "off", available: true }];
    return invoke<RadioInfo[]>("set_radio", { kind, on });
  },
  async startVisualizer(): Promise<void> {
    if (IS_MOCK) return;
    await invoke("start_visualizer");
  },
  async stopVisualizer(): Promise<void> {
    if (IS_MOCK) return;
    await invoke("stop_visualizer");
  },

  async interaction(kind: InteractionKind): Promise<void> {
    if (!IS_MOCK) {
      await invoke("interaction", { kind });
      return;
    }
    if (kind === "clicked") {
      emitMockCommand({ state: "happy", animation: "bounce", priority: 2, duration_ms: 900 });
      scheduleMockBase(900);
    } else {
      emitMockCommand({ state: "curious", animation: "peek", priority: 2, duration_ms: 1100 });
      scheduleMockBase(1100);
    }
  },

  async setExpanded(expanded: boolean): Promise<void> {
    if (IS_MOCK) return;
    await invoke("set_expanded", { expanded });
  },

  /** Tells the Rust side the compact pill's measured content size (mini
   * Bloop, full pill or game HUD) so the window can morph to fit. */
  async setCompactSize(width: number, height: number): Promise<void> {
    if (IS_MOCK) return;
    await invoke("set_compact_size", { width, height });
  },

  async mediaControl(action: MediaAction): Promise<void> {
    if (!IS_MOCK) {
      await invoke("media_control", { action });
      return;
    }
    if (action === "repeat") {
      const next = mockState.media.repeat === "none" ? "track" : "none";
      mockState.media = { ...mockState.media, repeat: next };
      mockListeners.media.forEach((listener) => listener({ ...mockState.media }));
      return;
    }
    if (action !== "toggle") return;
    mockState.media = { ...mockState.media, playing: !mockState.media.playing };
    mockListeners.media.forEach((listener) => listener({ ...mockState.media }));
    if (mockState.media.playing) {
      emitMockCommand({ state: "music", animation: "dance", priority: 4, duration_ms: 2400 });
      scheduleMockBase(2400);
    } else {
      emitMockCommand({ state: "idle", animation: "settle", priority: 4, duration_ms: 1200 });
      scheduleMockBase(1200);
    }
  },

  async setMicMuted(muted: boolean): Promise<void> {
    if (!IS_MOCK) {
      await invoke("set_mic_muted", { muted });
      return;
    }
    mockState.devices = { ...mockState.devices, mic_muted: muted };
    mockListeners.devices.forEach((listener) => listener({ ...mockState.devices }));
  },

  /** Opens the app that posted a notification from the list. */
  async openNotification(id: string): Promise<void> {
    if (!IS_MOCK) {
      await invoke("open_notification", { id });
    }
  },

  /** Dismisses one notification (Windows Action Center + Bloop's list). */
  async dismissNotification(id: string): Promise<NotificationEntry[]> {
    if (IS_MOCK) {
      mockState.notifications = mockState.notifications.filter((entry) => entry.id !== id);
      mockListeners.notifications.forEach((listener) => listener([...mockState.notifications]));
      return [...mockState.notifications];
    }
    return invoke<NotificationEntry[]>("dismiss_notification", { id });
  },

  /** Dismisses every notification (Windows Action Center + Bloop's list). */
  async clearNotifications(): Promise<NotificationEntry[]> {
    if (IS_MOCK) {
      mockState.notifications = [];
      mockListeners.notifications.forEach((listener) => listener([]));
      return [];
    }
    return invoke<NotificationEntry[]>("clear_notifications");
  },

  /** Hides a notification in Bloop for a while (it stays in Windows). */
  async snoozeNotification(id: string, minutes: number): Promise<NotificationEntry[]> {
    if (IS_MOCK) {
      const until = Date.now() + Math.max(1, minutes) * 60_000;
      mockState.notifications = mockState.notifications.map((entry) =>
        entry.id === id ? { ...entry, snoozed_until_ms: until } : entry,
      );
      const list = [...mockState.notifications];
      mockListeners.notifications.forEach((listener) => listener(list));
      return [...list];
    }
    return invoke<NotificationEntry[]>("snooze_notification", { id, minutes });
  },

  /** Brings a snoozed notification back right away. */
  async unsnoozeNotification(id: string): Promise<NotificationEntry[]> {
    if (IS_MOCK) {
      mockState.notifications = mockState.notifications.map((entry) =>
        entry.id === id ? { ...entry, snoozed_until_ms: 0 } : entry,
      );
      const list = [...mockState.notifications];
      mockListeners.notifications.forEach((listener) => listener(list));
      return [...list];
    }
    return invoke<NotificationEntry[]>("unsnooze_notification", { id });
  },

  /** Moves the island window by a physical-pixel delta while dragging. */
  async moveIsland(dx: number, dy: number): Promise<void> {
    if (IS_MOCK) return;
    await invoke("move_island", { dx, dy });
  },

  /** Persists the island's position after a drag ends. */
  async finishIslandMove(): Promise<void> {
    if (IS_MOCK) return;
    await invoke("finish_island_move");
  },

  /** Returns the island to the top-center of the primary monitor. */
  async resetIslandPosition(): Promise<void> {
    if (IS_MOCK) return;
    await invoke("reset_island_position");
  },

  /** `allowed`, `denied`, `unspecified` or `unavailable`. */
  async notificationAccessStatus(): Promise<string> {
    if (IS_MOCK) return "allowed";
    return invoke<string>("notification_access_status");
  },

  /** Shows the Windows notification-access prompt (explicit user action). */
  async requestNotificationAccess(): Promise<string> {
    if (IS_MOCK) return "allowed";
    return invoke<string>("request_notification_access");
  },

  async fpsCaptureStatus(): Promise<FpsCaptureStatus> {
    if (IS_MOCK) return { ...DEFAULT_FPS_CAPTURE };
    return invoke<FpsCaptureStatus>("fps_capture_status");
  },

  async setFpsCapture(enabled: boolean): Promise<FpsCaptureStatus> {
    if (IS_MOCK) return { ...DEFAULT_FPS_CAPTURE, installed: enabled };
    return invoke<FpsCaptureStatus>("set_fps_capture", { enabled });
  },

  async updateSettings(settings: BloopSettings): Promise<BloopSettings> {
    if (!IS_MOCK) return invoke<BloopSettings>("update_settings", { settings });
    mockState.settings = { ...settings };
    mockListeners.settings.forEach((listener) => listener({ ...mockState.settings }));
    return { ...mockState.settings };
  },

  /** Settings changed outside the UI, e.g. the tray's lock toggle. */
  onSettings(listener: (settings: BloopSettings) => void): Promise<() => void> {
    return subscribe<BloopSettings>(EVENT_SETTINGS, mockListeners.settings, listener);
  },

  onCommand(listener: (command: AnimationCommand) => void): Promise<() => void> {
    return subscribe<AnimationCommand>(EVENT_COMMAND, mockListeners.command, listener);
  },

  onMedia(listener: (media: MediaInfo) => void): Promise<() => void> {
    return subscribe<MediaInfo>(EVENT_MEDIA, mockListeners.media, listener);
  },

  onNotification(listener: (notification: NotificationInfo) => void): Promise<() => void> {
    return subscribe<NotificationInfo>(EVENT_NOTIFICATION, mockListeners.notification, listener);
  },

  onNotifications(listener: (notifications: NotificationEntry[]) => void): Promise<() => void> {
    return subscribe<NotificationEntry[]>(EVENT_NOTIFICATIONS, mockListeners.notifications, listener);
  },

  onBattery(listener: (battery: BatteryInfo) => void): Promise<() => void> {
    return subscribe<BatteryInfo>(EVENT_BATTERY, mockListeners.battery, listener);
  },

  onHardware(listener: (hardware: HardwareInfo) => void): Promise<() => void> {
    return subscribe<HardwareInfo>(EVENT_HARDWARE, mockListeners.hardware, listener);
  },

  onDevices(listener: (devices: DeviceInfo) => void): Promise<() => void> {
    return subscribe<DeviceInfo>(EVENT_DEVICES, mockListeners.devices, listener);
  },

  onGame(listener: (game: GameInfo) => void): Promise<() => void> {
    return subscribe<GameInfo>(EVENT_GAME, mockListeners.game, listener);
  },

  onEye(listener: (eye: EyeVector) => void): Promise<() => void> {
    return subscribe<EyeVector>(EVENT_EYE, mockListeners.eye, listener);
  },

  onFocus(listener: (focus: FocusInfo) => void): Promise<() => void> {
    return subscribe<FocusInfo>(EVENT_FOCUS, mockListeners.focus, listener);
  },

  /** Native Tauri drag-and-drop (real app only). */
  async onNativeFileDrop(handlers: {
    onEnter?: () => void;
    onLeave?: () => void;
    onDrop: (paths: string[]) => void;
  }): Promise<() => void> {
    if (IS_MOCK) return () => {};
    const win = getCurrentWebviewWindow();
    return await win.onDragDropEvent((event) => {
      const p = event.payload;
      if (p.type === "enter") handlers.onEnter?.();
      else if (p.type === "leave") handlers.onLeave?.();
      else if (p.type === "drop") {
        handlers.onLeave?.();
        handlers.onDrop(p.paths);
      }
    });
  },

  onBluetooth(listener: (devices: BluetoothBattery[]) => void): Promise<() => void> {
    return subscribe<BluetoothBattery[]>(EVENT_BLUETOOTH, new Set(), listener);
  },

  onNetwork(listener: (network: NetworkInfo) => void): Promise<() => void> {
    return subscribe<NetworkInfo>(EVENT_NETWORK, new Set(), listener);
  },

  onSpectrum(listener: (bands: number[]) => void): Promise<() => void> {
    return subscribe<number[]>(EVENT_VISUALIZER, new Set(), listener);
  },

  onSpectrumError(listener: (message: string) => void): Promise<() => void> {
    return subscribe<string>(EVENT_VISUALIZER_ERROR, new Set(), listener);
  },
};
