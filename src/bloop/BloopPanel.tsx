import { useCallback, useEffect, useState, type CSSProperties } from "react";
import type { useBloop } from "../hooks/useBloop";
import { useNow } from "../hooks/useNow";
import { bridge, DEFAULT_FPS_CAPTURE, DEFAULT_HOTKEY, type FpsCaptureStatus } from "../services/bridge";
import { conditionLabel, displayTemp } from "../services/weather";
import { WeatherIcon } from "../components/WeatherIcon";
import { Orb } from "./Orb";
import { BloopIcon } from "./icons";
import { BloopMusic } from "./BloopMusic";
import { BloopFocus } from "./BloopFocus";
import { BloopPrivacy } from "./BloopPrivacy";
import { BloopShelf } from "./BloopShelf";
import { BloopSimple } from "./BloopSimple";
import { BloopNotificationToast } from "./BloopNotifications";
import { BloopCalendarReminderToast } from "./BloopCalendarReminderToast";
import { fpsCopy } from "./BloopTutorial";

export type BloopState = ReturnType<typeof useBloop>;
export const BLOOP_TABS = [
  { id: "home", icon: "home", label: "Home" },
  { id: "performance", icon: "performance", label: "Performance" },
  { id: "music", icon: "music", label: "Music" },
  { id: "focus", icon: "timer", label: "Timer" },
  { id: "shelf", icon: "tray", label: "Shelf" },
  { id: "privacy", icon: "test", label: "Test" },
  { id: "calendar", icon: "calendar", label: "Calendar" },
  { id: "notifications", icon: "bell", label: "Notifications" },
  { id: "settings", icon: "more", label: "Settings" },
] as const;
export type BloopTabId = (typeof BLOOP_TABS)[number]["id"];

