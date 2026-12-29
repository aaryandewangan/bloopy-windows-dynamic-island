import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { useBloop, type NotificationPing } from "../hooks/useBloop";
import { useNow } from "../hooks/useNow";
import { usePlaybackPosition, useLyrics } from "../hooks/useLyrics";
import { activeLineIndex } from "../services/lyrics";
import { useArtPalette, useMediaArt } from "../services/mediaArt";
import { useLogoPalette } from "../services/logoColor";
import { bridge, IS_MOCK } from "../services/bridge";
import { compactCopy } from "../services/copy";
import { formatGameTime, statFor } from "../services/hud";
import { clearCustomChime, loadCustomChime, playChime } from "../services/chime";
import { conditionLabel, displayTemp } from "../services/weather";
import { EyeTrackingProvider, Orb } from "./Orb";
import { BloopIcon } from "./icons";
import { NotificationLogo } from "./NotificationLogo";
import { BloopPanel, type BloopTabId } from "./BloopPanel";
import { BloopTutorial } from "./BloopTutorial";
import "./bloop.css";

const MINI_WIDTH = 128;
const MINI_HEIGHT = 32;
/** Top Notch game HUD height: half the 46px pill. Rounded keeps PILL_HEIGHT. */
const NOTCH_HUD_HEIGHT = 23;
/** Rounded look resting size: a low eyes-only strip (mirrors Rust COMPACT_ROUNDED_MINI_*). */
const ROUNDED_MINI_WIDTH = 128;
const ROUNDED_MINI_HEIGHT = 22;
const MIN_PILL_WIDTH = 128;
const MAX_PILL_WIDTH = 620;
const PILL_HEIGHT = 46;
/** Expanded island content box; mirrors Rust `EXPANDED_PILL_*`. */
const EXPANDED_WIDTH = 760;
const EXPANDED_HEIGHT = 420;
const HOVER_LINGER_MS = 5000;
/** How long a notification-triggered stage-1 popup stays before minimizing. */
const NOTICE_POPUP_MS = 6000;
/** Top Notch silhouette tokens (px): the top corners flare `spike` px past the
 *  body sides and the bottom corners round at `radius`. Mirrored in bloop.css. */
const NOTCH_TOKENS = {
  expanded: { spike: 14, radius: 38 },
  pill: { spike: 10, radius: 30 },
  hud: { spike: 5, radius: 9 },
  mini: { spike: 8, radius: 20 },
} as const;
type CompactMode = "mini" | "pill" | "hud" | "hidden";
type PillKind = "status" | "music" | "timer" | "notice";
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

type NotchGeometry = { path: string; mask: string; width: number; height: number };

/**
 * Top Notch outline for a `width × height` island: sharp full-width top
 * corners that swoop inward to the inset body sides, then a rounded bottom.
 * The flare follows `inset(y) = s·(2u − u²)` for `u = y / s`; a cubic Bézier
 * with control points at the thirds reproduces that curve exactly.
 */
