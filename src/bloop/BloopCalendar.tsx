import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { BloopState } from "./BloopPanel";
import { bridge, IS_MOCK } from "../services/bridge";
import { meetingLabel, toCalendarEvents, type CalendarEvent, type OutlookCalendarStatus } from "../services/outlookCalendar";
import { useNow } from "../hooks/useNow";
import { BloopIcon } from "./icons";

const DAY_MS = 86_400_000;
const keyOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const dateKey = (d: number, month: number, year: number) => `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const pad2 = (n: number) => String(n).padStart(2, "0");
const clock = (ms: number) => {
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};
function eventsOnDay(events: CalendarEvent[], y: number, m: number, d: number) {
  const start = new Date(y, m, d).getTime();
  const end = new Date(y, m, d + 1).getTime();
  return events.filter((e) => e.startMs < end && e.endMs > start);
}

const REMINDER_CHOICES = [5, 10, 15, 30, 60];
/** Calendar view re-reads the configured ICS feed on this interval so new meetings appear on their own. */
const VIEW_REFRESH_MS = 5 * 60_000;
/** Mirrors `core::ics_url::MAX_ICS_URL_CHARS`. */
const MAX_ICS_URL_CHARS = 2048;

/**
 * Catches typos in a pasted ICS link before it is saved. The backend runs the
 * same checks (host, port, userinfo, `webcal://` normalisation) on save and on
 * every fetch, so this only shapes the instant error line in the form.
 */
function validateIcsLink(raw: string): string {
  if (!raw) return "Paste your calendar's private ICS link first.";
  if (raw.length > MAX_ICS_URL_CHARS) return "That calendar link is too long.";
  if (/[\s\u0000-\u001f\u007f]/.test(raw)) return "That calendar link contains spaces or control characters. Paste it on one line without spaces.";
  if (/[^\x21-\x7e]/.test(raw)) return "That calendar link contains unsupported characters. Copy the link exactly as your calendar provider shows it.";
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(raw)?.[1].toLowerCase();
  if (scheme !== "https" && scheme !== "http" && scheme !== "webcal" && scheme !== "webcals") {
    return "Calendar links must start with https://, http:// or webcal://.";
  }
  const rest = raw.slice(raw.indexOf("://") + 3).split("#")[0];
  const authority = rest.split(/[/?]/)[0];
  if (!authority) return "That calendar link has no host.";
  if (authority.includes("@")) return "That calendar link must not contain a username or password.";
  let host: string;
  if (authority.startsWith("[")) {
    const end = authority.indexOf("]");
    if (end < 0) return "That calendar link has an invalid host.";
    host = authority.slice(1, end);
  } else {
    host = authority.split(":")[0];
  }
  if (!host || /[^a-z0-9.\-:]/i.test(host)) return "That calendar link has an invalid host.";
  return "";
}

type ViewStatus = OutlookCalendarStatus | "loading";

interface ViewState {
  /** Which month window the loaded events belong to; a mismatch means "loading". */
  rangeKey: string;
  status: ViewStatus;
  events: CalendarEvent[];
  message: string;
  syncedAt: number;
}

/**
 * Calendar: month grid and selected-day list are filled from the private ICS
 * link saved in settings. With no link saved — or while the user is editing —
 * the source card shows the one-time link form. Reminders, Join buttons and
 * local notes work off the same feed.
 */
