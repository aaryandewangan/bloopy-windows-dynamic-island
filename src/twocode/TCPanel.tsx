import { useState } from "react";
import type { useBloop } from "../hooks/useBloop";
import { useNow } from "../hooks/useNow";
import { usePlaybackPosition, useLyrics } from "../hooks/useLyrics";
import { activeLineIndex } from "../services/lyrics";
import { useMediaArt } from "../services/mediaArt";
import { displayTemp } from "../services/weather";
import { Orb } from "./Orb";
import { TCIcon } from "./icons";
import { TCMusic } from "./TCMusic";
import { TCFocus } from "./TCFocus";
import { TCPrivacy } from "./TCPrivacy";
import { TCStore } from "./TCStore";
import { TCSimple } from "./TCSimple";

export type BloopState = ReturnType<typeof useBloop>;
export const TC_TABS = [
  { id: "home", icon: "home", label: "Home" },
  { id: "performance", icon: "performance", label: "Performance" },
  { id: "music", icon: "music", label: "Music" },
  { id: "focus", icon: "timer", label: "Timer" },
  { id: "store", icon: "tray", label: "Store" },
  { id: "privacy", icon: "test", label: "Test" },
  { id: "calendar", icon: "calendar", label: "Calendar" },
  { id: "notifications", icon: "bell", label: "Notifications" },
  { id: "settings", icon: "more", label: "Settings" },
] as const;
export type TCTabId = (typeof TC_TABS)[number]["id"];

