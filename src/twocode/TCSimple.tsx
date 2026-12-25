import { useState } from "react";
import type { BloopState, TCTabId } from "./TCPanel";
import { Orb } from "./Orb";
import { TCIcon } from "./icons";
import { Performance } from "./TCPerf";

type Props = { tab: TCTabId; b: BloopState };
export function TCSimple({ tab, b }: Props) {
  if (tab === "performance") return <Performance b={b} />;
  if (tab === "privacy") return <Privacy b={b} />;
  if (tab === "notes") return <Notes b={b} />;
  if (tab === "calendar") return <Calendar b={b} />;
  return <About />;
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