export function BloopPanel({ b, tab, onTabChange, onPlayTutorial }: { b: BloopState; tab: BloopTabId; onTabChange: (tab: BloopTabId) => void; onPlayTutorial: () => void }) {
  const setTab = onTabChange;
  const now = useNow(1000);
  const close = () => b.toggle();
  const { setBlurHold } = b;
  const musicPinned = tab === "music" && b.settings.music_pinned;
  // Shelf drags and a pinned Music view hold blur-collapse; every other tab
  // still minimizes as soon as focus leaves the window.
  useEffect(() => {
    setBlurHold(tab === "shelf" || musicPinned);
    return () => setBlurHold(false);
  }, [setBlurHold, tab, musicPinned]);
  return (
    <div className="bloop-panel" data-tab={tab} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
      <nav className="bloop-rail" aria-label="Bloop sections">
        {BLOOP_TABS.map((t) => (
          <button key={t.id} type="button" className="bloop-tab" data-active={tab === t.id} aria-label={t.label} title={t.label} onClick={() => setTab(t.id)}>
            <BloopIcon name={t.icon} size={17} />
            {tab === t.id && <span className="bloop-tab__label">{t.label}</span>}
          </button>
        ))}
      </nav>
      <div className="bloop-deck" key={tab}>
        {tab === "home" && <BloopHome b={b} now={now} go={setTab} />}
        {tab === "music" && <BloopMusic b={b} />}
        {tab === "focus" && <BloopFocus b={b} />}
        {tab === "shelf" && <BloopShelf />}
        {tab === "privacy" && <BloopPrivacy />}
        {tab === "settings" && <BloopSettings b={b} onPlayTutorial={onPlayTutorial} />}
        {!["home", "music", "focus", "shelf", "privacy", "settings"].includes(tab) && <BloopSimple tab={tab} b={b} />}
      </div>
      <div className="bloop-toasts">
        <BloopCalendarReminderToast b={b} onOpenTab={setTab} />
        <BloopNotificationToast b={b} onOpenTab={setTab} />
      </div>
      <button type="button" className="bloop-close" aria-label="Collapse Bloop" onClick={close}>
        <BloopIcon name="down" size={15} />
      </button>
    </div>
  );
}
function BloopHome({ b, now, go }: { b: BloopState; now: Date; go: (t: BloopTabId) => void }) {
  const { media, weather, game, devices, command, settings } = b;
  const p = (t: number) => String(t).padStart(2, "0");
  const time = `${p(now.getHours())}:${p(now.getMinutes())}`;
  const date = now.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  const w = weather.data;
  const unit = settings.weather_unit;
  const forecast = w ? w.daily.slice(0, 7) : [];
  // Weather-themed glass: the Home stage follows the current condition and
  // day/night; before data arrives, fall back to the clock hour.
  const sky = w ? w.condition : "clear";
  const night = w ? !w.isDay : now.getHours() < 6 || now.getHours() >= 20;
  const hasTrack = media.has_session && media.title.trim().length > 0;
  const title = media.title.trim();
  const artist = media.artist.trim();
  const playing = hasTrack && media.playing;
  const live = playing || game.active || devices.microphone || devices.camera;
  const status = game.active
    ? `In game · ${game.name}`
    : devices.microphone || devices.camera
      ? "Looking out for you"
      : playing
        ? "Listening along"
        : "All quiet for now";
  return (
    <div className="bloop-home" data-sky={sky} data-night={night}>
      <div className="bloop-home__sky" aria-hidden="true"><span className="bloop-home__fx" /></div>
      <div className="bloop-home__grid">
        <div className="bloop-home__left">
          <div className="bloop-home__clock">
            <span className="bloop-home__time">{time}</span>
            <span className="bloop-home__date">{date}</span>
          </div>
          <button
            type="button"
            className="bloop-home__wx"
            onClick={() => go("settings")}
            title={weather.error ?? "Weather · change location in Settings"}
          >
            {w ? (
              <>
                <span className="bloop-home__wx-main">
                  <WeatherIcon condition={w.condition} isDay={w.isDay} size={38} />
                  <b>{displayTemp(w.temperatureC, unit)}</b>
                </span>
                <span className="bloop-home__wx-meta">
                  <strong>{conditionLabel(w.code)}</strong>
                  <span>{w.place}</span>
                </span>
              </>
            ) : weather.status === "error" ? (
              <span className="bloop-home__wx-empty">Weather unavailable</span>
            ) : (
              <span className="bloop-home__wx-empty">Weather loading…</span>
            )}
          </button>
        </div>

        <div className="bloop-home__hero">
          <div className="bloop-home__orb">
            <span className="bloop-home__halo" aria-hidden="true" />
            <Orb size={150} mood={command.state} />
          </div>
          <div className="bloop-home__caption" aria-live="polite">
            {hasTrack && (
              <button type="button" className="bloop-home__track" onClick={() => go("music")} title="Open Music">
                <span className="bloop-home__eq" data-on={playing} aria-hidden="true"><i /><i /><i /></span>
                <span>{artist ? `${title} · ${artist}` : title}</span>
              </button>
            )}
            <span className="bloop-home__status">
              <span className="bloop-home__dot" data-on={live} aria-hidden="true" />
              <span>{status}</span>
            </span>
          </div>
        </div>

        {forecast.length > 0 && (
          <div className="bloop-home__week" role="group" aria-label="Next 7 days">
            <span className="bloop-home__week-title">Next 7 days</span>
            <div className="bloop-home__week-list">
              {forecast.map((day, index) => {
                const label = index === 0
                  ? "Today"
                  : new Date(`${day.date}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short" });
                return (
                  <div className="bloop-home__day" key={day.date} data-today={index === 0}>
                    <span className="bloop-home__day-name">{label}</span>
                    <WeatherIcon condition={day.condition} isDay size={20} />
                    <span className="bloop-home__day-temp">
                      <b>{displayTemp(day.highC, unit)}</b>
                      <span>{displayTemp(day.lowC, unit)}</span>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
/** Keys the backend can register, matched by physical `KeyboardEvent.code`. */
const HOTKEY_KEY_BY_CODE: Record<string, string> = {
  Space: "Space",
  Tab: "Tab",
  Enter: "Enter",
  NumpadEnter: "Enter",
  Backspace: "Backspace",
  Delete: "Delete",
  Insert: "Insert",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  Escape: "Esc",
};
function hotkeyKeyFromEvent(event: KeyboardEvent): string | null {
  const code = event.code;
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
  return HOTKEY_KEY_BY_CODE[code] ?? null;
}
/** Builds the canonical chord string; matches `core::hotkey` in Rust. */
function hotkeyChordFromEvent(event: KeyboardEvent): string | null {
  if (!event.ctrlKey && !event.altKey && !event.metaKey) return null;
  const key = hotkeyKeyFromEvent(event);
  if (!key) return null;
  const parts: string[] = [];
  if (event.ctrlKey) parts.push("Ctrl");
  if (event.altKey) parts.push("Alt");
  if (event.shiftKey) parts.push("Shift");
  if (event.metaKey) parts.push("Win");
  parts.push(key);
  return parts.join("+");
}
function BloopSettings({ b, onPlayTutorial }: { b: BloopState; onPlayTutorial: () => void }) {
  const s = b.settings;
  const updateSettings = b.updateSettings;
  const set = (p: Partial<typeof s>) => updateSettings(p);
  const [recording, setRecording] = useState(false);
  const [hotkeyBusy, setHotkeyBusy] = useState(false);
  const [hotkeyError, setHotkeyError] = useState("");
  const [fps, setFps] = useState<FpsCaptureStatus>(DEFAULT_FPS_CAPTURE);
  const [fpsBusy, setFpsBusy] = useState(false);
  const [fpsError, setFpsError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void bridge.fpsCaptureStatus()
      .then((status) => { if (alive) setFps(status); })
      .catch((error: unknown) => {
        if (alive) setFpsError(error instanceof Error ? error.message : String(error));
      });
    return () => { alive = false; };
  }, []);
  const toggleFps = () => {
    if (fpsBusy) return;
    setFpsBusy(true);
    setFpsError(null);
    // The elevated setup prompt takes focus; hold the panel open until it returns.
    b.setBlurHold(true);
    const enable = !fps.installed || fps.task_stale;
    void bridge.setFpsCapture(enable)
      .then(setFps)
      .catch((error: unknown) => setFpsError(error instanceof Error ? error.message : String(error)))
      .finally(() => {
        setFpsBusy(false);
        b.setBlurHold(false);
      });
  };
  const saveHotkey = useCallback((label: string) => {
    setHotkeyBusy(true);
    setHotkeyError("");
    void updateSettings({ hotkey: label }).then((result) => {
      setHotkeyBusy(false);
      if (result.ok) {
        setRecording(false);
      } else {
        setHotkeyError(result.error ?? "Could not register that shortcut.");
      }
    });
  }, [updateSettings]);
  useEffect(() => {
    if (!recording) return;
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat || hotkeyBusy) return;
      const plainEscape = event.key === "Escape" && !event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey;
      if (plainEscape) {
        setRecording(false);
        setHotkeyError("");
        return;
      }
      if (["Control", "Alt", "Shift", "Meta"].includes(event.key)) return;
      const chord = hotkeyChordFromEvent(event);
      if (!chord) {
        setHotkeyError("Use Ctrl, Alt or Win with a letter, number, F-key, arrow or Space.");
        return;
      }
      saveHotkey(chord);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [recording, hotkeyBusy, saveHotkey]);
  const savedLoc = s.weather_location ?? "";
  const [loc, setLoc] = useState(savedLoc);
  const [locDirty, setLocDirty] = useState(false);
  useEffect(() => {
    if (!locDirty && loc !== savedLoc) setLoc(savedLoc);
  }, [savedLoc, locDirty, loc]);
  const saveLoc = () => {
    const next = loc.trim();
    setLoc(next);
    setLocDirty(false);
    if (next !== savedLoc) set({ weather_location: next });
  };
  const Toggle = ({ label, hint, on, onClick, disabled = false }: { label: string; hint: string; on: boolean; onClick: () => void; disabled?: boolean }) => (
    <button type="button" className="bloop-row" disabled={disabled} aria-busy={disabled || undefined} onClick={onClick}>
      <span className="bloop-row__text"><b>{label}</b><small>{hint}</small></span>
      <span className="bloop-switch" data-on={on}><i /></span>
    </button>
  );
  return (
    <div className="bloop-settings">
      <h2>Tutorial</h2>
      <div className="bloop-row bloop-row--static">
        <span className="bloop-row__text">
          <b>Take the tour</b>
          <small>Replay Bloop&rsquo;s walkthrough, shortcuts and setup tips</small>
        </span>
        <button type="button" className="bloop-btn bloop-btn--sm" onClick={onPlayTutorial}>
          Play tutorial
        </button>
      </div>
      <h2>Look</h2>
      <div className="bloop-seg">
        {[
          { v: "veylit", t: "Top Notch" },
          { v: "bloop", t: "Floating" },
        ].map((o) => (
          <button key={o.v} type="button" data-on={s.ui_style === o.v} onClick={() => set({ ui_style: o.v as typeof s.ui_style })}>{o.t}</button>
        ))}
      </div>
      <div className="bloop-cards">
        {[
          { v: "glass", t: "Glass", h: "Refractive liquid glass" },
          { v: "matte", t: "Black", h: "Solid dark deck" },
        ].map((o) => (
          <button key={o.v} type="button" className="bloop-card" data-on={s.surface_style === o.v} onClick={() => set({ surface_style: o.v as typeof s.surface_style })}>
            <span className={`bloop-card__swatch bloop-card__swatch--${o.v}`} />
            <b>{o.t}</b><small>{o.h}</small>
          </button>
        ))}
      </div>
      {s.surface_style === "glass" && (
        <div className="bloop-range-row">
          <div className="bloop-range-row__top">
            <b>Glass translucency</b>
            <span className="bloop-range-row__value">{Math.round((s.glass_translucency ?? 1) * 100)}%</span>
          </div>
          <input
            className="bloop-range"
            type="range"
            min={0}
            max={100}
            step={1}
            value={Math.round((s.glass_translucency ?? 1) * 100)}
            style={{ "--fill": `${Math.round((s.glass_translucency ?? 1) * 100)}%` } as CSSProperties}
            aria-label="Glass translucency"
            onChange={(event) => set({ glass_translucency: Number(event.target.value) / 100 })}
          />
          <div className="bloop-range-row__ends" aria-hidden="true">
            <span>Transparent</span>
            <span>Translucent</span>
          </div>
        </div>
      )}
      <h2>Behaviour</h2>
      <div className="bloop-rows">
        <Toggle label="Launch on startup" hint="Start Bloop when Windows signs in" on={s.launch_on_startup} onClick={() => set({ launch_on_startup: !s.launch_on_startup })} />
        <Toggle label="Stay visible" hint="Keep the compact pill on screen" on={s.compact_pinned} onClick={() => set({ compact_pinned: !s.compact_pinned })} />
        <Toggle label="Lock compact pill" hint="Clicks pass through · unlock from the tray icon" on={s.compact_locked} onClick={() => set({ compact_locked: !s.compact_locked })} />
        <div className="bloop-row bloop-row--static">
          <span className="bloop-row__text">
            <b>Global hotkey</b>
            <small>{recording ? "Press the new shortcut · Esc cancels" : "Open or close Bloop from anywhere"}</small>
          </span>
          <div className="bloop-hotkey">
            {s.hotkey !== DEFAULT_HOTKEY && !recording && (
              <button type="button" className="bloop-hotkey__reset" disabled={hotkeyBusy} onClick={() => saveHotkey(DEFAULT_HOTKEY)}>Reset</button>
            )}
            <button
              type="button"
              className="bloop-kbd bloop-kbd--btn"
              data-recording={recording}
              disabled={hotkeyBusy}
              aria-label={`Global hotkey: ${s.hotkey}. Click to change`}
              title="Click, then press the new shortcut"
              onClick={() => { setRecording((r) => !r); setHotkeyError(""); }}
            >
              {hotkeyBusy ? "Saving…" : recording ? "Press keys…" : s.hotkey}
            </button>
          </div>
        </div>
        {hotkeyError && <p className="bloop-note bloop-wxerr" role="alert">{hotkeyError}</p>}
        <Toggle label="Auto game HUD" hint="Show live stats while a game is running" on={s.auto_game_hud} onClick={() => set({ auto_game_hud: !s.auto_game_hud })} />
        <Toggle
          label="Enable FPS capture"
          hint={fpsBusy ? "Waiting for administrator approval." : fpsCopy(fps, fpsError)}
          on={fps.installed && !fps.task_stale}
          disabled={fpsBusy}
          onClick={toggleFps}
        />
        {fpsError && <p className="bloop-note bloop-wxerr" role="alert">{fpsError}</p>}
        <Toggle label="Eye tracking" hint="Let Bloop follow your pointer" on={s.eye_tracking} onClick={() => set({ eye_tracking: !s.eye_tracking })} />
      </div>
      <h2>Weather</h2>
      <div className="bloop-wxopts">
        <div className="bloop-seg">
          <button type="button" data-on={s.weather_unit === "celsius"} onClick={() => set({ weather_unit: "celsius" })}>°C</button>
          <button type="button" data-on={s.weather_unit === "fahrenheit"} onClick={() => set({ weather_unit: "fahrenheit" })}>°F</button>
        </div>
        <div className="bloop-loc">
          <input
            className="bloop-input"
            aria-label="Weather location"
            value={loc}
            placeholder="City (empty detects automatically)"
            onChange={(e) => { setLoc(e.target.value); setLocDirty(true); }}
            onBlur={saveLoc}
            onKeyDown={(e) => { if (e.key === "Enter") saveLoc(); }}
          />
        </div>
      </div>
      {b.weather.status === "error" && <p className="bloop-note bloop-wxerr" role="status">{b.weather.error ?? "Weather is unavailable right now."}</p>}
      <p className="bloop-note">Bloop runs locally. Weather, lyrics and artwork are looked up online; a connected calendar is refreshed directly from its private ICS link. Nothing else is sent without a feature asking for it.</p>
    </div>
  );
}
