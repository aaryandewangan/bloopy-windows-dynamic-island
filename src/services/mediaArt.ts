import { useEffect, useState } from "react";

import type { MediaInfo } from "./bridge";

/**
 * Artwork for the Now Playing background.
 * 1. The media session's own thumbnail (album cover, browser media art).
 * 2. Otherwise a keyless lookup: iTunes Search for songs/movies, TVmaze for
 *    TV series.
 * 3. If the session only gives a platform name (Netflix on Opera reports just
 *    "Netflix"), a platform-tinted backdrop is shown instead of inventing a show.
 */

interface Platform {
  name: string;
  tint: string;
  match: RegExp;
}

const PLATFORMS: Platform[] = [
  { name: "Netflix", tint: "#e50914", match: /^(netflix|nflx)$/i },
  { name: "YouTube", tint: "#ff0033", match: /^youtube( music)?$/i },
  { name: "Prime Video", tint: "#00a8e1", match: /^(prime video|amazon prime video)$/i },
  { name: "Disney+", tint: "#1f80e0", match: /^disney(\+| plus)?$/i },
  { name: "Hulu", tint: "#1ce783", match: /^hulu$/i },
  { name: "Max", tint: "#5b5bff", match: /^(max|hbo max)$/i },
  { name: "Apple TV+", tint: "#9aa0a6", match: /^apple tv(\+)?$/i },
  { name: "JioHotstar", tint: "#2f7bff", match: /^(hotstar|jiohotstar|jio cinema|jiocinema)$/i },
  { name: "Crunchyroll", tint: "#f47521", match: /^crunchyroll$/i },
  { name: "Spotify", tint: "#1db954", match: /^spotify$/i },
];
export interface MediaArt {
  /** Artwork image URL (data URL or https) shown faded behind the UI. */
  url: string | null;
  /** Brand colour for a platform-only session without identifiable art. */
  tint: string | null;
  /** Platform name drawn as a large faded watermark when there is no image. */
  label: string | null;
}

const EMPTY: MediaArt = { url: null, tint: null, label: null };
const cache = new Map<string, MediaArt>();

function platformIn(source: string, title: string): Platform | undefined {
  return (
    PLATFORMS.find((p) => p.match.test(title)) ??
    PLATFORMS.find((p) => source.toLowerCase().includes(p.name.toLowerCase().replace(/\s+/g, "")))
  );
}

/** Cleans a browser/streaming title so it can be searched. */
function cleanTitle(raw: string): string {
  return raw
    .replace(/\s*[|\-–]\s*(netflix|youtube|prime video|disney\+?|hulu|max|opera|edge|chrome|firefox|brave)\s*$/i, "")
    .replace(/^watch\s+/i, "")
    .trim();
}
async function getJson<T>(url: string, signal: AbortSignal): Promise<T | null> {
  try {
    const res = await fetch(url, { signal });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

const upscale = (url: string) => url.replace(/\/\d+x\d+bb\./, "/600x600bb.");
type Itunes = { results?: Array<{ artworkUrl100?: string }> };
type TvMaze = Array<{ show?: { image?: { original?: string; medium?: string } } }>;

async function lookup(media: MediaInfo, signal: AbortSignal): Promise<MediaArt> {
  const title = cleanTitle(media.title);
  const platform = platformIn(media.source_app, title);
  if (!title) return EMPTY;
  if (media.thumbnail) return { url: media.thumbnail, tint: platform?.tint ?? null, label: null };
  if (platform && platform.match.test(title)) {
    // Only the platform name is available (for example "Netflix" on Opera).
    return { url: null, tint: platform.tint, label: platform.name };
  }
  const brand = platform?.tint ?? null;
  const isSong = media.artist.trim().length > 0 || (media.media_type === "music" && !platform);
  if (isSong) {
    const q = encodeURIComponent([media.artist, title].filter(Boolean).join(" "));
    const data = await getJson<Itunes>(`https://itunes.apple.com/search?term=${q}&media=music&limit=1`, signal);
    const art = data?.results?.[0]?.artworkUrl100;
    if (art) return { url: upscale(art), tint: brand, label: null };
  } else {
    const shows = await getJson<TvMaze>(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(title)}`, signal);
    const img = shows?.[0]?.show?.image?.original ?? shows?.[0]?.show?.image?.medium;
    if (img) return { url: img, tint: brand, label: null };
    const movies = await getJson<Itunes>(`https://itunes.apple.com/search?term=${encodeURIComponent(title)}&media=movie&limit=1`, signal);
    const art = movies?.results?.[0]?.artworkUrl100;
    if (art) return { url: upscale(art), tint: brand, label: null };
  }
  return platform ? { url: null, tint: platform.tint, label: platform.name } : EMPTY;
}
function keyFor(media: MediaInfo): string {
  return [media.source_app, media.title, media.artist, media.album, media.media_type].join("|");
}

/** Artwork for the current session, fetched once per track and cached. */
export function useMediaArt(media: MediaInfo): MediaArt {
  const active = media.has_session && media.title.trim().length > 0;
  const key = active ? keyFor(media) : "";
  const [state, setState] = useState<{ key: string; art: MediaArt }>(() => ({
    key,
    art: active ? (media.thumbnail ? { url: media.thumbnail, tint: null, label: null } : cache.get(key) ?? EMPTY) : EMPTY,
  }));

  useEffect(() => {
    if (!active) {
      setState({ key: "", art: EMPTY });
      return;
    }
    if (media.thumbnail) {
      const art: MediaArt = { url: media.thumbnail, tint: null, label: null };
      cache.set(key, art);
      setState({ key, art });
      return;
    }
    const cached = cache.get(key);
    if (cached) {
      setState({ key, art: cached });
      return;
    }
    setState({ key, art: EMPTY });
    const controller = new AbortController();
    void lookup(media, controller.signal).then((art) => {
      if (controller.signal.aborted) return;
      cache.set(key, art);
      setState({ key, art });
    });
    return () => controller.abort();
  }, [active, key, media.thumbnail]); // eslint-disable-line react-hooks/exhaustive-deps

  return state.key === key ? state.art : EMPTY;
}
