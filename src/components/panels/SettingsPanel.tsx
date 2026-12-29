import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
} from "react";

import {
  bridge,
  DEFAULT_FPS_CAPTURE,
  DEFAULT_SETTINGS,
  HUD_STATS,
  type BloopSettings,
  type FpsCaptureStatus,
  type HudStat,
  type SurfaceStyle,
  type VisiBody,
  type VisiHead,
} from "../../services/bridge";
import { Icon, type IconName } from "../icons";

const HEAD_LABELS: Record<VisiHead, string> = {
  small: "Small",
  capsule: "Capsule",
  big: "Big",
  block: "Block",
  pebble: "Pebble",
  drop: "Drop",
  dome: "Dome",
  loaf: "Loaf",
};

const BODY_LABELS: Record<VisiBody, string> = {
  mountain: "Mountain",
  column: "Column",
  square: "Square",
  longneck: "Longneck",
  slight: "Slight",
  shrug: "Shrug",
  taper: "Taper",
};

const SURFACES: { value: SurfaceStyle; name: string; hint: string }[] = [
  { value: "glass", name: "Glass", hint: "Translucent frosted blur" },
  { value: "matte", name: "Matte", hint: "Flat dark, no blur" },
  { value: "clear", name: "Clear", hint: "Barely-there transparent" },
  { value: "midnight", name: "Midnight", hint: "Deep opaque navy" },
  { value: "aurora", name: "Aurora", hint: "Accent sheen and glow" },
];

/** Pastel body colours offered in Settings (first is the default). */
const ACCENTS = [
  { value: "#5CDB9E", name: "Mint" },
  { value: "#A8D8FF", name: "Sky" },
  { value: "#C9B8FF", name: "Lilac" },
  { value: "#FFC6A5", name: "Peach" },
  { value: "#FFE7A0", name: "Butter" },
  { value: "#FFB1C8", name: "Rose" },
];

const ENERGY_LABELS = ["Very calm", "Calm", "Balanced", "Lively", "Very lively"];
const LOCATION_MAX = 80;

function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="switch"
      data-on={checked}
      onClick={() => onChange(!checked)}
    >
      <span className="switch__thumb" aria-hidden="true" />
    </button>
  );
}

function SettingRow({
  icon,
  title,
  description,
  control,
}: {
  icon: IconName;
  title: string;
  description: string;
  control: ReactNode;
}) {
  return (
    <div className="setting-row">
      <span className="setting-row__icon" aria-hidden="true">
        <Icon name={icon} size={16} />
      </span>
      <span className="setting-row__text">
        <span className="setting-row__title">{title}</span>
        <span className="setting-row__desc">{description}</span>
      </span>
      <span className="setting-row__control">{control}</span>
    </div>
  );
}

interface SettingsPanelProps {
  settings: BloopSettings;
  onSettings: (patch: Partial<BloopSettings>) => void;
  /** Null when Windows has no default capture device. */
  micMuted: boolean | null;
  onMicMuted: (muted: boolean) => void;
  /** Opens the dedicated visi editor page (replaces the Settings scroll view). */
  onOpenVisiEditor: () => void;
}