export function TCPanel({ b, startTab = "home" }: { b: BloopState; startTab?: TCTabId }) {
  const [tab, setTab] = useState<TCTabId>(startTab);
  const now = useNow(1000);
  const close = () => b.toggle();
  return (
    <div className="tc-panel" data-tab={tab} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
      <nav className="tc-rail" aria-label="Bloop sections">
        {TC_TABS.map((t) => (
          <button key={t.id} type="button" className="tc-tab" data-active={tab === t.id} aria-label={t.label} title={t.label} onClick={() => setTab(t.id)}>
            <TCIcon name={t.icon} size={24} />
            {tab === t.id && <span className="tc-tab__label">{t.label}</span>}
          </button>
        ))}
      </nav>
      <div className="tc-deck" key={tab}>
        {tab === "home" && <TCHome b={b} now={now} go={setTab} />}
        {tab === "music" && <TCMusic b={b} />}
        {tab === "focus" && <TCFocus b={b} />}
        {tab === "store" && <TCStore />}
        {tab === "privacy" && <TCPrivacy />}
        {tab === "settings" && <TCSettings b={b} />}
        {!["home", "music", "focus", "store", "privacy", "settings"].includes(tab) && <TCSimple tab={tab} b={b} />}
      </div>
      <button type="button" className="tc-close" aria-label="Collapse Bloop" onClick={close}>
        <TCIcon name="down" size={18} />
      </button>
    </div>
  );
}
function TCHome({ b, now, go }: { b: BloopState; now: Date; go: (t: TCTabId) => void }) {
  const { media, weather, game, devices, command, settings } = b;
  const art = useMediaArt(media);
  const pos = usePlaybackPosition(media);
  const lyrics = useLyrics(media);
  const li = lyrics.result?.kind === "synced" ? activeLineIndex(lyrics.result.lines, pos) : -1;
  const line = li >= 0 && lyrics.result?.kind === "synced" ? lyrics.result.lines[li]?.text : "";
  const p = (t: number) => String(t).padStart(2, "0");
  const time = `${p(now.getHours())}:${p(now.getMinutes())}`;
  const date = now.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  const w = weather.data;
  const progress = media.duration_ms > 0 ? Math.min(100, (pos / media.duration_ms) * 100) : 0;
  const status = game.active ? `In game · ${game.name}` : devices.microphone || devices.camera ? "Looking out for you" : media.playing ? "Listening along" : "All quiet for now";
  return (
    <div className="tc-home">
      <div className="tc-home__left">
        <div className="tc-clock">{time}</div>
        <div className="tc-date">{date}</div>
        <div className="tc-sub">{line ? `“${line}”` : media.playing ? `Vibing to ${media.title}` : "A little calm at the top of your screen"}</div>
        <button type="button" className="tc-wx" onClick={() => go("settings")} title={weather.error ?? "Weather · change location in Settings"}>
          {w ? <><TCIcon name="sparkle" size={15} /><b>{displayTemp(w.temperatureC, settings.weather_unit)}</b><span>{w.place}</span></> : weather.status === "error" ? <span>Weather unavailable</span> : <span>Weather loading</span>}
        </button>
      </div>
      <div className="tc-home__center">
        <div className="tc-orbwrap">
          <Orb size={210} mood={command.state} />
        </div>
      </div>
      <div className="tc-home__right">
        <button type="button" className="tc-now" onClick={() => go("music")}>
          <span className="tc-now__title">{media.has_session && media.title ? media.title : "Nothing playing"}</span>
          <span className="tc-now__artist">{media.has_session && media.title ? media.artist || "Unknown artist" : "Start a track anywhere"}</span>
          <span className="tc-now__bar">
            <span className="tc-eq" data-on={media.playing} aria-hidden="true"><i /><i /><i /><i /></span>
            <span className="tc-progress"><span style={{ width: `${progress}%` }} /></span>
          </span>
        </button>
        <div className="tc-status"><TCIcon name="sparkle" size={19} /><span>{status}</span></div>
        {art.url && <span className="tc-home__art" style={{ backgroundImage: `url("${art.url}")` }} aria-hidden="true" />}
      </div>
    </div>
  );
}
function TCSettings({ b }: { b: BloopState }) {
  const s = b.settings;
  const set = (p: Partial<typeof s>) => b.updateSettings(p);
  const [loc, setLoc] = useState(s.weather_location ?? "");
  const saveLoc = () => {
    const next = loc.trim();
    if (next !== (s.weather_location ?? "")) set({ weather_location: next });
  };
  const Toggle = ({ label, hint, on, onClick }: { label: string; hint: string; on: boolean; onClick: () => void }) => (
    <button type="button" className="tc-row" onClick={onClick}>
      <span className="tc-row__text"><b>{label}</b><small>{hint}</small></span>
      <span className="tc-switch" data-on={on}><i /></span>
    </button>
  );
  return (
    <div className="tc-settings">
      <h2>Look</h2>
      <div className="tc-seg">
        {[
          { v: "twocode", t: "TwoCode" },
          { v: "veylit", t: "Veylit" },
        ].map((o) => (
          <button key={o.v} type="button" data-on={s.ui_style === o.v} onClick={() => set({ ui_style: o.v as typeof s.ui_style })}>{o.t}</button>
        ))}
      </div>
      <div className="tc-cards">
        {[
          { v: "glass", t: "Glass", h: "Frosted lavender glass" },
          { v: "matte", t: "Black", h: "Solid dark deck" },
        ].map((o) => (
          <button key={o.v} type="button" className="tc-card" data-on={s.surface_style === o.v} onClick={() => set({ surface_style: o.v as typeof s.surface_style })}>
            <span className={`tc-card__swatch tc-card__swatch--${o.v}`} />
            <b>{o.t}</b><small>{o.h}</small>
          </button>
        ))}
      </div>
      <h2>Behaviour</h2>
      <div className="tc-rows">
        <Toggle label="Launch on startup" hint="Start Bloop when Windows signs in" on={s.launch_on_startup} onClick={() => set({ launch_on_startup: !s.launch_on_startup })} />
        <Toggle label="Stay visible" hint="Keep the compact pill on screen" on={s.compact_pinned} onClick={() => set({ compact_pinned: !s.compact_pinned })} />
        <Toggle label="Lock compact pill" hint="Clicks pass through · unlock from the tray icon" on={s.compact_locked} onClick={() => set({ compact_locked: !s.compact_locked })} />
        <Toggle label="Auto game HUD" hint="Show live stats while a game is running" on={s.auto_game_hud} onClick={() => set({ auto_game_hud: !s.auto_game_hud })} />
        <Toggle label="Eye tracking" hint="Let Bloop follow your pointer" on={s.eye_tracking} onClick={() => set({ eye_tracking: !s.eye_tracking })} />
      </div>
      <h2>Weather</h2>
      <div className="tc-wxopts">
        <div className="tc-seg">
          <button type="button" data-on={s.weather_unit === "celsius"} onClick={() => set({ weather_unit: "celsius" })}>°C</button>
          <button type="button" data-on={s.weather_unit === "fahrenheit"} onClick={() => set({ weather_unit: "fahrenheit" })}>°F</button>
        </div>
        <div className="tc-loc">
          <input
            className="tc-input"
            aria-label="Weather location"
            value={loc}
            placeholder="City (empty detects automatically)"
            onChange={(e) => setLoc(e.target.value)}
            onBlur={saveLoc}
            onKeyDown={(e) => { if (e.key === "Enter") saveLoc(); }}
          />
        </div>
      </div>
      {b.weather.status === "error" && <p className="tc-note tc-wxerr" role="status">{b.weather.error ?? "Weather is unavailable right now."}</p>}
      <p className="tc-note">Bloop runs locally. Weather, lyrics, artwork and connected calendar sync are the only network lookups; nothing is sent without a feature asking for it.</p>
    </div>
  );
}
/*__PANEL__*/
