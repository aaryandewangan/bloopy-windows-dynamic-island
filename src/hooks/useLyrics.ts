import { useCallback, useEffect, useRef, useState } from "react";

import type { MediaInfo } from "../services/bridge";
import {
  cacheLyrics,
  clearCachedLyrics,
  fetchLyrics,
  getCachedLyrics,
  lyricsCacheKey,
  lyricsErrorMessage,
  type LyricsResult,
  type LyricsState,
} from "../services/lyrics";

const REQUEST_TIMEOUT_MS = 12_000;
const DEBOUNCE_MS = 250;

/**
 * Fetches live lyrics for the current track (debounced and cached). The track
 * identity is the lookup key, so playback progress updates never refetch.
 */
export function useLyrics(media: MediaInfo): LyricsState & { reload: () => void } {
  const title = media.has_session ? media.title.trim() : "";
  const key = title ? lyricsCacheKey(media) : "";
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<LyricsState>({
    status: "idle",
    result: null,
    error: null,
  });

  // Snapshot only what fetchLyrics needs so the effect key stays the track key.
  const lookupRef = useRef(media);
  lookupRef.current = media;

  useEffect(() => {
    if (!key) {
      setState({ status: "idle", result: null, error: null });
      return;
    }

    const cached = getCachedLyrics(key);
    if (cached) {
      setState({ status: "ready", result: cached, error: null });
      return;
    }

    setState({ status: "loading", result: null, error: null });

    const controller = new AbortController();
    let disposed = false;
    let timedOut = false;

    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, REQUEST_TIMEOUT_MS);

    const debounce = window.setTimeout(() => {
      void fetchLyrics(lookupRef.current, controller.signal)
        .then((result: LyricsResult) => {
          if (disposed) return;
          cacheLyrics(key, result);
          setState({ status: "ready", result, error: null });
        })
        .catch((error: unknown) => {
          if (disposed) return;
          if (error instanceof Error && error.name === "AbortError" && !timedOut) return;
          setState({
            status: "error",
            result: null,
            error: timedOut
              ? "The lyrics request timed out. Try again."
              : lyricsErrorMessage(error),
          });
        })
        .finally(() => window.clearTimeout(timeout));
    }, DEBOUNCE_MS);

    return () => {
      disposed = true;
      window.clearTimeout(debounce);
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [key, attempt]);

  const reload = useCallback(() => {
    if (key) clearCachedLyrics(key);
    setAttempt((value) => value + 1);
  }, [key]);

  return { ...state, reload };
}

/**
 * Smooth playback position for progress bars and lyric highlighting.
 *
 * The backend refreshes the real position once a second through GSMTC; between
 * events the UI extrapolates locally while media is playing.
 */
export function usePlaybackPosition(media: MediaInfo): number {
  const [position, setPosition] = useState(media.position_ms);
  const trackKey = `${media.has_session}|${media.title}|${media.artist}|${media.album}`;
  const anchorRef = useRef({
    position: media.position_ms,
    at: performance.now(),
    playing: media.playing,
    key: trackKey,
  });

  // GSMTC reports the timeline roughly once a second and the event lands a
  // beat later. Re-anchoring on every report snaps the UI backwards by the
  // transport latency each time, which made lyrics trail the singing. Keep the
  // local clock running and only hard-reset on a track/play-state change or a
  // real seek (drift beyond what polling latency can explain).
  useEffect(() => {
    const now = performance.now();
    const anchor = anchorRef.current;
    const predicted = anchor.playing ? anchor.position + (now - anchor.at) : anchor.position;
    const hardReset = anchor.key !== trackKey || anchor.playing !== media.playing;
    const drift = Math.abs(media.position_ms - predicted);
    if (hardReset || drift > 1500) {
      anchorRef.current = { position: media.position_ms, at: now, playing: media.playing, key: trackKey };
      setPosition(media.position_ms);
    } else if (!media.playing) {
      setPosition(media.position_ms);
    } else {
      setPosition(Math.max(0, predicted));
    }
  }, [media.position_ms, media.duration_ms, media.playing, media.title, media.artist, media.album, media.has_session, trackKey]);

  useEffect(() => {
    if (!media.playing) return;
    const id = window.setInterval(() => {
      const anchor = anchorRef.current;
      let next = anchor.position + (performance.now() - anchor.at);
      if (media.duration_ms > 0) next = Math.min(next, media.duration_ms);
      setPosition(Math.max(0, next));
      // 80ms keeps karaoke letter reveals near per-syllable while staying cheap.
    }, 80);
    return () => window.clearInterval(id);
  }, [media.playing, media.duration_ms]);

  return media.playing ? position : media.position_ms;
}

export function formatClockMs(milliseconds: number): string {
  const safe = Math.max(0, Math.floor(milliseconds / 1000));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}