function notchGeometry(width: number, height: number, spike: number, radius: number): NotchGeometry {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const s = Math.max(0, Math.min(spike, w / 4, h / 2));
  const r = Math.max(0, Math.min(radius, h - s, (w - 2 * s) / 2));
  const n = (value: number) => Number(value.toFixed(3));
  const path = [
    "M0 0",
    `H${n(w)}`,
    `C${n(w - (2 * s) / 3)} ${n(s / 3)} ${n(w - s)} ${n((2 * s) / 3)} ${n(w - s)} ${n(s)}`,
    `V${n(h - r)}`,
    `A${n(r)} ${n(r)} 0 0 1 ${n(w - s - r)} ${n(h)}`,
    `H${n(s + r)}`,
    `A${n(r)} ${n(r)} 0 0 1 ${n(s)} ${n(h - r)}`,
    `V${n(s)}`,
    `C${n(s)} ${n((2 * s) / 3)} ${n((2 * s) / 3)} ${n(s / 3)} 0 0`,
    "Z",
  ].join(" ");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><path d="${path}" fill="#000"/></svg>`;
  return { path, mask: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, width: w, height: h };
}

export function BloopIsland() {
  const b = useBloop();
  const { expanded, focusLossTick, media, settings, command, weather, focus, game, hardware, hardwareHistory, devices, battery, notification, ready, subscribeEye, toggle, hover, setBlurHold, setMicMuted, updateSettings, focusPause, focusResume, focusReset } = b;
  const roundedLook = settings.ui_style === "bloop";
  const now = useNow(1000);
  const art = useMediaArt(media);
  const palette = useArtPalette(art.url, art.tint);
  const pos = usePlaybackPosition(media);
  const lyrics = useLyrics(media);
  const lines = lyrics.result?.kind === "synced" ? lyrics.result.lines : [];
  const idx = activeLineIndex(lines, pos - (settings.lyrics_offset_ms ?? 0) + 110);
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
  const time = clockText(now);
  const dateLabel = dateText(now);
  const w = weather.data;
  const showClock = settings.compact_show_clock;
  const showWeather = settings.compact_show_weather && w != null;
  const copy = compactCopy(command, media, battery, notification);
  const micOn = devices.microphone;
  const camOn = devices.camera;
  const micMuted = devices.mic_muted === true;
  const focusActive = focus.running || focus.finished || focus.paused || focus.remaining_secs !== focus.total_secs;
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
  // Stage-1 "force minimize" skips the linger and holds the eyes-only stage-2
  // strip until the island is opened again, even if a track, timer or
  // notification would otherwise keep the stage-1 pill revealed.
  const [forcedMini, setForcedMini] = useState(false);
  const forcedMiniRef = useRef(forcedMini);
  forcedMiniRef.current = forcedMini;
  const [moving, setMoving] = useState(false);
  const [timerBusy, setTimerBusy] = useState(false);
  const [openTab, setOpenTab] = useState<BloopTabId>("home");
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [tutorialReplay, setTutorialReplay] = useState(false);
  const onboardingAutoOpenedRef = useRef(false);
  // The latest notification to pop the stage-1 pill for; cleared by its own
  // timeout, by expanding the island, or when a newer notification replaces it.
  const [notice, setNotice] = useState<NotificationPing | null>(null);
  const noticePalette = useLogoPalette(notice && !expanded ? notice.info.logo : "");
  const expandedRef = useRef(expanded);
  const tabRef = useRef(openTab);
  expandedRef.current = expanded;
  tabRef.current = openTab;
  const showFirstRun = ready && !IS_MOCK && !settings.onboarding_completed;
  // First run opens the island once with the tour; collapsing it keeps the
  // tour open so the next expansion picks up where the user left off.
  useEffect(() => {
    if (!showFirstRun || onboardingAutoOpenedRef.current) return;
    onboardingAutoOpenedRef.current = true;
    setTutorialReplay(false);
    setTutorialOpen(true);
    if (!expandedRef.current) toggle();
  }, [showFirstRun, toggle]);
  const playTutorial = useCallback(() => {
    setTutorialReplay(true);
    setTutorialOpen(true);
    if (!expandedRef.current) toggle();
  }, [toggle]);
  const finishTutorial = useCallback(() => {
    setTutorialOpen(false);
    if (!settings.onboarding_completed) void updateSettings({ onboarding_completed: true });
  }, [settings.onboarding_completed, updateSettings]);
  const compactLocked = settings.compact_locked && !expanded;
  // Revealed minimized surfaces: pointer hover, the linger after leaving, or
  // Stay visible / pinned. The game HUD is a revealed surface too, so even a
  // detected game rests minimized as the eyes-only strip and the HUD comes
  // back on hover or with the overlay pinned.
  const pinnedReveal = gameHud ? settings.game_overlay_pinned : settings.compact_pinned;
  // A notification arriving while the island is minimized pops the stage-1
  // pill, coloured from its app logo, and minimizes again after the timeout.
  const noticeActive = !!notice && !expanded && !gameHud && !gameHideBloop && !forcedMini;
  // A playing track or a running focus timer keeps the stage-1 pill revealed
  // on its own; the island only falls back to the stage-2 eyes strip once both
  // stop. Forced mini wins over every reveal source until the user opens it.
  const revealed = !forcedMini && (hovered || lingering || pinnedReveal || musicPlaying || focus.running || noticeActive);
  let compactMode: CompactMode = "mini";
  let pillKind: PillKind = "status";
  if (gameHud) compactMode = revealed ? "hud" : "mini";
  else if (gameHideBloop) compactMode = "hidden";
  else if (revealed) {
    compactMode = "pill";
    pillKind = noticeActive ? "notice" : hasTrack ? "music" : focusActive ? "timer" : "status";
  }
  const isHudOnly = compactMode === "hud" && !expanded;
  // Native liquid-rust glass look. Mirrors the CSS radii: Rounded expands to
  // 20px, rests at 14px and mini at 10px; Top Notch hangs from the top edge
  // (38px expanded, 30px pill, 20px mini, 9px HUD) so only its bottom corners round.
  const surfaceIsSolid = settings.surface_style === "matte" || settings.surface_style === "midnight";
  const glassActive = !surfaceIsSolid && compactMode !== "hidden";
  const glassRadius = expanded ? (roundedLook ? 20 : 38) : roundedLook ? (compactMode === "mini" ? 10 : 14) : compactMode === "mini" ? NOTCH_TOKENS.mini.radius : compactMode === "hud" ? 9 : 30;
  const glassTopFlush = !roundedLook;
  const glassImgRef = useRef<HTMLImageElement | null>(null);
  const glassActiveRef = useRef(false);
  const glassReadyRef = useRef(false);
  const [glassReady, setGlassReady] = useState(false);
  // CSS glass is only the fallback (mock runtime, native failure, or a renderer
  // that never delivers a first frame). While native glass starts up the island
  // keeps the solid deck and then reveals the first decoded frame, so switching
  // Black -> Glass never flashes the violet CSS gradients.
  const [glassFallback, setGlassFallback] = useState(false);
  const nativeGlass = glassActive && !IS_MOCK && !glassFallback;
  const glassLive = nativeGlass && glassReady;
  useEffect(() => {
    glassActiveRef.current = glassActive;
    if (!glassActive) {
      glassReadyRef.current = false;
      setGlassReady(false);
      if (glassImgRef.current) glassImgRef.current.removeAttribute("src");
    }
  }, [glassActive]);
  useEffect(() => {
    if (IS_MOCK) return;
    let live = true;
    let unlisten: (() => void) | undefined;
    bridge
      .onGlassFrame((frame) => {
        if (!live || !glassActiveRef.current) return;
        const img = glassImgRef.current;
        if (!img) return;
        const src = `data:image/jpeg;base64,${frame}`;
        img.src = src;
        if (glassReadyRef.current) return;
        // Reveal only once the first frame is decoded so the hand-off from the
        // solid deck to glass never paints a blank frame.
        img.decode()
          .then(() => {
            if (!live || !glassActiveRef.current || img.src !== src) return;
            glassReadyRef.current = true;
            setGlassFallback(false);
            setGlassReady(true);
          })
          .catch(() => {});
      })
      .then((off) => {
        if (live) unlisten = off;
        else off();
      });
    return () => {
      live = false;
      unlisten?.();
    };
  }, []);
  useEffect(() => {
    if (IS_MOCK) return;
    const translucency = Math.max(0, Math.min(1, settings.glass_translucency ?? 1));
    void bridge
      .setLiquidGlass({ enabled: glassActive, radius: glassRadius, top_flush: glassTopFlush, translucency })
      .catch(() => {
        if (glassActive) setGlassFallback(true);
      });
  }, [glassActive, glassRadius, glassTopFlush, settings.glass_translucency]);
  useEffect(() => {
    if (IS_MOCK || !glassActive) {
      setGlassFallback(false);
      return;
    }
    if (glassReady) return;
    // The first frame includes GPU and pipeline start-up; only after that does
    // the CSS glass take over as the fallback.
    const timer = window.setTimeout(() => {
      if (!glassReadyRef.current && glassActiveRef.current) setGlassFallback(true);
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [glassActive, glassReady]);
  const overlayPinned = gameHud && settings.game_overlay_pinned;
  // Top Notch is pinned to the top-center of the primary monitor; only the
  // Rounded look carries the drag handle.
  const moveDisabled = (gameHud && overlayPinned) || !roundedLook;
  const pinOn = gameHud ? settings.game_overlay_pinned : settings.compact_pinned;
  const focusSoundFile = settings.focus_sound_custom_file;
  useEffect(() => {
    // Warm the imported sound before a timer can finish; a failed load stays
    // silent here and playChime falls back to the built-in chime.
    if (!focusSoundFile) {
      clearCustomChime();
      return;
    }
    void loadCustomChime(focusSoundFile).catch(() => undefined);
  }, [focusSoundFile]);
  const focusWasRunning = useRef(false);
  useEffect(() => {
    if (focusWasRunning.current && !focus.running && focus.finished && settings.focus_sound) {
      playChime(settings.focus_sound_choice, settings.focus_sound_custom_file);
    }
    focusWasRunning.current = focus.running;
  }, [focus.running, focus.finished, settings.focus_sound, settings.focus_sound_choice, settings.focus_sound_custom_file]);
  const gameHudRef = useRef(gameHud);
  useEffect(() => {
    // Collapse once when a game starts so the HUD takes over; expanding the
    // HUD afterwards must stay open until the user closes it.
    if (gameHud && !gameHudRef.current && expanded) toggle();
    gameHudRef.current = gameHud;
  }, [gameHud, expanded, toggle]);
  const noticeSeqRef = useRef(0);
  const notificationPing = b.notificationPing;
  useEffect(() => {
    if (!notificationPing || notificationPing.seq === noticeSeqRef.current) return;
    noticeSeqRef.current = notificationPing.seq;
    // Expanded arrivals raise the in-panel toast instead; game HUD and hidden
    // gaming states keep their own surfaces.
    if (expandedRef.current || forcedMiniRef.current || gameHud || gameHideBloop) return;
    setNotice(notificationPing);
  }, [notificationPing, gameHud, gameHideBloop]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => {
      setNotice((current) => (current && current.seq === notice.seq ? null : current));
    }, NOTICE_POPUP_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (expanded) setNotice(null);
  }, [expanded]);
  useEffect(() => {
    // Opening the island is the way back out of forced mini; collapsing it
    // again uses the normal stage-1 linger rules.
    if (expanded && forcedMini) setForcedMini(false);
  }, [expanded, forcedMini]);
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
    let width = roundedLook ? ROUNDED_MINI_WIDTH : MINI_WIDTH;
    let height = roundedLook ? ROUNDED_MINI_HEIGHT : MINI_HEIGHT;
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
      height = compactMode === "hud" && !roundedLook ? NOTCH_HUD_HEIGHT : PILL_HEIGHT;
    }
    if (width === lastSize.current.width && height === lastSize.current.height) return;
    lastSize.current = { width, height };
    setCompactSize({ width, height });
    if (!IS_MOCK) void bridge.setCompactSize(width, height).catch((error) => console.error("Bloop: could not resize the compact pill", error));
  }, [
    expanded, roundedLook, compactMode, pillKind, copy.title, copy.subtitle, time, dateLabel,
    showClock, showWeather, w?.temperatureC, w?.code, w?.place, settings.weather_unit,
    musicLine1, musicLine2, media.title, media.artist, art.url,
    focusActive, focus.running, focus.finished, focus.paused, focus.kind, focus.remaining_secs, focus.total_secs,
    gameHud, gameHideBloop, game.name, gameTimer, hudKey, graphPoints,
    micOn, camOn, micMuted, hasTrack,
    notice?.seq, notice?.info.app, notice?.info.title, notice?.info.body, notice?.info.logo,
    compactLocked, settings.compact_locked, pinOn, moveDisabled, moving, overlayPinned,
  ]);
  const pointerInsideRef = useRef(false);
  const revealSuppressedRef = useRef(false);
  const wasExpandedRef = useRef(expanded);
  const revealCompact = () => {
    pointerInsideRef.current = true;
    if (expanded || compactLocked || gameHideBloop || forcedMiniRef.current || revealSuppressedRef.current) return;
    clearLinger();
    setLingering(false);
    if (!hovered) { setHovered(true); hover(); }
  };
  const leaveCompact = () => {
    pointerInsideRef.current = false;
    if (forcedMiniRef.current) {
      setHovered(false);
      clearLinger();
      setLingering(false);
      return;
    }
    if (revealSuppressedRef.current) {
      revealSuppressedRef.current = false;
      setHovered(false);
      clearLinger();
      setLingering(false);
      return;
    }
    setHovered(false);
    if (expanded || compactLocked || gameHideBloop) return;
    clearLinger();
    setLingering(true);
    lingerTimer.current = window.setTimeout(() => { lingerTimer.current = null; setLingering(false); }, HOVER_LINGER_MS);
  };
  useEffect(() => {
    const collapsedNow = wasExpandedRef.current && !expanded;
    wasExpandedRef.current = expanded;
    if (!collapsedNow) return;
    // A click on the collapse control (or Escape while hovering) leaves the
    // pointer over the island. Keep the hover pill suppressed until the pointer
    // actually leaves, so every minimization lands on the eyes-only mini.
    if (pointerInsideRef.current) revealSuppressedRef.current = true;
    clearLinger();
    setHovered(false);
    setLingering(false);
  }, [expanded]);
  // Losing window focus minimizes an expanded panel to the stage-1 pill (for
  // the same linger as a pointer leave) instead of straight to the eyes-only
  // mini. Runs after the collapse effect above so its lingering state wins.
  // Locked pills, game HUD/hidden states and shelf drags keep their own rules.
  const seenFocusLossRef = useRef(focusLossTick);
  useEffect(() => {
    if (focusLossTick === seenFocusLossRef.current) return;
    seenFocusLossRef.current = focusLossTick;
    if (expanded || compactLocked || gameHud || gameHideBloop || forcedMiniRef.current) return;
    clearLinger();
    revealSuppressedRef.current = false;
    setHovered(false);
    setLingering(true);
    lingerTimer.current = window.setTimeout(() => { lingerTimer.current = null; setLingering(false); }, HOVER_LINGER_MS);
  }, [focusLossTick, expanded, compactLocked, gameHud, gameHideBloop]);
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
  const forceMinimize = () => {
    clearLinger();
    setHovered(false);
    setLingering(false);
    setNotice(null);
    revealSuppressedRef.current = true;
    forcedMiniRef.current = true;
    setForcedMini(true);
  };
  const runTimer = (work: Promise<unknown>) => {
    if (timerBusy) return;
    setTimerBusy(true);
    void work.catch(() => undefined).finally(() => setTimerBusy(false));
  };
  const toggleTimer = () => {
    if (timerBusy || focus.finished) return;
    if (focus.running) runTimer(focusPause());
    else if (focus.paused) runTimer(focusResume());
  };
  const resetTimer = () => { if (timerBusy) return; runTimer(focusReset()); };
  const openForCompact = () => {
    if (gameHud || compactMode === "hud") setOpenTab("performance");
    else if (compactMode === "pill") setOpenTab(pillKind === "notice" ? "notifications" : pillKind === "music" ? "music" : pillKind === "timer" ? "focus" : "home");
  };
  const onIslandClick = (event: MouseEvent) => {
    const target = event.target as HTMLElement;
    if (target.closest(".bloop-panel, [data-no-toggle]")) return;
    if (compactMode === "hidden" || compactLocked) return;
    if (expanded) {
      toggle();
      return;
    }
    openForCompact();
    toggle();
  };
  // Dropping a file anywhere on the island opens the Shelf: from either
  // minimized stage it expands straight into Shelf, and from another expanded
  // tab it switches over. Files are stored once, then Shelf refreshes.
  // The drop source (Explorer) still holds focus for a beat after the drop,
  // so blur-collapse is held briefly while the panel mounts.
  const dropFocusTimer = useRef<number | null>(null);
  const holdBlurForDrop = useCallback(() => {
    setBlurHold(true);
    if (dropFocusTimer.current !== null) window.clearTimeout(dropFocusTimer.current);
    dropFocusTimer.current = window.setTimeout(() => {
      dropFocusTimer.current = null;
      setBlurHold(false);
    }, 1100);
  }, [setBlurHold]);
  useEffect(() => () => {
    if (dropFocusTimer.current !== null) window.clearTimeout(dropFocusTimer.current);
  }, []);
  useEffect(() => {
    let alive = true;
    let dispose = () => {};
    void bridge.onNativeFileDrop({
      onEnter: () => {
        if (gameHideBloop) return;
        window.dispatchEvent(new CustomEvent("bloop:shelf-show-files"));
        if (!expandedRef.current) {
          holdBlurForDrop();
          setOpenTab("shelf");
          toggle();
        } else if (tabRef.current !== "shelf") {
          setOpenTab("shelf");
        }
      },
      onDrop: (paths) => {
        if (gameHideBloop) return;
        window.dispatchEvent(new CustomEvent("bloop:shelf-show-files"));
        setOpenTab("shelf");
        if (!expandedRef.current) {
          holdBlurForDrop();
          toggle();
        }
        void bridge.storeAddFiles(paths)
          .then((added) => {
            window.dispatchEvent(new CustomEvent("bloop:shelf-files", { detail: { added } }));
          })
          .catch((error) => console.error("Bloop: could not shelf dropped files", error));
      },
    })
      .then((un) => { if (alive) dispose = un; else un(); })
      .catch((error) => console.error("Bloop: could not listen for native drops", error));
    return () => { alive = false; dispose(); };
  }, [gameHideBloop, holdBlurForDrop, toggle]);

  const onIslandKey = (event: ReactKeyboardEvent) => {
    if (event.target !== event.currentTarget) return;
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    if (compactMode === "hidden" || compactLocked) return;
    if (expanded) {
      toggle();
      return;
    }
    openForCompact();
    toggle();
  };
  const lockButton = (
    <button type="button" className="bloop-cbtn" data-no-toggle data-on={settings.compact_locked} aria-pressed={settings.compact_locked} aria-label={settings.compact_locked ? "Unlock compact pill" : "Lock compact pill"} title={settings.compact_locked ? "Pill locked" : "Lock pill as a click-through overlay"} onClick={(event) => { event.stopPropagation(); toggleLock(); }}>
      <BloopIcon name={settings.compact_locked ? "lock" : "lockOpen"} size={13} />
    </button>
  );
  const pinButton = (
    <button type="button" className="bloop-cbtn" data-no-toggle data-on={pinOn} aria-pressed={pinOn} aria-label={gameHud ? (pinOn ? "Unpin game overlay" : "Pin game overlay") : (pinOn ? "Unpin compact pill" : "Keep compact pill visible")} title={gameHud ? (pinOn ? "Game overlay pinned â€” click to unpin" : "Pin game overlay in place") : (pinOn ? "Stay visible is on" : "Stay visible â€” keep the compact pill on screen")} onClick={(event) => { event.stopPropagation(); togglePin(); }}>
      <BloopIcon name="pin" size={13} />
    </button>
  );
  const moveButton = (
    <button type="button" className="bloop-cbtn bloop-cbtn--move" data-no-toggle data-moving={moving || undefined} data-disabled={moveDisabled || undefined} disabled={moveDisabled} aria-label={gameHud ? "Move game overlay" : "Move Bloop"} aria-pressed={moving} title={moveDisabled ? "Game overlay is pinned â€” unpin it to move" : gameHud ? "Drag to move the game overlay Â· double-click to reset" : "Drag to move Bloop Â· double-click to reset"} onPointerDown={startMove} onPointerMove={onMoveHandle} onPointerUp={endMove} onPointerCancel={endMove} onDoubleClick={(event) => { event.stopPropagation(); resetIsland(); }} onClick={(event) => event.stopPropagation()}>
      <BloopIcon name="move" size={13} />
    </button>
  );
  const minimizeButton = (
    <button type="button" className="bloop-cbtn" data-no-toggle aria-label="Minimize to eyes-only mini" title="Minimize to eyes-only mini now - skips the pill linger" onClick={(event) => { event.stopPropagation(); forceMinimize(); }}>
      <BloopIcon name="down" size={14} />
    </button>
  );
  const pillControls = (
    <div className="bloop-cbtns" role="group" aria-label="Pill controls">
      {!gameHud && lockButton}
      {pinButton}
      {roundedLook && moveButton}
      {minimizeButton}
    </div>
  );
  const hudControls = (
    <div className="bloop-cbtns" role="group" aria-label="Game overlay controls">
      {lockButton}
      {pinButton}
      {roundedLook && moveButton}
    </div>
  );
  const notchTokens = expanded ? NOTCH_TOKENS.expanded : compactMode === "mini" ? NOTCH_TOKENS.mini : compactMode === "hud" ? NOTCH_TOKENS.hud : NOTCH_TOKENS.pill;
  const notch = roundedLook
    ? null
    : notchGeometry(expanded ? EXPANDED_WIDTH : compactSize.width, expanded ? EXPANDED_HEIGHT : compactSize.height, notchTokens.spike, notchTokens.radius);
  const islandLabel = expanded ? "Bloop, click to collapse" : compactMode === "hidden" ? "Bloop is hidden while gaming" : compactMode === "hud" ? `Game HUD Â· ${game.name}` : compactLocked ? "Bloop, pill locked" : pillKind === "notice" ? "Bloop, new notification" : pillKind === "music" ? "Bloop, now playing" : pillKind === "timer" ? "Bloop, timer" : "Bloop, click to expand";
  const noticeTintVars = noticeActive && noticePalette
    ? { "--bloop-n-rgb": noticePalette.rgb, "--bloop-n-soft": noticePalette.soft, "--bloop-n-deep": noticePalette.deep, "--bloop-n-glow": noticePalette.glow }
    : {};
  return (
    <EyeTrackingProvider enabled={settings.eye_tracking} subscribe={subscribeEye}>
      <div className="bloop-stage" data-style={surfaceIsSolid || nativeGlass ? "matte" : "glass"} data-ui-style={settings.ui_style ?? "veylit"} data-liquid={glassLive ? "true" : undefined} style={{ "--bloop-pill-w": `${compactSize.width}px`, "--bloop-pill-h": `${compactSize.height}px`, "--bloop-glass-translucency": String(Math.max(0, Math.min(1, settings.glass_translucency ?? 1))), ...(notch ? { "--bloop-notch-mask": `url("${notch.mask}")` } : {}), ...(palette ? { "--bloop-m-a": palette.a, "--bloop-m-b": palette.b, "--bloop-m-c": palette.c, "--bloop-m-glow": palette.glow } : {}), ...noticeTintVars } as unknown as CSSProperties} onMouseEnter={revealCompact} onMouseMove={revealCompact} onMouseLeave={leaveCompact}>
        <div className="bloop-island" data-expanded={expanded} data-mode={compactMode} data-music={musicPlaying ? "true" : undefined} data-timer={focusActive ? "true" : undefined} data-notice={noticeActive ? "true" : undefined} data-locked={compactLocked || undefined} data-overlay-pinned={overlayPinned || undefined} role={isHudOnly || compactMode === "hidden" ? "group" : "button"} tabIndex={isHudOnly || compactMode === "hidden" ? -1 : 0} aria-expanded={isHudOnly || compactMode === "hidden" ? undefined : expanded} aria-label={islandLabel} onClick={onIslandClick} onKeyDown={onIslandKey}>
          <div className="bloop-island__bg" aria-hidden="true" />
          {notch && (
            <svg className="bloop-notch-rim" viewBox={`0 0 ${notch.width} ${notch.height}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
              <defs>
                <linearGradient id="bloop-notch-rim-grad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#ffffff" stopOpacity="0" />
                  <stop offset=".07" stopColor="#ffffff" stopOpacity="0" />
                  <stop offset=".22" stopColor="#ffffff" stopOpacity=".3" />
                  <stop offset="1" stopColor="#ffffff" stopOpacity=".16" />
                </linearGradient>
              </defs>
              <path d={notch.path} fill="none" stroke="url(#bloop-notch-rim-grad)" strokeWidth="1.4" vectorEffect="non-scaling-stroke" />
            </svg>
          )}
          {/* Mounted only while glass is the active look: leaving Glass unmounts
              the frame in the same commit so the old picture cannot fade over
              the solid deck. */}
          {glassActive && !IS_MOCK && <img className="bloop-liquid-frame" ref={glassImgRef} alt="" aria-hidden="true" draggable={false} />}
          {glassActive && noticeActive && <div className="bloop-notice-tint" aria-hidden="true" />}
          <div className="bloop-compact" ref={compactRef} data-kind={pillKind} aria-hidden={expanded}>
            {compactMode === "mini" && (
              <div className="bloop-mini" data-look={roundedLook ? "rounded" : "notch"} aria-label="Bloop">
                <Orb size={50} mood={command.state} bare />
              </div>
            )}
            {compactMode === "pill" && pillKind === "status" && (
              <div className="bloop-pill bloop-pill--status">
                <Orb size={36} mood={command.state} bare still={!roundedLook} />
                <div className="bloop-pill__text">
                  <span className="bloop-pill__title">{copy.title}</span>
                  <span className="bloop-pill__sub">{copy.subtitle}</span>
                </div>
                {(showClock || showWeather) && (
                  <div className="bloop-pill__meta">
                    <div className="bloop-pill__metatop">
                      {showClock && <b>{time}</b>}
                      {showWeather && w && <span title={`${conditionLabel(w.code)} Â· ${w.place}`}>{displayTemp(w.temperatureC, settings.weather_unit)}</span>}
                    </div>
                    <span className="bloop-pill__metabot">{showClock ? dateLabel : showWeather && w ? conditionLabel(w.code) : ""}</span>
                  </div>
                )}
                {(micOn || camOn || micMuted) && (
                  <div className="bloop-pill__priv">
                    {(micOn || micMuted) && (
                      <button type="button" className="bloop-pbtn" data-no-toggle data-muted={micMuted} aria-pressed={micMuted} aria-label={micMuted ? "Unmute microphone" : "Mute microphone"} title={micMuted ? "Microphone muted â€” click to unmute" : "Click to mute microphone"} onClick={(event) => { event.stopPropagation(); setMicMuted(!micMuted); }}>
                        <BloopIcon name={micMuted ? "micOff" : "mic"} size={13} />
                      </button>
                    )}
                    {camOn && <span className="bloop-pill__camon" title="Camera is in use"><BloopIcon name="camera" size={13} /></span>}
                  </div>
                )}
                {pillControls}
              </div>
            )}
            {compactMode === "pill" && pillKind === "music" && (
              <div className="bloop-pill bloop-pill--music">
                <span className="bloop-pill__art" data-empty={!art.url}>{art.url ? <img src={art.url} alt="" /> : <BloopIcon name="music" size={20} />}</span>
                <div className="bloop-pill__text">
                  <span className="bloop-pill__song">{media.title.trim()}{media.artist.trim() ? ` Â· ${media.artist.trim()}` : ""}</span>
                  <div className="bloop-pill__lyrics" key={lyricKey} data-has-lyrics={lines.length > 0}>
                    <span className="bloop-pill__lyricline" data-role="now">{musicLine1}</span>
                    <span className="bloop-pill__lyricline" data-role="next">{musicLine2}</span>
                  </div>
                </div>
                {focusActive && (
                  <button type="button" className="bloop-pill__timer" data-no-toggle data-running={focus.running} data-done={focus.finished} disabled={timerBusy || focus.finished} aria-label={focus.finished ? "Timer finished" : focus.running ? "Pause timer" : "Resume timer"} title={focus.finished ? "Timer finished" : focus.running ? "Pause timer" : "Resume timer"} onClick={(event) => { event.stopPropagation(); toggleTimer(); }}><BloopIcon name="timer" size={14} /><span>{focus.finished ? "Done" : focusClock(focus.remaining_secs)}</span></button>
                )}
                <span className="bloop-pill__eyes"><Orb size={28} mood="happy" bare still={!roundedLook} /></span>
                {pillControls}
              </div>
            )}
            {compactMode === "pill" && pillKind === "notice" && notice && (
              <div className="bloop-pill bloop-pill--notice" role="status" aria-live="polite">
                <NotificationLogo className="bloop-pill__logo" logo={notice.info.logo} app={notice.info.app} iconSize={20} />
                <div className="bloop-pill__text">
                  <span className="bloop-pill__title">{notice.info.title || notice.info.app || "New notification"}</span>
                  <span className="bloop-pill__sub">
                    {notice.info.title
                      ? [notice.info.app, notice.info.body].filter(Boolean).join(" - ") || "Just arrived"
                      : notice.info.body || "Just arrived"}
                  </span>
                </div>
                {pillControls}
              </div>
            )}
            {compactMode === "pill" && pillKind === "timer" && (
              <div className="bloop-pill bloop-pill--timer" data-running={focus.running} data-done={focus.finished}>
                <Orb size={34} mood={focus.running || focus.finished ? "happy" : "sleepy"} bare still={!roundedLook} />
                <div className="bloop-pill__timerwrap">
                  <span className="bloop-pill__timerphase">{phaseLabel(focus.kind)} Â· {focusState}</span>
                  <span className="bloop-pill__timerclock" role="timer">{focus.finished ? "Done" : focusClock(focus.remaining_secs)}</span>
                  <span className="bloop-pill__timerbar" aria-hidden="true"><i style={{ width: `${Math.round(focusPct * 100)}%` }} /></span>
                </div>
                <div className="bloop-tbtns" role="group" aria-label="Timer controls">
                  {!focus.finished && (
                    <button type="button" className="bloop-tbtn bloop-tbtn--main" data-no-toggle disabled={timerBusy} aria-label={focus.running ? "Pause timer" : "Resume timer"} title={focus.running ? "Pause timer" : "Resume timer"} onClick={(event) => { event.stopPropagation(); toggleTimer(); }}><BloopIcon name={focus.running ? "pause" : "play"} size={15} /></button>
                  )}
                  <button type="button" className="bloop-tbtn" data-no-toggle disabled={timerBusy} aria-label="Reset timer" title="Reset timer" onClick={(event) => { event.stopPropagation(); resetTimer(); }}><BloopIcon name="reset" size={14} /></button>
                </div>
                {pillControls}
              </div>
            )}
            {compactMode === "hud" && (
              <div className={`bloop-hud${gameHideBloop ? " bloop-hud--no-orb" : ""}`} role="group" aria-label={`Game HUD Â· ${game.name}`}>
                {!gameHideBloop && <Orb size={roundedLook ? 30 : 18} mood="happy" bare still={!roundedLook} />}
                <div className="bloop-hud__main">
                  <div className="bloop-hud__top">
                    <span className="bloop-hud__name"><i className="bloop-hud__live" aria-hidden="true" />{game.name}</span>
                    <span className="bloop-hud__timer" role="timer" aria-label="Game session time">{gameTimer}</span>
                  </div>
                  <div className="bloop-hud__stats">
                    {hudStats.map((stat, index) => (
                      <span key={`${stat.label}-${index}`} title={stat.title}><BloopIcon name={stat.icon} size={11} />{stat.label} <b>{stat.value}</b></span>
                    ))}
                    {hudStats.length === 0 && <span className="bloop-hud__nostats">No HUD stats selected</span>}
                  </div>
                </div>
                <div className={`bloop-hud__graph${graphPoints ? "" : " bloop-hud__graph--empty"}`} title={graphTitle} aria-hidden="true">
                  {graphPoints ? <svg viewBox="0 0 60 28" preserveAspectRatio="none"><polyline points={graphPoints} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg> : <span>â€¦</span>}
                </div>
                {hudControls}
              </div>
            )}
          </div>
          {expanded && (
            <div className="bloop-expanded">
              {tutorialOpen ? (
                <BloopTutorial
                  settings={settings}
                  updateSettings={updateSettings}
                  setBlurHold={setBlurHold}
                  isReplay={tutorialReplay}
                  onDone={finishTutorial}
                />
              ) : (
                <BloopPanel b={b} tab={openTab} onTabChange={setOpenTab} onPlayTutorial={playTutorial} />
              )}
            </div>
          )}
        </div>
      </div>
    </EyeTrackingProvider>
  );
}


