import { useEffect, useRef, type CSSProperties } from "react";
import type { BloopState } from "./TCPanel";
import { useNow } from "../hooks/useNow";
import { usePlaybackPosition, useLyrics, formatClockMs } from "../hooks/useLyrics";
import { activeLineIndex } from "../services/lyrics";
import { useArtPalette, useMediaArt } from "../services/mediaArt";
import { TCIcon } from "./icons";
export function TCMusic({ b }: { b: BloopState }) {
  const { media, settings } = b;
  const now = useNow(1000);
  const art = useMediaArt(media);
  const pos = usePlaybackPosition(media);
  const lyrics = useLyrics(media);
  const res = lyrics.result;
  const has = media.has_session && media.title.trim().length > 0;
  const off = settings.lyrics_offset_ms ?? 0;
  const idx = res?.kind === "synced" ? activeLineIndex(res.lines, pos - off) : -1;
  const lines = res?.kind === "synced" ? res.lines : [];
  const activeRef = useRef<HTMLParagraphElement | null>(null);
  useEffect(() => { activeRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }); }, [idx]);
  const pad = (n: number) => String(n).padStart(2, "0");
  const clock = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const date = now.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  const progress = media.duration_ms > 0 ? Math.min(100, (pos / media.duration_ms) * 100) : 0;
  const source = art.label || (/spotify/i.test(media.source_app) ? "Spotify" : "Windows media");
  const palette = useArtPalette(art.url, art.tint);
  const style = {
    "--tc-art": art.url ? `url("${art.url}")` : "none",
    ...(palette ? { "--tc-m-a": palette.a, "--tc-m-b": palette.b, "--tc-m-c": palette.c, "--tc-m-glow": palette.glow } : {}),
  } as CSSProperties;
  return (
    <div className="tc-music" style={style}>
      <div className="tc-music__bg" aria-hidden="true" />
      <div className="tc-music__top">
        <span className="tc-music__src"><TCIcon name="speaker" size={13} /> {source}</span>
        <span className="tc-music__clock">{date} <b>{clock}</b></span>
        <span className="tc-eq tc-eq--top" data-on={media.playing} aria-hidden="true"><i /><i /><i /><i /></span>
      </div>
      <div className="tc-music__body">
        <section className="tc-player">
          <div className="tc-trackrow">
            <div className="tc-art" data-empty={!art.url}>{art.url ? <img src={art.url} alt="" /> : <TCIcon name="music" size={38} />}</div>
            <div className="tc-metatxt">
              <div className="tc-song">{has ? media.title : "Nothing playing"}</div>
              <div className="tc-artist">{has ? media.artist || "Unknown artist" : "Start a track anywhere"}</div>
              {has && media.album && <div className="tc-album">{media.album}</div>}
            </div>
          </div>
          <div className="tc-seek">
            <span>{has ? formatClockMs(pos) : "0:00"}</span>
            <span className="tc-seek__bar"><span style={{ width: `${progress}%` }} /></span>
            <span>{has && media.duration_ms > 0 ? `-${formatClockMs(Math.max(0, media.duration_ms - pos))}` : "-:--"}</span>
          </div>
          <div className="tc-controls">
            <button type="button" className="tc-ctrl" aria-label="Previous" disabled={!has} onClick={() => b.control("prev")}><TCIcon name="prev" size={20} /></button>
            <button type="button" className="tc-ctrl tc-ctrl--main" aria-label={media.playing ? "Pause" : "Play"} disabled={!has} onClick={() => b.control("toggle")}><TCIcon name={media.playing ? "pause" : "play"} size={24} /></button>
            <button type="button" className="tc-ctrl" aria-label="Next" disabled={!has} onClick={() => b.control("next")}><TCIcon name="next" size={20} /></button>
            <button type="button" className="tc-ctrl tc-ctrl--chip" data-on={media.repeat !== "none"} aria-label="Repeat" disabled={!has} onClick={() => b.control("repeat")}><TCIcon name="repeat" size={17} /></button>
          </div>
        </section>
        <section className="tc-lyrics" aria-label="Lyrics">
          {!has ? (
            <div className="tc-lyrics__empty"><strong>Nothing playing</strong><span>Play a track and its lyrics appear here.</span></div>
          ) : lyrics.status === "loading" ? (
            <div className="tc-lyrics__empty"><span className="tc-spin" /><strong>Listening for lyrics…</strong></div>
          ) : res?.kind === "plain" ? (
            <div className="tc-lyrics__plain">{res.plain}</div>
          ) : res?.kind === "synced" ? (
            <div className="tc-lyrics__scroll">
              {lines.map((l, i) => (
                <p key={`${l.timeMs}-${i}`} ref={i === idx ? activeRef : undefined} className={`tc-lyric${i === idx ? " is-active" : ""}${i < idx ? " is-past" : ""}`}>{l.text}</p>
              ))}
            </div>
          ) : res?.kind === "none" ? (
            <div className="tc-lyrics__empty"><strong>{res.instrumental ? "Instrumental" : "No lyrics found"}</strong><span>LRCLIB has nothing for this track.</span></div>
          ) : (
            <div className="tc-lyrics__empty"><strong>Lyrics unavailable</strong><span>{lyrics.error}</span></div>
          )}
        </section>
      </div>
    </div>
  );
}

