import { useCallback, useEffect, useRef, useState } from "react";
import { bridge, type BloopSettings } from "../services/bridge";
import { toCalendarEvents, type CalendarEvent } from "../services/outlookCalendar";

/** A calendar event that just entered its reminder window. */
export interface CalendarReminder {
  /** Bumps once per reminder so the toast can key animations and timers. */
  seq: number;
  /** Calendar occurrence id; one reminder per occurrence. */
  key: string;
  event: CalendarEvent;
  firedAt: number;
}

const REFRESH_MS = 5 * 60_000;
/** No link saved or the feed is not ready yet: look again soon so saving a link populates reminders on its own. */
const RETRY_MS = 30_000;
const CHECK_MS = 15_000;
/** Events further out than this wait for a later refresh. */
const HORIZON_MS = 24 * 60 * 60_000;
/** An event that started longer ago than this is not worth interrupting for. */
const GRACE_MS = 60_000;
/** Queued reminders older than this are dropped instead of piling up. */
const STALE_MS = 2 * 60_000;
/** Forget fired occurrences once their start is well in the past. */
const FORGET_AFTER_MS = 2 * 60 * 60_000;
const DEFAULT_LEAD_MINUTES = 10;

/**
 * Reads the configured ICS calendar every few minutes and raises one reminder
 * per timed occurrence when it enters the configured lead window. Reminders
 * are shown one at a time: a reminder that fires while the panel is closed
 * waits for its toast; anything behind it queues (up to the stale cutoff) and
 * is promoted when the current toast is dismissed or auto-hides.
 */
export function useCalendarReminders(settings: BloopSettings) {
  const [reminder, setReminder] = useState<CalendarReminder | null>(null);
  const reminderRef = useRef<CalendarReminder | null>(null);
  const queueRef = useRef<CalendarReminder[]>([]);
  const eventsRef = useRef<CalendarEvent[]>([]);
  const firedRef = useRef<Map<string, number>>(new Map());
  const seqRef = useRef(0);
  const checkRef = useRef<() => void>(() => undefined);

  const enabled = settings.calendar_reminders_enabled !== false;
  const icsUrl = settings.calendar_ics_url ?? "";
  const rawLead = Number(settings.calendar_reminder_minutes);
  const leadMinutes = Number.isFinite(rawLead)
    ? Math.max(1, Math.min(120, Math.round(rawLead)))
    : DEFAULT_LEAD_MINUTES;
  const leadMs = leadMinutes * 60_000;

  // Read the calendar now and every few minutes while reminders are on; saving or
  // clearing the ICS link starts a fresh read immediately.
  useEffect(() => {
    if (!enabled) {
      eventsRef.current = [];
      return;
    }
    let alive = true;
    let timer: number | undefined;
    const load = async () => {
      const now = Date.now();
      const rangeStart = now - GRACE_MS;
      const rangeEnd = now + HORIZON_MS;
      const snap = await bridge.outlookCalendarEvents(rangeStart, rangeEnd).catch(() => null);
      if (!alive) return;
      eventsRef.current = snap && snap.status === "ok" ? toCalendarEvents(snap.events) : [];
      checkRef.current();
      timer = window.setTimeout(() => void load(), snap && snap.status === "ok" ? REFRESH_MS : RETRY_MS);
    };
    void load();
    return () => {
      alive = false;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [enabled, icsUrl]);

  // Check the loaded events on a short tick and when a read finishes.
  useEffect(() => {
    if (!enabled) return;
    const check = () => {
      const now = Date.now();
      const fired = firedRef.current;
      for (const [key, startMs] of fired) {
        if (startMs + FORGET_AFTER_MS < now) fired.delete(key);
      }
      while (queueRef.current.length && queueRef.current[0].event.startMs + STALE_MS < now) {
        queueRef.current.shift();
      }
      if (reminderRef.current) return;
      const queued = queueRef.current.shift();
      if (queued) {
        reminderRef.current = queued;
        setReminder(queued);
        return;
      }
      const due = eventsRef.current
        .filter((event) => {
          if (event.allDay) return false;
          if (fired.has(event.id)) return false;
          const delta = event.startMs - now;
          return delta <= leadMs && delta >= -GRACE_MS;
        })
        .sort((a, b) => a.startMs - b.startMs);
      if (!due.length) return;
      const make = (event: CalendarEvent, seq: number): CalendarReminder => ({
        seq,
        key: event.id,
        event,
        firedAt: now,
      });
      for (const event of due) fired.set(event.id, event.startMs);
      const [first, ...rest] = due;
      queueRef.current.push(...rest.map((event) => make(event, ++seqRef.current)));
      reminderRef.current = make(first, ++seqRef.current);
      setReminder(reminderRef.current);
    };
    checkRef.current = check;
    const id = window.setInterval(check, CHECK_MS);
    return () => {
      window.clearInterval(id);
      if (checkRef.current === check) checkRef.current = () => undefined;
    };
  }, [enabled, leadMs]);

  // Turning reminders off clears the toast, queue and fired history;
  // switching back on starts with a clean slate.
  useEffect(() => {
    if (enabled) return;
    eventsRef.current = [];
    firedRef.current.clear();
    queueRef.current = [];
    reminderRef.current = null;
    setReminder(null);
  }, [enabled]);

  const dismissReminder = useCallback(() => {
    reminderRef.current = null;
    const now = Date.now();
    while (queueRef.current.length && queueRef.current[0].event.startMs + STALE_MS < now) {
      queueRef.current.shift();
    }
    const next = queueRef.current.shift() ?? null;
    reminderRef.current = next;
    setReminder(next);
  }, []);

  return { reminder, dismissReminder };
}
