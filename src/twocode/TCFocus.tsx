import { useEffect, useState } from "react";
import type { FocusInfo } from "../services/bridge";
import type { BloopState } from "./TCPanel";
import { bridge } from "../services/bridge";
import { Orb } from "./Orb";
import { TCIcon } from "./icons";

type FocusKind = FocusInfo["kind"];
type MinuteKey = "focus_minutes" | "short_break_minutes" | "long_break_minutes";

const PHASES: { kind: FocusKind; label: string; hint: string; key: MinuteKey; color: string }[] = [
  { kind: "focus", label: "Focus", hint: "One thing at a time", key: "focus_minutes", color: "#ffffff" },
  { kind: "short", label: "Short break", hint: "Breathe and reset", key: "short_break_minutes", color: "#bfaeff" },
  { kind: "long", label: "Long break", hint: "Step away properly", key: "long_break_minutes", color: "#ff9ec8" },
];

const RING_COLORS: Record<FocusKind, [string, string]> = {
  focus: ["#ffffff", "#bfaeff"],
  short: ["#bfaeff", "#ff9ec8"],
  long: ["#ff9ec8", "#ffd48a"],
};

const RADIUS = 122;
const CIRC = 2 * Math.PI * RADIUS;
const pad2 = (n: number) => String(n).padStart(2, "0");

export function TCFocus({ b }: { b: BloopState }) {
  const focus = b.focus;
  const s = b.settings;
  const [selected, setSelected] = useState<FocusKind>(focus.kind);
  const [paused, setPaused] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (focus.running) {
      setSelected(focus.kind);
      setPaused(false);
    } else if (focus.finished) {
      setPaused(false);
    }
  }, [focus.running, focus.finished, focus.kind]);

  const run = (work: Promise<unknown>) => {
    setBusy(true);
    void work.catch(() => undefined).finally(() => setBusy(false));
  };

  const active = focus.running || focus.finished || paused || focus.remaining_secs !== focus.total_secs;
  const displayKind: FocusKind = active ? focus.kind : selected;
  const phase = PHASES.find((p) => p.kind === displayKind) ?? PHASES[0];
  const configured = (kind: FocusKind) =>
    Math.max(1, Math.min(180, s[PHASES.find((p) => p.kind === kind)!.key] ?? 25));
  const total = active ? focus.total_secs : configured(displayKind) * 60;
  const remaining = active ? focus.remaining_secs : total;
  const isRunning = focus.running;
  const isPaused = active && !focus.running && !focus.finished;
  const progress = total > 0 ? Math.max(0, Math.min(1, 1 - remaining / total)) : 0;
  const [ringFrom, ringTo] = RING_COLORS[displayKind];
  const minutes = configured(displayKind);

  const start = () => run(bridge.focusStart(displayKind, minutes));
  const pause = () => run(bridge.focusPause().then(() => setPaused(true)));
  const resume = () => run(bridge.focusResume().then(() => setPaused(false)));
  const reset = () => {
    setPaused(false);
    setSelected(displayKind);
    run(bridge.focusReset());
  };
  const toggle = () => {
    if (busy) return;
    if (isRunning) pause();
    else if (isPaused) resume();
    else start();
  };
  const selectPhase = (kind: FocusKind) => {
    if (busy || kind === displayKind) return;
    setSelected(kind);
    setPaused(false);
    if (active) run(bridge.focusReset());
  };
  const adjust = (delta: number) => {
    if (active || busy) return;
    const next = Math.max(1, Math.min(180, minutes + delta));
    const key = PHASES.find((p) => p.kind === displayKind)!.key;
    void b.updateSettings({ [key]: next } as Partial<typeof s>);
  };

  const mood = isRunning ? "happy" : focus.finished ? "happy" : isPaused ? "sleepy" : "idle";
  const status = isRunning ? "Running" : focus.finished ? "Complete" : isPaused ? "Paused" : "Ready";
  const clock = `${pad2(Math.floor(remaining / 60))}:${pad2(remaining % 60)}`;
  const mainLabel = isRunning
    ? "Pause"
    : isPaused
      ? "Resume"
      : focus.finished
        ? "Start again"
        : `Start ${phase.label.toLowerCase()}`;

  return (
    <div className="tc-focus" data-kind={displayKind}>
      <div className="tc-timer__stage">
        <div className="tc-timer__dial">
          <svg className="tc-timer__ring" viewBox="0 0 280 280" aria-hidden="true">
            <defs>
              <linearGradient id="tc-timer-grad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor={ringFrom} />
                <stop offset="100%" stopColor={ringTo} />
              </linearGradient>
            </defs>
            <circle className="tc-timer__track" cx="140" cy="140" r={RADIUS} />
            <circle
              className="tc-timer__arc"
              cx="140"
              cy="140"
              r={RADIUS}
              stroke="url(#tc-timer-grad)"
              strokeDasharray={CIRC}
              strokeDashoffset={CIRC * (1 - progress)}
              transform="rotate(-90 140 140)"
            />
          </svg>
          <div className="tc-timer__core">
            <Orb size={62} mood={mood} />
            <div className="tc-timer__clock" role="timer" aria-live="off">{clock}</div>
            <div className="tc-timer__status">
              <span className="tc-timer__pulse" data-on={isRunning} />
              {phase.label} · {status}
            </div>
          </div>
        </div>
      </div>

      <aside className="tc-timer__side">
        <header className="tc-timer__head">
          <span className="tc-timer__kicker">Focus timer</span>
          <h1>Make room for one thing.</h1>
          <p>Focus, pause and reset without leaving the island.</p>
        </header>

        <div className="tc-timer__phases" role="tablist" aria-label="Timer phase">
          {PHASES.map((p) => (
            <button
              key={p.kind}
              type="button"
              role="tab"
              aria-selected={displayKind === p.kind}
              className="tc-phase"
              data-on={displayKind === p.kind}
              disabled={busy}
              onClick={() => selectPhase(p.kind)}
            >
              <span className="tc-phase__dot" style={{ background: p.color }} />
              <span className="tc-phase__text"><b>{p.label}</b><small>{p.hint}</small></span>
              <span className="tc-phase__mins">{configured(p.kind)}m</span>
            </button>
          ))}
        </div>

        <div className="tc-timer__duration">
          <span>Phase length</span>
          <div className="tc-step">
            <button type="button" aria-label="Decrease minutes" disabled={active || busy || minutes <= 1} onClick={() => adjust(-1)}>
              <TCIcon name="minus" size={15} />
            </button>
            <b>{minutes} min</b>
            <button type="button" aria-label="Increase minutes" disabled={active || busy || minutes >= 180} onClick={() => adjust(1)}>
              <TCIcon name="plus" size={15} />
            </button>
          </div>
        </div>

        <div className="tc-timer__actions">
          <button type="button" className="tc-btn tc-btn--primary tc-timer__main" disabled={busy} onClick={toggle}>
            <TCIcon name={isRunning ? "pause" : "play"} size={18} />
            {mainLabel}
          </button>
          <button type="button" className="tc-timer__reset" aria-label="Reset timer" title="Reset timer" disabled={busy || !active} onClick={reset}>
            <TCIcon name="refresh" size={18} />
          </button>
        </div>

        <footer className="tc-timer__foot">
          <b>{focus.completed}</b> focus session{focus.completed === 1 ? "" : "s"} finished since Bloop started
        </footer>
      </aside>
    </div>
  );
}
