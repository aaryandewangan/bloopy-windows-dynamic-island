/**
 * Calendar types and normalisation. Events arrive from the Rust command
 * `outlook_calendar_events`, which fetches and expands the private ICS
 * subscription link saved in settings (Google Calendar "Secret address in
 * iCal format", Outlook.com published calendar, ...).
 */

/** One meeting occurrence exactly as the backend returns it (camelCase). */
export interface OutlookRawEvent {
  id: string;
  title: string;
  startMs: number;
  endMs: number;
  allDay: boolean;
  location: string;
  body: string;
}

/**
 * `ok` carries events. `not_configured` means no valid ICS link is saved yet
 * (the UI shows the link form); `unavailable`/`failed` are fetch, parse or
 * environment errors with a message meant to be shown as-is.
 */
export type OutlookCalendarStatus = "ok" | "not_configured" | "unavailable" | "failed";

/** Mirrors `commands::outlook_calendar::OutlookCalendarSnapshot`. */
export interface OutlookCalendarSnapshot {
  status: OutlookCalendarStatus;
  events: OutlookRawEvent[];
  message: string;
}

/** Calendar event shape the UI and reminder hook consume. */
export interface CalendarEvent {
  id: string;
  title: string;
  startMs: number;
  endMs: number;
  allDay: boolean;
  location: string;
  description: string;
  /** Join link for Teams / Zoom / Google Meet / Webex / Skype, or "" when none. */
  meetingUrl: string;
}

/** Conference hosts we can offer a direct Join button for. */
const MEETING_HOSTS: Array<{ label: string; pattern: RegExp }> = [
  { label: "Microsoft Teams", pattern: /(^|\.)(teams\.microsoft\.com|teams\.live\.com|teams\.cloud\.microsoft|teams\.microsoft\.us)$/i },
  { label: "Zoom", pattern: /(^|\.)(zoom\.us|zoomgov\.com)$/i },
  { label: "Google Meet", pattern: /^meet\.google\.com$/i },
  { label: "Webex", pattern: /(^|\.)webex\.com$/i },
  { label: "Skype", pattern: /(^|\.)(skype\.com|skype\.me)$/i },
];
const URL_IN_TEXT = /https?:\/\/[^\s<>"']+/gi;
const BARE_MEETING_URL = /(?:www\.)?(?:meet\.google\.com|teams\.microsoft\.com|teams\.live\.com|zoom\.us|[\w-]+\.zoom\.us|[\w-]+\.webex\.com)\/[^\s<>"']+/i;
const MAX_DESCRIPTION_CHARS = 4000;

/** Friendly provider name for a meeting URL ("Microsoft Teams", "Zoom", ...). */
export function meetingLabel(url: string): string {
  if (!url) return "";
  try {
    const host = new URL(url).hostname.toLowerCase();
    return MEETING_HOSTS.find((entry) => entry.pattern.test(host))?.label ?? "Meeting";
  } catch {
    return "Meeting";
  }
}

/** Normalises one candidate string into a known conference URL, or "". */
function normalizeMeetingUrl(raw: string): string {
  let candidate = raw.trim().replace(/^[<("'\[]+/, "").replace(/[>)"'.,;:!\]]+$/, "");
  candidate = candidate.replace(/&amp;/gi, "&");
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)) {
    if (/^(?:www\.)?(?:meet\.google\.com|teams\.microsoft\.com|teams\.live\.com|[\w-]+\.webex\.com)\//i.test(candidate)) {
      candidate = `https://${candidate}`;
    } else {
      return "";
    }
  }
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return "";
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return "";
  const host = url.hostname.toLowerCase();
  if (!MEETING_HOSTS.some((entry) => entry.pattern.test(host))) return "";
  return url.toString();
}

/** Finds the first known conference URL inside free text (event location or body). */
export function findMeetingUrl(text: string): string {
  if (!text) return "";
  for (const match of text.match(URL_IN_TEXT) ?? []) {
    const normalized = normalizeMeetingUrl(match);
    if (normalized) return normalized;
  }
  const bare = BARE_MEETING_URL.exec(text);
  return bare ? normalizeMeetingUrl(bare[0]) : "";
}

function cleanText(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/\s+/g, " ").trim();
}

/**
 * Turns the backend's raw appointments into UI events: validates ranges,
 * whitespace-normalises text, finds Join links in the location and body, and
 * sorts by start time. Recurring events already arrive expanded.
 */
export function toCalendarEvents(raw: OutlookRawEvent[]): CalendarEvent[] {
  const events: CalendarEvent[] = [];
  if (!Array.isArray(raw)) return events;
  for (const item of raw) {
    if (!item || typeof item.id !== "string" || !item.id.trim()) continue;
    const startMs = Number(item.startMs);
    const endMs = Number(item.endMs);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) continue;
    const title = cleanText(item.title) || "(No title)";
    const location = cleanText(item.location).slice(0, 300);
    const description = cleanText(item.body).slice(0, MAX_DESCRIPTION_CHARS);
    const meetingUrl = findMeetingUrl(location) || findMeetingUrl(description);
    events.push({
      id: item.id.trim(),
      title,
      startMs,
      endMs: endMs >= startMs ? endMs : startMs,
      allDay: Boolean(item.allDay),
      location,
      description,
      meetingUrl,
    });
  }
  events.sort((a, b) => a.startMs - b.startMs || a.title.localeCompare(b.title));
  return events;
}
