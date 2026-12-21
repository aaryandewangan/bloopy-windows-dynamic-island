import { useEffect, useRef } from "react";

import { formatClockMs, useLyrics, usePlaybackPosition } from "../../hooks/useLyrics";
import type { MediaInfo } from "../../services/bridge";
import { activeLineIndex } from "../../services/lyrics";
import { EmptyState, ErrorState, LoadingState } from "./shared";
import { Icon } from "../icons";

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** Live Lyrics tab: time-synced lyrics from LRCLIB following real playback. */
export function LyricsPanel({ media }: { media: MediaInfo }) {
  const { status, result, error, reload } = useLyrics(media);
  const position = usePlaybackPosition(media);
  const hasTitle = media.has_session && media.title.trim().length > 0;

  const synced = result?.kind === "synced" && result.lines.length >= 2;
  const activeIndex = synced && result ? activeLineIndex(result.lines, position) : -1;
  const listRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<Array<HTMLParagraphElement | null>>([]);

  // Start each new track's list at the top (or at the active line).
  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [result]);

  // Keep the active lyric line centered in the scroll area.
  useEffect(() => {
    if (activeIndex < 0) return;
    const container = listRef.current;
    const line = lineRefs.current[activeIndex];
    if (!container || !line) return;
    const top = line.offsetTop - container.clientHeight / 2 + line.offsetHeight / 2;
    container.scrollTo({
      top: Math.max(0, top),
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  }, [activeIndex, result]);

  const artistAlbum = [media.artist.trim() || "Unknown artist", media.album.trim()]
    .filter(Boolean)
    .join(" · ");
  const headTitle = hasTitle ? media.title : "Nothing playing";
  const headSub = hasTitle ? artistAlbum : "Start a song in any media app to load lyrics";

  const activeLine =
    synced && result && activeIndex >= 0 ? result.lines[activeIndex] : null;
  const firstLine = synced && result ? result.lines[0] : null;

  return (
    <div className="view view--lyrics">
      <div className="lyrics-head card">
        <div className="lyrics-head__meta">
          <span className="eyebrow">Live lyrics</span>
          <span className="lyrics-head__title" title={headTitle}>
            {headTitle}
          </span>
          <span className="lyrics-head__sub" title={headSub}>
            {headSub}
          </span>
        </div>
        {hasTitle && (
          <div className="lyrics-head__actions">
            <span className="pill" data-live={media.playing}>
              <span className="pill__dot" aria-hidden="true" />
              {media.playing ? "Following playback" : "Paused"}
            </span>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={reload}
              disabled={status === "loading"}
            >
              <Icon name="refresh" size={13} /> Reload
            </button>
          </div>
        )}
      </div>

      <div className="lyrics-body card">
        {!hasTitle && (
          <EmptyState
            icon="lyrics"
            title={media.has_session ? "This track has no title" : "Nothing playing"}
            text={
              media.has_session
                ? "The active media session doesn't expose a track title, so Bloop can't search LRCLIB for it."
                : "Play a song in any app that reports to Windows media controls. Bloop looks up time-synced lyrics from LRCLIB."
            }
          />
        )}

        {hasTitle && status === "loading" && (
          <LoadingState
            title="Looking up lyrics…"
            text={`Searching LRCLIB for “${media.title.trim()}”${media.artist.trim() ? ` by ${media.artist.trim()}` : ""}.`}
          />
        )}

        {hasTitle && status === "error" && (
          <ErrorState
            title="Couldn't load lyrics"
            text={error ?? "Lyrics are unavailable right now."}
            actionLabel="Try again"
            onAction={reload}
          />
        )}

        {hasTitle && status === "ready" && result && synced && (
          <>
            <div className="lyrics-current" aria-live="off">
              <span className="lyrics-current__label">Now</span>
              <span className="lyrics-current__text">
                {activeLine
                  ? activeLine.text
                  : firstLine && position < firstLine.timeMs
                    ? `♪ Intro — first line at ${formatClockMs(firstLine.timeMs)}`
                    : "♪"}
              </span>
            </div>
            <div
              className="lyrics-list"
              ref={listRef}
              role="log"
              aria-label="Time-synced lyrics"
            >
              {result.lines.map((line, index) => {
                const state =
                  index === activeIndex ? "active" : index < activeIndex ? "past" : "upcoming";
                return (
                  <p
                    key={`${line.timeMs}-${index}`}
                    ref={(element) => {
                      lineRefs.current[index] = element;
                    }}
                    className={`lyric-line${state === "active" ? " lyric-line--active" : state === "past" ? " lyric-line--past" : ""}`}
                    aria-current={state === "active" ? "true" : undefined}
                  >
                    <span className="lyric-line__time">{formatClockMs(line.timeMs)}</span>
                    <span className="lyric-line__text">{line.text}</span>
                  </p>
                );
              })}
            </div>
            <p className="lyrics-credit">
              Synced lyrics from LRCLIB · highlighting follows Windows playback position
            </p>
          </>
        )}

        {hasTitle && status === "ready" && result && result.kind === "plain" && (
          <div className="lyrics-plain-wrap">
            <div className="lyrics-plain">
              <p className="lyrics-plain__text">{result.plain}</p>
            </div>
            <p className="lyrics-credit">
              Plain lyrics from LRCLIB — no time-synced version was found, so these lines don't
              highlight with playback.
            </p>
          </div>
        )}

        {hasTitle && status === "ready" && result && result.kind === "none" && (
          <EmptyState
            icon={result.instrumental ? "media" : "lyrics"}
            title={result.instrumental ? "Instrumental track" : "No lyrics found on LRCLIB"}
            text={
              result.instrumental
                ? `LRCLIB marks “${result.track || media.title.trim()}” as instrumental — nothing to sing along to.`
                : `LRCLIB doesn't have lyrics for “${result.track || media.title.trim()}”${result.artist ? ` by ${result.artist}` : ""}. It may be too new, unreleased, or spelled differently in the media app.`
            }
          >
            <button type="button" className="btn btn--ghost btn--sm" onClick={reload}>
              <Icon name="refresh" size={13} /> Search again
            </button>
          </EmptyState>
        )}

        {hasTitle && status === "idle" && (
          <EmptyState
            icon="lyrics"
            title="Waiting for a track"
            text="Start playing a song and Bloop will fetch its lyrics automatically."
          />
        )}
      </div>
    </div>
  );
}
