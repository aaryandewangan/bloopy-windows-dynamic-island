import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { useBloop } from "../hooks/useBloop";
import { useNow } from "../hooks/useNow";
import { usePlaybackPosition, useLyrics } from "../hooks/useLyrics";
import { activeLineIndex } from "../services/lyrics";
import { useMediaArt } from "../services/mediaArt";
import { bridge, IS_MOCK } from "../services/bridge";
import { compactCopy } from "../services/copy";
import { formatGameTime, statFor } from "../services/hud";
import { playChime } from "../services/chime";
import { conditionLabel, displayTemp } from "../services/weather";
import { EyeTrackingProvider, Orb } from "./Orb";
import { TCIcon } from "./icons";
import { TCPanel, type TCTabId } from "./TCPanel";
import "./twocode.css";

const MINI_WIDTH = 144;
const MINI_HEIGHT = 56;
const MIN_PILL_WIDTH = 144;
const MAX_PILL_WIDTH = 620;
const PILL_HEIGHT = 66;
const HOVER_LINGER_MS = 5000;
type CompactMode = "mini" | "pill" | "hud" | "hidden";
type PillKind = "status" | "music" | "timer";
const pad2 = (value: number) => String(value).padStart(2, "0");
const clockText = (now: Date) => `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
const dateText = (now: Date) => now.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
const focusClock = (seconds: number) => { const safe = Math.max(0, Math.ceil(seconds)); return `${pad2(Math.floor(safe / 60))}:${pad2(safe % 60)}`; };
const phaseLabel = (kind: string) => (kind === "short" ? "Short break" : kind === "long" ? "Long break" : "Focus");
function sparkPoints(values: number[]): string {
  const usable = values.filter((value) => Number.isFinite(value)).slice(-48);
  if (usable.length < 2) return "";
  const min = Math.min(...usable);
  const max = Math.max(...usable);
  const span = Math.max(1, max - min);
  return usable.map((value, index) => `${(2.5 + (index / (usable.length - 1)) * 55).toFixed(1)},${(25.5 - ((value - min) / span) * 23).toFixed(1)}`).join(" ");
}

export function TwoCodeIsland() {
  const b = useBloop();
  const { expanded, media, settings, command, weather, focus, game, hardware, hardwareHistory, devices, battery, notification, toggle, hover, control, setMicMuted, updateSettings, focusPause, focusResume, focusReset } = b;
  const now = useNow(1000);
  const art = useMediaArt(media);
  const pos = usePlaybackPosition(media);
  const lyrics = useLyrics(media);
  const lines = lyrics.result?.kind === "synced" ? lyrics.result.lines : [];
  const idx = activeLineIndex(lines, pos);
  let lyricA = "";
  let lyricB = "";
  if (lines.length) {
    if (idx >= 0) { lyricA = lines[idx]?.text ?? ""; lyricB = lines[idx + 1]?.text ?? lines[idx + 2]?.text ?? ""; }
    else { lyricA = lines[0]?.text ?? ""; lyricB = lines[1]?.text ?? ""; }
  }
  const lyricKey = lines.length ? String(idx >= 0 ? idx : "pre") : "none";
  const musicLine1 = lyricA || media.title.trim() || "Unknown title";
  const musicLine2 = lyricB || media.artist.trim() || (lyricA ? "Unknown artist" : "Now playing");
  const hasTrack = media.has_session && media.title.trim().length > 0;
  const musicPlaying = hasTrack && media.playing;
  const progress = media.duration_ms > 0 ? Math.max(0, Math.min(100, (pos / media.duration_ms) * 100)) : 0;
  const repeatOn = media.repeat === "track" || media.repeat === "list";
  const time = clockText(now);
  const w = weather.data;
  const showClock = settings.compact_show_clock;
  const showWeather = settings.compact_show_weather && w != null;
  const copy = compactCopy(command, media, battery, notification);
  const micOn = devices.microphone;
  const camOn = devices.camera;
  const micMuted = devices.mic_muted === true;
  const focusActive = focus.running || focus.finished || focus.remaining_secs !== focus.total_secs;
  const focusPct = focus.total_secs > 0 ? Math.max(0, Math.min(1, 1 - focus.remaining_secs / focus.total_secs)) : 0;
  const focusState = focus.running ? "Running" : focus.finished ? "Complete" : focusActive ? "Paused" : "Ready";
  const gameHud = game.active && settings.auto_game_hud;
  const gameHideBloop = game.active && settings.game_hide_bloop;
  const gameElapsed = gameHud ? Math.max(0, now.getTime() - game.detected_at_ms) : 0;
  const gameTimer = formatGameTime(gameElapsed);
  const gameProfile = game.exe ? settings.game_hud_profiles[game.exe.toLowerCase()] : undefined;
  const hudStatIds = gameProfile ?? settings.game_hud_stats;
  const hudStats = gameHud ? hudStatIds.map((id) => statFor(id, hardware, time)).filter((stat): stat is NonNullable<typeof stat> => stat !== null) : [];
  const hudKey = hudStats.map((stat) => `${stat.label}=${stat.value}`).join("|");
  const frameTimes = hardware.frame_times_ms ?? [];
  const fpsHistory = hardwareHistory.map((sample) => sample.fps).filter((value): value is number => value != null && Number.isFinite(value));
  const graphValues = frameTimes.length >= 2 ? frameTimes : fpsHistory.length >= 2 ? fpsHistory : hardwareHistory.map((sample) => sample.cpu_percent);
  const graphPoints = sparkPoints(graphValues);
  const graphTitle = IS_MOCK ? "Sample game graph" : frameTimes.length >= 2 ? "Live frame time graph (ms)" : fpsHistory.length >= 2 ? "Live frame-rate graph" : "Live CPU graph";
  const [hovered, setHovered] = useState(false);
  const [lingering, setLingering] = useState(false);
  const lingerTimer = useRef<number | null>(null);
  const [moving, setMoving] = useState(false);
  const [timerBusy, setTimerBusy] = useState(false);
  const [openTab, setOpenTab] = useState<TCTabId>("home");
  const compactLocked = settings.compact_locked && !expanded;
  const revealed = hovered || lingering || settings.compact_pinned;
  const showMusicPill = hasTrack && (revealed || musicPlaying) && !gameHud && !gameHideBloop;
  let compactMode: CompactMode = "mini";
  let pillKind: PillKind = "status";
  if (gameHud) compactMode = "hud";
  else if (gameHideBloop) compactMode = "hidden";
  else if (showMusicPill) { compactMode = "pill"; pillKind = "music"; }
  else if (focusActive) { compactMode = "pill"; pillKind = "timer"; }
  else if (revealed) { compactMode = "pill"; pillKind = "status"; }
  const isHudOnly = compactMode === "hud" && !expanded;
  const overlayPinned = gameHud && settings.game_overlay_pinned;
  const moveDisabled = gameHud && overlayPinned;
  const pinOn = gameHud ? settings.game_overlay_pinned : settings.compact_pinned;
  const focusWasRunning = useRef(false);
  useEffect(() => {
    if (focusWasRunning.current && !focus.running && focus.finished && settings.focus_sound) playChime();
    focusWasRunning.current = focus.running;
  }, [focus.running, focus.finished, settings.focus_sound]);
  useEffect(() => { if (gameHud && expanded) toggle(); }, [gameHud, expanded, toggle]);
  const clearLinger = () => { if (lingerTimer.current !== null) { window.clearTimeout(lingerTimer.current); lingerTimer.current = null; } };
  useEffect(() => {
    if (expanded || compactLocked || gameHud || gameHideBloop) { clearLinger(); setHovered(false); setLingering(false); }
  }, [expanded, compactLocked, gameHud, gameHideBloop]);
  useEffect(() => clearLinger, []);
  const compactRef = useRef<HTMLDivElement | null>(null);
  const lastSize = useRef({ width: MINI_WIDTH, height: MINI_HEIGHT });
  const [compactSize, setCompactSize] = useState({ width: MINI_WIDTH, height: MINI_HEIGHT });
  useLayoutEffect(() => {
    if (expanded) return;
    let width = MINI_WIDTH;
    let height = MINI_HEIGHT;
    if (compactMode === "pill" || compactMode === "hud") {
      const el = compactRef.current;
      if (!el) return;
      const prev = { right: el.style.right, width: el.style.width, minWidth: el.style.minWidth };
      el.style.right = "auto";
      el.style.width = "max-content";
      el.style.minWidth = "0";
      const natural = el.offsetWidth;
      el.style.right = prev.right;
      el.style.width = prev.width;
      el.style.minWidth = prev.minWidth;
      width = Math.min(MAX_PILL_WIDTH, Math.max(MIN_PILL_WIDTH, Math.ceil(natural)));
      height = PILL_HEIGHT;
    }
    if (width === lastSize.current.width && height === lastSize.current.height) return;
    lastSize.current = { width, height };
    setCompactSize({ width, height });
    if (!IS_MOCK) void bridge.setCompactSize(width, height).catch((error) => console.error("Bloop: could not resize the compact pill", error));
  }, [expanded, compactMode, pillKind, hudKey, game.name, gameHideBloop, settings.compact_show_clock, settings.compact_show_weather, micOn, camOn, micMuted, hasTrack]);
  const revealCompact = () => {
    if (expanded || compactLocked || gameHud || gameHideBloop) return;
    clearLinger();
    setLingering(false);
    if (!hovered) { setHovered(true); hover(); }
  };
  const leaveCompact = () => {
    setHovered(false);
    if (expanded || compactLocked || gameHud || gameHideBloop) return;
    clearLinger();
    setLingering(true);
    lingerTimer.current = window.setTimeout(() => { lingerTimer.current = null; setLingering(false); }, HOVER_LINGER_MS);
  };
  const moveDrag = useRef<{ id: number; x: number; y: number } | null>(null);
  const movePending = useRef({ dx: 0, dy: 0 });
  const moveFrame = useRef<number | null>(null);
  const flushMove = () => {
    moveFrame.current = null;
    const { dx, dy } = movePending.current;
    movePending.current = { dx: 0, dy: 0 };
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
    void bridge.moveIsland(dx, dy).catch((error) => console.error("Bloop: could not move the island", error));
  };
  const startMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || moveDisabled) return;
    event.stopPropagation(); event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    moveDrag.current = { id: event.pointerId, x: event.screenX, y: event.screenY };
    setMoving(true);
  };
  const onMoveHandle = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = moveDrag.current;
    if (!drag || event.pointerId !== drag.id) return;
    const scale = window.devicePixelRatio || 1;
    movePending.current.dx += (event.screenX - drag.x) * scale;
    movePending.current.dy += (event.screenY - drag.y) * scale;
    drag.x = event.screenX; drag.y = event.screenY;
    if (moveFrame.current === null) moveFrame.current = window.requestAnimationFrame(flushMove);
  };
  const endMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = moveDrag.current;
    if (!drag || event.pointerId !== drag.id) return;
    moveDrag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (moveFrame.current !== null) { window.cancelAnimationFrame(moveFrame.current); moveFrame.current = null; }
    flushMove(); setMoving(false);
    void bridge.finishIslandMove().catch((error) => console.error("Bloop: could not save the island position", error));
  };
  const resetIsland = () => {
    if (compactLocked || moveDisabled) return;
    void bridge.resetIslandPosition().catch((error) => console.error("Bloop: could not reset the island position", error));
  };
  const toggleLock = () => {
    const next = !settings.compact_locked;
    if (next) setHovered(false);
    updateSettings({ compact_locked: next });
  };
  const togglePin = () => {
    if (gameHud) { updateSettings({ game_overlay_pinned: !settings.game_overlay_pinned }); return; }
    const next = !settings.compact_pinned;
    if (next) { clearLinger(); setHovered(false); setLingering(false); }
    updateSettings({ compact_pinned: next });
  };
  const runTimer = (work: Promise<unknown>) => {
    if (timerBusy) return;
    setTimerBusy(true);
    void work.catch(() => undefined).finally(() => setTimerBusy(false));
  };
  const toggleTimer = () => { if (timerBusy || focus.finished) return; runTimer(focus.running ? focusPause() : focusResume()); };
  const resetTimer = () => { if (timerBusy) return; runTimer(focusReset()); };
  const openForCompact = () => { if (compactMode === "pill") setOpenTab(pillKind === "music" ? "music" : pillKind === "timer" ? "focus" : "home"); };
  const onIslandClick = (event: MouseEvent) => {
    const target = event.target as HTMLElement;
    if (target.closest(".tc-panel, [data-no-toggle]")) return;
    if (expanded || gameHud || compactMode === "hidden" || settings.compact_locked) return;
    openForCompact();
    toggle();
  };
  const onIslandKey = (event: ReactKeyboardEvent) => {
    if (event.target !== event.currentTarget) return;
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    if (expanded || gameHud || compactMode === "hidden" || settings.compact_locked) return;
    openForCompact();
    toggle();
  };
  const lockButton = (
    <button type="button" className="tc-cbtn" data-no-toggle data-on={settings.compact_locked} aria-pressed={settings.compact_locked} aria-label={settings.compact_locked ? "Unlock compact pill" : "Lock compact pill"} title={settings.compact_locked ? "Pill locked" : "Lock pill as a click-through overlay"} onClick={(event) => { event.stopPropagation(); toggleLock(); }}>
      <TCIcon name={settings.compact_locked ? "lock" : "lockOpen"} size={13} />
    </button>
  );
  const pinButton = (
    <button type="button" className="tc-cbtn" data-no-toggle data-on={pinOn} aria-pressed={pinOn} aria-label={gameHud ? (pinOn ? "Unpin game overlay" : "Pin game overlay") : (pinOn ? "Unpin compact pill" : "Keep compact pill visible")} title={gameHud ? (pinOn ? "Game overlay pinned — click to unpin" : "Pin game overlay in place") : (pinOn ? "Stay visible is on" : "Stay visible — keep the compact pill on screen")} onClick={(event) => { event.stopPropagation(); togglePin(); }}>
      <TCIcon name="pin" size={13} />
    </button>
  );
  const moveButton = (
    <button type="button" className="tc-cbtn tc-cbtn--move" data-no-toggle data-moving={moving || undefined} data-disabled={moveDisabled || undefined} disabled={moveDisabled} aria-label={gameHud ? "Move game overlay" : "Move Bloop"} aria-pressed={moving} title={moveDisabled ? "Game overlay is pinned — unpin it to move" : gameHud ? "Drag to move the game overlay · double-click to reset" : "Drag to move Bloop · double-click to reset"} onPointerDown={startMove} onPointerMove={onMoveHandle} onPointerUp={endMove} onPointerCancel={endMove} onDoubleClick={(event) => { event.stopPropagation(); resetIsland(); }} onClick={(event) => event.stopPropagation()}>
      <TCIcon name="move" size={13} />
    </button>
  );
  const pillControls = (
    <div className="tc-cbtns" role="group" aria-label="Pill controls">
      {!gameHud && lockButton}
      {pinButton}
      {moveButton}
    </div>
  );
  const hudControls = (
    <div className="tc-cbtns" role="group" aria-label="Game overlay controls">
      {pinButton}
      {moveButton}
    </div>
  );
  const islandLabel = expanded ? "Bloop, click to collapse" : compactMode === "hidden" ? "Bloop is hidden while gaming" : compactMode === "hud" ? `Game HUD · ${game.name}` : compactLocked ? "Bloop, pill locked" : pillKind === "music" ? "Bloop, now playing" : pillKind === "timer" ? "Bloop, timer" : "Bloop, click to expand";
  return (
    <EyeTrackingProvider enabled={settings.eye_tracking}>
      <div className="tc-stage" data-style={settings.surface_style === "matte" || settings.surface_style === "midnight" ? "matte" : "glass"} data-ui-style={settings.ui_style ?? "twocode"} style={{ "--tc-pill-w": `${compactSize.width}px`, "--tc-pill-h": `${compactSize.height}px` } as CSSProperties} onMouseEnter={revealCompact} onMouseMove={revealCompact} onMouseLeave={leaveCompact}>
        <div className="tc-island" data-expanded={expanded} data-mode={compactMode} data-music={musicPlaying ? "true" : undefined} data-timer={focusActive ? "true" : undefined} data-locked={compactLocked || undefined} data-overlay-pinned={overlayPinned || undefined} role={isHudOnly || compactMode === "hidden" ? "group" : "button"} tabIndex={isHudOnly || compactMode === "hidden" ? -1 : 0} aria-expanded={isHudOnly || compactMode === "hidden" ? undefined : expanded} aria-label={islandLabel} onClick={onIslandClick} onKeyDown={onIslandKey}>
          <div className="tc-island__bg" aria-hidden="true" />
          <div className="tc-compact" ref={compactRef} data-kind={pillKind} aria-hidden={expanded}>
            {compactMode === "mini" && (
              <div className="tc-mini" aria-label="Bloop"><Orb size={60} mood={command.state} /></div>
            )}
            {compactMode === "pill" && pillKind === "status" && (
              <div className="tc-pill tc-pill--status">
                <Orb size={36} mood={command.state} />
                <div className="tc-pill__text">
                  <span className="tc-pill__title">{copy.title}</span>
                  <span className="tc-pill__sub">{copy.subtitle}</span>
                </div>
                {(showClock || showWeather) && (
                  <div className="tc-pill__meta">
                    <div className="tc-pill__metatop">
                      {showClock && <b>{time}</b>}
                      {showWeather && w && <span title={`${conditionLabel(w.code)} · ${w.place}`}>{displayTemp(w.temperatureC, settings.weather_unit)}</span>}
                    </div>
                    <span className="tc-pill__metabot">{showClock ? dateText(now) : showWeather && w ? conditionLabel(w.code) : ""}</span>
                  </div>
                )}
                {(micOn || camOn || micMuted) && (
                  <div className="tc-pill__priv">
                    {(micOn || micMuted) && (
                      <button type="button" className="tc-pbtn" data-no-toggle data-muted={micMuted} aria-pressed={micMuted} aria-label={micMuted ? "Unmute microphone" : "Mute microphone"} title={micMuted ? "Microphone muted — click to unmute" : "Click to mute microphone"} onClick={(event) => { event.stopPropagation(); setMicMuted(!micMuted); }}>
                        <TCIcon name={micMuted ? "micOff" : "mic"} size={13} />
                      </button>
                    )}
                    {camOn && <span className="tc-pill__camon" title="Camera is in use"><TCIcon name="camera" size={13} /></span>}
                  </div>
                )}
                {pillControls}
              </div>
            )}
            {compactMode === "pill" && pillKind === "music" && (
              <div className="tc-pill tc-pill--music">
                <span className="tc-pill__art" data-empty={!art.url}>{art.url ? <img src={art.url} alt="" /> : <TCIcon name="music" size={20} />}</span>
                <div className="tc-pill__text">
                  <div className="tc-pill__lyrics" key={lyricKey} data-has-lyrics={lines.length > 0}>
                    <span className="tc-pill__lyricline" data-role="now">{musicLine1}</span>
                    <span className="tc-pill__lyricline" data-role="next">{musicLine2}</span>
                  </div>
                  <span className="tc-pill__seek" aria-hidden="true"><i style={{ width: `${progress}%` }} /></span>
                </div>
                {focusActive && (
                  <button type="button" className="tc-pill__timer" data-no-toggle data-running={focus.running} data-done={focus.finished} disabled={timerBusy || focus.finished} aria-label={focus.finished ? "Timer finished" : focus.running ? "Pause timer" : "Resume timer"} title={focus.finished ? "Timer finished" : focus.running ? "Pause timer" : "Resume timer"} onClick={(event) => { event.stopPropagation(); toggleTimer(); }}>
                    <TCIcon name="timer" size={14} /><span>{focus.finished ? "Done" : focusClock(focus.remaining_secs)}</span>
                  </button>
                )}
                <div className="tc-mbtns" role="group" aria-label="Playback controls">
                  <button type="button" className="tc-mbtn" data-no-toggle aria-label="Previous track" title="Previous track" onClick={(event) => { event.stopPropagation(); control("prev"); }}><TCIcon name="prev" size={12} /></button>
                  <button type="button" className="tc-mbtn tc-mbtn--main" data-no-toggle aria-label={media.playing ? "Pause" : "Play"} title={media.playing ? "Pause" : "Play"} onClick={(event) => { event.stopPropagation(); control("toggle"); }}><TCIcon name={media.playing ? "pause" : "play"} size={13} /></button>
                  <button type="button" className="tc-mbtn" data-no-toggle aria-label="Next track" title="Next track" onClick={(event) => { event.stopPropagation(); control("next"); }}><TCIcon name="next" size={12} /></button>
                  <button type="button" className="tc-mbtn tc-mbtn--repeat" data-no-toggle data-on={repeatOn} aria-pressed={repeatOn} aria-label={repeatOn ? "Turn repeat off" : "Repeat track"} title={repeatOn ? "Repeat on — click to turn off" : "Repeat track"} onClick={(event) => { event.stopPropagation(); control("repeat"); }}><TCIcon name="repeat" size={12} /></button>
                </div>
                <span className="tc-pill__eyes"><Orb size={26} mood="happy" bare /></span>
                {pillControls}
              </div>
            )}
            {compactMode === "pill" && pillKind === "timer" && (
              <div className="tc-pill tc-pill--timer" data-running={focus.running} data-done={focus.finished}>
                <Orb size={34} mood={focus.running || focus.finished ? "happy" : "sleepy"} />
                <div className="tc-pill__timerwrap">
                  <span className="tc-pill__timerphase">{phaseLabel(focus.kind)} · {focusState}</span>
                  <span className="tc-pill__timerclock" role="timer">{focus.finished ? "Done" : focusClock(focus.remaining_secs)}</span>
                  <span className="tc-pill__timerbar" aria-hidden="true"><i style={{ width: `${Math.round(focusPct * 100)}%` }} /></span>
                </div>
                <div className="tc-tbtns" role="group" aria-label="Timer controls">
                  {!focus.finished && (
                    <button type="button" className="tc-tbtn tc-tbtn--main" data-no-toggle disabled={timerBusy} aria-label={focus.running ? "Pause timer" : "Resume timer"} title={focus.running ? "Pause timer" : "Resume timer"} onClick={(event) => { event.stopPropagation(); toggleTimer(); }}><TCIcon name={focus.running ? "pause" : "play"} size={15} /></button>
                  )}
                  <button type="button" className="tc-tbtn" data-no-toggle disabled={timerBusy} aria-label="Reset timer" title="Reset timer" onClick={(event) => { event.stopPropagation(); resetTimer(); }}><TCIcon name="reset" size={14} /></button>
                </div>
                {pillControls}
              </div>
            )}
            {compactMode === "hud" && (
              <div className={`tc-hud${gameHideBloop ? " tc-hud--no-orb" : ""}`} role="group" aria-label={`Game HUD · ${game.name}`}>
                {!gameHideBloop && <Orb size={30} mood="happy" />}
                <div className="tc-hud__main">
                  <div className="tc-hud__top">
                    <span className="tc-hud__name"><i className="tc-hud__live" aria-hidden="true" />{game.name}</span>
                    <span className="tc-hud__timer" role="timer" aria-label="Game session time">{gameTimer}</span>
                  </div>
                  <div className="tc-hud__stats">
                    {hudStats.map((stat, index) => (
                      <span key={`${stat.label}-${index}`} title={stat.title}><TCIcon name={stat.icon} size={11} />{stat.label} <b>{stat.value}</b></span>
                    ))}
                    {hudStats.length === 0 && <span className="tc-hud__nostats">No HUD stats selected</span>}
                  </div>
                </div>
                <div className={`tc-hud__graph${graphPoints ? "" : " tc-hud__graph--empty"}`} title={graphTitle} aria-hidden="true">
                  {graphPoints ? <svg viewBox="0 0 60 28" preserveAspectRatio="none"><polyline points={graphPoints} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg> : <span>…</span>}
                </div>
                {hudControls}
              </div>
            )}
          </div>
          {expanded && (
            <div className="tc-expanded">
              <TCPanel b={b} startTab={openTab} />
            </div>
          )}
        </div>
      </div>
    </EyeTrackingProvider>
  );
}

