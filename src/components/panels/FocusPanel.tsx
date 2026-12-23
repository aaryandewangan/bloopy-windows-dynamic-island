import { useEffect, useState } from "react";

import { primeChime } from "../../services/chime";
import {
  bridge,
  formatRate,
  type BloopSettings,
  type DeviceInfo,
  type FocusInfo,
  type MediaAction,
  type MediaInfo,
  type NetworkInfo,
  type RadioInfo,
} from "../../services/bridge";
import { Icon } from "../icons";

type FocusKind = FocusInfo["kind"];
const KINDS: { id: FocusKind; label: string }[] = [
  { id: "focus", label: "Focus" },
  { id: "short", label: "Short break" },
  { id: "long", label: "Long break" },
];

interface FocusPanelProps {
  focus: FocusInfo;
  settings: BloopSettings;
  onSettings: (patch: Partial<BloopSettings>) => void;
  devices: DeviceInfo;
  media: MediaInfo;
  network: NetworkInfo;
  onControl: (action: MediaAction) => void;
  onMicMuted: (muted: boolean) => void;
}

function minutesFor(settings: BloopSettings, kind: FocusKind): number {
  if (kind === "short") return settings.short_break_minutes;
  if (kind === "long") return settings.long_break_minutes;
  return settings.focus_minutes;
}

