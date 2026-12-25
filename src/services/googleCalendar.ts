export interface GoogleEvent {
  id: string;
  title: string;
  startMs: number;
  endMs: number;
  allDay: boolean;
  location: string;
  description: string;
}

const DAY_MS = 86_400_000;
const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
function unfold(ics: string) {
  return ics.replace(/\r\n[ \t]/g, "").replace(/\n[ \t]/g, "").split(/\r?\n/);
}
function clean(v: string) {
  return v.replace(/\\n/gi, "\n").replace(/\\,/g, ",").replace(/\\;/g, ";").replace(/\\\\/g, "\\").trim();
}
function parseProp(line: string) {
  const colon = line.indexOf(":");
  if (colon < 0) return null;
  const left = line.slice(0, colon);
  const value = line.slice(colon + 1);
  const parts = left.split(";");
  const name = parts[0].toUpperCase();
  const params: Record<string, string> = {};
  for (const part of parts.slice(1)) {
    const eq = part.indexOf("=");
    if (eq > 0) params[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1);
  }
  return { name, params, value };
}
function tzOffset(utcMs: number, tz: string) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hour12: false, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
  const p: Record<string, number> = {};
  for (const part of fmt.formatToParts(new Date(utcMs))) {
    if (part.type !== "literal") p[part.type] = Number(part.value);
  }
  const hour = p.hour === 24 ? 0 : p.hour;
  return Date.UTC(p.year, p.month - 1, p.day, hour, p.minute, p.second) - utcMs;
}
function parseIcsDate(value: string, tzid?: string): { ms: number; allDay: boolean } | null {
  const v = value.trim();
  const d = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  if (d) return { ms: new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3])).getTime(), allDay: true };
  const t = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(v);
  if (!t) return null;
  const [y, mo, day, h, mi, s] = [t[1], t[2], t[3], t[4], t[5], t[6]].map(Number);
  if (t[7] === "Z") return { ms: Date.UTC(y, mo - 1, day, h, mi, s), allDay: false };
  if (tzid) {
    try {
      const guess = Date.UTC(y, mo - 1, day, h, mi, s);
      const ms = guess - tzOffset(guess - tzOffset(guess, tzid), tzid);
      return { ms, allDay: false };
    } catch {
      /* fall through to local time */
    }
  }
  return { ms: new Date(y, mo - 1, day, h, mi, s).getTime(), allDay: false };
}
function expandOccurrences(
  startMs: number,
  duration: number,
  rule: string,
  rangeStart: number,
  rangeEnd: number,
): number[] {
  const p: Record<string, string> = {};
  for (const part of rule.split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0) p[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1);
  }
  const freq = p.FREQ;
  const interval = Math.max(1, Number(p.INTERVAL ?? 1) || 1);
  const count = p.COUNT ? Number(p.COUNT) : null;
  const parsedUntil = p.UNTIL ? parseIcsDate(p.UNTIL) : null;
  const until = parsedUntil ? parsedUntil.ms + (parsedUntil.allDay ? DAY_MS - 1 : 0) : null;
  const out: number[] = [];
  const startDate = new Date(startMs);
  const base = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate(), startDate.getHours(), startDate.getMinutes(), startDate.getSeconds());
  let generated = 0;
  const add = (ms: number) => {
    generated++;
    if (count != null && generated > count) return false;
    if (until != null && ms > until) return false;
    if (ms >= startMs && ms + duration > rangeStart && ms <= rangeEnd + DAY_MS) out.push(ms);
    return true;
  };
  const stop = (ms: number) => (until != null && ms > until) || (ms > rangeEnd + DAY_MS + duration) || generated > 2000 || out.length > 120;
  if (freq === "DAILY") {
    for (let i = 0; i < 2000; i++) {
      const d = new Date(startMs);
      d.setDate(base.getDate() + i * interval * 1);
      const ms = d.getTime();
      if (stop(ms) || !add(ms)) break;
    }
  }
  if (freq === "WEEKLY") {
    const startWd = (startDate.getDay() + 6) % 7;
    const monday = new Date(startMs);
    monday.setDate(startDate.getDate() - startWd);
    const days = (p.BYDAY ?? "")
      .split(",")
      .map((s) => {
        const m = /^(?:[+-]?\d)?(SU|MO|TU|WE|TH|FR|SA)$/.exec(s.trim());
        return m ? (WEEKDAYS.indexOf(m[1]) + 6) % 7 : -1;
      })
      .filter((d) => d >= 0);
    if (!days.length) days.push(startWd);
    days.sort((a, b) => a - b);
    let done = false;
    for (let week = 0; week < 400 && !done; week++) {
      for (const wd of days) {
        const d = new Date(monday);
        d.setDate(monday.getDate() + week * 7 * interval + wd);
        const ms = d.getTime();
        if (ms < startMs) continue;
        if (stop(ms) || !add(ms)) {
          done = true;
          break;
        }
      }
    }
  }
  // __RULE__
  if (freq === "MONTHLY" || freq === "YEARLY") {
    for (let i = 0; i < 400; i++) {
      const d = new Date(base);
      if (freq === "MONTHLY") d.setMonth(base.getMonth() + i * interval);
      else d.setFullYear(base.getFullYear() + i * interval);
      const ms = d.getTime();
      if (stop(ms) || !add(ms)) break;
    }
  }
  return out;
}

