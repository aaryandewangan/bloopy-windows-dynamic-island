import type { MediaInfo } from "./bridge";

/**
 * Live lyrics from LRCLIB (https://lrclib.net), a free community lyrics API.
 *
 * Only the track title/artist/album/duration are sent — never anything about
 * the user. Time-synced lyrics (`[mm:ss.xx]` LRC) are preferred; plain lyrics
 * are still shown when no synced version exists.
 */

export interface LyricLine {
  timeMs: number;
  text: string;
}

export type LyricsKind = "synced" | "plain" | "none";

export interface LyricsResult {
  kind: LyricsKind;
  lines: LyricLine[];
  plain: string;
  instrumental: boolean;
  source: "lrclib";
  track: string;
  artist: string;
}

export interface LyricsState {
  status: "idle" | "loading" | "ready" | "error";
  result: LyricsResult | null;
  error: string | null;
}

interface LrcLibTrack {
  trackName?: string;
  artistName?: string;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

/** Parses LRC text into sorted, timestamped, non-empty lines. */
export function parseLrc(lrc: string): LyricLine[] {
  const lines: LyricLine[] = [];
  const tagPattern = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;

  for (const raw of lrc.split(/\r?\n/)) {
    const times: number[] = [];
    let match: RegExpExecArray | null;
    tagPattern.lastIndex = 0;
    while ((match = tagPattern.exec(raw)) !== null) {
      const minutes = Number(match[1]);
      const seconds = Number(match[2]);
      const fraction = match[3] ?? "";
      let millis = 0;
      if (fraction.length === 1) millis = Number(fraction) * 100;
      else if (fraction.length === 2) millis = Number(fraction) * 10;
      else if (fraction.length === 3) millis = Number(fraction);
      times.push(minutes * 60_000 + seconds * 1000 + millis);
    }
    if (times.length === 0) continue;

    const text = raw
      .replace(tagPattern, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!text) continue;
    for (const timeMs of times) {
      lines.push({ timeMs, text });
    }
  }

  return lines.sort((a, b) => a.timeMs - b.timeMs);
}

/** Index of the line active at `positionMs`, or -1 before the first line. */
export function activeLineIndex(lines: LyricLine[], positionMs: number): number {
  if (lines.length === 0) return -1;
  let low = 0;
  let high = lines.length - 1;
  let answer = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (lines[mid].timeMs <= positionMs) {
      answer = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return answer;
}

class LyricsRequestError extends Error {}

async function fetchJson(url: string, signal: AbortSignal): Promise<{ status: number; data: unknown }> {
  let response: Response;
  try {
    response = await fetch(url, {
      signal,
      headers: { Accept: "application/json" },
      referrerPolicy: "no-referrer",
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new LyricsRequestError("Couldn't reach the lyrics service. Check your connection.");
  }
  if (response.status === 404) {
    return { status: 404, data: null };
  }
  if (!response.ok) {
    throw new LyricsRequestError(`Lyrics service returned HTTP ${response.status}.`);
  }
  return { status: response.status, data: await response.json() };
}

function toResult(track: LrcLibTrack): LyricsResult {
  const synced = parseLrc(track.syncedLyrics ?? "");
  const plain = (track.plainLyrics ?? "").trim();
  const base = {
    plain,
    instrumental: track.instrumental === true,
    source: "lrclib" as const,
    track: track.trackName ?? "",
    artist: track.artistName ?? "",
  };

  if (synced.length >= 2) {
    return { ...base, kind: "synced", lines: synced };
  }
  if (track.instrumental) {
    return { ...base, kind: "none", lines: [], plain: "" };
  }
  if (plain) {
    return { ...base, kind: "plain", lines: synced, plain };
  }
  if (synced.length === 1) {
    // A single timed line is still better shown as plain text.
    return { ...base, kind: "plain", lines: [], plain: synced[0].text };
  }
  return { ...base, kind: "none", lines: [], plain: "" };
}

/** Looks up lyrics for the currently playing track. */
export async function fetchLyrics(media: MediaInfo, signal: AbortSignal): Promise<LyricsResult> {
  const title = media.title.trim();
  const artist = media.artist.trim();
  const album = media.album.trim();
  if (!title) {
    return {
      kind: "none",
      lines: [],
      plain: "",
      instrumental: false,
      source: "lrclib",
      track: "",
      artist,
    };
  }

  const durationSec = media.duration_ms > 0 ? Math.round(media.duration_ms / 1000) : 0;

  // Exact lookup first when we have enough metadata.
  if (artist) {
    const url = new URL("https://lrclib.net/api/get");
    url.searchParams.set("track_name", title);
    url.searchParams.set("artist_name", artist);
    if (album) url.searchParams.set("album_name", album);
    if (durationSec > 0) url.searchParams.set("duration", String(durationSec));
    const exact = await fetchJson(url.toString(), signal);
    if (exact.status === 200 && exact.data) {
      return toResult(exact.data as LrcLibTrack);
    }
  }

  // Fall back to search (handles missing artist/album or duration mismatches).
  const search = new URL("https://lrclib.net/api/search");
  search.searchParams.set("track_name", title);
  if (artist) search.searchParams.set("artist_name", artist);
  const found = await fetchJson(search.toString(), signal);
  const list = Array.isArray(found.data) ? (found.data as LrcLibTrack[]) : [];
  if (list.length === 0) {
    return {
      kind: "none",
      lines: [],
      plain: "",
      instrumental: false,
      source: "lrclib",
      track: title,
      artist,
    };
  }
  // Prefer a synced result, otherwise the first usable entry.
  const ranked = [...list].sort((a, b) => score(b) - score(a));
  return toResult(ranked[0]);
}

function score(track: LrcLibTrack): number {
  let value = 0;
  if ((track.syncedLyrics ?? "").trim()) value += 4;
  if ((track.plainLyrics ?? "").trim()) value += 1;
  if (track.instrumental) value -= 1;
  return value;
}

/** Converts an unknown thrown value into readable lyrics copy. */
export function lyricsErrorMessage(error: unknown): string {
  if (error instanceof LyricsRequestError) return error.message;
  if (error instanceof Error && error.name === "AbortError") {
    return "The lyrics request timed out. Try again.";
  }
  if (error instanceof Error && error.message) return error.message;
  return "Lyrics are unavailable right now.";
}

const cache = new Map<string, LyricsResult>();
const CACHE_LIMIT = 24;
/** Fetched lyrics are cached locally so repeats play offline; misses are not kept. */
const STORAGE_KEY = "bloop.lyrics-cache.v1";
const CACHE_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
let cacheLoaded = false;

interface StoredLyrics {
  key: string;
  savedAt: number;
  result: LyricsResult;
}

export function lyricsCacheKey(media: MediaInfo): string {
  return [
    media.title.trim().toLowerCase(),
    media.artist.trim().toLowerCase(),
    media.album.trim().toLowerCase(),
    Math.round(media.duration_ms / 1000),
  ].join("|");
}

function loadStoredLyrics() {
  try {
    const raw = storage()?.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    const items = (Array.isArray(parsed) ? (parsed as StoredLyrics[]) : []).sort(
      (a, b) => a.savedAt - b.savedAt,
    );
    const now = Date.now();
    for (const item of items) {
      if (!item?.key || !item.result || now - item.savedAt > CACHE_MAX_AGE_MS) continue;
      if (item.result.kind !== "synced" && item.result.kind !== "plain") continue;
      cache.delete(item.key);
      cache.set(item.key, item.result);
    }
    trimCache();
  } catch {
    // Corrupt or unavailable storage simply means no persisted cache.
  }
}

function storage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

function ensureCacheLoaded() {
  if (cacheLoaded) return;
  cacheLoaded = true;
  loadStoredLyrics();
}

export function getCachedLyrics(key: string): LyricsResult | undefined {
  ensureCacheLoaded();
  return cache.get(key);
}

function trimCache() {
  while (cache.size > CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

export function cacheLyrics(key: string, result: LyricsResult) {
  ensureCacheLoaded();
  cache.delete(key);
  cache.set(key, result);
  trimCache();
  persistCache();
}

export function clearCachedLyrics(key: string) {
  ensureCacheLoaded();
  cache.delete(key);
  persistCache();
}

function persistCache() {
  try {
    const payload: StoredLyrics[] = [];
    const savedAt = Date.now();
    for (const [key, result] of cache) {
      if (result.kind === "synced" || result.kind === "plain") {
        payload.push({ key, savedAt, result });
      }
    }
    storage()?.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Quota or privacy-mode failures only skip persistent caching.
  }
}
