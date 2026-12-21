import { useMemo, useRef, useState, type FormEvent } from "react";

import { useNow } from "../../hooks/useNow";
import type { BloopSettings, CalendarNote } from "../../services/bridge";
import { Icon } from "../icons";

const WEEKDAYS_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const WEEKDAYS_LONG = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const MAX_NOTES = 300;
const MAX_NOTE_LENGTH = 160;

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function toKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function fromKey(key: string): Date {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, (month || 1) - 1, day || 1);
}

/** Days since the Unix epoch in local calendar terms (DST-safe). */
function dayIndex(date: Date): number {
  return Math.round(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000,
  );
}

function relativeLabel(selected: Date, today: Date): string {
  const diff = dayIndex(selected) - dayIndex(today);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  if (diff > 0) return `In ${diff} days`;
  return `${-diff} days ago`;
}

function isoWeek(date: Date): number {
  const target = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const weekday = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - weekday);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  return Math.ceil(((target.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
}

function dayOfYear(date: Date): number {
  const start = new Date(date.getFullYear(), 0, 1);
  return dayIndex(date) - dayIndex(start) + 1;
}

function daysInYear(year: number): number {
  return dayIndex(new Date(year + 1, 0, 1)) - dayIndex(new Date(year, 0, 1));
}

interface IndexedNote {
  note: CalendarNote;
  index: number;
}

interface CalendarPanelProps {
  settings: BloopSettings;
  onSettings: (patch: Partial<BloopSettings>) => void;
}

/** Calendar tab: local month grid, day facts and locally saved notes. */
export function CalendarPanel({ settings, onSettings }: CalendarPanelProps) {
  const now = useNow(30_000);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayKey = toKey(today);

  const [view, setView] = useState(() => ({
    year: now.getFullYear(),
    month: now.getMonth(),
  }));
  const [selectedKey, setSelectedKey] = useState(todayKey);
  const [draft, setDraft] = useState("");
  const [limitMessage, setLimitMessage] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const notesByDate = new Map<string, IndexedNote[]>();
  settings.calendar_notes.forEach((note, index) => {
    const list = notesByDate.get(note.date);
    if (list) list.push({ note, index });
    else notesByDate.set(note.date, [{ note, index }]);
  });

  const cells = useMemo(() => {
    const first = new Date(view.year, view.month, 1);
    const offset = (first.getDay() + 6) % 7; // Monday-first grid
    return Array.from({ length: 42 }, (_, index) => {
      return new Date(view.year, view.month, 1 - offset + index);
    });
  }, [view.year, view.month]);

  const selectedDate = fromKey(selectedKey);
  const selectedNotes = notesByDate.get(selectedKey) ?? [];
  const selectedLabel = `${WEEKDAYS_LONG[(selectedDate.getDay() + 6) % 7]}, ${selectedDate.getDate()} ${MONTHS[selectedDate.getMonth()]} ${selectedDate.getFullYear()}`;
  const relative = relativeLabel(selectedDate, today);
  const isToday = selectedKey === todayKey;

  const selectedDoy = dayOfYear(selectedDate);
  const selectedYearDays = daysInYear(selectedDate.getFullYear());
  const monthNoteCount = settings.calendar_notes.filter((note) => {
    const date = fromKey(note.date);
    return date.getFullYear() === view.year && date.getMonth() === view.month;
  }).length;
  const thisMonthDays = new Date(view.year, view.month + 1, 0).getDate();
  const atLimit = settings.calendar_notes.length >= MAX_NOTES;

  const shiftMonth = (delta: number) => {
    setView((previous) => {
      const next = new Date(previous.year, previous.month + delta, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  };

  const goToday = () => {
    setView({ year: today.getFullYear(), month: today.getMonth() });
    setSelectedKey(todayKey);
  };

  const selectDay = (cell: Date) => {
    setSelectedKey(toKey(cell));
    if (cell.getMonth() !== view.month || cell.getFullYear() !== view.year) {
      setView({ year: cell.getFullYear(), month: cell.getMonth() });
    }
    setLimitMessage(null);
    inputRef.current?.focus();
  };

  const addNote = (event?: FormEvent) => {
    event?.preventDefault();
    const text = draft.trim().slice(0, MAX_NOTE_LENGTH);
    if (!text) return;
    if (settings.calendar_notes.length >= MAX_NOTES) {
      setLimitMessage(
        `Bloop stores up to ${MAX_NOTES} notes. Delete one before adding another.`,
      );
      return;
    }
    onSettings({
      calendar_notes: [...settings.calendar_notes, { date: selectedKey, text }],
    });
    setDraft("");
    setLimitMessage(null);
  };

  const deleteNote = (index: number) => {
    onSettings({
      calendar_notes: settings.calendar_notes.filter((_, noteIndex) => noteIndex !== index),
    });
    setLimitMessage(null);
  };

  return (
    <div className="view view--calendar">
      <div className="cal-layout">
        <section className="cal-card card" aria-label="Month calendar">
          <header className="cal-head">
            <div className="cal-head__title">
              <span className="cal-month">
                {MONTHS[view.month]} {view.year}
              </span>
              <span className="cal-month__sub">
                {monthNoteCount === 0
                  ? "No notes this month"
                  : `${monthNoteCount} ${monthNoteCount === 1 ? "note" : "notes"} this month`}
              </span>
            </div>
            <div className="cal-nav">
              <button
                type="button"
                className="icon-btn icon-btn--sm"
                aria-label="Previous month"
                title="Previous month"
                onClick={() => shiftMonth(-1)}
              >
                <Icon name="chevronLeft" size={16} />
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--xs"
                onClick={goToday}
                disabled={isToday && view.month === today.getMonth() && view.year === today.getFullYear()}
              >
                Today
              </button>
              <button
                type="button"
                className="icon-btn icon-btn--sm"
                aria-label="Next month"
                title="Next month"
                onClick={() => shiftMonth(1)}
              >
                <Icon name="chevronRight" size={16} />
              </button>
            </div>
          </header>

          <div className="cal-weekdays" aria-hidden="true">
            {WEEKDAYS_SHORT.map((day) => (
              <span key={day}>{day}</span>
            ))}
          </div>

          <div className="cal-grid" role="grid" aria-label={`${MONTHS[view.month]} ${view.year}`}>
            {cells.map((cell) => {
              const key = toKey(cell);
              const outside = cell.getMonth() !== view.month;
              const selected = key === selectedKey;
              const isTodayCell = key === todayKey;
              const hasNote = notesByDate.has(key);
              return (
                <button
                  key={key}
                  type="button"
                  role="gridcell"
                  className="cal-day"
                  data-outside={outside}
                  data-today={isTodayCell}
                  data-selected={selected}
                  aria-pressed={selected}
                  aria-current={isTodayCell ? "date" : undefined}
                  aria-label={`${WEEKDAYS_LONG[(cell.getDay() + 6) % 7]} ${cell.getDate()} ${MONTHS[cell.getMonth()]} ${cell.getFullYear()}${isTodayCell ? ", today" : ""}${hasNote ? ", has notes" : ""}`}
                  onClick={() => selectDay(cell)}
                >
                  <span className="cal-day__num">{cell.getDate()}</span>
                  {hasNote && <span className="cal-day__dot" aria-hidden="true" />}
                </button>
              );
            })}
          </div>

          <footer className="cal-foot">
            <span>
              {MONTHS[view.month]} has {thisMonthDays} days
            </span>
            <span className="cal-foot__dot" aria-hidden="true" />
            <span>Notes are stored only on this PC</span>
          </footer>
        </section>

        <aside className="day-panel card" aria-label="Selected day">
          <div className="day-head">
            <div className="day-head__copy">
              <span className="eyebrow">{relative}</span>
              <h2 className="day-title">{selectedLabel}</h2>
            </div>
            <span className="pill pill--muted">
              {selectedNotes.length} {selectedNotes.length === 1 ? "note" : "notes"}
            </span>
          </div>

          <div className="notes-list">
            {selectedNotes.length === 0 ? (
              <p className="notes-empty">
                Nothing planned for this day yet. Add a short note below — it stays in Bloop's
                local settings on this PC.
              </p>
            ) : (
              selectedNotes.map(({ note, index }) => (
                <div className="note-item" key={`${index}-${note.text}`}>
                  <span className="note-item__text">{note.text}</span>
                  <button
                    type="button"
                    className="note-item__del"
                    aria-label={`Delete note: ${note.text}`}
                    title="Delete note"
                    onClick={() => deleteNote(index)}
                  >
                    <Icon name="trash" size={14} />
                  </button>
                </div>
              ))
            )}
          </div>

          <form className="note-form" onSubmit={addNote}>
            <input
              ref={inputRef}
              className="text-input"
              type="text"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Add a note for this day…"
              aria-label="New note"
              maxLength={MAX_NOTE_LENGTH}
              autoComplete="off"
            />
            <button
              type="submit"
              className="btn btn--primary btn--sm"
              disabled={!draft.trim() || atLimit}
            >
              <Icon name="plus" size={14} /> Add
            </button>
          </form>
          {limitMessage && <p className="form-hint form-hint--warn">{limitMessage}</p>}
          {!limitMessage && draft.length > 0 && (
            <p className="form-hint">
              {draft.length}/{MAX_NOTE_LENGTH} characters
            </p>
          )}

          <div className="day-facts">
            <div className="day-fact">
              <span>Week</span>
              <strong>{isoWeek(selectedDate)}</strong>
            </div>
            <div className="day-fact">
              <span>Day of year</span>
              <strong>
                {selectedDoy} / {selectedYearDays}
              </strong>
            </div>
            <div className="day-fact">
              <span>Days left</span>
              <strong>{selectedYearDays - selectedDoy}</strong>
            </div>
          </div>
        </aside>
      </div>
      <p className="footnote">
        Month grid and notes live entirely on this PC. No Outlook, Google or Microsoft account is
        connected.
      </p>
    </div>
  );
}
