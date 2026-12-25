import { useEffect, useMemo, useState } from "react";
import type { BloopState } from "./TCPanel";
import { bridge, IS_MOCK } from "../services/bridge";
import { parseGoogleIcs, type GoogleEvent } from "../services/googleCalendar";
import { TCIcon } from "./icons";

const keyOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const dateKey = (d: number, month: number, year: number) => `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const pad2 = (n: number) => String(n).padStart(2, "0");
const clock = (ms: number) => {
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};
function eventsOnDay(events: GoogleEvent[], y: number, m: number, d: number) {
  const start = new Date(y, m, d).getTime();
  const end = new Date(y, m, d + 1).getTime();
  return events.filter((e) => e.startMs < end && e.endMs > start);
}
export function TCGoogleCalendar({ b }: { b: BloopState }) {
  const s = b.settings;
  const now = new Date();
  const [ym, setYm] = useState({ m: now.getMonth(), y: now.getFullYear() });
  const [sel, setSel] = useState(now.getDate());
  const [note, setNote] = useState("");
  const [urlInput, setUrlInput] = useState(s.google_calendar_url ?? "");
  const [ics, setIcs] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [error, setError] = useState("");
  const [syncTick, setSyncTick] = useState(0);
  const { m: month, y: year } = ym;
  const url = (s.google_calendar_url ?? "").trim();
  const connected = url.length > 0;
  useEffect(() => {
    setUrlInput(s.google_calendar_url ?? "");
  }, [s.google_calendar_url]);

  useEffect(() => {
    if (!connected) {
      setIcs("");
      setStatus("idle");
      setError("");
      return;
    }
    let alive = true;
    setStatus("loading");
    setError("");
    void bridge
      .fetchGoogleCalendar(url)
      .then((text) => {
        if (!alive) return;
        setIcs(text);
        setStatus("ready");
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setStatus("error");
        setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      alive = false;
    };
  }, [connected, url, syncTick]);

  const windowStart = new Date(year, month, 1).getTime() - 7 * 86_400_000;
  const windowEnd = new Date(year, month + 1, 1).getTime() + 7 * 86_400_000;
  const events = useMemo(
    () => (ics ? parseGoogleIcs(ics, windowStart, windowEnd) : []),
    [ics, windowStart, windowEnd],
  );
  const first = new Date(year, month, 1).getDay();
  const days = new Date(year, month + 1, 0).getDate();
  const cells: (number | null)[] = [...Array.from({ length: (first + 6) % 7 }, () => null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const selKey = dateKey(sel, month, year);
  const selDate = new Date(year, month, sel);
  const dayNotes = s.calendar_notes.filter((n) => n.date === selKey);
  const dayEvents = eventsOnDay(events, year, month, sel);
  const eventDays = new Set(events.map((e) => keyOf(new Date(e.startMs))));
  const go = (delta: number) => {
    const t = new Date(year, month + delta, 1);
    setYm({ m: t.getMonth(), y: t.getFullYear() });
    setSel((d) => Math.min(d, new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate()));
  };
  const connect = () => {
    const next = urlInput.trim();
    if (!/^(https?:\/\/|webcal:\/\/)/i.test(next)) {
      setError("Paste the full Google Calendar iCal link (https://…/basic.ics).");
      setStatus("error");
      return;
    }
    void b.updateSettings({ google_calendar_url: next });
  };
  const disconnect = () => {
    setIcs("");
    setError("");
    setStatus("idle");
    setUrlInput("");
    void b.updateSettings({ google_calendar_url: "" });
  };
  const addNote = () => {
    const text = note.trim();
    if (!text) return;
    void b.updateSettings({ calendar_notes: [...s.calendar_notes, { date: selKey, text }] });
    setNote("");
  };
  const label = new Date(year, month, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  return (
    <div className="tc-page tc-cal">
      <div className="tc-cal__grid">
        <div className="tc-cal__top">
          <button type="button" onClick={() => go(-1)} aria-label="Previous month"><TCIcon name="left" size={18} /></button>
          <b>{label}</b>
          <button type="button" onClick={() => go(1)} aria-label="Next month"><TCIcon name="right" size={18} /></button>
        </div>
        <div className="tc-cal__days">{["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <span key={i}>{d}</span>)}</div>
        <div className="tc-cal__cells">
          {cells.map((d, i) => d === null ? <span key={`b${i}`} /> : (
            <button
              key={d}
              type="button"
              data-sel={d === sel}
              data-dot={s.calendar_notes.some((n) => n.date === dateKey(d, month, year))}
              data-google={eventDays.has(dateKey(d, month, year))}
              onClick={() => setSel(d)}
            >{d}</button>
          ))}
        </div>
      </div>
      <div className="tc-cal__side">
        <div className="tc-cal__selected">
          <h1>{selDate.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}</h1>
          <span>{dayEvents.length} event{dayEvents.length === 1 ? "" : "s"}</span>
        </div>
        <div className="tc-gcal">
          <div className="tc-gcal__head">
            <span className="tc-gcal__label">
              <TCIcon name="calendar" size={14} /> Google Calendar
              {IS_MOCK && connected && <em className="tc-gcal__sample">SAMPLE</em>}
            </span>
            {connected && (
              <div className="tc-gcal__tools">
                <button type="button" aria-label="Sync Google Calendar" title="Sync now" onClick={() => setSyncTick((n) => n + 1)}><TCIcon name="refresh" size={14} /></button>
                <button type="button" className="tc-link" onClick={disconnect}>Disconnect</button>
              </div>
            )}
          </div>
          {!connected ? (
            <>
              <div className="tc-gcal__form">
                <input
                  className="tc-input" value={urlInput} placeholder="Paste Google Calendar iCal link"
                  onChange={(e) => setUrlInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") connect(); }}
                />
                <button type="button" className="tc-btn tc-btn--primary" onClick={connect}>Connect</button>
              </div>
              <p className="tc-gcal__hint">Google Calendar → Settings → Integrations → Secret address in iCal format.</p>
              {status === "error" && <p className="tc-gcal__msg" data-error="true">{error}</p>}
            </>
          ) : status === "loading" ? (
            <p className="tc-gcal__msg">Syncing Google Calendar…</p>
          ) : status === "error" ? (
            <p className="tc-gcal__msg" data-error="true">{error}</p>
          ) : null}
        </div>
        {connected && status === "ready" && (
          dayEvents.length ? (
            <ul className="tc-gevents">
              {dayEvents.slice(0, 8).map((e) => (
                <li key={e.id} className="tc-gevent">
                  <span className="tc-gevent__time">{e.allDay ? "All day" : `${clock(e.startMs)}–${clock(e.endMs)}`}</span>
                  <span className="tc-gevent__body">
                    <b>{e.title}</b>
                    {(e.location || e.description) && <small>{[e.location, e.description].filter(Boolean).join(" · ").slice(0, 120)}</small>}
                  </span>
                </li>
              ))}
            </ul>
          ) : <p className="tc-empty">No Google events for this day.</p>
        )}
        <div className="tc-cal__notes">
          <span className="tc-gcal__label">Reminders</span>
          {dayNotes.length > 0 && (
            <ul className="tc-list">
              {dayNotes.map((n, i) => (
                <li key={`${n.text}-${i}`}>
                  <span>{n.text}</span>
                  <button type="button" aria-label="Delete reminder" onClick={() => void b.updateSettings({ calendar_notes: s.calendar_notes.filter((x) => x !== n) })}><TCIcon name="trash" size={15} /></button>
                </li>
              ))}
            </ul>
          )}
          <div className="tc-add">
            <input
              className="tc-input" value={note} placeholder="Add a reminder for this day…"
              onChange={(e) => setNote(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") addNote(); }}
            />
            <button type="button" className="tc-btn tc-btn--primary" onClick={addNote}><TCIcon name="plus" size={16} /></button>
          </div>
        </div>
      </div>
    </div>
  );
}

