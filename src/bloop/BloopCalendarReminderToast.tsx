import { useEffect, useState } from "react";
import type { BloopState, BloopTabId } from "./BloopPanel";
import { useNow } from "../hooks/useNow";
import { bridge } from "../services/bridge";
import { meetingLabel } from "../services/outlookCalendar";
import { BloopIcon } from "./icons";

/** How long a calendar reminder floats above the panel; hovering pauses it. */
export const CALENDAR_REMINDER_VISIBLE_MS = 12_000;

const pad2 = (n: number) => String(n).padStart(2, "0");
const clock = (ms: number) => {
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

function whenText(startMs: number, nowMs: number): string {
  const delta = startMs - nowMs;
  if (delta <= 0) return "Starting now";
  const minutes = Math.max(1, Math.ceil(delta / 60_000));
  if (minutes < 60) return `Starts in ${minutes} min · ${clock(startMs)}`;
  return `Starts at ${clock(startMs)}`;
}

/**
 * Event reminder toast mounted once in BloopPanel. One reminder is held at a
 * time by the hook; dismissing it or letting the timer run out releases the
 * next due event.
 */
export function BloopCalendarReminderToast({ b, onOpenTab }: { b: BloopState; onOpenTab: (tab: BloopTabId) => void }) {
  const reminder = b.calendarReminder;
  const now = useNow(15_000);
  const [paused, setPaused] = useState(false);
  const dismiss = b.dismissCalendarReminder;
  const seq = reminder?.seq ?? 0;

  // A queued reminder promoted under the cursor starts unpaused.
  useEffect(() => setPaused(false), [seq]);

  useEffect(() => {
    if (!reminder || paused) return;
    const timer = window.setTimeout(() => dismiss(), CALENDAR_REMINDER_VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [reminder, paused, dismiss]);

  const event = reminder?.event;
  const provider = "Calendar";
  const meetingName = event?.meetingUrl ? meetingLabel(event.meetingUrl) : "";

  const join = () => {
    if (event?.meetingUrl) {
      void bridge.openCalendarUrl(event.meetingUrl).catch((error) => {
        console.error("Bloop: could not open the meeting link", error);
      });
    }
    dismiss();
  };
  const openCalendar = () => {
    onOpenTab("calendar");
    dismiss();
  };

  return (
    <div className="bloop-notice-slot" role="status" aria-live="polite" aria-atomic="true">
      {reminder && event && (
        <div
          key={reminder.seq}
          className="bloop-notice"
          data-kind="calendar-reminder"
          data-glass={b.settings.surface_style === "glass"}
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
        >
          <span className="bloop-notice__badge" aria-hidden="true"><BloopIcon name="calendar" size={16} /></span>
          <button type="button" className="bloop-notice__copy" onClick={openCalendar} title="Open calendar">
            <span className="bloop-notice__app">{provider} · {whenText(event.startMs, now.getTime())}</span>
            <span className="bloop-notice__title">{event.title}</span>
          </button>
          <span className="bloop-notice__actions">
            {event.meetingUrl && (
              <button type="button" className="bloop-notice__open" onClick={join} title={`Join ${meetingName}`}>Join</button>
            )}
            <button type="button" className="bloop-notice__x" aria-label="Dismiss reminder" title="Dismiss" onClick={dismiss}>
              <BloopIcon name="close" size={14} />
            </button>
          </span>
        </div>
      )}
    </div>
  );
}
