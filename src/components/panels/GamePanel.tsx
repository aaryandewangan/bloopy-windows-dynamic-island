import { useNow } from "../../hooks/useNow";
import type { HardwareInfo } from "../../services/bridge";
import { Icon } from "../icons";

export interface GameSession {
  status: "idle" | "running" | "paused";
  /** Time banked from earlier running stretches. */
  accumulatedMs: number;
  /** Epoch millis when the current running stretch started, or null. */
  startedAt: number | null;
}

export const IDLE_GAME_SESSION: GameSession = {
  status: "idle",
  accumulatedMs: 0,
  startedAt: null,
};

/** Current elapsed session time, including the live stretch while running. */
export function elapsedFor(session: GameSession, now = Date.now()): number {
  if (session.status === "running" && session.startedAt !== null) {
    return session.accumulatedMs + Math.max(0, now - session.startedAt);
  }
  return session.accumulatedMs;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** `mm:ss`, or `h:mm:ss` once the session passes an hour. */
export function formatSession(milliseconds: number): string {
  const total = Math.max(0, Math.floor(milliseconds / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return `${hours}:${pad2(minutes)}:${pad2(seconds)}`;
  return `${pad2(minutes)}:${pad2(seconds)}`;
}

interface GamePanelProps {
  hardware: HardwareInfo;
  session: GameSession;
  onChange: (next: GameSession) => void;
}

/**
 * Game Overlay tab: an honest session HUD. The timer and system counters are
 * real; an actual in-game overlay with FPS would need DirectX/Game Bar hooks
 * that Bloop deliberately does not inject.
 */
export function GamePanel({ hardware, session, onChange }: GamePanelProps) {
  const running = session.status === "running";
  const paused = session.status === "paused";
  const now = useNow(running ? 100 : 1000);
  const elapsed = elapsedFor(session, now.getTime());
  const untouched = session.status === "idle" && elapsed === 0;
  const clock = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;

  const start = () => {
    if (running) return;
    onChange({
      status: "running",
      accumulatedMs: paused ? session.accumulatedMs : 0,
      startedAt: Date.now(),
    });
  };

  const pause = () => {
    if (!running) return;
    onChange({
      status: "paused",
      accumulatedMs: elapsedFor(session),
      startedAt: null,
    });
  };

  const reset = () => onChange(IDLE_GAME_SESSION);

  return (
    <div className="view view--game">
      <section className="game-card card">
        <div className="game-card__main">
          <span className="eyebrow">Session timer</span>
          <div className="game-timer" role="timer" aria-label="Session elapsed time">
            {formatSession(elapsed)}
          </div>
          <div className="game-card__meta">
            <span className="pill" data-live={running}>
              <span className="pill__dot" aria-hidden="true" />
              {running ? "Session running" : paused ? "Paused" : "Ready"}
            </span>
            <span className="game-card__hint">
              {running
                ? "Keeps counting while you switch tabs or collapse Bloop."
                : paused
                  ? "Resume where you left off, or reset to start a fresh session."
                  : "Start the timer when your match begins."}
            </span>
          </div>
        </div>
        <div className="game-actions">
          {running ? (
            <button type="button" className="btn btn--ghost" onClick={pause}>
              <Icon name="pause" size={14} /> Pause
            </button>
          ) : (
            <button type="button" className="btn btn--primary" onClick={start}>
              <Icon name="play" size={14} /> {paused ? "Resume" : "Start"}
            </button>
          )}
          <button
            type="button"
            className="btn btn--ghost"
            onClick={reset}
            disabled={untouched}
          >
            <Icon name="reset" size={14} /> Reset
          </button>
        </div>
      </section>

      <section className="hud-card card">
        <div className="hud-card__head">
          <span className="eyebrow">Compact HUD preview</span>
          <span className="hud-card__hint">What Bloop can show while you play</span>
        </div>
        <div className="hud-preview" data-running={running}>
          <div className="hud-preview__brand">
            <span className="hud-preview__dot" data-live={running} aria-hidden="true" />
            <span>BLOOP HUD</span>
          </div>
          <div className="hud-preview__timer">{formatSession(elapsed)}</div>
          <div className="hud-preview__stats">
            <span>
              <Icon name="cpu" size={12} /> CPU {Math.round(hardware.cpu_percent)}%
            </span>
            <span>
              <Icon name="memory" size={12} /> MEM {Math.round(hardware.memory_percent)}%
            </span>
            <span>
              <Icon name="clock" size={12} /> {clock}
            </span>
          </div>
        </div>
        <p className="hud-card__note">
          <Icon name="info" size={14} />
          <span>
            A real in-game overlay with FPS and frame-time needs DirectX or Game Bar hooks. Bloop
            doesn't inject into games, so this HUD shows only real timers and hardware counters
            instead of inventing frame rates.
          </span>
        </p>
      </section>

      <section className="facts game-facts" aria-label="Live system stats">
        <div className="fact card">
          <span className="fact__label">CPU load</span>
          <span className="fact__value">{Math.round(hardware.cpu_percent)}%</span>
        </div>
        <div className="fact card">
          <span className="fact__label">Memory used</span>
          <span className="fact__value">{Math.round(hardware.memory_percent)}%</span>
        </div>
        <div className="fact card">
          <span className="fact__label">Disk free</span>
          <span className="fact__value">{hardware.disk_free_gb.toFixed(0)} GB</span>
        </div>
        <div className="fact card">
          <span className="fact__label">Session</span>
          <span className="fact__value">
            {running ? "Running" : paused ? "Paused" : "Not started"}
          </span>
        </div>
      </section>
    </div>
  );
}
