/**
 * Focus finish sounds. Four synthesized variants share one primed Web Audio
 * context; a user-supplied MP3/WAV/M4A/OGG/FLAC is loaded from the app data
 * folder through the bridge, decoded once, and played from the same context.
 */
import { bridge, type FocusSoundChoice } from "./bridge";

export interface FocusSoundOption {
  id: Exclude<FocusSoundChoice, "custom">;
  label: string;
  hint: string;
}

export const FOCUS_SOUNDS: FocusSoundOption[] = [
  { id: "chime", label: "Chime", hint: "Two soft notes" },
  { id: "bell", label: "Bell", hint: "Bright glass bell" },
  { id: "warm", label: "Warm", hint: "Low mellow chord" },
  { id: "digital", label: "Digital", hint: "Three quick beeps" },
];

export const MAX_FOCUS_SOUND_BYTES = 8 * 1024 * 1024;
export const FOCUS_SOUND_ACCEPT = ".mp3,.mpeg,.wav,.m4a,.ogg,.flac,audio/mpeg,audio/wav,audio/mp4,audio/ogg,audio/flac";

let context: AudioContext | null = null;

function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!context) context = new Ctor();
  return context;
}

interface CustomChime {
  file: string;
  buffer: AudioBuffer | null;
  loading: Promise<AudioBuffer> | null;
}

let custom: CustomChime | null = null;
let activeSource: AudioBufferSourceNode | null = null;

function decodeDataUrl(ctx: AudioContext, dataUrl: string): Promise<AudioBuffer> {
  return fetch(dataUrl)
    .then((response) => {
      if (!response.ok) throw new Error("custom sound unavailable");
      return response.arrayBuffer();
    })
    .then((bytes) => ctx.decodeAudioData(bytes));
}

/**
 * Loads and decodes the imported custom sound for `file` (the name stored in
 * settings). Safe to call repeatedly: an already loaded or in-flight file is
 * reused. Throws when the file is missing or cannot be decoded.
 */
export async function loadCustomChime(file: string): Promise<void> {
  const key = file.trim().toLowerCase();
  if (!key) {
    custom = null;
    return;
  }
  if (custom?.file === key) {
    if (custom.buffer) return;
    if (custom.loading) {
      await custom.loading;
      return;
    }
  }
  const { data_url } = await bridge.loadFocusSound(key);
  await adoptCustomChime(key, data_url);
}

/**
 * Decodes and caches sound data already in hand (for example the data URL
 * returned by an import) without reading the file back from disk.
 */
export async function adoptCustomChime(file: string, dataUrl: string): Promise<void> {
  const key = file.trim().toLowerCase();
  const ctx = audio();
  if (!key || !ctx) throw new Error("Audio is unavailable.");
  const entry: CustomChime = { file: key, buffer: null, loading: null };
  custom = entry;
  const loading = decodeDataUrl(ctx, dataUrl).then((buffer) => {
    entry.buffer = buffer;
    return buffer;
  });
  entry.loading = loading;
  try {
    await loading;
  } finally {
    if (entry.loading === loading) entry.loading = null;
  }
}

/** Drops the cached custom sound; pass `file` to only drop a matching entry. */
export function clearCustomChime(file?: string): void {
  const key = file?.trim().toLowerCase();
  if (!key || custom?.file === key) custom = null;
}

/** True when the custom sound for `file` is decoded and ready to play. */
export function customChimeReady(file: string): boolean {
  return custom?.file === file.trim().toLowerCase() && !!custom.buffer;
}

/** Call from a user gesture (Start, preview, sound pick) so later sounds play. */
export function primeChime(): void {
  const ctx = audio();
  if (ctx && ctx.state === "suspended") void ctx.resume().catch(() => undefined);
}

function tone(
  ctx: AudioContext,
  frequency: number,
  at: number,
  peak: number,
  decay: number,
  type: OscillatorType = "sine",
  attack = 0.02,
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, at);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), at + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
  osc.connect(gain).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + attack + decay + 0.05);
}

function playSynth(ctx: AudioContext, choice: Exclude<FocusSoundChoice, "custom">, start: number): void {
  if (choice === "bell") {
    // Two bell strikes: a fundamental with inharmonic upper partials.
    [1046.5, 1396.91].forEach((fundamental, note) => {
      const at = start + note * 0.22;
      tone(ctx, fundamental, at, 0.13, 0.95);
      tone(ctx, fundamental * 2.0, at, 0.04, 0.62);
      tone(ctx, fundamental * 3.01, at, 0.02, 0.42);
      tone(ctx, fundamental * 4.2, at, 0.012, 0.28);
    });
    return;
  }
  if (choice === "warm") {
    // Low three-note major chord with a soft root underneath.
    const base = start;
    [523.25, 659.25, 783.99].forEach((frequency, index) => {
      tone(ctx, frequency, base + index * 0.035, 0.055, 1.45, "sine", 0.09);
    });
    tone(ctx, 261.63, base, 0.035, 1.6, "sine", 0.1);
    return;
  }
  if (choice === "digital") {
    // Three clipped triangle beeps, rising.
    [987.77, 1318.51, 1567.98].forEach((frequency, index) => {
      tone(ctx, frequency, start + index * 0.11, 0.1, 0.1, "triangle", 0.006);
    });
    return;
  }
  // "chime" — the original gentle two-note sine.
  [880, 1174.66].forEach((frequency, index) => {
    tone(ctx, frequency, start + index * 0.18, 0.16, 0.48);
  });
}

function playBuffer(ctx: AudioContext, buffer: AudioBuffer, start: number): void {
  try {
    activeSource?.stop();
  } catch {
    // Already ended; nothing to stop.
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const gain = ctx.createGain();
  gain.gain.value = 0.9;
  source.connect(gain).connect(ctx.destination);
  source.onended = () => {
    if (activeSource === source) activeSource = null;
  };
  activeSource = source;
  source.start(start);
}

/**
 * Plays the selected finish sound. Custom sounds fall back to the synthesized
 * chime if the file is missing or cannot be decoded, so a timer finish is
 * never silent because of a stale import.
 */
export function playChime(choice: FocusSoundChoice = "chime", customFile = ""): void {
  const ctx = audio();
  if (!ctx) return;
  if (ctx.state === "suspended") void ctx.resume().catch(() => undefined);
  if (choice === "custom") {
    const key = customFile.trim().toLowerCase();
    if (!key) {
      playSynth(ctx, "chime", ctx.currentTime + 0.02);
      return;
    }
    if (custom?.file === key && custom.buffer) {
      playBuffer(ctx, custom.buffer, ctx.currentTime + 0.02);
      return;
    }
    void loadCustomChime(key)
      .then(() => {
        if (custom?.file === key && custom.buffer) playBuffer(ctx, custom.buffer, ctx.currentTime + 0.02);
        else playSynth(ctx, "chime", ctx.currentTime + 0.02);
      })
      .catch(() => {
        playSynth(ctx, "chime", ctx.currentTime + 0.02);
      });
    return;
  }
  playSynth(ctx, FOCUS_SOUNDS.some((sound) => sound.id === choice) ? choice : "chime", ctx.currentTime + 0.02);
}
