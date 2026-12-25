import { useState } from "react";
import type { BloopState, TCTabId } from "./TCPanel";
import { Orb } from "./Orb";
import { TCIcon } from "./icons";
import { bridge } from "../services/bridge";

type Props = { tab: TCTabId; b: BloopState };
export function TCSimple({ tab, b }: Props) {
  if (tab === "pulse") return <Pulse b={b} />;
  if (tab === "now") return <Now b={b} />;
  if (tab === "focus") return <Focus b={b} />;
  if (tab === "modes") return <Modes b={b} />;
  if (tab === "privacy") return <Privacy b={b} />;
  if (tab === "notes") return <Notes b={b} />;
  if (tab === "calendar") return <Calendar b={b} />;
  return <About />;
}
function Stat({ label, value, pct }: { label: string; value: string; pct?: number }) {
  return <div className="tc-stat"><span>{label}</span><b>{value}</b>{pct != null && <i><em style={{ width: `${Math.max(4, Math.min(100, pct))}%` }} /></i>}</div>;
}
function Pulse({ b }: { b: BloopState }) {
  const h = b.hardware;
  const g = b.game;
  return (
    <div className="tc-page">
      <div className="tc-page__head"><Orb size={64} mood={g.active ? "happy" : "idle"} /><div><h1>{g.active ? g.name : "Performance"}</h1><p>{g.active ? "Game session running" : "Live hardware and frame data"}</p></div></div>
      <div className="tc-grid3">
        <Stat label="CPU" value={`${Math.round(h.cpu_percent)}%`} pct={h.cpu_percent} />
        <Stat label="Memory" value={`${Math.round(h.memory_percent)}%`} pct={h.memory_percent} />
        <Stat label="GPU" value={h.gpu_percent != null ? `${Math.round(h.gpu_percent)}%` : "—"} pct={h.gpu_percent ?? undefined} />
        <Stat label="Disk" value={`${Math.round(h.disk_percent)}%`} pct={h.disk_percent} />
        <Stat label="FPS" value={h.fps != null ? `${Math.round(h.fps)}` : "—"} />
        <Stat label="1% low" value={h.fps_low != null ? `${Math.round(h.fps_low)}` : "—"} />
      </div>
      <p className="tc-note">{h.gpu_name || "No GPU telemetry exposed"} · FPS appears only during a captured game with PresentMon enabled.</p>
    </div>
  );
}
function Row({ icon, label, value }: { icon: string; label: string; value: string }) {
  return <div className="tc-row tc-row--static"><TCIcon name={icon} size={19} /><span className="tc-row__text"><b>{label}</b><small>{value}</small></span></div>;
}
function Now({ b }: { b: BloopState }) {
  const { media, devices, network, bluetooth, battery, weather, game } = b;
  const w = weather.data;
  return (
    <div className="tc-page">
      <div className="tc-page__head"><Orb size={64} mood={media.playing ? "happy" : "idle"} /><div><h1>Right now</h1><p>What Bloop sees locally</p></div></div>
      <div className="tc-rows tc-rows--2">
        <Row icon="music" label="Media" value={media.has_session && media.title ? `${media.title} · ${media.playing ? "playing" : "paused"}` : "Nothing playing"} />
        <Row icon="camera" label="Privacy" value={`Mic ${devices.microphone ? "in use" : "free"} · Camera ${devices.camera ? "in use" : "free"}`} />
        <Row icon="bolt" label="Battery" value={battery.percent != null ? `${battery.percent}%${battery.charging ? " · charging" : ""}` : battery.ac_online ? "On AC power" : "No battery"} />
        <Row icon="live" label="Network" value={network.available ? `${network.ssid || "Connected"}${network.signal != null ? ` · ${network.signal}%` : ""}` : "Offline"} />
        <Row icon="sparkle" label="Bluetooth" value={bluetooth.length ? bluetooth.map((d) => `${d.name} ${d.percent}%`).join(" · ") : "No battery devices"} />
        <Row icon="gauge" label="Weather" value={w ? `${Math.round(w.temperatureC)}° ${w.place}` : "Loading…"} />
      </div>
      {game.active && <p className="tc-note">In game: {game.name}</p>}
    </div>
  );
}
function Focus({ b }: { b: BloopState }) {
  const f = b.focus;
  const s = b.settings;
  const [busy, setBusy] = useState(false);
  const run = (p: Promise<unknown>) => { setBusy(true); void p.catch(() => undefined).finally(() => setBusy(false)); };
  const mins = (k: typeof f.kind) => (k === "focus" ? s.focus_minutes : k === "short" ? s.short_break_minutes : s.long_break_minutes);
  const start = (k: typeof f.kind) => run(bridge.focusStart(k, mins(k)));
  const p2 = (n: number) => String(n).padStart(2, "0");
  const clock = `${p2(Math.floor(f.remaining_secs / 60))}:${p2(f.remaining_secs % 60)}`;
  return (
    <div className="tc-page tc-focus">
      <div className="tc-focus__top"><Orb size={58} mood={f.running ? "happy" : "sleepy"} /><span>{f.running ? "In focus" : "Focus timer"}</span></div>
      <div className="tc-focus__clock">{clock}</div>
      <div className="tc-seg">
        {(["focus", "short", "long"] as const).map((k) => (
          <button key={k} type="button" data-on={f.kind === k} disabled={busy} onClick={() => start(k)}>{k === "focus" ? "Focus" : k === "short" ? "Short break" : "Long break"}</button>
        ))}
      </div>
      <div className="tc-focus__actions">
        {f.running ? (
          <button type="button" className="tc-btn tc-btn--primary" disabled={busy} onClick={() => run(bridge.focusPause())}><TCIcon name="pause" size={17} /> Pause</button>
        ) : (
          <button type="button" className="tc-btn tc-btn--primary" disabled={busy} onClick={() => f.remaining_secs !== f.total_secs ? run(bridge.focusResume()) : start(f.kind)}><TCIcon name="play" size={17} /> {f.remaining_secs !== f.total_secs ? "Resume" : "Start"}</button>
        )}
        <button type="button" className="tc-btn" disabled={busy} onClick={() => run(bridge.focusReset())}><TCIcon name="refresh" size={16} /> Reset</button>
      </div>
      <p className="tc-note">{f.completed} session{f.completed === 1 ? "" : "s"} finished today · chime stays local.</p>
    </div>
  );
}
function Modes({ b }: { b: BloopState }) {
  const s = b.settings;
  const set = (p: Partial<typeof s>) => b.updateSettings(p);
  const items = [
    { label: "Stay visible", hint: "Keep the pill on screen", on: s.compact_pinned, f: () => set({ compact_pinned: !s.compact_pinned }) },
    { label: "Lock pill", hint: "Click-through overlay", on: s.compact_locked, f: () => set({ compact_locked: !s.compact_locked }) },
    { label: "Clock in pill", hint: "Show the time when compact", on: s.compact_show_clock, f: () => set({ compact_show_clock: !s.compact_show_clock }) },
    { label: "Weather in pill", hint: "Show temperature when compact", on: s.compact_show_weather, f: () => set({ compact_show_weather: !s.compact_show_weather }) },
    { label: "Focus chime", hint: "A soft local sound when a phase ends", on: s.focus_sound, f: () => set({ focus_sound: !s.focus_sound }) },
    { label: "Idle animations", hint: "Let Bloop fidget when idle", on: s.spontaneous_enabled, f: () => set({ spontaneous_enabled: !s.spontaneous_enabled }) },
  ];
  return (
    <div className="tc-page">
      <div className="tc-page__head"><Orb size={64} mood="sleepy" /><div><h1>Modes</h1><p>Quiet switches for every day</p></div></div>
      <div className="tc-rows tc-rows--2">
        {items.map((it) => (
          <button key={it.label} type="button" className="tc-row" onClick={it.f}>
            <span className="tc-row__text"><b>{it.label}</b><small>{it.hint}</small></span>
            <span className="tc-switch" data-on={it.on}><i /></span>
          </button>
        ))}
      </div>
    </div>
  );
}
function Privacy({ b }: { b: BloopState }) {
  const mic = b.devices.microphone;
  const cam = b.devices.camera;
  return (
    <div className="tc-page">
      <div className="tc-page__head"><Orb size={64} mood={mic || cam ? "surprised" : "idle"} /><div><h1>Privacy</h1><p>Camera and microphone, checked on this PC</p></div></div>
      <div className="tc-grid2">
        <div className="tc-bigcard" data-on={mic}><TCIcon name="mic" size={24} /><b>{mic ? "Microphone in use" : "Microphone is free"}</b><small>{mic ? "An app is capturing right now." : "Nothing is listening."}</small><span className="tc-pillstate" data-on={mic}>{mic ? "Live" : "Off"}</span></div>
        <div className="tc-bigcard" data-on={cam}><TCIcon name="camera" size={24} /><b>{cam ? "Camera in use" : "Camera is free"}</b><small>{cam ? "An app is capturing right now." : "Nothing is watching."}</small><span className="tc-pillstate" data-on={cam}>{cam ? "Live" : "Off"}</span></div>
      </div>
      <p className="tc-note">Read from Windows' own privacy registry. Bloop never records, stores or uploads camera or microphone frames.</p>
    </div>
  );
}
function dateKey(d: Date) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
function Notes({ b }: { b: BloopState }) {
  const [text, setText] = useState("");
  const key = dateKey(new Date());
  const notes = b.settings.calendar_notes;
  const todays = notes.filter((n) => n.date === key);
  const add = () => { const t = text.trim(); if (!t) return; b.updateSettings({ calendar_notes: [...notes, { date: key, text: t }] }); setText(""); };
  return (
    <div className="tc-page">
      <div className="tc-page__head"><Orb size={64} mood={todays.length ? "happy" : "idle"} /><div><h1>Notes</h1><p>Little things for today, stored on this PC</p></div></div>
      <div className="tc-add">
        <input className="tc-input" value={text} placeholder="Add a note for today…" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") add(); }} />
        <button type="button" className="tc-btn tc-btn--primary" onClick={add}><TCIcon name="plus" size={17} /> Add</button>
      </div>
      {todays.length ? (
        <ul className="tc-list">
          {todays.map((n, i) => (
            <li key={`${n.text}-${i}`}><span>{n.text}</span><button type="button" aria-label="Delete note" onClick={() => b.updateSettings({ calendar_notes: notes.filter((x) => x !== n) })}><TCIcon name="trash" size={16} /></button></li>
          ))}
        </ul>
      ) : <div className="tc-empty">Nothing noted for today yet.</div>}
    </div>
  );
}
function Calendar({ b }: { b: BloopState }) {
  const now = new Date();
  const [ym, setYm] = useState({ m: now.getMonth(), y: now.getFullYear() });
  const [sel, setSel] = useState(now.getDate());
  const [text, setText] = useState("");
  const { m: month, y: year } = ym;
  const first = new Date(year, month, 1).getDay();
  const days = new Date(year, month + 1, 0).getDate();
  const key = (d: number) => `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const notes = b.settings.calendar_notes;
  const dayNotes = notes.filter((n) => n.date === key(sel));
  const go = (d: number) => setYm((p) => { const t = new Date(p.y, p.m + d, 1); return { m: t.getMonth(), y: t.getFullYear() }; });
  const label = new Date(year, month, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const cells: (number | null)[] = [...Array.from({ length: (first + 6) % 7 }, () => null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const add = () => { const t = text.trim(); if (!t) return; b.updateSettings({ calendar_notes: [...notes, { date: key(sel), text: t }] }); setText(""); };
  return (
    <div className="tc-page tc-cal">
      <div className="tc-cal__grid">
        <div className="tc-cal__top"><button type="button" onClick={() => go(-1)} aria-label="Previous month"><TCIcon name="left" size={18} /></button><b>{label}</b><button type="button" onClick={() => go(1)} aria-label="Next month"><TCIcon name="right" size={18} /></button></div>
        <div className="tc-cal__days">{["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <span key={i}>{d}</span>)}</div>
        <div className="tc-cal__cells">
          {cells.map((d, i) => d === null ? <span key={`b${i}`} /> : (
            <button key={d} type="button" data-sel={d === sel} data-dot={notes.some((n) => n.date === key(d))} onClick={() => setSel(d)}>{d}</button>
          ))}
        </div>
      </div>
      <div className="tc-cal__side">
        <h1>{new Date(year, month, sel).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}</h1>
        {dayNotes.length ? <ul className="tc-list">{dayNotes.map((n, i) => <li key={i}><span>{n.text}</span><button type="button" aria-label="Delete note" onClick={() => b.updateSettings({ calendar_notes: notes.filter((x) => x !== n) })}><TCIcon name="trash" size={15} /></button></li>)}</ul> : <p className="tc-empty">No notes for this day.</p>}
        <div className="tc-add"><input className="tc-input" value={text} placeholder="Add a note…" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") add(); }} /><button type="button" className="tc-btn tc-btn--primary" onClick={add}><TCIcon name="plus" size={16} /></button></div>
      </div>
    </div>
  );
}
function About() {
  return (
    <div className="tc-page tc-about">
      <div className="tc-about__orb"><Orb size={140} mood="happy" /></div>
      <h1>Bloop</h1>
      <p>A quiet companion at the top of your Windows screen. Local-first, no account, no telemetry, no ads.</p>
      <div className="tc-grid2">
        <div className="tc-bigcard"><b>Windows 10 / 11 x64</b><small>Rust + Tauri 2 · version 0.2.0</small></div>
        <div className="tc-bigcard"><b>Network only when asked</b><small>Weather, lyrics and artwork are the only lookups.</small></div>
      </div>
      <a className="tc-link" href="https://github.com/aaryandewangan/bloopy-windows-dynamic-island" target="_blank" rel="noreferrer">github.com/aaryandewangan/bloopy-windows-dynamic-island</a>
    </div>
  );
}

