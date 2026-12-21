import type { AccentName, FeelingName } from "visi-react";

import { getBloopVisi } from "./visi";

/** Random pick helper for the mascot's improvisation. */
function pick<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function side(): "left" | "right" {
  return Math.random() < 0.5 ? "left" : "right";
}

/**
 * A short "chirp": Bloop speaks one accent with a few syllable bumps so its
 * mouth/faces actually move, then drops back to resting. The caller decides
 * which feeling fits the current event (or undefined to keep the resting mood).
 */
export function chirp(
  accent: AccentName | undefined,
  feeling: FeelingName | undefined,
  hold: number,
  onDone: () => void,
): () => void {
  getBloopVisi().speak();
  if (accent) getBloopVisi().accent(accent, { size: 1, side: side() });
  if (feeling) getBloopVisi().feel(feeling, { hold: hold / 1000, over: 0.25 });
  getBloopVisi().voice(0.85);
  const t1 = window.setTimeout(() => getBloopVisi().voice(0.3), 170);
  const t2 = window.setTimeout(() => getBloopVisi().voice(0.75), 320);
  const t3 = window.setTimeout(() => getBloopVisi().voice(null), 480);
  const t4 = window.setTimeout(onDone, hold);
  return () => {
    window.clearTimeout(t1);
    window.clearTimeout(t2);
    window.clearTimeout(t3);
    window.clearTimeout(t4);
    getBloopVisi().voice(null);
  };
}
const MELODY = [0.9, 0.45, 0.7, 0.15, 0.85, 0.5, 0.3, 0.1, 1, 0.6, 0.8, 0.4, 0.15, 0.95, 0.55, 0.25];

const SING_ACCENTS: AccentName[] = [
  "small-beat", "soft-nod", "up-nod", "tilt", "glance", "body-lift", "eye-lead", "hold", "take", "reverse",
];

/**
 * Singing along to music: feeds a rolling syllable melody to the voice and
 * tosses in randomised accents so Bloop bobs, sways and tilts with the song.
 * The feeling itself is decided by the event-driven rules in useBloopVisi.
 */
export function startSinging(): () => void {
  let stopped = false;
  let step = 0;
  const sing = window.setInterval(() => {
    getBloopVisi().voice(MELODY[step % MELODY.length]);
    step += 1;
  }, 140);
  let accentTimer: number | undefined;
  const scheduleAccent = () => {
    accentTimer = window.setTimeout(() => {
      if (stopped) return;
      getBloopVisi().accent(pick(SING_ACCENTS), {
        size: 0.85 + Math.random() * 0.35,
        speed: 0.85 + Math.random() * 0.4,
        side: side(),
      });
      scheduleAccent();
    }, 700 + Math.random() * 900);
  };
  scheduleAccent();
  return () => {
    stopped = true;
    window.clearInterval(sing);
    if (accentTimer !== undefined) window.clearTimeout(accentTimer);
    getBloopVisi().voice(null);
  };
}

/**
 * Small listening gestures while a game runs or the mic/camera is in use.
 */
export function startListeningFidget(mode: "game" | "capture"): () => void {
  let stopped = false;
  let accentTimer: number | undefined;
  const kinds: AccentName[] = mode === "game"
    ? ["glance", "soft-nod", "tilt", "up-nod", "small-beat", "body-lift", "shake", "glance", "soft-nod", "tilt"]
    : ["glance", "tilt", "soft-nod"];

  const tick = () => {
    accentTimer = window.setTimeout(() => {
      if (stopped) return;
      getBloopVisi().accent(pick(kinds), { size: 1.05 + Math.random() * 0.35, side: side() });
      tick();
    }, 1300 + Math.random() * 1500);
  };
  tick();
  return () => {
    stopped = true;
    if (accentTimer !== undefined) window.clearTimeout(accentTimer);
  };
}
const IDLE_ACCENTS: AccentName[] = [
  "tilt", "glance", "look-away", "soft-nod", "small-beat", "up-nod", "hold", "reverse", "take",
];

/**
 * Idle liveliness: every few seconds Bloop hums a little chirp to itself.
 * Feelings follow the idle-time rules in useBloopVisi.
 */
export function startIdleFidget(isIdle: () => boolean): () => void {
  let stopped = false;
  let timer: number | undefined;
  let cancelChirp: (() => void) | undefined;
  const schedule = () => {
    timer = window.setTimeout(() => {
      if (stopped) return;
      if (!isIdle()) {
        schedule();
        return;
      }
      const hold = 1100 + Math.random() * 700;
      cancelChirp = chirp(pick(IDLE_ACCENTS), undefined, hold, () => {
        cancelChirp = undefined;
        if (isIdle()) getBloopVisi().idle();
        schedule();
      });
    }, 2600 + Math.random() * 3000);
  };
  schedule();
  return () => {
    stopped = true;
    if (timer !== undefined) window.clearTimeout(timer);
    if (cancelChirp) cancelChirp();
  };
}