export function parseGoogleIcs(ics: string, rangeStart: number, rangeEnd: number): GoogleEvent[] {
  const events: GoogleEvent[] = [];
  let fields: { name: string; params: Record<string, string>; value: string }[] = [];
  let inEvent = false;
  const emit = () => {
    const pick = (name: string) => fields.find((f) => f.name === name);
    const ds = pick("DTSTART");
    if (!ds) return;
    const start = parseIcsDate(ds.value, ds.params.TZID);
    if (!start) return;
    const de = pick("DTEND");
    const endParsed = de ? parseIcsDate(de.value, de.params.TZID) : null;
    const duration = Math.max(0, endParsed ? endParsed.ms - start.ms : start.allDay ? DAY_MS : 3_600_000);
    const title = clean(pick("SUMMARY")?.value ?? "(No title)");
    const location = clean(pick("LOCATION")?.value ?? "");
    const description = clean(pick("DESCRIPTION")?.value ?? "");
    const uid = pick("UID")?.value ?? `${title}-${start.ms}`;
    const exdates = new Set<number>();
    for (const field of fields.filter((f) => f.name === "EXDATE")) {
      for (const part of field.value.split(",")) {
        const parsed = parseIcsDate(part, field.params.TZID);
        if (parsed) exdates.add(parsed.ms);
      }
    }
    const rrule = pick("RRULE");
    const make = (ms: number): GoogleEvent => ({
      id: `${uid}-${ms}`, title, startMs: ms, endMs: ms + duration,
      allDay: start.allDay, location, description,
    });
    if (rrule) {
      for (const ms of expandOccurrences(start.ms, duration, rrule.value, rangeStart, rangeEnd)) {
        if (!exdates.has(ms)) events.push(make(ms));
      }
    } else if (start.ms + duration > rangeStart && start.ms <= rangeEnd && !exdates.has(start.ms)) {
      events.push(make(start.ms));
    }
  };
  for (const raw of unfold(ics)) {
    const line = raw.trimEnd();
    const upper = line.toUpperCase();
    if (upper === "BEGIN:VEVENT") {
      fields = [];
      inEvent = true;
      continue;
    }
    if (upper === "END:VEVENT") {
      if (inEvent) emit();
      inEvent = false;
      continue;
    }
    if (!inEvent) continue;
    const prop = parseProp(line);
    if (prop) fields.push(prop);
  }
  events.sort((a, b) => a.startMs - b.startMs || a.title.localeCompare(b.title));
  return events;
}