function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export function FocusPanel({
  focus,
  settings,
  onSettings,
  devices,
  media,
  network,
  onControl,
  onMicMuted,
}: FocusPanelProps) {
  const [selected, setSelected] = useState<FocusKind>(focus.kind);
  const [busy, setBusy] = useState(false);
  const [radios, setRadios] = useState<RadioInfo[]>([]);
  const [radioBusy, setRadioBusy] = useState<string | null>(null);
  const [radioError, setRadioError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const refresh = () => {
      void bridge.radiosStatus().then((list) => alive && setRadios(list)).catch(() => undefined);
    };
    refresh();
    const timer = window.setInterval(refresh, 5000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  const active = focus.running || focus.finished || focus.remaining_secs !== focus.total_secs;
  const kind: FocusKind = active ? focus.kind : selected;
  const total = active ? focus.total_secs : minutesFor(settings, selected) * 60;
  const remaining = active ? focus.remaining_secs : total;
  const progress = total > 0 ? (1 - remaining / total) * 100 : 0;
  const minutes = Math.max(1, Math.round(total / 60));

  const run = (action: () => Promise<FocusInfo>) => {
    if (busy) return;
    setBusy(true);
    void action()
      .catch((error) => console.error("Bloop: focus timer failed", error))
      .finally(() => setBusy(false));
  };
  const startKind = (next: FocusKind) => {
    primeChime();
    setSelected(next);
    run(() => bridge.focusStart(next, minutesFor(settings, next)));
  };
  const chooseKind = (next: FocusKind) => {
    setSelected(next);
    if (active || focus.finished) {
      run(() => bridge.focusReset());
      setSelected(next);
    }
  };
  const start = () => {
    if (focus.finished) {
      startKind(kind === "focus" ? "short" : "focus");
    } else if (!focus.running) {
      if (focus.remaining_secs !== focus.total_secs) {
        primeChime();
        run(() => bridge.focusResume());
      } else {
        startKind(kind);
      }
    }
  };
  const toggleRadio = (radio: RadioInfo) => {
    if (radioBusy || !radio.available) return;
    setRadioBusy(radio.kind);
    setRadioError(null);
    void bridge
      .setRadio(radio.kind, radio.state !== "on")
      .then((list) => setRadios(list))
      .catch((error) => setRadioError(error instanceof Error ? error.message : String(error)))
      .finally(() => setRadioBusy(null));
  };
  const wifi = radios.find((r) => r.kind === "wifi");
  const bluetooth = radios.find((r) => r.kind === "bluetooth");
  const micMuted = devices.mic_muted === true;
  const hasTrack = media.has_session && media.title.trim().length > 0;

  return (
    <div className="view view--focus">
      <section className="focus-timer card" data-kind={kind} data-running={focus.running}>
        <header className="focus-timer__head">
          <span className="eyebrow">{focus.finished ? "Phase complete" : focus.running ? "Counting down" : "Focus timer"}</span>
          <div className="segmented focus-modes" role="group" aria-label="Timer mode">
            {KINDS.map((entry) => (
              <button
                key={entry.id}
                type="button"
                aria-pressed={kind === entry.id}
                onClick={() => chooseKind(entry.id)}
              >
                {entry.label}
              </button>
            ))}
          </div>
        </header>
        <div className="focus-timer__clock" aria-live="off">{clock(remaining)}</div>
        <p className="focus-timer__hint">
          {focus.finished
            ? kind === "focus"
              ? "Focus session done — take a break."
              : "Break is over — ready to focus again?"
            : focus.running
              ? `${KINDS.find((k) => k.id === kind)?.label} · ${minutes} min · keeps running while Bloop is collapsed`
              : "Pick a mode and start. Bloop chimes when the phase ends."}
        </p>
        <div className="progress focus-progress">
          <div className="progress__bar">
            <span className="progress__fill" style={{ width: `${progress}%` }} />
          </div>
        </div>
        <div className="focus-timer__actions">
          {focus.running ? (
            <button type="button" className="btn btn--primary" disabled={busy} onClick={() => run(() => bridge.focusPause())}>
              <Icon name="pause" size={14} /> Pause
            </button>
          ) : (
            <button type="button" className="btn btn--primary" disabled={busy} onClick={start}>
              <Icon name="play" size={14} /> {focus.finished ? (kind === "focus" ? "Start break" : "Start focus") : focus.remaining_secs !== focus.total_secs ? "Resume" : "Start"}
            </button>
          )}
          <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => run(() => bridge.focusReset())}>
            <Icon name="reset" size={14} /> Reset
          </button>
          <span className="focus-timer__done">{focus.completed} focus {focus.completed === 1 ? "session" : "sessions"} done</span>
        </div>
      </section>

      <div className="focus-side">
        <section className="focus-quick card">
          <div className="home-now__head">
            <span className="eyebrow">Quick toggles</span>
            {network.available && (
              <span className="focus-net" title={network.ssid ? `Connected to ${network.ssid}` : "Wired connection"}>
                <Icon name={network.is_wifi ? "wifi" : "activity"} size={12} />
                {network.is_wifi ? "Wi-Fi" : "Ethernet"} · {network.signal != null ? `${network.signal}%` : "Connected"}
              </span>
            )}
          </div>
          <div className="focus-toggles">
            <QuickToggle icon="wifi" label="Wi-Fi" on={wifi?.state === "on"} disabled={!wifi || !wifi.available || radioBusy === "wifi"} note={wifi ? (wifi.state === "disabled" ? "Disabled in Windows" : wifi.state === "on" ? "On" : "Off") : "Not found"} onClick={() => wifi && toggleRadio(wifi)} />
            <QuickToggle icon="bluetooth" label="Bluetooth" on={bluetooth?.state === "on"} disabled={!bluetooth || !bluetooth.available || radioBusy === "bluetooth"} note={bluetooth ? (bluetooth.state === "disabled" ? "Disabled in Windows" : bluetooth.state === "on" ? "On" : "Off") : "Not found"} onClick={() => bluetooth && toggleRadio(bluetooth)} />
            <QuickToggle icon={micMuted ? "micOff" : "mic"} label="Microphone" on={!micMuted && devices.mic_muted !== null} disabled={devices.mic_muted === null} note={devices.mic_muted === null ? "Unavailable" : micMuted ? "Muted" : "Live"} onClick={() => onMicMuted(!micMuted)} />
            <QuickToggle icon={media.playing ? "pause" : "play"} label="Playback" on={media.playing} disabled={!hasTrack} note={media.playing ? "Playing" : hasTrack ? "Paused" : "Nothing playing"} onClick={() => onControl("toggle")} />
            <QuickToggle icon="pin" label="Stay visible" on={settings.compact_pinned} note={settings.compact_pinned ? "Pinned" : "Hover only"} onClick={() => onSettings({ compact_pinned: !settings.compact_pinned })} />
            <QuickToggle icon={settings.compact_locked ? "lock" : "lockOpen"} label="Lock pill" on={settings.compact_locked} note={settings.compact_locked ? "Click-through" : "Clickable"} onClick={() => onSettings({ compact_locked: !settings.compact_locked })} />
          </div>
          {network.available && (
            <div className="quick-toggle quick-toggle--net" data-on="true" title={network.ssid || "Wired connection"}>
              <span className="quick-toggle__icon"><Icon name={network.is_wifi ? "wifi" : "activity"} size={15} /></span>
              <span className="quick-toggle__copy">
                <span className="quick-toggle__label">{network.ssid || "Ethernet"}</span>
                <span className="quick-toggle__note">↓ {formatRate(network.down_bps)} · ↑ {formatRate(network.up_bps)}</span>
              </span>
            </div>
          )}
          {radioError && <p className="focus-error" role="alert">{radioError}</p>}
        </section>

        <section className="focus-lengths card">
          <div className="home-now__head">
            <span className="eyebrow">Phase lengths</span>
            <label className="focus-sound">
              <input type="checkbox" checked={settings.focus_sound} onChange={(e) => onSettings({ focus_sound: e.target.checked })} />
              Chime
            </label>
          </div>
          <div className="focus-lengths__grid">
            {KINDS.map((entry) => {
              const key = entry.id === "focus" ? "focus_minutes" : entry.id === "short" ? "short_break_minutes" : "long_break_minutes";
              return (
                <label key={entry.id} className="focus-length">
                  <span>{entry.label}</span>
                  <span className="focus-length__input">
                    <input
                      type="number"
                      min={1}
                      max={180}
                      value={minutesFor(settings, entry.id)}
                      onChange={(e) => {
                        const value = Math.round(Number(e.target.value));
                        if (Number.isFinite(value)) onSettings({ [key]: Math.max(1, Math.min(180, value)) } as Partial<BloopSettings>);
                      }}
                    />
                    <em>min</em>
                  </span>
                </label>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}

function QuickToggle({ icon, label, note, on, disabled, onClick }: { icon: Parameters<typeof Icon>[0]["name"]; label: string; note: string; on: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" className="quick-toggle" data-on={on} aria-pressed={on} disabled={disabled} onClick={onClick}>
      <span className="quick-toggle__icon"><Icon name={icon} size={15} /></span>
      <span className="quick-toggle__copy">
        <span className="quick-toggle__label">{label}</span>
        <span className="quick-toggle__note">{note}</span>
      </span>
    </button>
  );
}
