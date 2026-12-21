import { createVisi, type Colours, type VisiOptions, type VisiStore } from "visi-react";

import {
  DEFAULT_VISI_SETTINGS,
  type EyeVector,
  type VisiFeeling,
  type VisiSettings,
} from "./bridge";

/**
 * Bloop's face is a `visi` (https://github.com/joshkim456/visi, MIT): a WebGL
 * figure with feelings, activities, gestures and gaze. This module owns the
 * single store every Bloop canvas shares; `useBloopVisi` translates what Bloop
 * is doing (music, game, camera, battery, notifications) into visi calls, so
 * the character reacts on its own instead of following a scripted animation
 * list. The same store is rebuilt from the user's visi settings, so edits in
 * the visi editor apply everywhere immediately.
 *
 * Gaze is driven by Bloop's global cursor watcher (`bloop://eye`) rather than
 * visi's in-window pointer listener, so the eyes follow the cursor anywhere on
 * the desktop. `followPointer` defaults to off so disabling eye tracking rests
 * the face front; turning it on lets visi follow the pointer inside the panel.
 */

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** Builds visi's `colours` option from the saved settings. */
export function buildVisiColours(settings: VisiSettings): Colours | undefined {
  const feelings: Partial<Record<VisiFeeling, readonly string[]>> = {};
  for (const [name, list] of Object.entries(settings.feeling_colours ?? {})) {
    if (!Array.isArray(list)) continue;
    const colours = list.filter((colour) => typeof colour === "string" && HEX.test(colour));
    if (colours.length >= 2) feelings[name as VisiFeeling] = colours;
  }
  const colours: Colours = {};
  if (Number.isFinite(settings.colour_turn) && settings.colour_turn !== 0) {
    colours.turn = settings.colour_turn;
  }
  if (HEX.test(settings.colour_tint)) colours.tint = settings.colour_tint;
  if (Object.keys(feelings).length > 0) colours.feelings = feelings;
  return Object.keys(colours).length > 0 ? colours : undefined;
}

/** All `createVisi` options for a settings snapshot. */
export function visiOptionsFor(settings: VisiSettings): VisiOptions {
  return {
    head: settings.head,
    body: settings.body,
    restingMood: settings.resting_mood,
    spikiness: settings.spikiness,
    ballWhileWorking: settings.ball_while_working,
    followPointer: settings.follow_pointer,
    colours: buildVisiColours(settings),
  };
}

/** Creates an independent store (used by the editor's preview canvas). */
export function createVisiFor(settings: VisiSettings): VisiStore {
  return createVisi(visiOptionsFor(settings));
}

let active: VisiStore | null = null;
let applied: VisiSettings | null = null;

function cloneVisi(settings: VisiSettings): VisiSettings {
  const feeling_colours: VisiSettings["feeling_colours"] = {};
  for (const [name, list] of Object.entries(settings.feeling_colours ?? {})) {
    if (list) feeling_colours[name as VisiFeeling] = [...list];
  }
  return { ...settings, feeling_colours };
}

function sameSnapshot(a: VisiSettings, b: VisiSettings): boolean {
  return (
    a.head === b.head &&
    a.body === b.body &&
    a.resting_mood === b.resting_mood &&
    a.spikiness === b.spikiness &&
    a.ball_while_working === b.ball_while_working &&
    a.follow_pointer === b.follow_pointer &&
    a.colour_turn === b.colour_turn &&
    a.colour_tint === b.colour_tint &&
    JSON.stringify(a.feeling_colours ?? {}) === JSON.stringify(b.feeling_colours ?? {})
  );
}

function needsRebuild(previous: VisiSettings, next: VisiSettings): boolean {
  return (
    previous.ball_while_working !== next.ball_while_working ||
    previous.follow_pointer !== next.follow_pointer ||
    previous.colour_turn !== next.colour_turn ||
    previous.colour_tint !== next.colour_tint ||
    JSON.stringify(previous.feeling_colours ?? {}) !== JSON.stringify(next.feeling_colours ?? {})
  );
}

