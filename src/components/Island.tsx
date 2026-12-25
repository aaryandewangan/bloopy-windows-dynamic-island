import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { useBloop } from "../hooks/useBloop";
import { useNow } from "../hooks/useNow";
import { useBloopVisi } from "../hooks/useBloopVisi";
import { bridge, IS_MOCK } from "../services/bridge";
import { playChime } from "../services/chime";
import { compactCopy } from "../services/copy";
import { formatGameTime, statFor } from "../services/hud";
import { placeCursorTarget } from "../services/visi";
import { useMediaArt } from "../services/mediaArt";
import { MediaArtBackdrop } from "./MediaArtBackdrop";
import { conditionLabel, displayTemp } from "../services/weather";
import { Sparkline } from "./panels/shared";
import { ActivityIndicator } from "./ActivityIndicator";
import { Blob } from "./Blob";
import { ExpandedPanel } from "./ExpandedPanel";
import { Onboarding } from "./Onboarding";
import { Icon } from "./icons";
import { WeatherIcon } from "./WeatherIcon";
import "../styles/island.css";
import "../styles/panels.css";
import "../styles/pages.css";
import "../styles/veylit.css";
import "../styles/twocode.css";

/** Compact pill metrics mirror src-tauri/src/core/config.rs. */
const MINI_PILL_WIDTH = 52;
const MINI_PILL_HEIGHT = 36;
const MIN_PILL_WIDTH = 244;
const MAX_PILL_WIDTH = 620;
const PILL_HEIGHT = 56;
/** How long the revealed compact pill stays after the pointer leaves Bloop. */
const HOVER_LINGER_MS = 5000;

/**
 * What the collapsed island shows:
 * - `mini`: just Bloop resting at the top of the desktop (default).
 * - `pill`: the full compact pill (status, clock/weather, privacy, lock),
 *   revealed while the pointer is over the island.
 * - `hud`: the game HUD (game name, timer, selected stats) shown automatically
 *   while a game is running instead of the mini state.
 */
