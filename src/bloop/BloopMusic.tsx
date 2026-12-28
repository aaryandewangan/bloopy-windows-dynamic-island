import { useEffect, useRef, type CSSProperties } from "react";
import type { BloopState } from "./BloopPanel";
import { useNow } from "../hooks/useNow";
import { usePlaybackPosition, useLyrics, formatClockMs } from "../hooks/useLyrics";
import { activeLineIndex, type LyricLine } from "../services/lyrics";
import { useArtPalette, useMediaArt } from "../services/mediaArt";
import { BloopIcon } from "./icons";
const NO_LYRICS: LyricLine[] = [];
// Deterministic bar heights for the seek visualizer: a fixed waveform shape
// that stays stable across renders, with per-bar animation phase offsets.
const VIZ_BARS = Array.from({ length: 56 }, (_, i) => ({
  height: 6 + Math.round((0.5 + 0.5 * Math.sin(i * 0.72 + Math.sin(i * 0.31) * 1.8)) * 15),
  delay: `${-((i * 37) % 90) / 100}s`,
}));
export function BloopMusic({ b }: { b: BloopState }) {
  const { media, settings } = b;
  const now = useNow(1000);
  const art = useMediaArt(media);
  const pos = usePlaybackPosition(media);
  const lyrics = useLyrics(media);
  const res = lyrics.result;
  const has = media.has_session && media.title.trim().length > 0;
  const off = settings.lyrics_offset_ms ?? 0;
  // Small automatic lead compensates for the last few ms of UI/paint latency.
  const LEAD_MS = 110;
  const lyricPos = pos - off + LEAD_MS;
  const idx = res?.kind === "synced" ? activeLineIndex(res.lines, lyricPos) : -1;
  const lines = res?.kind === "synced" ? res.lines : NO_LYRICS;
  // Karaoke reveal for the active line: letters light one at a time across the
  // sung portion of the line. The gap to the next line bounds it, and a
  // length-based estimate stops the reveal dragging through instrumental rests.
  const REVEAL_MIN_SPAN_MS = 400;
  const REVEAL_MAX_SPAN_MS = 8000;
  const activeLine = idx >= 0 ? lines[idx] : null;
  const nextLine = idx >= 0 ? lines[idx + 1] : undefined;
  const letterCount = activeLine ? activeLine.text.replace(/\s/g, "").length : 0;
  const lineGap = activeLine
    ? (nextLine ? nextLine.timeMs : activeLine.timeMs + 4000) - activeLine.timeMs
    : 0;
  const sungEstimate = 320 + letterCount * 118;
  const revealSpan = activeLine
    ? Math.min(REVEAL_MAX_SPAN_MS, Math.max(REVEAL_MIN_SPAN_MS, Math.min(lineGap, sungEstimate)))
    : 0;
  const revealFraction = activeLine
    ? Math.max(0, Math.min(1, (lyricPos - activeLine.timeMs) / revealSpan))
    : 0;
  const revealCount = activeLine ? Math.floor(revealFraction * letterCount + 1e-6) : 0;
  const scrollRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    if (idx < 0) {
      scroller.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    const active = scroller.querySelector<HTMLElement>(".bloop-lyric.is-active");
    if (!active) return;
    const sRect = scroller.getBoundingClientRect();
    const aRect = active.getBoundingClientRect();
    const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    const top = scroller.scrollTop + (aRect.top - sRect.top) - (scroller.clientHeight - aRect.height) / 2;
    scroller.scrollTo({ top: Math.max(0, Math.min(max, top)), behavior: "smooth" });
  }, [idx, lines]);
  const pad = (n: number) => String(n).padStart(2, "0");
  const clock = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const date = now.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  const progress = media.duration_ms > 0 ? Math.min(100, (pos / media.duration_ms) * 100) : 0;
  const source = art.label || (/spotify/i.test(media.source_app) ? "Spotify" : "Windows media");
  const palette = useArtPalette(art.url, art.tint);
  const style = {
    "--bloop-art": art.url ? `url("${art.url}")` : "none",
    ...(palette ? { "--bloop-m-a": palette.a, "--bloop-m-b": palette.b, "--bloop-m-c": palette.c, "--bloop-m-glow": palette.glow } : {}),
  } as CSSProperties;
  return (
    <div className="bloop-music" style={style}>
      <div className="bloop-music__bg" aria-hidden="true" />
      <div className="bloop-music__top">
        <span className="bloop-music__src"><BloopIcon name="speaker" size={13} /> {source}</span>
        <span className="bloop-music__clock">{date} <b>{clock}</b></span>
        <span className="bloop-music__actions">
          <button
            type="button"
            className="bloop-music__pin"
            data-on={settings.music_pinned}
            aria-pressed={settings.music_pinned}
            aria-label={settings.music_pinned ? "Unpin song view" : "Pin song view"}
            title={settings.music_pinned ? "Pinned — stays open when Bloop loses focus" : "Pin — keep the song view open when Bloop loses focus"}
            onClick={() => { void b.updateSettings({ music_pinned: !settings.music_pinned }); }}
          >
            <BloopIcon name="pin" size={14} />
          </button>
          <span className="bloop-eq bloop-eq--top" data-on={media.playing} aria-hidden="true"><i /><i /><i /><i /></span>
        </span>
      </div>
      <div className="bloop-music__body">
        <section className="bloop-player">
          <div className="bloop-trackrow">
            <div className="bloop-art" data-empty={!art.url}>{art.url ? <img src={art.url} alt="" /> : <BloopIcon name="music" size={38} />}</div>
            <div className="bloop-metatxt">
              <div className="bloop-song">{has ? media.title : "Nothing playing"}</div>
              <div className="bloop-artist">{has ? media.artist || "Unknown artist" : "Start a track anywhere"}</div>
              {has && media.album && <div className="bloop-album">{media.album}</div>}
            </div>
          </div>
          <div className="bloop-seek">
            <span>{has ? formatClockMs(pos) : "0:00"}</span>
            <span className="bloop-seek__bar" aria-hidden="true">
              <span className="bloop-seek__viz bloop-seek__viz--base">
                {VIZ_BARS.map((bar, i) => <i key={i} style={{ height: `${bar.height}px` }} />)}
              </span>
              <span
                className="bloop-seek__viz bloop-seek__viz--on"
                data-playing={media.playing}
                style={{ clipPath: `inset(0 ${Math.max(0, 100 - progress)}% 0 0)` }}
              >
                {VIZ_BARS.map((bar, i) => <i key={i} style={{ height: `${bar.height}px`, animationDelay: bar.delay }} />)}
              </span>
            </span>
            <span>{has && media.duration_ms > 0 ? `-${formatClockMs(Math.max(0, media.duration_ms - pos))}` : "-:--"}</span>
          </div>
          <div className="bloop-controls">
            <button type="button" className="bloop-ctrl" aria-label="Previous" disabled={!has} onClick={() => b.control("prev")}><BloopIcon name="prev" size={20} /></button>
            <button type="button" className="bloop-ctrl bloop-ctrl--main" aria-label={media.playing ? "Pause" : "Play"} disabled={!has} onClick={() => b.control("toggle")}><BloopIcon name={media.playing ? "pause" : "play"} size={24} /></button>
            <button type="button" className="bloop-ctrl" aria-label="Next" disabled={!has} onClick={() => b.control("next")}><BloopIcon name="next" size={20} /></button>
            <button type="button" className="bloop-ctrl bloop-ctrl--chip" data-on={media.repeat !== "none"} aria-label="Repeat" disabled={!has} onClick={() => b.control("repeat")}><BloopIcon name="repeat" size={17} /></button>
          </div>
        </section>
        <section className="bloop-lyrics" aria-label="Lyrics">
          {!has ? (
            <div className="bloop-lyrics__empty"><strong>Nothing playing</strong><span>Play a track and its lyrics appear here.</span></div>
          ) : lyrics.status === "loading" ? (
            <div className="bloop-lyrics__empty"><span className="bloop-spin" /><strong>Listening for lyrics…</strong></div>
          ) : res?.kind === "plain" ? (
            <div className="bloop-lyrics__plain">{res.plain}</div>
          ) : res?.kind === "synced" ? (
            <div className="bloop-lyrics__scroll" ref={scrollRef}>
              {lines.map((l, i) => {
                if (i === idx) {
                  let letter = 0;
                  return (
                    <p key={`${l.timeMs}-${i}`} className="bloop-lyric is-active">
                      {Array.from(l.text).map((ch, c) => {
                        const isSpace = /\s/.test(ch);
                        const lit = isSpace || letter++ < revealCount;
                        return <span key={c} className="bloop-lyric__ch" data-on={lit}>{ch}</span>;
                      })}
                    </p>
                  );
                }
                return <p key={`${l.timeMs}-${i}`} className={`bloop-lyric${i < idx ? " is-past" : ""}`}>{l.text}</p>;
              })}
            </div>
          ) : res?.kind === "none" ? (
            <div className="bloop-lyrics__empty"><strong>{res.instrumental ? "Instrumental" : "No lyrics found"}</strong><span>LRCLIB has nothing for this track.</span></div>
          ) : (
            <div className="bloop-lyrics__empty"><strong>Lyrics unavailable</strong><span>{lyrics.error}</span></div>
          )}
        </section>
      </div>
    </div>
  );
}

