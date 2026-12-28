import { useEffect, useState } from "react";

/**
 * Dominant colour of an app logo, for the notification-triggered glass tint.
 * Cached per data URL; a logo without chroma (white glyph on black, grey mark)
 * falls back to a lifted neutral so the glass still takes the logo's tone.
 */

export interface LogoPalette {
  /** Dominant hue as an `r, g, b` triple for `rgb(var(--x))`. */
  rgb: string;
  /** Lighter highlight derived from the same hue. */
  soft: string;
  /** Darker body colour for the opposite end of the gradient. */
  deep: string;
  /** Radial glow behind the frame. */
  glow: string;
}

type Rgb = [number, number, number];

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const boost = (c: Rgb, target: number): Rgb => {
  const max = Math.max(c[0], c[1], c[2], 1);
  const k = Math.min(3.2, target / max);
  return [Math.min(255, c[0] * k), Math.min(255, c[1] * k), Math.min(255, c[2] * k)];
};
const triple = (c: Rgb) => c.map((v) => Math.round(v)).join(", ");

function paletteFromRgb(primary: Rgb): LogoPalette {
  const max = Math.max(...primary);
  const min = Math.min(...primary);
  // Neutral marks get a cool lifted grey instead of a muddy hue.
  const base: Rgb = max - min < 16 ? mix(primary, [150, 158, 190], 0.45) : primary;
  const body = boost(base, 196);
  const soft = mix(boost(base, 226), [255, 255, 255], 0.34);
  const deep = mix(base, [10, 12, 26], 0.66);
  const glow = mix(boost(base, 232), [255, 255, 255], 0.28);
  return {
    rgb: triple(body),
    soft: triple(soft),
    deep: triple(deep),
    glow: `rgba(${triple(glow)},.5)`,
  };
}

async function extractPalette(url: string): Promise<LogoPalette | null> {
  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("logo"));
      img.src = url;
    });
    const size = 32;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;
    const buckets = new Map<number, { n: number; r: number; g: number; b: number; score: number }>();
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      const sat = max === 0 ? 0 : (max - min) / max;
      // White paper / white glyphs carry no hue; near-black tiles only count
      // when nothing more colourful is present.
      if (min > 236) continue;
      const key = ((r >> 5) << 10) | ((g >> 5) << 5) | (b >> 5);
      const cur = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0, score: 0 };
      cur.n++;
      cur.r += r;
      cur.g += g;
      cur.b += b;
      cur.score += 0.3 + sat * 1.7 + (max > 36 ? 0.25 : 0);
      buckets.set(key, cur);
    }
    let best: { n: number; r: number; g: number; b: number; score: number } | null = null;
    for (const bucket of buckets.values()) {
      if (!best || bucket.score > best.score) best = bucket;
    }
    if (!best) return null;
    return paletteFromRgb([best.r / best.n, best.g / best.n, best.b / best.n]);
  } catch {
    return null;
  }
}

const paletteCache = new Map<string, LogoPalette | null>();

/** Dominant logo colour for a PNG data URL; `null` until extracted. */
export function useLogoPalette(url: string): LogoPalette | null {
  const key = url.trim();
  const [state, setState] = useState<{ key: string; palette: LogoPalette | null }>({ key: "", palette: null });

  useEffect(() => {
    if (!key) {
      setState({ key: "", palette: null });
      return;
    }
    if (paletteCache.has(key)) {
      setState({ key, palette: paletteCache.get(key) ?? null });
      return;
    }
    let alive = true;
    setState({ key, palette: null });
    void extractPalette(key).then((palette) => {
      if (paletteCache.size >= 96) paletteCache.clear();
      paletteCache.set(key, palette);
      if (alive) setState({ key, palette });
    });
    return () => {
      alive = false;
    };
  }, [key]);

  return state.key === key ? state.palette : null;
}