type CompactMode = "mini" | "pill" | "hud" | "hidden";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function clockText(now: Date): string {
  return `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
}

function dateText(now: Date): string {
  return `${WEEKDAYS[now.getDay()]} ${now.getDate()} ${MONTHS[now.getMonth()]}`;
}

/**
 * The Dynamic Island shell.
 *
 * The pill always fills the window (the window itself is sized and tweened by
 * the Rust backend between the compact and expanded shapes). One click
 * expands, a second click or clicking outside collapses. Hovering the compact
 * pill makes Bloop peek. Everything the behavior engine decides arrives as an
 * `AnimationCommand` and is rendered by `<Blob />` and the copy helpers.
 */
export function Island() {
  const bloop = useBloop();
  const {
    command,
    media,
    notification,
    notifications,
    battery,
    hardware,
    hardwareHistory,
    game,
    devices,
    focus,
    bluetooth,
    network,
    eye,
    settings,
    weather,
    expanded,
    ready,
    toggle,
    hover,
    control,
    setMicMuted,
    dismissNotification,
    clearNotifications,
    snoozeNotification,
    unsnoozeNotification,
    updateSettings,
  } = bloop;
  const now = useNow(1000);
  const copy = compactCopy(command, media, battery, notification);
  const trackingEye = settings.eye_tracking ? eye : null;
  useBloopVisi({ command, media, notification, battery, hardware, game, devices, expanded, visi: settings.visi });
  const mediaArt = useMediaArt(media);
  const focusWasRunning = useRef(false);

  // Gentle chime when a focus/break phase finishes (settings → Focus chime).
  useEffect(() => {
    if (focusWasRunning.current && !focus.running && focus.finished && settings.focus_sound) {
      playChime();
    }
    focusWasRunning.current = focus.running;
  }, [focus.running, focus.finished, settings.focus_sound]);

  // Park the visi gaze target at the global cursor (watched by Rust even when
  // the pointer is outside the Bloop window).
  useEffect(() => {
    placeCursorTarget(trackingEye);
  }, [trackingEye]);
  const gameHud = game.active && settings.auto_game_hud;
  const gameElapsed = gameHud ? Math.max(0, now.getTime() - game.detected_at_ms) : 0;
  const gameTimer = formatGameTime(gameElapsed);
  const clock = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  // A saved per-game profile overrides the global HUD stats for that game.
  const gameProfile = game.exe ? settings.game_hud_profiles[game.exe.toLowerCase()] : undefined;
  const hudStatIds = gameProfile ?? settings.game_hud_stats;
  const hudStats = gameHud
    ? hudStatIds
        .map((id) => statFor(id, hardware, clock))
        .filter((stat): stat is NonNullable<typeof stat> => stat !== null)
    : [];

  const weatherData = weather.data;
  const showClock = settings.compact_show_clock;
  const showWeather = settings.compact_show_weather && weatherData !== null;
  const showMeta = showClock || showWeather;
  const micOn = devices.microphone;
  const camOn = devices.camera;
  const micMuted = devices.mic_muted === true;
  const compactLocked = settings.compact_locked && !expanded;
  const [hovered, setHovered] = useState(false);
  // After the pointer leaves, the revealed pill lingers for a few seconds so
  // the status, clock and badges stay readable before shrinking back to Bloop.
  const [lingering, setLingering] = useState(false);
  const lingerTimer = useRef<number | null>(null);
  const revealed = hovered || lingering;
  // "Stay visible" pins the compact pill open even when the pointer leaves.
  const compactPinned = settings.compact_pinned && !compactLocked;
  // "No Bloop while gaming" hides Bloop entirely during a game; if the auto
  // HUD is on the overlay takes its place, otherwise nothing is shown.
  const gameHideBloop = game.active && settings.game_hide_bloop;
  const compactMode: CompactMode = gameHud
    ? "hud"
    : gameHideBloop
      ? "hidden"
      : (revealed || compactPinned) && !compactLocked
        ? "pill"
        : "mini";
  const overlayPinned = gameHud && settings.game_overlay_pinned;
  const showOnboarding = ready && !IS_MOCK && !settings.onboarding_completed;

  // The first run opens the expanded panel to show the welcome screen.
  useEffect(() => {
    if (showOnboarding && !expanded) toggle();
  }, [showOnboarding, expanded, toggle]);
  const hudFpsHistory = hardwareHistory
    .map((sample) => sample.fps)
    .filter((value): value is number => value != null && Number.isFinite(value));
  const frameTimes = hardware.frame_times_ms ?? [];
  const hudFpsLow = hardware.fps_low;
  const hudGraph =
    frameTimes.length >= 2
      ? {
          values: frameTimes,
          color: "#c9b8ff",
          max: Math.max(33.3, Math.ceil(Math.max(...frameTimes) / 10) * 10),
          title: `Live frame-time graph (ms, lower is smoother)${hudFpsLow != null ? ` · 1% low ${Math.round(hudFpsLow)} FPS` : ""}`,
        }
      : hudFpsHistory.length >= 2
        ? {
            values: hudFpsHistory,
            color: "#c9b8ff",
            max: Math.max(60, Math.ceil(Math.max(...hudFpsHistory) / 30) * 30),
            title: "Live frame-rate graph",
          }
        : {
            values: hardwareHistory.map((sample) => sample.cpu_percent),
            color: "var(--accent)",
            max: 100,
            title: "Live CPU load graph (enable FPS capture for frame-time graph)",
          };
  const hasTrack = Boolean(media.title && media.title.trim());
  const repeatOn = media.repeat === "track" || media.repeat === "list";
  const showPillChrome = compactMode === "pill" || compactMode === "hud";

  const compactRef = useRef<HTMLDivElement | null>(null);
  const lastCompactSize = useRef({ width: MINI_PILL_WIDTH, height: MINI_PILL_HEIGHT });
  const [compactSize, setCompactSize] = useState({
    width: MINI_PILL_WIDTH,
    height: MINI_PILL_HEIGHT,
  });

  const clearLinger = () => {
    if (lingerTimer.current !== null) {
      window.clearTimeout(lingerTimer.current);
      lingerTimer.current = null;
    }
  };

  // Entering the panel, locking the pill or starting a game clears any hover
  // reveal / linger, so collapsing again starts from the mini Bloop.
  useEffect(() => {
    if (expanded || compactLocked || gameHud || gameHideBloop) {
      clearLinger();
      setHovered(false);
      setLingering(false);
    }
  }, [expanded, compactLocked, gameHud, gameHideBloop]);

  useEffect(() => clearLinger, []);

  // The collapsed island morphs to fit whatever it is showing: the tiny Bloop
  // pill, the hovered compact pill (status, clock/weather, badges, padlock) or
  // the game HUD stats. Measuring the non-mini layouts with `width: max-content`
  // gives their natural width; Rust clamps it and tweens the window.
  const compactClock = showClock ? clockText(now) : "";
  const compactDate = showClock ? dateText(now) : "";
  const compactWeather =
    showWeather && weatherData
      ? `${weatherData.temperatureC}|${weatherData.condition}|${weatherData.isDay}|${conditionLabel(weatherData.code)}`
      : "";
  const hudKey = hudStats.map((stat) => `${stat.label}=${stat.value}`).join("|");
  const focusKey = focus.running || focus.finished ? `${focus.running}|${focus.finished}|${focus.remaining_secs}` : "off";
  useLayoutEffect(() => {
    if (expanded) return;
    let width = MINI_PILL_WIDTH;
    let height = MINI_PILL_HEIGHT;
    if (compactMode !== "mini" && compactMode !== "hidden") {
      const el = compactRef.current;
      if (!el) return;
      const previous = { right: el.style.right, width: el.style.width, minWidth: el.style.minWidth };
      el.style.right = "auto";
      el.style.width = "max-content";
      el.style.minWidth = "0";
      const natural = el.offsetWidth;
      el.style.right = previous.right;
      el.style.width = previous.width;
      el.style.minWidth = previous.minWidth;
      width = Math.min(MAX_PILL_WIDTH, Math.max(MIN_PILL_WIDTH, Math.ceil(natural)));
      height = PILL_HEIGHT;
    }
    if (
      width === lastCompactSize.current.width &&
      height === lastCompactSize.current.height
    ) {
      return;
    }
    lastCompactSize.current = { width, height };
    setCompactSize({ width, height });
    void bridge.setCompactSize(width, height).catch((error) => {
      console.error("Bloop: could not resize the compact pill", error);
    });
  }, [
    expanded,
    compactMode,
    gameHud,
    game.name,
    gameTimer,
    copy.title,
    copy.subtitle,
    compactClock,
    compactDate,
    compactWeather,
    micOn,
    camOn,
    micMuted,
    media.playing,
    hasTrack,
    repeatOn,
    command.state,
    compactLocked,
    compactPinned,
    hudKey,
    focusKey,
  ]);

  // Pointer over the collapsed island reveals the compact pill. Listening to
  // moves as well as enter keeps the reveal working when the pointer is already
  // resting over Bloop right after the panel collapses.
  const revealCompact = () => {
    if (expanded || compactLocked || compactMode === "hidden" || compactMode === "hud") return;
    clearLinger();
    setLingering(false);
    if (!hovered) hover();
    setHovered(true);
  };

  // Leaving keeps the pill visible for at least HOVER_LINGER_MS, then it
  // shrinks back to the mini Bloop unless the pointer returned.
  const leaveCompact = () => {
    setHovered(false);
    if (expanded || compactLocked || gameHud || compactMode === "hidden") return;
    clearLinger();
    setLingering(true);
    lingerTimer.current = window.setTimeout(() => {
      lingerTimer.current = null;
      setLingering(false);
    }, HOVER_LINGER_MS);
  };

  // Dragging the move handle repositions the window on screen. Screen-space
  // pointer movement is converted to physical pixels and flushed once per
  // animation frame, so the island follows the pointer smoothly.
  const [moving, setMoving] = useState(false);
  const moveDrag = useRef<{ id: number; x: number; y: number } | null>(null);
  const movePending = useRef({ dx: 0, dy: 0 });
  const moveFrame = useRef<number | null>(null);

  const flushMove = () => {
    moveFrame.current = null;
    const { dx, dy } = movePending.current;
    movePending.current = { dx: 0, dy: 0 };
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
    void bridge.moveIsland(dx, dy).catch((error) => {
      console.error("Bloop: could not move the island", error);
    });
  };

  const startMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || overlayPinned) return;
    event.stopPropagation();
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    moveDrag.current = { id: event.pointerId, x: event.screenX, y: event.screenY };
    setMoving(true);
  };

  const onMoveHandle = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = moveDrag.current;
    if (!drag || event.pointerId !== drag.id) return;
    const scale = window.devicePixelRatio || 1;
    const dx = (event.screenX - drag.x) * scale;
    const dy = (event.screenY - drag.y) * scale;
    drag.x = event.screenX;
    drag.y = event.screenY;
    movePending.current.dx += dx;
    movePending.current.dy += dy;
    if (moveFrame.current === null) {
      moveFrame.current = window.requestAnimationFrame(flushMove);
    }
  };

  const endMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = moveDrag.current;
    if (!drag || event.pointerId !== drag.id) return;
    moveDrag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (moveFrame.current !== null) {
      window.cancelAnimationFrame(moveFrame.current);
      moveFrame.current = null;
    }
    flushMove();
    setMoving(false);
    void bridge.finishIslandMove().catch((error) => {
      console.error("Bloop: could not save the island position", error);
    });
  };

  const resetIsland = () => {
    if (compactLocked || overlayPinned) return;
    void bridge.resetIslandPosition().catch((error) => {
      console.error("Bloop: could not reset the island position", error);
    });
  };

  const handleClick = (event: MouseEvent<HTMLDivElement>) => {
    // Interactive controls inside the expanded panel opt out of the
    // expand/collapse toggle with `data-no-toggle`.
    if ((event.target as HTMLElement).closest("[data-no-toggle]")) return;
    // A locked pill ignores body clicks so it cannot be opened by accident.
    if (compactLocked || showOnboarding) return;
    if (compactMode === "hidden") return;
    // A pinned game overlay stays put until it is unpinned.
    if (overlayPinned) return;
    toggle();
  };

  return (
    <div
      className="island-stage"
      data-style={settings.surface_style}
      data-ui-style={settings.ui_style ?? "twocode"}
      data-custom-island={settings.island_color ? "true" : undefined}
      data-moving={moving || undefined}
      style={
        {
          "--accent": settings.button_color || settings.accent,
          "--island-opacity": String(settings.island_opacity),
          "--island-color": settings.island_color || undefined,
          "--compact-pill-width": `${compactSize.width}px`,
          "--compact-pill-height": `${compactSize.height}px`,
          "--island-art": mediaArt.url ? `url("${mediaArt.url}")` : undefined,
          "--island-tint": mediaArt.tint || undefined,
        } as CSSProperties
      }
      onMouseEnter={revealCompact}
      onMouseMove={revealCompact}
      onMouseLeave={leaveCompact}
    >
      <div
        className="island"
        data-expanded={expanded}
        data-mode={expanded ? "panel" : compactMode}
        data-locked={compactLocked}
        data-overlay-pinned={overlayPinned || undefined}
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        aria-label={
          expanded
            ? "Bloop, click to collapse"
            : compactMode === "hidden"
              ? "Bloop is hidden while gaming"
              : overlayPinned
                ? "Bloop game overlay pinned"
                : compactLocked
                  ? "Bloop, pill locked"
                  : "Bloop, click to expand"
        }
        onClick={handleClick}
      >
        <div className="island__bg" aria-hidden="true" />
        <div className="island__surface" aria-hidden="true" />
        {compactMode === "pill" && !expanded && (
          <MediaArtBackdrop art={mediaArt} playing={media.playing} />
        )}

        <div className="island__compact" aria-hidden={expanded} ref={compactRef}>
          {compactMode !== "hidden" && !(compactMode === "hud" && settings.game_hide_bloop) && (
            <div className="compact__blob">
              <Blob
                mood={command.state}
                animation={command.animation}
                nonce={command.nonce}
                eye={trackingEye}
              />
            </div>
          )}
          {compactMode === "hud" ? (
            <div className="compact__game">
              <div className="compact__game-main">
                <div className="compact__game-top">
                  <span className="compact__game-name">
                    <span className="compact__live-dot" aria-hidden="true" />
                    {game.name}
                  </span>
                  <span className="compact__game-timer">{gameTimer}</span>
                </div>
                <div className="compact__game-stats">
                  {hudStats.map((stat, index) => (
                    <span key={`${stat.label}-${index}`} title={stat.title}>
                      <Icon name={stat.icon} size={10} /> {stat.label} <strong>{stat.value}</strong>
                    </span>
                  ))}
                </div>
              </div>
              <div className="compact__game-graph" title={hudGraph.title}>
                <Sparkline
                  values={hudGraph.values}
                  color={hudGraph.color}
                  max={hudGraph.max}
                  compact
                  label="Game overlay live graph"
                />
              </div>
            </div>
          ) : compactMode === "pill" ? (
            <>
          <div className="compact__text">
            <span className="compact__title">{copy.title}</span>
            <span className="compact__sub">{copy.subtitle}</span>
          </div>

          {showMeta && (
            <div className="compact__meta">
              <div className="compact__meta-top">
                {showClock && <span className="compact__time">{clockText(now)}</span>}
                {showWeather && weatherData && (
                  <span
                    className="compact__weather"
                    title={`${conditionLabel(weatherData.code)} · ${weatherData.place}`}
                  >
                    <WeatherIcon
                      condition={weatherData.condition}
                      isDay={weatherData.isDay}
                      size={13}
                    />
                    <span>{displayTemp(weatherData.temperatureC, settings.weather_unit)}</span>
                  </span>
                )}
              </div>
              <div className="compact__meta-bottom">
                {showClock && <span className="compact__date">{dateText(now)}</span>}
                {!showClock && showWeather && weatherData && (
                  <span className="compact__cond">{conditionLabel(weatherData.code)}</span>
                )}
              </div>
            </div>
          )}
            </>
          ) : null}

          {compactMode === "pill" && (focus.running || focus.finished) && (
            <span
              className="compact__focus"
              data-running={focus.running}
              data-done={focus.finished}
              title={
                focus.finished
                  ? "Focus timer finished"
                  : `Focus timer · ${Math.ceil(focus.remaining_secs / 60)} min left`
              }
            >
              <Icon name="timer" size={12} />
              {focus.finished
                ? "Done"
                : `${String(Math.floor(focus.remaining_secs / 60)).padStart(2, "0")}:${String(focus.remaining_secs % 60).padStart(2, "0")}`}
            </span>
          )}

          {compactMode === "pill" && hasTrack && (
            <div className="compact__media" role="group" aria-label="Playback controls">
              <button
                type="button"
                className="compact__media-btn"
                data-no-toggle
                aria-label="Previous track"
                title="Previous track"
                onClick={(event) => {
                  event.stopPropagation();
                  control("prev");
                }}
              >
                <Icon name="prev" size={12} />
              </button>
              <button
                type="button"
                className="compact__media-btn compact__media-btn--primary"
                data-no-toggle
                aria-label={media.playing ? "Pause" : "Play"}
                title={media.playing ? "Pause" : "Play"}
                onClick={(event) => {
                  event.stopPropagation();
                  control("toggle");
                }}
              >
                <Icon name={media.playing ? "pause" : "play"} size={12} />
              </button>
              <button
                type="button"
                className="compact__media-btn"
                data-no-toggle
                aria-label="Next track"
                title="Next track"
                onClick={(event) => {
                  event.stopPropagation();
                  control("next");
                }}
              >
                <Icon name="next" size={12} />
              </button>
              <button
                type="button"
                className="compact__media-btn compact__media-btn--loop"
                data-no-toggle
                data-active={repeatOn}
                aria-pressed={repeatOn}
                aria-label={repeatOn ? "Turn repeat off" : "Repeat track"}
                title={repeatOn ? "Repeat on — click to turn off" : "Repeat track"}
                onClick={(event) => {
                  event.stopPropagation();
                  control("repeat");
                }}
              >
                <Icon name="loop" size={12} />
              </button>
            </div>
          )}

          {showPillChrome && (micOn || camOn || micMuted) && (
            <div className="compact__privacy">
              {(micOn || micMuted) && (
                <button
                  type="button"
                  className="compact__privacy-icon compact__mic"
                  data-no-toggle
                  data-muted={micMuted}
                  aria-pressed={micMuted}
                  aria-label={micMuted ? "Unmute microphone" : "Mute microphone"}
                  title={micMuted ? "Microphone muted — click to unmute" : "Click to mute microphone"}
                  onClick={() => setMicMuted(!micMuted)}
                >
                  <Icon name={micMuted ? "micOff" : "mic"} size={12} />
                </button>
              )}
              {camOn && (
                <span className="compact__privacy-icon" title="Camera is in use">
                  <Icon name="camera" size={12} />
                </span>
              )}
            </div>
          )}

          {showPillChrome && (
            <ActivityIndicator playing={media.playing} sleepy={command.state === "sleepy"} />
          )}
          {showPillChrome && (
          <button
            type="button"
            className="compact__lock"
            data-no-toggle
            data-locked={settings.compact_locked}
            aria-pressed={settings.compact_locked}
            aria-label={settings.compact_locked ? "Unlock compact pill" : "Lock compact pill"}
            title={
              settings.compact_locked
                ? "Overlay locked — clicks pass through to what's behind. Unlock from the tray icon."
                : "Lock pill as a click-through overlay"
            }
            onClick={(event) => {
              event.stopPropagation();
              const next = !settings.compact_locked;
              if (next) setHovered(false);
              updateSettings({ compact_locked: next });
            }}
          >
            <Icon name={settings.compact_locked ? "lock" : "lockOpen"} size={13} />
          </button>
          )}
          {showPillChrome && (
          <button
            type="button"
            className="compact__lock compact__pin"
            data-no-toggle
            data-pinned={compactMode === "hud" ? settings.game_overlay_pinned : settings.compact_pinned}
            aria-pressed={compactMode === "hud" ? settings.game_overlay_pinned : settings.compact_pinned}
            aria-label={
              compactMode === "hud"
                ? settings.game_overlay_pinned
                  ? "Unpin game overlay"
                  : "Pin game overlay in place"
                : settings.compact_pinned
                  ? "Unpin compact pill"
                  : "Keep compact pill visible"
            }
            title={
              compactMode === "hud"
                ? settings.game_overlay_pinned
                  ? "Game overlay pinned in place — click to unpin"
                  : "Pin game overlay in place (no dragging or accidental opening)"
                : settings.compact_pinned
                  ? "Stay visible is on — the compact pill stays minimized on screen"
                  : "Stay visible — keep the compact pill minimized on screen"
            }
            onClick={(event) => {
              event.stopPropagation();
              if (compactMode === "hud") {
                updateSettings({ game_overlay_pinned: !settings.game_overlay_pinned });
                return;
              }
              const next = !settings.compact_pinned;
              if (next) {
                clearLinger();
                setHovered(false);
                setLingering(false);
              }
              updateSettings({ compact_pinned: next });
            }}
          >
            <Icon name="pin" size={13} />
          </button>
          )}
          {showPillChrome && (
          <button
            type="button"
            className="compact__lock compact__move"
            data-no-toggle
            data-moving={moving}
            data-disabled={overlayPinned || undefined}
            disabled={overlayPinned}
            aria-label={compactMode === "hud" ? "Move game overlay" : "Move Bloop"}
            aria-pressed={moving}
            title={
              overlayPinned
                ? "Game overlay is pinned — unpin it to move"
                : compactMode === "hud"
                  ? "Drag to move the game overlay anywhere on screen · double-click to reset to top center"
                  : "Drag to move Bloop anywhere on screen · double-click to reset to top center"
            }
            onPointerDown={startMove}
            onPointerMove={onMoveHandle}
            onPointerUp={endMove}
            onPointerCancel={endMove}
            onDoubleClick={resetIsland}
            onClick={(event) => event.stopPropagation()}
          >
            <Icon name="move" size={13} />
          </button>
          )}
        </div>

        <div className="island__expanded" aria-hidden={!expanded} inert={!expanded}>
          {showOnboarding ? (
            <Onboarding
              settings={settings}
              onSettings={updateSettings}
              onDone={() => {
                if (expanded) toggle();
              }}
            />
          ) : (
          <ExpandedPanel
            command={command}
            media={media}
            notification={notification}
            notifications={notifications}
            battery={battery}
            hardware={hardware}
            hardwareHistory={hardwareHistory}
            game={game}
            devices={devices}
            focus={focus}
            bluetooth={bluetooth}
            network={network}
            eye={trackingEye}
            settings={settings}
            weather={weather}
            expanded={expanded}
            onControl={control}
            onMicMuted={setMicMuted}
            onDismissNotification={dismissNotification}
            onClearNotifications={clearNotifications}
            onSnoozeNotification={snoozeNotification}
            onUnsnoozeNotification={unsnoozeNotification}
            onSettings={updateSettings}
            onCollapse={toggle}
          />
          )}
        </div>
      </div>
    </div>
  );
}