export function BloopCalendar({ b }: { b: BloopState }) {
  const s = b.settings;
  const now = useNow(30_000);
  const nowMs = now.getTime();
  const [ym, setYm] = useState(() => ({ m: now.getMonth(), y: now.getFullYear() }));
  const [sel, setSel] = useState(() => now.getDate());
  const [note, setNote] = useState("");
  const [actionError, setActionError] = useState("");
  const { m: month, y: year } = ym;

  const viewStart = useMemo(() => new Date(year, month, 1).getTime() - 7 * DAY_MS, [year, month]);
  const viewEnd = useMemo(() => new Date(year, month + 1, 1).getTime() + 7 * DAY_MS, [year, month]);
  const rangeKey = `${viewStart}:${viewEnd}`;

  const [state, setState] = useState<ViewState>({ rangeKey: "", status: "loading", events: [], message: "", syncedAt: 0 });
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const savedUrl = s.calendar_ics_url ?? "";
  const [editingLink, setEditingLink] = useState(false);
  const [linkDraft, setLinkDraft] = useState(savedUrl);
  const [linkError, setLinkError] = useState("");

  // Read the calendar whenever the visible month, the saved link or the sync tick changes.
  useEffect(() => {
    let alive = true;
    setBusy(true);
    setState((prev) => (prev.rangeKey === rangeKey ? prev : { rangeKey, status: "loading", events: [], message: "", syncedAt: 0 }));
    void bridge
      .outlookCalendarEvents(viewStart, viewEnd)
      .then((snap) => {
        if (!alive) return;
        setState({
          rangeKey,
          status: snap.status,
          events: snap.status === "ok" ? toCalendarEvents(snap.events) : [],
          message: snap.message,
          syncedAt: Date.now(),
        });
        setBusy(false);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setState({
          rangeKey,
          status: "failed",
          events: [],
          message: err instanceof Error ? err.message : String(err),
          syncedAt: Date.now(),
        });
        setBusy(false);
      });
    return () => {
      alive = false;
    };
  }, [rangeKey, viewStart, viewEnd, tick, savedUrl]);

  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), VIEW_REFRESH_MS);
    return () => window.clearInterval(id);
  }, []);

  const current: ViewState =
    state.rangeKey === rangeKey
      ? state
      : { rangeKey, status: "loading", events: [], message: "", syncedAt: 0 };

  const events = current.events;

  const dayMarks = useMemo(() => {
    const marks = new Set<string>();
    for (const e of events) marks.add(keyOf(new Date(e.startMs)));
    return marks;
  }, [events]);

  const first = new Date(year, month, 1).getDay();
  const days = new Date(year, month + 1, 0).getDate();
  const cells: (number | null)[] = [...Array.from({ length: (first + 6) % 7 }, () => null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const selKey = dateKey(sel, month, year);
  const selDate = new Date(year, month, sel);
  const dayNotes = s.calendar_notes.filter((n) => n.date === selKey);
  const dayEvents = eventsOnDay(events, year, month, sel);
  const remindersOn = s.calendar_reminders_enabled !== false;
  const leadMinutes = Number.isFinite(s.calendar_reminder_minutes) ? s.calendar_reminder_minutes : 10;
  const leadChoices = REMINDER_CHOICES.includes(leadMinutes)
    ? REMINDER_CHOICES
    : [...REMINDER_CHOICES, leadMinutes].sort((a, b) => a - b);

  const go = (delta: number) => {
    const t = new Date(year, month + delta, 1);
    setYm({ m: t.getMonth(), y: t.getFullYear() });
    setSel((d) => Math.min(d, new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate()));
    setActionError("");
  };
  const sync = () => setTick((n) => n + 1);
  const join = (meetingUrl: string) => {
    setActionError("");
    void bridge.openCalendarUrl(meetingUrl).catch((err: unknown) => {
      setActionError(err instanceof Error ? err.message : String(err));
    });
  };
  const addNote = () => {
    const text = note.trim();
    if (!text) return;
    void b.updateSettings({ calendar_notes: [...s.calendar_notes, { date: selKey, text }] });
    setNote("");
  };

  const editLink = () => {
    setLinkDraft(savedUrl);
    setLinkError("");
    setEditingLink(true);
  };
  const cancelEditLink = () => {
    setEditingLink(false);
    setLinkDraft(savedUrl);
    setLinkError("");
  };
  const saveLink = (event: FormEvent) => {
    event.preventDefault();
    const raw = linkDraft.trim();
    const problem = validateIcsLink(raw);
    if (problem) {
      setLinkError(problem);
      return;
    }
    setLinkError("");
    setEditingLink(false);
    setLinkDraft(raw);
    b.updateSettings({ calendar_ics_url: raw });
    setTick((n) => n + 1);
  };
  const removeLink = () => {
    setLinkError("");
    setEditingLink(false);
    setLinkDraft("");
    b.updateSettings({ calendar_ics_url: "" });
    setTick((n) => n + 1);
  };

  const showLinkForm = editingLink || current.status === "not_configured";
  const statusText =
    current.status === "loading"
      ? "Reading calendar…"
      : current.status === "ok"
        ? `Synced from calendar${current.syncedAt ? ` · ${clock(current.syncedAt)}` : ""}`
        : current.message || "Calendar could not be read.";
  const statusFailed = current.status === "failed" || current.status === "unavailable";
  const statusWarn = current.status === "not_configured";
  const label = new Date(year, month, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  return (
    <div className="bloop-page bloop-cal">
      <div className="bloop-cal__grid">
        <div className="bloop-cal__top">
          <button type="button" onClick={() => go(-1)} aria-label="Previous month"><BloopIcon name="left" size={18} /></button>
          <b>{label}</b>
          <button type="button" onClick={() => go(1)} aria-label="Next month"><BloopIcon name="right" size={18} /></button>
        </div>
        <div className="bloop-cal__days">{["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <span key={i}>{d}</span>)}</div>
        <div className="bloop-cal__cells">
          {cells.map((d, i) => {
            if (d === null) return <span key={`b${i}`} />;
            const k = dateKey(d, month, year);
            return (
              <button
                key={d}
                type="button"
                data-sel={d === sel}
                data-dot={s.calendar_notes.some((n) => n.date === k)}
                data-events={dayMarks.has(k) ? "true" : undefined}
                onClick={() => setSel(d)}
              >{d}</button>
            );
          })}
        </div>
      </div>
      <div className="bloop-cal__side">
        <div className="bloop-cal__selected">
          <h1>{selDate.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}</h1>
          <span>{dayEvents.length} event{dayEvents.length === 1 ? "" : "s"}</span>
        </div>
        <div className="bloop-cal__source" data-status={current.status}>
          <div className="bloop-cal__source-head">
            <span className="bloop-cal__label">
              <BloopIcon name="calendar" size={14} /> Calendar
              {IS_MOCK && current.status === "ok" && <em className="bloop-cal__sample">SAMPLE</em>}
            </span>
            <div className="bloop-cal__tools">
              {savedUrl && !showLinkForm && (
                <button type="button" className="bloop-cal__edit" title="Paste a different ICS link" onClick={editLink}>Change link</button>
              )}
              <button type="button" aria-label="Sync calendar" title="Sync now" disabled={busy} onClick={sync}>
                <BloopIcon name="refresh" size={14} />
              </button>
            </div>
          </div>
          <p className="bloop-cal__msg" data-error={statusFailed ? "true" : undefined} data-state={statusWarn ? "warn" : undefined}>
            {statusText}
          </p>
          {showLinkForm && (
            <form className="bloop-cal__link" onSubmit={saveLink} noValidate>
              <label className="bloop-cal__linklabel" htmlFor="bloop-cal-ics-url">Private ICS link</label>
              <input
                id="bloop-cal-ics-url"
                className="bloop-input bloop-cal__linkinput"
                type="url"
                inputMode="url"
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                value={linkDraft}
                placeholder="https://calendar.google.com/calendar/ical/…/basic.ics"
                aria-invalid={linkError ? true : undefined}
                onChange={(e) => { setLinkDraft(e.target.value); if (linkError) setLinkError(""); }}
              />
              <p className="bloop-cal__hint">
                Google Calendar: Settings → <b>Secret address in iCal format</b>. Outlook.com: Settings → Calendar → Shared calendars → <b>Publish a calendar</b>. Anyone with the link can read the calendar, so keep it private.
              </p>
              {linkError && <p className="bloop-cal__msg" data-error="true" role="alert">{linkError}</p>}
              <div className="bloop-cal__linkactions">
                <button type="submit" className="bloop-btn bloop-btn--primary">Save link</button>
                {savedUrl && <button type="button" className="bloop-btn bloop-cal__linkcancel" onClick={cancelEditLink}>Cancel</button>}
                {savedUrl && <button type="button" className="bloop-btn bloop-cal__linkremove" onClick={removeLink}>Remove link</button>}
              </div>
            </form>
          )}
        </div>
        {current.status === "ok" && (
          dayEvents.length ? (
            <ul className="bloop-gevents">
              {dayEvents.slice(0, 10).map((e) => (
                <li
                  key={e.id}
                  className="bloop-gevent"
                  data-live={!e.allDay && e.endMs > nowMs && e.startMs - nowMs < 3_600_000 ? "true" : undefined}
                >
                  <span className="bloop-gevent__time">{e.allDay ? "All day" : `${clock(e.startMs)}–${clock(e.endMs)}`}</span>
                  <span className="bloop-gevent__body">
                    <b>{e.title}</b>
                    <small>
                      {[e.location, e.description].filter(Boolean).join(" · ").slice(0, 120) || meetingLabel(e.meetingUrl)}
                    </small>
                  </span>
                  {e.meetingUrl && (
                    <button
                      type="button"
                      className="bloop-gevent__join"
                      title={`Join ${meetingLabel(e.meetingUrl)}`}
                      onClick={() => join(e.meetingUrl)}
                    >
                      <BloopIcon name="live" size={13} /> Join
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="bloop-empty">No events for this day.</p>
          )
        )}
        {actionError && <p className="bloop-cal__msg" data-error="true">{actionError}</p>}
        <div className="bloop-cal__notes">
          <span className="bloop-cal__label">Reminders</span>
          <div className="bloop-cal__remind">
            <label>
              <input
                type="checkbox"
                checked={remindersOn}
                onChange={(e) => void b.updateSettings({ calendar_reminders_enabled: e.target.checked })}
              />
              Alert me before events
            </label>
            <select
              aria-label="Reminder lead time"
              value={leadMinutes}
              disabled={!remindersOn}
              onChange={(e) => void b.updateSettings({ calendar_reminder_minutes: Number(e.target.value) })}
            >
              {leadChoices.map((minutes) => <option key={minutes} value={minutes}>{minutes} min before</option>)}
            </select>
          </div>
          {dayNotes.length > 0 && (
            <ul className="bloop-list">
              {dayNotes.map((n, i) => (
                <li key={`${n.text}-${i}`}>
                  <span>{n.text}</span>
                  <button type="button" aria-label="Delete reminder" onClick={() => void b.updateSettings({ calendar_notes: s.calendar_notes.filter((x) => x !== n) })}><BloopIcon name="trash" size={15} /></button>
                </li>
              ))}
            </ul>
          )}
          <div className="bloop-add">
            <input
              className="bloop-input" value={note} placeholder="Add a reminder for this day…"
              onChange={(e) => setNote(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") addNote(); }}
            />
            <button type="button" className="bloop-btn bloop-btn--primary" onClick={addNote}><BloopIcon name="plus" size={16} /></button>
          </div>
        </div>
      </div>
    </div>
  );
}
