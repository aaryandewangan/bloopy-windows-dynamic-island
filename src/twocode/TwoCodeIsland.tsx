import { useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent } from "react";
import { useBloop } from "../hooks/useBloop";
import { useNow } from "../hooks/useNow";
import { usePlaybackPosition, useLyrics } from "../hooks/useLyrics";
import { activeLineIndex } from "../services/lyrics";
import { useMediaArt } from "../services/mediaArt";
import { displayTemp } from "../services/weather";
import { EyeTrackingProvider, Orb } from "./Orb";
import { TCIcon } from "./icons";
import { TCPanel } from "./TCPanel";
import "./twocode.css";

export function TwoCodeIsland() {
  const b = useBloop();
  const now = useNow(1000);
  const [hover, setHover] = useState(false);
  const { expanded, media, settings, command, weather } = b;
  const art = useMediaArt(media);
  const pos = usePlaybackPosition(media);
  const lyrics = useLyrics(media);
  const lines = lyrics.result?.kind === "synced" ? lyrics.result.lines : [];
  const idx = lyrics.result?.kind === "synced" ? activeLineIndex(lines, pos) : -1;
  const lyric = idx >= 0 ? lines[idx]?.text : "";
  const hasTrack = media.has_session && media.title.trim().length > 0;
  const showPill = showPillState(settings.compact_pinned, hover);
  const style = settings.surface_style === "matte" || settings.surface_style === "midnight" ? "matte" : "glass";
  const p2 = (n: number) => String(n).padStart(2, "0");
  const time = `${p2(now.getHours())}:${p2(now.getMinutes())}`;
  const w = weather.data;
  const onIslandClick = (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest(".tc-panel")) return;
    if (expanded) return;
    if (settings.compact_locked) return;
    b.toggle();
  };
  const onIslandKey = (e: ReactKeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    if (expanded || settings.compact_locked) return;
    b.toggle();
  };
  return (
    <EyeTrackingProvider enabled={settings.eye_tracking}>
    <div className="tc-stage" data-style={style} data-ui-style={settings.ui_style ?? "twocode"} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <div className="tc-island" data-expanded={expanded} data-pill={showPill} role="button" tabIndex={0} aria-expanded={expanded} onClick={onIslandClick} onKeyDown={onIslandKey}>
        <div className="tc-island__bg" aria-hidden="true" />
        {!expanded && !showPill && (
          <div className="tc-mini" aria-label="Bloop">
            <Orb size={60} mood={command.state} bare />
          </div>
        )}
        {!expanded && showPill && (
          <div className="tc-pill" data-music={hasTrack && media.playing}>
            {hasTrack && media.playing ? (
              <>
                <span className="tc-pill__art" data-empty={!art.url}>{art.url ? <img src={art.url} alt="" /> : <TCIcon name="music" size={20} />}</span>
                <span className="tc-pill__text">
                  <span className="tc-pill__lyric">{lyric || `${media.title} — ${media.artist || "Unknown artist"}`}</span>
                </span>
                <span className="tc-pill__eyes"><Orb size={32} mood="happy" bare /></span>
              </>
            ) : (
              <>
                <Orb size={40} mood={command.state} bare />
                <span className="tc-pill__text">
                  <span className="tc-pill__title">Bloop</span>
                  <span className="tc-pill__sub">{w ? `${displayTemp(w.temperatureC, settings.weather_unit)} · ${w.place}` : hasTrack ? `${media.title} · ${media.artist}` : "Click to open"}</span>
                </span>
                <span className="tc-pill__time">{time}</span>
                <span className="tc-pill__eyes"><Orb size={30} mood="idle" bare /></span>
              </>
            )}
          </div>
        )}
        {expanded && (
          <div className="tc-expanded">
            <TCPanel b={b} />
          </div>
        )}
      </div>
    </div>
    </EyeTrackingProvider>
  );
}
function showPillState(pinned: boolean, hover: boolean) { return pinned || hover; }