/** Settings tab: looks, visi, behavior, compact pill, weather and startup. */
export function SettingsPanel({
  settings,
  onSettings,
  micMuted,
  onMicMuted,
  onOpenVisiEditor,
}: SettingsPanelProps) {
  const [locationDraft, setLocationDraft] = useState(settings.weather_location);
  const committedLocation = useRef(settings.weather_location);
  const [confirmReset, setConfirmReset] = useState(false);
  const [fpsCapture, setFpsCapture] = useState<FpsCaptureStatus>(DEFAULT_FPS_CAPTURE);
  const [fpsBusy, setFpsBusy] = useState(false);
  const [fpsNote, setFpsNote] = useState<string | null>(null);
  const [notifStatus, setNotifStatus] = useState("checking");

  const allowNotifications = () => {
    setNotifStatus("asking");
    void bridge
      .requestNotificationAccess()
      .then(setNotifStatus)
      .catch(() => setNotifStatus("unavailable"));
  };

  useEffect(() => {
    let alive = true;
    const refresh = () => {
      void bridge
        .fpsCaptureStatus()
        .then((status) => {
          if (alive) setFpsCapture(status);
        })
        .catch(() => undefined);
    };
    refresh();
    void bridge.notificationAccessStatus().then(setNotifStatus).catch(() => setNotifStatus("unavailable"));
    const id = window.setInterval(refresh, 2000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, []);

  const toggleFpsCapture = () => {
    if (fpsBusy) return;
    setFpsBusy(true);
    setFpsNote(null);
    const enable = !fpsCapture.installed || fpsCapture.task_stale;
    void bridge
      .setFpsCapture(enable)
      .then((status) => setFpsCapture(status))
      .catch((error: unknown) => {
        setFpsNote(error instanceof Error ? error.message : String(error));
      })
      .finally(() => setFpsBusy(false));
  };

  // Keep the field in sync when the stored location changes (e.g. reset).
  useEffect(() => {
    committedLocation.current = settings.weather_location;
    setLocationDraft(settings.weather_location);
  }, [settings.weather_location]);

  useEffect(() => {
    if (!confirmReset) return;
    const id = window.setTimeout(() => setConfirmReset(false), 4000);
    return () => window.clearTimeout(id);
  }, [confirmReset]);

  const commitLocation = () => {
    const next = locationDraft.trim().slice(0, LOCATION_MAX);
    if (next !== committedLocation.current) {
      committedLocation.current = next;
      onSettings({ weather_location: next });
    }
    if (next !== locationDraft) setLocationDraft(next);
  };

  const submitLocation = (event: FormEvent) => {
    event.preventDefault();
    commitLocation();
  };

  const accentName =
    ACCENTS.find(
      (accent) => accent.value.toLowerCase() === settings.accent.toLowerCase(),
    )?.name ?? "Custom";

  const toggleStat = (id: HudStat) => {
    const current = settings.game_hud_stats;
    const next = current.includes(id)
      ? current.filter((stat) => stat !== id)
      : [...current, id];
    onSettings({ game_hud_stats: next });
  };

  const resetPreferences = () => {
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    setConfirmReset(false);
    // Calendar notes and the private ICS link are deliberately preserved: they are user data, not a preference.
    onSettings({
      spontaneous_enabled: DEFAULT_SETTINGS.spontaneous_enabled,
      onboarding_completed: true,
      frequency: DEFAULT_SETTINGS.frequency,
      accent: DEFAULT_SETTINGS.accent,
      launch_on_startup: DEFAULT_SETTINGS.launch_on_startup,
      eye_tracking: DEFAULT_SETTINGS.eye_tracking,
      compact_show_clock: DEFAULT_SETTINGS.compact_show_clock,
      compact_show_weather: DEFAULT_SETTINGS.compact_show_weather,
      compact_locked: DEFAULT_SETTINGS.compact_locked,
      compact_pinned: DEFAULT_SETTINGS.compact_pinned,
      focus_minutes: DEFAULT_SETTINGS.focus_minutes,
      short_break_minutes: DEFAULT_SETTINGS.short_break_minutes,
      long_break_minutes: DEFAULT_SETTINGS.long_break_minutes,
      focus_sound: DEFAULT_SETTINGS.focus_sound,
      weather_location: DEFAULT_SETTINGS.weather_location,
      weather_unit: DEFAULT_SETTINGS.weather_unit,
      surface_style: DEFAULT_SETTINGS.surface_style,
      island_opacity: DEFAULT_SETTINGS.island_opacity,
      button_color: DEFAULT_SETTINGS.button_color,
      island_color: DEFAULT_SETTINGS.island_color,
      island_anchor_x: DEFAULT_SETTINGS.island_anchor_x,
      island_anchor_y: DEFAULT_SETTINGS.island_anchor_y,
      auto_game_hud: DEFAULT_SETTINGS.auto_game_hud,
      game_hide_bloop: DEFAULT_SETTINGS.game_hide_bloop,
      game_overlay_pinned: DEFAULT_SETTINGS.game_overlay_pinned,
      game_hud_stats: [...DEFAULT_SETTINGS.game_hud_stats],
      game_hud_profiles: {},
      game_overlay_follow_game: DEFAULT_SETTINGS.game_overlay_follow_game,
      lyrics_offset_ms: DEFAULT_SETTINGS.lyrics_offset_ms,
      visi: { ...DEFAULT_SETTINGS.visi, feeling_colours: {} },
    });
  };

  return (
    <div className="view view--settings">
      <section className="settings-card card">
        <header className="settings-card__head">
          <span className="settings-card__title">Appearance</span>
          <span className="settings-card__hint">Current accent: {accentName}</span>
        </header>
        <div className="ui-style-row" role="group" aria-label="Interface style">
          <button
            type="button"
            className="ui-style-option"
            data-active={(settings.ui_style ?? "bloop") === "bloop"}
            aria-pressed={(settings.ui_style ?? "bloop") === "bloop"}
            onClick={() => onSettings({ ui_style: "bloop" })}
          >
            <span className="ui-style-option__name">Bloop</span>
            <span className="ui-style-option__hint">Glass deck, orb face</span>
          </button>
          <button
            type="button"
            className="ui-style-option"
            data-active={settings.ui_style === "veylit"}
            aria-pressed={settings.ui_style === "veylit"}
            onClick={() => onSettings({ ui_style: "veylit" })}
          >
            <span className="ui-style-option__name">Veylit</span>
            <span className="ui-style-option__hint">Black notch, tab bar</span>
          </button>
        </div>
        <div className="swatch-row" role="group" aria-label="Blob colour">
          {ACCENTS.map((accent) => {
            const selected = settings.accent.toLowerCase() === accent.value.toLowerCase();
            return (
              <button
                key={accent.value}
                type="button"
                className="swatch"
                style={{ "--swatch": accent.value } as CSSProperties}
                aria-label={`${accent.name} accent`}
                aria-pressed={selected}
                title={accent.name}
                onClick={() => onSettings({ accent: accent.value })}
              >
                <span className="swatch__name">{accent.name}</span>
              </button>
            );
          })}
        </div>
        <div className="style-row" role="group" aria-label="Surface style">
          {SURFACES.map((surface) => {
            const selected = settings.surface_style === surface.value;
            return (
              <button
                key={surface.value}
                type="button"
                className="style-card"
                data-style={surface.value}
                aria-pressed={selected}
                title={surface.hint}
                onClick={() => onSettings({ surface_style: surface.value })}
              >
                <span className="style-card__preview" aria-hidden="true" />
                <span className="style-card__name">{surface.name}</span>
                <span className="style-card__hint">{surface.hint}</span>
              </button>
            );
          })}
        </div>
        <div className="range-row">
          <div className="range-row__top">
            <span className="setting-row__title">Island transparency</span>
            <span className="range-row__value">
              {Math.round((1 - settings.island_opacity) * 100)}% see-through
            </span>
          </div>
          <input
            className="range"
            type="range"
            min={35}
            max={100}
            step={1}
            value={Math.round(settings.island_opacity * 100)}
            style={{
              "--fill": `${((settings.island_opacity * 100 - 35) / 65) * 100}%`,
            } as CSSProperties}
            aria-label="Island opacity"
            onChange={(event) => onSettings({ island_opacity: Number(event.target.value) / 100 })}
          />
          <div className="range-row__ends" aria-hidden="true">
            <span>See-through</span>
            <span>Solid</span>
          </div>
        </div>
        <div className="color-row" role="group" aria-label="Custom colours">
          <label className="color-field">
            <span className="color-field__label">Button colour</span>
            <input
              type="color"
              value={settings.button_color || settings.accent}
              aria-label="Button colour"
              onChange={(event) => onSettings({ button_color: event.target.value })}
            />
          </label>
          <button
            type="button"
            className="color-reset"
            disabled={!settings.button_color}
            onClick={() => onSettings({ button_color: "" })}
          >
            Use accent
          </button>
          <label className="color-field">
            <span className="color-field__label">Island colour</span>
            <input
              type="color"
              value={settings.island_color || "#0b1016"}
              aria-label="Island colour"
              onChange={(event) => onSettings({ island_color: event.target.value })}
            />
          </label>
          <button
            type="button"
            className="color-reset"
            disabled={!settings.island_color}
            onClick={() => onSettings({ island_color: "" })}
          >
            Use style
          </button>
        </div>
      </section>

      {settings.ui_style !== "bloop" && (
      <section className="settings-card card visi-teaser">
        <header className="settings-card__head">
          <span className="settings-card__title">Bloop character</span>
          <span className="settings-card__hint">
            {HEAD_LABELS[settings.visi.head]} on {BODY_LABELS[settings.visi.body]}
          </span>
        </header>
        <div className="visi-teaser__row">
          <span className="setting-row__icon" aria-hidden="true">
            <Icon name="sparkles" size={16} />
          </span>
          <span className="setting-row__text">
            <span className="setting-row__title">Edit Bloop's character</span>
            <span className="setting-row__desc">
              Opens a dedicated editor page: choose any head and body, resting mood, spike height,
              colours and behaviour, with a live preview of all eleven feelings.
            </span>
          </span>
          <button
            type="button"
            className="btn btn--primary btn--sm"
            onClick={onOpenVisiEditor}
          >
            Edit Bloop
            <Icon name="chevronRight" size={13} />
          </button>
        </div>
      </section>
      )}

      <section className="settings-card card">
        <header className="settings-card__head">
          <span className="settings-card__title">Bloop's personality</span>
        </header>
        <SettingRow
          icon="sparkles"
          title="Spontaneous idle animations"
          description="Let Bloop stretch, peek, yawn and look around on its own. Turn off for a calmer companion."
          control={
            <Switch
              checked={settings.spontaneous_enabled}
              onChange={(next) => onSettings({ spontaneous_enabled: next })}
              label="Spontaneous idle animations"
            />
          }
        />
        <div className="range-row">
          <div className="range-row__top">
            <span className="setting-row__title">Liveliness</span>
            <span className="range-row__value">
              {settings.frequency}/5 · {ENERGY_LABELS[settings.frequency - 1]}
            </span>
          </div>
          <input
            className="range"
            type="range"
            min={1}
            max={5}
            step={1}
            value={settings.frequency}
            style={{ "--fill": `${((settings.frequency - 1) / 4) * 100}%` } as CSSProperties}
            aria-label="Liveliness"
            aria-valuetext={`${settings.frequency} of 5, ${ENERGY_LABELS[settings.frequency - 1]}`}
            onChange={(event) => onSettings({ frequency: Number(event.target.value) })}
          />
          <div className="range-row__ends" aria-hidden="true">
            <span>Calm</span>
            <span>Lively</span>
          </div>
        </div>
        <SettingRow
          icon="eye"
          title="Eyes follow the mouse cursor"
          description="Bloop's pupils track your real cursor across the whole screen, even when another app has focus."
          control={
            <Switch
              checked={settings.eye_tracking}
              onChange={(next) => onSettings({ eye_tracking: next })}
              label="Eyes follow the mouse cursor"
            />
          }
        />
      </section>

      <section className="settings-card card">
        <header className="settings-card__head">
          <span className="settings-card__title">Compact pill</span>
        </header>
        <SettingRow
          icon={settings.compact_locked ? "lock" : "lockOpen"}
          title="Lock compact pill as overlay"
          description="Turns the collapsed pill into a click-through overlay: clicks, hovers and wheel input pass straight through to the game or apps behind it. Unlock from the tray icon menu."
          control={
            <Switch
              checked={settings.compact_locked}
              onChange={(next) => onSettings({ compact_locked: next })}
              label="Lock compact pill"
            />
          }
        />
        <SettingRow
          icon="clock"
          title="Show clock and date"
          description="Displays the local time and weekday/date beside Bloop while collapsed."
          control={
            <Switch
              checked={settings.compact_show_clock}
              onChange={(next) => onSettings({ compact_show_clock: next })}
              label="Show clock and date in the compact pill"
            />
          }
        />
        <SettingRow
          icon="weather"
          title="Show weather"
          description="Shows the current temperature and condition icon in the compact pill when a forecast is available."
          control={
            <Switch
              checked={settings.compact_show_weather}
              onChange={(next) => onSettings({ compact_show_weather: next })}
              label="Show weather in the compact pill"
            />
          }
        />
      </section>

      <section className="settings-card card">
        <header className="settings-card__head">
          <span className="settings-card__title">Microphone</span>
          <span className="settings-card__hint">
            {micMuted === null ? "No microphone detected" : micMuted ? "Muted" : "On"}
          </span>
        </header>
        <SettingRow
          icon={micMuted ? "micOff" : "mic"}
          title="Microphone on / off"
          description="Mutes or unmutes the default Windows microphone for every app at the audio endpoint. You can also click the Mic pill in the header or the mic badge in the compact pill."
          control={
            <div className="segmented" role="group" aria-label="Microphone">
              <button
                type="button"
                aria-pressed={micMuted === false}
                disabled={micMuted === null}
                onClick={() => onMicMuted(false)}
              >
                On
              </button>
              <button
                type="button"
                aria-pressed={micMuted === true}
                disabled={micMuted === null}
                onClick={() => onMicMuted(true)}
              >
                Off
              </button>
            </div>
          }
        />
      </section>

      <section className="settings-card card">
        <header className="settings-card__head">
          <span className="settings-card__title">Game HUD</span>
          <span className="settings-card__hint">Auto overlay when a game is running</span>
        </header>
        <SettingRow
          icon="game"
          title="Show the game HUD automatically"
          description="A fullscreen app or a game from Steam, Epic, GOG, Xbox, Riot or Battle.net turns the compact pill into a live HUD and opens Performance."
          control={
            <Switch
              checked={settings.auto_game_hud}
              onChange={(next) => onSettings({ auto_game_hud: next })}
              label="Show the game HUD automatically"
            />
          }
        />
        <SettingRow
          icon="move"
          title="Show the HUD on the game's screen"
          description="While a game is running, the compact HUD moves to the top-center of that game's monitor. When the game exits, Bloop returns to its saved spot. Drag the HUD to override it for that session; double-click the handle to snap it back."
          control={
            <Switch
              checked={settings.game_overlay_follow_game}
              onChange={(next) => onSettings({ game_overlay_follow_game: next })}
              label="Show the HUD on the game's screen"
            />
          }
        />
        <SettingRow
          icon="eye"
          title="No Bloop while gaming"
          description="While a game is running, Bloop hides completely and only the game overlay is shown. Bloop comes back as soon as you exit the game."
          control={
            <Switch
              checked={settings.game_hide_bloop}
              onChange={(next) => onSettings({ game_hide_bloop: next })}
              label="No Bloop while gaming"
            />
          }
        />
        <SettingRow
          icon="pin"
          title="Pin the game overlay"
          description="Pins the overlay in place while gaming so it cannot be dragged or opened by accident. Reposition it with the move handle on the overlay (double-click the handle to reset it to top center)."
          control={
            <Switch
              checked={settings.game_overlay_pinned}
              onChange={(next) => onSettings({ game_overlay_pinned: next })}
              label="Pin the game overlay"
            />
          }
        />
        <SettingRow
          icon="gauge"
          title="Real FPS capture"
          description={
            fpsNote
              ? fpsNote
              : fpsCapture.task_stale
                ? "Bloop's FPS helper was registered by an older version. Re-enable it once to switch to the update-safe helper (one administrator prompt); it then survives future updates."
                : fpsCapture.installed
                  ? fpsCapture.error
                    ? `Enabled, but capture reported: ${fpsCapture.error}`
                    : fpsCapture.helper_running
                      ? "Active — live frame rate appears in the HUD while a game is running."
                      : "Enabled — the helper starts with Windows and when you enable it."
                  : "Off. Enabling prompts for administrator approval once (Windows requires it to read frame timings); after that FPS starts automatically with every game."
          }
          control={
            <button
              type="button"
              className={`btn btn--sm ${fpsCapture.installed && !fpsCapture.task_stale ? "btn--ghost" : "btn--primary"}`}
              disabled={fpsBusy}
              onClick={toggleFpsCapture}
            >
              {fpsBusy
                ? "Waiting…"
                : fpsCapture.task_stale
                  ? "Re-enable FPS"
                  : fpsCapture.installed
                    ? "Disable"
                    : "Enable FPS"}
            </button>
          }
        />
        <div className="stat-picker" role="group" aria-label="Stats shown in the compact game HUD">
          <span className="stat-picker__label">Compact HUD stats</span>
          <div className="stat-picker__chips">
            {HUD_STATS.map((stat) => {
              const on = settings.game_hud_stats.includes(stat.id);
              return (
                <button
                  key={stat.id}
                  type="button"
                  className="stat-chip"
                  aria-pressed={on}
                  onClick={() => toggleStat(stat.id)}
                >
                  <span className="stat-chip__dot" aria-hidden="true" />
                  {stat.label}
                </button>
              );
            })}
          </div>
          <p className="form-hint form-hint--warn">
            FPS and 1% low come from PresentMon through the FPS capture helper above and show “—”
            until it is enabled. GPU load and VRAM use nvidia-smi when present, otherwise Windows GPU
            counters (AMD / Intel / NVIDIA); heat needs an NVIDIA temperature sensor.
          </p>
        </div>
        {(() => {
          const profiles = Object.entries(settings.game_hud_profiles);
          return (
            <div className="hud-profiles">
              <span className="stat-picker__label">Per-game HUD profiles</span>
              {profiles.length === 0 ? (
                <p className="form-hint">
                  While a game is running, open Performance and save its current stats for that game.
                  Each profile overrides the compact HUD stats above only for that game.
                </p>
              ) : (
                <div className="hud-profiles__list">
                  {profiles.map(([exe, stats]) => (
                    <span key={exe} className="hud-profile-chip" title={`Custom HUD stats for ${exe}.exe`}>
                      <span className="hud-profile-chip__name">{exe}.exe</span>
                      <span className="hud-profile-chip__stats">
                        {stats.length > 0
                          ? stats
                              .map((id) => HUD_STATS.find((stat) => stat.id === id)?.label ?? id)
                              .join(" · ")
                          : "No stats"}
                      </span>
                      <button
                        type="button"
                        className="hud-profile-chip__remove"
                        aria-label={`Remove HUD profile for ${exe}.exe`}
                        title="Remove this profile"
                        onClick={() => {
                          const next = { ...settings.game_hud_profiles };
                          delete next[exe];
                          onSettings({ game_hud_profiles: next });
                        }}
                      >
                        <Icon name="x" size={10} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })()}
      </section>

      <section className="settings-card card">
        <header className="settings-card__head">
          <span className="settings-card__title">Weather</span>
        </header>
        <form className="location-form" onSubmit={submitLocation}>
          <label className="location-form__label" htmlFor="bloop-weather-location">
            City
          </label>
          <div className="location-form__row">
            <span className="location-form__icon" aria-hidden="true">
              <Icon name="location" size={15} />
            </span>
            <input
              id="bloop-weather-location"
              className="text-input"
              type="text"
              value={locationDraft}
              maxLength={LOCATION_MAX}
              placeholder="Leave empty to auto-detect from internet"
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => setLocationDraft(event.target.value)}
              onBlur={commitLocation}
            />
            <button
              type="submit"
              className="btn btn--primary btn--sm"
              disabled={locationDraft.trim() === settings.weather_location.trim()}
            >
              Save
            </button>
          </div>
          <p className="form-hint">
            {settings.weather_location.trim()
              ? `Using ${settings.weather_location.trim()} (resolved with Open-Meteo geocoding).`
              : "Auto: Bloop estimates your city from your public IP and caches it for 12 hours."}{" "}
            Press Enter or leave the field to save.
          </p>
        </form>
        <div className="unit-row">
          <span className="setting-row__title">Temperature unit</span>
          <div className="segmented" role="group" aria-label="Temperature unit">
            <button
              type="button"
              aria-pressed={settings.weather_unit === "celsius"}
              onClick={() => onSettings({ weather_unit: "celsius" })}
            >
              °C
            </button>
            <button
              type="button"
              aria-pressed={settings.weather_unit === "fahrenheit"}
              onClick={() => onSettings({ weather_unit: "fahrenheit" })}
            >
              °F
            </button>
          </div>
        </div>
      </section>

      <section className="settings-card card">
        <header className="settings-card__head">
          <span className="settings-card__title">Notifications</span>
          <span className="settings-card__hint">
            {notifStatus === "allowed" ? "Allowed"
              : notifStatus === "denied" ? "Blocked in Windows Settings"
              : notifStatus === "unavailable" ? "Needs app identity (Store build)"
              : "Not enabled yet"}
          </span>
        </header>
        <SettingRow
          icon="bell"
          title="Windows notification access"
          description={
            notifStatus === "allowed"
              ? "Bloop can see new Windows notifications. Manage this in Windows Settings > Privacy & security > Notifications > Notification access."
              : "Lets Bloop react to new notifications and list them on the Notifications page. Windows asks for permission once."
          }
          control={
            notifStatus === "allowed" || notifStatus === "unavailable" ? null : (
              <button
                type="button"
                className="btn btn--primary btn--sm"
                disabled={notifStatus === "asking"}
                onClick={allowNotifications}
              >
                {notifStatus === "asking" ? "Waiting…" : notifStatus === "denied" ? "Open Settings" : "Allow notifications"}
              </button>
            )
          }
        />
      </section>

      <section className="settings-card card">
        <header className="settings-card__head">
          <span className="settings-card__title">System</span>
        </header>
        <SettingRow
          icon="startup"
          title="Launch at sign-in"
          description="Ask Windows to start Bloop automatically when you sign in. Uses the current user's Run entry (or StartupTask when packaged)."
          control={
            <Switch
              checked={settings.launch_on_startup}
              onChange={(next) => onSettings({ launch_on_startup: next })}
              label="Launch at sign-in"
            />
          }
        />
      </section>

      <section className="settings-card card">
        <header className="settings-card__head">
          <span className="settings-card__title">About &amp; data</span>
          <span className="settings-card__hint">Bloop 3.0.0 · local-first</span>
        </header>
        <p className="about-text">
          Bloop is a small desktop companion written in Rust and React. Media, battery,
          notifications and mic/camera usage come from Windows itself; CPU, memory and disk are live
          Win32 counters; GPU load and VRAM come from nvidia-smi or Windows GPU
          counters, and GPU heat comes from nvidia-smi. Weather uses
          Open-Meteo plus IP geolocation (geojs.io, falling back to ipinfo.io); lyrics come from
          LRCLIB. The game HUD detects games from their windows, starts automatically, and never
          injects into them — FPS stays “—” until an external frame counter is available. Camera and
          microphone checks only run while you press Start and never leave this window.
        </p>
        <div className="about-actions">
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => onSettings({ onboarding_completed: false })}
            title="Open the welcome screen again"
          >
            <Icon name="sparkles" size={13} />
            Show welcome again
          </button>
          <button
            type="button"
            className={`btn ${confirmReset ? "btn--danger" : "btn--ghost"} btn--sm`}
            onClick={resetPreferences}
            title="Restore default preferences. Calendar notes are kept."
          >
            <Icon name="reset" size={13} />
            {confirmReset ? "Click again to reset preferences" : "Reset preferences"}
          </button>
          <span className="about-actions__hint">
            Restores default look, surface style, behavior, compact pill, game HUD and weather
            preferences. Calendar notes are always kept.
          </span>
        </div>
      </section>
    </div>
  );
}
