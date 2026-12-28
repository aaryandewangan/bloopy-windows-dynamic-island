import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { useLyrics, usePlaybackPosition, formatClockMs } from "../../hooks/useLyrics";
import { useNow } from "../../hooks/useNow";
import {
  bridge,
  type AnimationCommand,
  type BloopSettings,
  type EyeVector,
  type MediaAction,
  type MediaInfo,
  type OutputDevice,
} from "../../services/bridge";
import { AudioVisualizer } from "../AudioVisualizer";
import { activeLineIndex } from "../../services/lyrics";
import { useMediaArt } from "../../services/mediaArt";
import { MediaArtBackdrop } from "../MediaArtBackdrop";
import { Blob } from "../Blob";
import { Icon } from "../icons";

interface MediaPanelProps {
  command: AnimationCommand;
  media: MediaInfo;
  eye: EyeVector | null;
  settings: BloopSettings;
  onSettings: (patch: Partial<BloopSettings>) => void;
  onControl: (action: MediaAction) => void;
}

const LYRICS_OFFSET_STEP_MS = 250;
const LYRICS_OFFSET_LIMIT_MS = 10_000;

function formatLyricsOffset(offsetMs: number): string {
  if (offsetMs === 0) return "Sync 0.0s";
  const seconds = Math.abs(offsetMs) / 1000;
  return `Sync ${offsetMs > 0 ? "+" : "−"}${seconds.toFixed(2)}s`;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** Friendly source name for the Bloop-style player header. */
function prettySource(source: string, platform: string | null): string {
  if (platform) return platform;
  const raw = source || "";
  if (/spotify/i.test(raw)) return "Spotify";
  if (/msedge|edge/i.test(raw)) return "Microsoft Edge";
  if (/chrome/i.test(raw)) return "Chrome";
  if (/firefox/i.test(raw)) return "Firefox";
  if (/brave/i.test(raw)) return "Brave";
  const tail = (raw.split("!").pop() || raw).replace(/\.exe$/i, "");
  const word = tail.split(/[._-]/)[0] || "";
  return word ? word.charAt(0).toUpperCase() + word.slice(1) : "Windows media";
}

/** Now Playing: media transport plus synced lyrics side by side. */
export function MediaPanel({ command, media, eye, settings, onSettings, onControl }: MediaPanelProps) {
  const hasTrack = media.has_session && media.title.trim().length > 0;
  const playing = media.playing;
  const position = usePlaybackPosition(media);
  const now = useNow(1000);
  const lyrics = useLyrics(media);
  const result = lyrics.result;
  // Positive offset delays lyric highlighting (lines wait longer to advance).
  const lyricsOffset = settings.lyrics_offset_ms ?? 0;
  const activeIndex =
    result?.kind === "synced" ? activeLineIndex(result.lines, position - lyricsOffset) : -1;
  const shiftLyrics = (deltaMs: number) => {
    const next = Math.max(
      -LYRICS_OFFSET_LIMIT_MS,
      Math.min(LYRICS_OFFSET_LIMIT_MS, lyricsOffset + deltaMs),
    );
    if (next !== lyricsOffset) onSettings({ lyrics_offset_ms: next });
  };
  const activeLine = activeIndex >= 0 && result?.kind === "synced" ? result.lines[activeIndex] : null;
  const activeRef = useRef<HTMLParagraphElement | null>(null);
  const lines = useMemo(() => (result?.kind === "synced" ? result.lines : []), [result]);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [activeIndex]);

  const progress =
    media.duration_ms > 0 ? Math.max(0, Math.min(100, (position / media.duration_ms) * 100)) : 0;
  const clock = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  const art = useMediaArt(media);
  const [outputs, setOutputs] = useState<OutputDevice[]>([]);
  const [outputBusy, setOutputBusy] = useState(false);
  const [outputError, setOutputError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void bridge
      .audioOutputs()
      .then((list) => alive && setOutputs(list))
      .catch((e) => alive && setOutputError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, []);

  const currentOutput = outputs.find((device) => device.is_default);
  const switchOutput = (id: string) => {
    if (!id || outputBusy || id === currentOutput?.id) return;
    setOutputBusy(true);
    setOutputError(null);
    void bridge
      .setAudioOutput(id)
      .then(setOutputs)
      .catch((e) => setOutputError(e instanceof Error ? e.message : String(e)))
      .finally(() => setOutputBusy(false));
  };

  const bloop = (settings.ui_style ?? "bloop") === "bloop";
  if (bloop) {
    const shortDate = `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][now.getDay()]} ${now.getDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][now.getMonth()]}`;
    const source = prettySource(media.source_app, art.label);
    const tint = art.tint || "#9c3f63";
    const style = {
      "--bloop-tint": tint,
      ...(art.url ? { "--bloop-art": `url("${art.url}")` } : {}),
    } as CSSProperties;
    const remaining = Math.max(0, media.duration_ms - position);
    return (
      <div className="view view--media view--bloop-music">
        <div className="bloop-music" style={style}>
          <div className="bloop-music__top">
            <span className="bloop-music__source">
              {source}
              {currentOutput ? (
                <>
                  {" · "}
                  <Icon name="speaker" size={11} /> {currentOutput.name}
                </>
              ) : null}
            </span>
            <span className="bloop-music__clock">
              {shortDate} <b>{clock}</b>
            </span>
            <span className="bloop-music__eq" data-playing={playing} aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
          </div>

          <div className="bloop-music__body">
            <section className="bloop-player" aria-label="Now playing">
              <div className="bloop-track-row">
                <div className="bloop-art" data-has-art={Boolean(art.url)} data-playing={playing}>
                  {art.url ? <img src={art.url} alt="" /> : <Icon name="media" size={34} />}
                </div>
                <div className="bloop-track">
                  <div className="bloop-track__title">{hasTrack ? media.title : "Nothing playing"}</div>
                  <div className="bloop-track__artist">
                    {hasTrack ? media.artist || "Unknown artist" : "Start a track anywhere"}
                  </div>
                  <div className="bloop-track__viz" aria-hidden={false}>
                    <AudioVisualizer />
                  </div>
                </div>
              </div>

              <div className="bloop-seek">
                <span className="bloop-seek__time">{hasTrack ? formatClockMs(position) : "0:00"}</span>
                <span className="bloop-seek__bar">
                  <span style={{ width: `${playing || position > 0 ? progress : 0}%` }} />
                </span>
                <span className="bloop-seek__time bloop-seek__time--end">
                  {hasTrack && media.duration_ms > 0 ? `-${formatClockMs(remaining)}` : "-:--"}
                </span>
              </div>

              <div className="bloop-controls" role="group" aria-label="Playback controls">
                <button
                  type="button"
                  className="bloop-ctrl"
                  aria-label="Previous track"
                  disabled={!hasTrack}
                  onClick={() => onControl("prev")}
                >
                  <Icon name="prev" size={17} />
                </button>
                <button
                  type="button"
                  className="bloop-ctrl bloop-ctrl--primary"
                  aria-label={playing ? "Pause" : "Play"}
                  disabled={!hasTrack}
                  onClick={() => onControl("toggle")}
                >
                  <Icon name={playing ? "pause" : "play"} size={19} />
                </button>
                <button
                  type="button"
                  className="bloop-ctrl"
                  aria-label="Next track"
                  disabled={!hasTrack}
                  onClick={() => onControl("next")}
                >
                  <Icon name="next" size={17} />
                </button>
                <button
                  type="button"
                  className="bloop-ctrl bloop-ctrl--chip"
                  data-active={media.repeat === "track" || media.repeat === "list"}
                  aria-pressed={media.repeat === "track" || media.repeat === "list"}
                  aria-label={media.repeat === "track" || media.repeat === "list" ? "Turn repeat off" : "Repeat"}
                  title={media.repeat === "track" || media.repeat === "list" ? "Repeat on" : "Repeat"}
                  disabled={!hasTrack}
                  onClick={() => onControl("repeat")}
                >
                  <Icon name="loop" size={15} />
                </button>
              </div>

              <div className="bloop-player__tools">
                <label className="bloop-output" title={outputError ?? "Switch audio output"}>
                  <Icon name="speaker" size={12} />
                  <select
                    value={currentOutput?.id ?? ""}
                    disabled={outputBusy || outputs.length === 0}
                    aria-label="Audio output device"
                    onChange={(event) => switchOutput(event.target.value)}
                  >
                    {!currentOutput && <option value="">{outputError ?? "No output devices"}</option>}
                    {outputs.map((device) => (
                      <option key={device.id} value={device.id}>
                        {device.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="bloop-sync" role="group" aria-label="Lyrics timing">
                  <button
                    type="button"
                    aria-label="Lyrics earlier by 0.25 seconds"
                    title="Lyrics earlier (-0.25 s)"
                    disabled={lyricsOffset <= -LYRICS_OFFSET_LIMIT_MS}
                    onClick={() => shiftLyrics(-LYRICS_OFFSET_STEP_MS)}
                  >
                    -
                  </button>
                  <button
                    type="button"
                    className="bloop-sync__val"
                    data-shifted={lyricsOffset !== 0}
                    aria-label="Reset lyrics offset"
                    title={lyricsOffset === 0 ? "Lyrics are in sync" : "Click to reset offset"}
                    disabled={lyricsOffset === 0}
                    onClick={() => onSettings({ lyrics_offset_ms: 0 })}
                  >
                    {formatLyricsOffset(lyricsOffset)}
                  </button>
                  <button
                    type="button"
                    aria-label="Delay lyrics by 0.25 seconds"
                    title="Lyrics later (+0.25 s)"
                    disabled={lyricsOffset >= LYRICS_OFFSET_LIMIT_MS}
                    onClick={() => shiftLyrics(LYRICS_OFFSET_STEP_MS)}
                  >
                    +
                  </button>
                  <button type="button" aria-label="Reload lyrics" title="Reload lyrics" disabled={!hasTrack} onClick={lyrics.reload}>
                    <Icon name="refresh" size={11} />
                  </button>
                </div>
              </div>
            </section>

            <section className="bloop-lyrics" aria-label="Live lyrics">
              {!hasTrack ? (
                <div className="bloop-lyrics__empty">
                  <strong>Nothing playing</strong>
                  <span>Play a track and its synced lyrics appear here, line by line.</span>
                </div>
              ) : lyrics.status === "loading" ? (
                <div className="bloop-lyrics__empty">
                  <span className="spinner" aria-hidden="true" />
                  <strong>Looking up lyrics…</strong>
                  <span>Searching LRCLIB for this track.</span>
                </div>
              ) : lyrics.status === "error" ? (
                <div className="bloop-lyrics__empty">
                  <strong>Lyrics unavailable</strong>
                  <span>{lyrics.error}</span>
                  <button type="button" className="bloop-ctrl bloop-ctrl--chip" onClick={lyrics.reload}>
                    <Icon name="refresh" size={13} /> Try again
                  </button>
                </div>
              ) : result?.kind === "none" ? (
                <div className="bloop-lyrics__empty">
                  <strong>{result.instrumental ? "Instrumental track" : "No lyrics found"}</strong>
                  <span>
                    {result.instrumental
                      ? "LRCLIB marks this track as instrumental — enjoy the music."
                      : "LRCLIB has no lyrics for this track. It may be a remix, a short clip or a local file."}
                  </span>
                </div>
              ) : result?.kind === "plain" ? (
                <div className="bloop-lyrics__plain">{result.plain}</div>
              ) : (
                <div className="bloop-lyrics__scroll">
                  {lines.map((line, index) => {
                    const active = index === activeIndex;
                    return (
                      <p
                        key={`${line.timeMs}-${index}`}
                        ref={active ? activeRef : undefined}
                        className={`bloop-lyric${active ? " bloop-lyric--active" : ""}${index < activeIndex ? " bloop-lyric--past" : ""}`}
                      >
                        {line.text}
                      </p>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="view view--media">
      <div className="media-layout">
        <section className="media-player card">
          <MediaArtBackdrop art={art} playing={media.playing} />
          <div className="media-player__top">
            <div className="media-player__blob">
              <Blob
                mood={command.state}
                animation={command.animation}
                nonce={command.nonce}
                size="hero"
                eye={eye}
              />
            </div>
            <div className="media-player__meta">
              <span className="eyebrow">{hasTrack ? "Now playing" : "Media session"}</span>
              <span className="media-player__title">{hasTrack ? media.title : "Nothing playing"}</span>
              <span className="media-player__artist">
                {hasTrack
                  ? `${media.artist || "Unknown artist"}${media.album ? ` · ${media.album}` : ""}`
                  : "Start a track in any media app and Bloop picks it up."}
              </span>
            </div>
            <span className="pill media-player__state" data-live={playing}>
              <span className="pill__dot" aria-hidden="true" />
              {playing ? "Playing" : hasTrack ? "Paused" : "Idle"}
            </span>
          </div>

          <div className="media-transport">
            <div className="now-controls" role="group" aria-label="Playback controls">
              <button type="button" className="now-controls__btn" aria-label="Previous track" disabled={!hasTrack} onClick={() => onControl("prev")}>
                <Icon name="prev" size={15} />
              </button>
              <button type="button" className="now-controls__btn now-controls__btn--primary" aria-label={playing ? "Pause" : "Play"} disabled={!hasTrack} onClick={() => onControl("toggle")}>
                <Icon name={playing ? "pause" : "play"} size={17} />
              </button>
              <button type="button" className="now-controls__btn" aria-label="Next track" disabled={!hasTrack} onClick={() => onControl("next")}>
                <Icon name="next" size={15} />
              </button>
              <button
                type="button"
                className="now-controls__btn now-controls__btn--loop"
                data-active={media.repeat === "track" || media.repeat === "list"}
                aria-pressed={media.repeat === "track" || media.repeat === "list"}
                aria-label={media.repeat === "track" || media.repeat === "list" ? "Turn repeat off" : "Repeat track"}
                title={media.repeat === "track" || media.repeat === "list" ? "Repeat on" : "Repeat track"}
                disabled={!hasTrack}
                onClick={() => onControl("repeat")}
              >
                <Icon name="loop" size={15} />
              </button>
            </div>
            <div className="media-progress">
              <div className="progress__bar" data-indeterminate={false}>
                <span className="progress__fill" style={{ width: `${progress}%` }} />
              </div>
              <div className="progress__times">
                <span>{hasTrack ? formatClockMs(position) : "0:00"}</span>
                <span>{media.duration_ms > 0 ? formatClockMs(media.duration_ms) : "—:—"}</span>
              </div>
            </div>
          </div>

          <AudioVisualizer />

          <label className="output-pick">
            <span className="output-pick__label">
              <Icon name="speaker" size={13} /> Output
            </span>
            <select
              className="output-pick__select"
              value={currentOutput?.id ?? ""}
              disabled={outputBusy || outputs.length === 0}
              aria-label="Audio output device"
              title={outputError ?? (outputBusy ? "Switching output…" : "Switch the default Windows audio output")}
              onChange={(event) => switchOutput(event.target.value)}
            >
              {!currentOutput && <option value="">{outputError ?? "No output devices found"}</option>}
              {outputs.map((device) => (
                <option key={device.id} value={device.id}>
                  {device.name}
                </option>
              ))}
            </select>
          </label>

          <div className="media-player__foot">
            <span className="media-chip"><Icon name="clock" size={12} /> {clock}</span>
            <span className="media-chip"><Icon name="media" size={12} /> {hasTrack ? "Windows media session" : "No active session"}</span>
            <span className="media-chip"><Icon name="lyrics" size={12} /> LRCLIB</span>
          </div>
        </section>

        <section className="lyrics-pane card" aria-label="Live lyrics">
          <header className="lyrics-pane__head">
            <div className="lyrics-pane__title">
              <span className="eyebrow">Live lyrics</span>
              <span className="lyrics-pane__track">{hasTrack ? media.title : "Nothing playing"}</span>
            </div>
            <div className="lyrics-pane__tools">
              <div
                className="lyrics-offset"
                role="group"
                aria-label="Lyrics timing offset"
                title="Sync offset: + delays lyric highlighting when lines run ahead of the audio, − makes them earlier. Saves automatically."
              >
                <button
                  type="button"
                  className="lyrics-offset__step"
                  aria-label="Make lyrics earlier by 0.25 seconds"
                  title="Lyrics earlier (−0.25 s)"
                  disabled={lyricsOffset <= -LYRICS_OFFSET_LIMIT_MS}
                  onClick={() => shiftLyrics(-LYRICS_OFFSET_STEP_MS)}
                >
                  −
                </button>
                <button
                  type="button"
                  className="lyrics-offset__value"
                  data-shifted={lyricsOffset !== 0}
                  aria-label="Reset lyrics offset"
                  title={lyricsOffset === 0 ? "Lyrics are in sync" : "Click to reset offset to 0"}
                  disabled={lyricsOffset === 0}
                  onClick={() => onSettings({ lyrics_offset_ms: 0 })}
                >
                  {formatLyricsOffset(lyricsOffset)}
                </button>
                <button
                  type="button"
                  className="lyrics-offset__step"
                  aria-label="Delay lyrics by 0.25 seconds"
                  title="Lyrics later (+0.25 s)"
                  disabled={lyricsOffset >= LYRICS_OFFSET_LIMIT_MS}
                  onClick={() => shiftLyrics(LYRICS_OFFSET_STEP_MS)}
                >
                  +
                </button>
              </div>
              <button type="button" className="icon-btn icon-btn--sm" aria-label="Reload lyrics" title="Reload lyrics" disabled={!hasTrack} onClick={lyrics.reload}>
                <Icon name="refresh" size={14} />
              </button>
            </div>
          </header>

          {!hasTrack ? (
            <div className="lyrics-empty">
              <span className="empty__icon"><Icon name="lyrics" size={22} /></span>
              <strong>Nothing playing</strong>
              <span>Play a track and its synced lyrics appear here, line by line.</span>
            </div>
          ) : lyrics.status === "loading" ? (
            <div className="lyrics-empty">
              <span className="spinner" aria-hidden="true" />
              <strong>Looking up lyrics…</strong>
              <span>Searching LRCLIB for this track.</span>
            </div>
          ) : lyrics.status === "error" ? (
            <div className="lyrics-empty">
              <span className="empty__icon empty__icon--error"><Icon name="alert" size={20} /></span>
              <strong>Lyrics unavailable</strong>
              <span>{lyrics.error}</span>
              <button type="button" className="btn btn--ghost btn--sm" onClick={lyrics.reload}>
                <Icon name="refresh" size={13} /> Try again
              </button>
            </div>
          ) : result?.kind === "none" ? (
            <div className="lyrics-empty">
              <span className="empty__icon">
                <Icon name={result.instrumental ? "sparkles" : "lyrics"} size={22} />
              </span>
              <strong>{result.instrumental ? "Instrumental track" : "No lyrics found"}</strong>
              <span>
                {result.instrumental
                  ? "LRCLIB marks this track as instrumental — enjoy the music."
                  : "LRCLIB has no lyrics for this track. It may be a remix, a short clip or a local file."}
              </span>
            </div>
          ) : result?.kind === "plain" ? (
            <div className="lyrics-plain">
              <p className="lyrics-plain__text">{result.plain}</p>
            </div>
          ) : (
            <>
              <div className="lyrics-now">
                <span className="lyrics-now__tag">Now</span>
                <span className="lyrics-now__text">{activeLine ? activeLine.text : "Instrumental intro"}</span>
              </div>
              <div className="lyrics-scroll">
                {lines.map((line, index) => {
                  const active = index === activeIndex;
                  return (
                    <p
                      key={`${line.timeMs}-${index}`}
                      ref={active ? activeRef : undefined}
                      className={`lyric-row${active ? " lyric-row--active" : ""}${index < activeIndex ? " lyric-row--past" : ""}`}
                    >
                      <span className="lyric-row__time">{formatClockMs(line.timeMs)}</span>
                      <span className="lyric-row__text">{line.text}</span>
                    </p>
                  );
                })}
              </div>
            </>
          )}
        </section>
      </div>
      <p className="footnote">
        Transport uses Windows System Media Transport Controls. Synced lyrics come from LRCLIB
        and highlight with playback; only the track title/artist is sent. The sync offset is saved,
        and fetched lyrics are cached on this PC for offline reuse.
      </p>
    </div>
  );
}
