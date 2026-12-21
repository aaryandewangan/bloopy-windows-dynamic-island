import { useSyncExternalStore } from "react";

/** What Bloop is doing right now, mirrored to the DOM accessories in Blob. */
export type MascotMode =
  | "idle"
  | "music"
  | "game"
  | "capture"
  | "low"
  | "charging";

/** Short-lived accessory moments layered over the current mode. */
export type MascotBurst = "notify" | "greet" | "cheer" | null;

export type MascotSnapshot = { mode: MascotMode; burst: MascotBurst };

let snapshot: MascotSnapshot = { mode: "idle", burst: null };
const listeners = new Set<() => void>();
let burstTimer: ReturnType<typeof setTimeout> | undefined;

function emit(next: MascotSnapshot) {
  snapshot = next;
  listeners.forEach((listener) => listener());
}

export function setMascotMode(mode: MascotMode) {
  if (snapshot.mode === mode) return;
  emit({ ...snapshot, mode });
}

/** Shows a transient accessory (notes burst, alert, sparkle) for `ms`. */
export function pulseMascot(burst: Exclude<MascotBurst, null>, ms = 1800) {
  emit({ ...snapshot, burst });
  if (burstTimer !== undefined) clearTimeout(burstTimer);
  burstTimer = setTimeout(() => {
    burstTimer = undefined;
    emit({ ...snapshot, burst: null });
  }, ms);
}

export function subscribeMascot(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function mascotSnapshot(): MascotSnapshot {
  return snapshot;
}

export function useMascot(): MascotSnapshot {
  return useSyncExternalStore(subscribeMascot, mascotSnapshot, mascotSnapshot);
}