/** Recreates the store (colours/follow/ball changed) while keeping what Bloop was doing. */
function rebuild(next: VisiSettings): VisiStore {
  const previous = active;
  const store = createVisiFor(next);
  if (!previous) return store;
  const state = previous.state;
  if (state.feeling) {
    const { pleasure, arousal, dominance, until } = state.feeling;
    const hold = until === null ? undefined : Math.max(0.3, (until - Date.now()) / 1000);
    store.feel({ pleasure, arousal, dominance }, hold === undefined ? undefined : { hold });
  }
  switch (state.activity) {
    case "listening":
      store.listen();
      break;
    case "thinking":
      store.think();
      break;
    case "speaking":
      store.speak();
      break;
    case "working":
      store.work();
      break;
    default:
      store.idle();
  }
  if (state.form === "ball") store.form("ball");
  return store;
}

/**
 * Applies the latest visi settings to the shared store. Character, resting
 * mood and spikiness update in place (cheap while dragging sliders); options
 * visi only reads when the store is made trigger a rebuild.
 */
export function syncBloopVisi(settings: VisiSettings): VisiStore {
  if (!active || !applied) {
    active = createVisiFor(settings);
    applied = cloneVisi(settings);
    return active;
  }
  if (sameSnapshot(applied, settings)) return active;

  if (applied.head !== settings.head || applied.body !== settings.body) {
    active.character({ head: settings.head, body: settings.body });
  }
  if (applied.resting_mood !== settings.resting_mood) {
    active.setRestingMood(settings.resting_mood);
  }
  if (applied.spikiness !== settings.spikiness) {
    active.setSpikiness(settings.spikiness);
  }
  if (needsRebuild(applied, settings)) {
    active = rebuild(settings);
  }
  applied = cloneVisi(settings);
  return active;
}

/** The shared store every Bloop canvas and behavior hook talks to. */
export function getBloopVisi(): VisiStore {
  if (!active) {
    active = createVisiFor(DEFAULT_VISI_SETTINGS);
    applied = cloneVisi(DEFAULT_VISI_SETTINGS);
  }
  return active;
}

export { DEFAULT_VISI_SETTINGS };

/**
 * An invisible 1A-1 element parked at the global cursor position in viewport
 * coordinates. `Visi` accepts a ref to an element as its `target` and looks
 * at it every frame with its normal attention springs and blinking; when the
 * element sits outside the window, visi's `towards()` still yields the right
 * look direction.
 */
export const cursorTarget: { current: Element | null } = { current: null };

const TARGET_ID = "bloop-cursor-target";

function ensureCursorTarget(): HTMLElement | null {
  if (typeof document === "undefined" || !document.body) return null;
  if (cursorTarget.current?.isConnected) return cursorTarget.current as HTMLElement;
  let element = document.getElementById(TARGET_ID);
  if (!element) {
    element = document.createElement("div");
    element.id = TARGET_ID;
    element.setAttribute("aria-hidden", "true");
    // Not `display:none` or `opacity:0`: visi's checkVisibility() must still
    // see the element so it can read its bounding rect, even off-screen.
    Object.assign((element as HTMLElement).style, {
      position: "fixed",
      left: "0",
      top: "0",
      width: "1px",
      height: "1px",
      background: "transparent",
      pointerEvents: "none",
    });
    document.body.appendChild(element);
  }
  cursorTarget.current = element;
  return element as HTMLElement;
}

/**
 * Moves the gaze target to the global cursor. `px`/`py` come from the Rust
 * watcher in island-window CSS pixels; for the browser mock (and snapshots
 * before the first cursor event) the approximate in-window position derived
 * from the normalized `x`/`y` is used instead.
 */
export function placeCursorTarget(eye: EyeVector | null): void {
  if (!eye) return;
  const element = ensureCursorTarget();
  if (!element) return;
  const viewport =
    typeof eye.px === "number" &&
    typeof eye.py === "number" &&
    Number.isFinite(eye.px) &&
    Number.isFinite(eye.py);
  const x = viewport
    ? (eye.px as number)
    : window.innerWidth / 2 + eye.x * (window.innerWidth / 2);
  const y = viewport
    ? (eye.py as number)
    : window.innerHeight / 2 + eye.y * (window.innerHeight / 2);
  element.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`;
}
