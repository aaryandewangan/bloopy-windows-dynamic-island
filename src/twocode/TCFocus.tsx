import { useEffect, useState } from "react";
import type { FocusInfo } from "../services/bridge";
import type { BloopState } from "./TCPanel";
import { Orb } from "./Orb";
import { TCIcon } from "./icons";

type FocusKind = FocusInfo["kind"];
type MinuteKey = "focus_minutes" | "short_break_minutes" | "long_break_minutes";
const PHASES: { kind: FocusKind; label: string; key: MinuteKey }[] = [
  { kind: "focus", label: "Focus", key: "focus_minutes" },
  { kind: "short", label: "Short break", key: "short_break_minutes" },
  { kind: "long", label: "Long break", key: "long_break_minutes" },
];
const RING: Record<FocusKind, [string, string]> = {
  focus: ["#ffffff", "#bfaeff"], short: ["#bfaeff", "#ff9ec8"], long: ["#ff9ec8", "#ffd48a"],
};
const R = 116;
const CIRC = 2 * Math.PI * R;
const pad2 = (n: number) => String(n).padStart(2, "0");
export function TCFocus({ b }: { b: BloopState }) {
  const focus = b.focus;
  const s = b.settings;
  const [selected, setSelected] = useState<FocusKind>(focus.kind);
  const [paused, setPaused] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (focus.running) { setSelected(focus.kind); setPaused(false); }
    else if (focus.finished) setPaused(false);
  }, [focus.running, focus.finished, focus.kind]);
  const run = (work: Promise<unknown>) => { setBusy(true); void work.catch(() => undefined).finally(() => setBusy(false)); };
  const active = focus.running || focus.finished || paused || focus.remaining_secs !== focus.total_secs;
  const kind: FocusKind = active ? focus.kind : selected;
  const configured = (k: FocusKind) => Math.max(1, Math.min(180, s[PHASES.find((p) => p.kind === k)!.key] ?? 25));
  const total = active ? focus.total_secs : configured(kind) * 60;
  const remaining = active ? focus.remaining_secs : total;
  const isRunning = focus.running;
  const isPaused = active && !focus.running && !focus.finished;
  const progress = total > 0 ? Math.max(0, Math.min(1, 1 - remaining / total)) : 0;
  const minutes = configured(kind);
  const label = PHASES.find((p) => p.kind === kind)?.label ?? "Focus";
  const clock = `${pad2(Math.floor(remaining / 60))}:${pad2(remaining % 60)}`;
  const [from, to] = RING[kind];
  const status = isRunning ? "Running" : focus.finished ? "Complete" : isPaused ? "Paused" : "Ready";
  const mainLabel = isRunning ? "Pause" : isPaused ? "Resume" : focus.finished ? "Start again" : `Start ${label.toLowerCase()}`;
  const toggle = () => {
    if (busy) return;
    if (isRunning) run(b.focusPause().then(() => setPaused(true)));
    else if (isPaused) run(b.focusResume().then(() => setPaused(false)));
    else run(b.focusStart(kind, minutes));
  };
  const select = (k: FocusKind) => {
    if (busy || k === kind) return;
    setSelected(k); setPaused(false);
    if (active) run(b.focusReset());
  };
  const adjust = (delta: number) => {
    if (active || busy) return;
    const key = PHASES.find((p) => p.kind === kind)!.key;
    void b.updateSettings({ [key]: Math.max(1, Math.min(180, minutes + delta)) } as Partial<typeof s>);
  };
  return (
    <div className="tc-focus" data-kind={kind}>
      <div className="tc-focus__dial">
        <svg className="tc-timer__ring" viewBox="0 0 280 280" aria-hidden="true">
          <defs><linearGradient id="tc-timer-grad" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor={from} /><stop offset="100%" stopColor={to} /></linearGradient></defs>
          <circle className="tc-timer__track" cx="140" cy="140" r={R} />
          <circle className="tc-timer__arc" cx="140" cy="140" r={R} stroke="url(#tc-timer-grad)" strokeDasharray={CIRC} strokeDashoffset={CIRC * (1 - progress)} transform="rotate(-90 140 140)" />
        </svg>
        <div className="tc-focus__core">
          <Orb size={58} mood={isRunning || focus.finished ? "happy" : isPaused ? "sleepy" : "idle"} />
          <div className="tc-timer__clock" role="timer">{clock}</div>
          <div className="tc-timer__status"><span className="tc-timer__pulse" data-on={isRunning} />{label} · {status}</div>
        </div>
      </div>
      <div className="tc-focus__phases" role="group" aria-label="Timer phase">
        {PHASES.map((p) => (
          <button key={p.kind} type="button" data-on={kind === p.kind} disabled={busy} onClick={() => select(p.kind)}>{p.label}</button>
        ))}
      </div>
      <div className="tc-focus__bar">
        <div className="tc-step">
          <button type="button" aria-label="Decrease minutes" disabled={active || busy || minutes <= 1} onClick={() => adjust(-1)}><TCIcon name="minus" size={14} /></button>
          <b>{minutes} min</b>
          <button type="button" aria-label="Increase minutes" disabled={active || busy || minutes >= 180} onClick={() => adjust(1)}><TCIcon name="plus" size={14} /></button>
        </div>
        <button type="button" className="tc-btn tc-btn--primary tc-timer__main" disabled={busy} onClick={toggle}><TCIcon name={isRunning ? "pause" : "play"} size={18} />{mainLabel}</button>
        <button type="button" className="tc-timer__reset" aria-label="Reset timer" title="Reset timer" disabled={busy || !active} onClick={() => { setPaused(false); setSelected(kind); run(b.focusReset()); }}><TCIcon name="refresh" size={18} /></button>
      </div>
      <div className="tc-focus__done"><b>{focus.completed}</b> completed</div>
    </div>
  );
}
