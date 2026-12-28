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
      // A failed lookup is not cached, so the next session can try again instead of sticking on EMPTY.
      if (art.url || art.tint || art.label) cache.set(key, art);
      setState({ key, art });
    });
    return () => controller.abort();
  }, [active, key, media.thumbnail]); // eslint-disable-line react-hooks/exhaustive-deps

  return state.key === key ? state.art : EMPTY;
}

export interface ArtPalette {
  a: string;
  b: string;
  c: string;
  glow: string;
}
type Rgb = [number, number, number];
const DARK: Rgb = [22, 15, 46];
const hex = (c: Rgb) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const boost = (c: Rgb, target: number): Rgb => {
  const mx = Math.max(c[0], c[1], c[2], 1);
  const k = Math.min(3.4, target / mx);
  return [Math.min(255, c[0] * k), Math.min(255, c[1] * k), Math.min(255, c[2] * k)];
};
function fromRgb(primary: Rgb, secondary: Rgb): ArtPalette {
  const p = boost(primary, 168);
  const s = boost(secondary, 138);
  const glow = mix(s, [255, 255, 255], 0.3);
  return {
    a: hex(mix(p, DARK, 0.34)),
    b: hex(mix(s, DARK, 0.24)),
    c: hex(mix(p, DARK, 0.74)),
    glow: `rgba(${glow.map((v) => Math.round(v)).join(",")},.58)`,
  };
}
async function extractPalette(url: string): Promise<ArtPalette | null> {
  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("art"));
      img.src = url;
    });
    const size = 28;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    const s = Math.min(img.naturalWidth, img.naturalHeight);
    ctx.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;
    const buckets = new Map<number, { n: number; r: number; g: number; b: number; score: number }>();
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      if (data[i + 3] < 128 || max < 24 || min > 242) continue;
      const sat = (max - min) / 255;
      const key = ((r >> 5) << 10) | ((g >> 5) << 5) | (b >> 5);
      const cur = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0, score: 0 };
      cur.n++; cur.r += r; cur.g += g; cur.b += b; cur.score += 0.35 + sat * 1.6;
      buckets.set(key, cur);
    }
    const sorted = [...buckets.values()].sort((x, y) => y.score - x.score);
    if (!sorted.length) return null;
    const rgb = (c: { r: number; g: number; b: number; n: number }): Rgb => [c.r / c.n, c.g / c.n, c.b / c.n];
    const primary = rgb(sorted[0]);
    const second = sorted.slice(1).find((c) => {
      const col = rgb(c);
      return Math.hypot(col[0] - primary[0], col[1] - primary[1], col[2] - primary[2]) > 55;
    });
    return fromRgb(primary, second ? rgb(second) : primary);
  } catch {
    return null;
  }
}
function paletteFromTint(tint: string): ArtPalette | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(tint.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const c: Rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return fromRgb(c, mix(c, [255, 255, 255], 0.2));
}

const paletteCache = new Map<string, ArtPalette | null>();

/** Dominant colours pulled from the current artwork for the Music backdrop. */
export function useArtPalette(url: string | null, tint?: string | null): ArtPalette | null {
  const key = `${url ?? ""}|${tint ?? ""}`;
  const [state, setState] = useState<{ key: string; palette: ArtPalette | null }>({ key: "", palette: null });

  useEffect(() => {
    let alive = true;
    if (url) {
      if (paletteCache.has(url)) {
        const cached = paletteCache.get(url) ?? null;
        setState({ key, palette: cached ?? (tint ? paletteFromTint(tint) : null) });
        return;
      }
      setState({ key, palette: tint ? paletteFromTint(tint) : null });
      void extractPalette(url).then((palette) => {
        paletteCache.set(url, palette);
        if (!alive) return;
        setState({ key, palette: palette ?? (tint ? paletteFromTint(tint) : null) });
      });
      return () => {
        alive = false;
      };
    }
    setState({ key, palette: tint ? paletteFromTint(tint) : null });
  }, [key, url, tint]);

  return state.key === key ? state.palette : null;
}
