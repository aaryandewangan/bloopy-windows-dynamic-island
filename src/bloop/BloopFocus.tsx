import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { bridge, type FocusInfo, type FocusSoundChoice } from "../services/bridge";
import {
  FOCUS_SOUNDS,
  FOCUS_SOUND_ACCEPT,
  MAX_FOCUS_SOUND_BYTES,
  adoptCustomChime,
  clearCustomChime,
  customChimeReady,
  loadCustomChime,
  playChime,
  primeChime,
} from "../services/chime";
import type { BloopState } from "./BloopPanel";
import { BloopIcon } from "./icons";

type FocusKind = FocusInfo["kind"];
type MinuteKey = "focus_minutes" | "short_break_minutes" | "long_break_minutes";
const PHASES: { kind: FocusKind; label: string; key: MinuteKey }[] = [
  { kind: "focus", label: "Focus", key: "focus_minutes" },
  { kind: "short", label: "Short break", key: "short_break_minutes" },
  { kind: "long", label: "Long break", key: "long_break_minutes" },
];
const pad2 = (n: number) => String(n).padStart(2, "0");
const errorText = (error: unknown, fallback: string) => {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return fallback;
};

export function BloopFocus({ b }: { b: BloopState }) {
  const focus = b.focus;
  const s = b.settings;
  const [selected, setSelected] = useState<FocusKind>(focus.kind);
  const [busy, setBusy] = useState(false);
  const [soundBusy, setSoundBusy] = useState(false);
  const [soundError, setSoundError] = useState("");
  const soundInputRef = useRef<HTMLInputElement | null>(null);
  // The native file picker blurs Bloop's window; hold blur-collapse while it
  // is open and until the picked file has been imported.
  const soundHoldRef = useRef(false);
  const importingSoundRef = useRef(false);
  const holdTimerRef = useRef<number | null>(null);
  const focusReleaseRef = useRef<(() => void) | null>(null);
  const holdSoundBlur = (on: boolean) => {
    if (soundHoldRef.current === on) return;
    soundHoldRef.current = on;
    b.setBlurHold(on);
  };
  const disarmPickerRelease = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (focusReleaseRef.current) {
      window.removeEventListener("focus", focusReleaseRef.current);
      focusReleaseRef.current = null;
    }
  };
  const openSoundPicker = () => {
    holdSoundBlur(true);
    disarmPickerRelease();
    const onFocus = () => {
      if (focusReleaseRef.current === onFocus) focusReleaseRef.current = null;
      holdTimerRef.current = window.setTimeout(() => {
        holdTimerRef.current = null;
        if (!importingSoundRef.current) holdSoundBlur(false);
      }, 400);
    };
    focusReleaseRef.current = onFocus;
    window.addEventListener("focus", onFocus);
    soundInputRef.current?.click();
  };
  const finishSoundImport = () => {
    importingSoundRef.current = false;
    disarmPickerRelease();
    holdSoundBlur(false);
  };
  useEffect(() => () => {
    disarmPickerRelease();
    if (soundHoldRef.current) b.setBlurHold(false);
  }, []);
  const isRunning = focus.running;
  const isPaused = focus.paused;
  const active = isRunning || focus.finished || isPaused || focus.remaining_secs !== focus.total_secs;
  useEffect(() => {
    if (active) setSelected(focus.kind);
  }, [active, focus.kind]);
  const run = (work: Promise<unknown>) => { setBusy(true); void work.catch(() => undefined).finally(() => setBusy(false)); };
  const kind: FocusKind = active ? focus.kind : selected;
  const configured = (k: FocusKind) => Math.max(1, Math.min(180, s[PHASES.find((p) => p.kind === k)!.key] ?? 25));
  const total = active ? focus.total_secs : configured(kind) * 60;
  const remaining = active ? focus.remaining_secs : total;
  const progress = total > 0 ? Math.max(0, Math.min(1, 1 - remaining / total)) : 0;
  const minutes = configured(kind);
  const label = PHASES.find((p) => p.kind === kind)?.label ?? "Focus";
  const clock = `${pad2(Math.floor(remaining / 60))}:${pad2(remaining % 60)}`;
  const state = isRunning ? "running" : isPaused ? "paused" : focus.finished ? "done" : "idle";
  const endLabel = new Date(Date.now() + remaining * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const metaText = isRunning ? `Running · ends ${endLabel}` : isPaused ? "Paused" : focus.finished ? "Complete" : "Ready";
  const mainLabel = isRunning ? "Pause timer" : isPaused ? "Resume timer" : focus.finished ? "Start again" : `Start ${label.toLowerCase()}`;
  const toggle = () => {
    if (busy) return;
    if (isRunning) run(b.focusPause());
    else if (isPaused) {
      primeChime();
      run(b.focusResume());
    } else {
      primeChime();
      run(b.focusStart(kind, minutes));
    }
  };
  const resetTimer = () => {
    if (busy || !active) return;
    run(b.focusReset());
  };
  const select = (k: FocusKind) => {
    if (busy || k === kind) return;
    setSelected(k);
    if (active) run(b.focusReset());
  };
  const adjust = (delta: number) => {
    if (active || busy) return;
    const key = PHASES.find((p) => p.kind === kind)!.key;
    void b.updateSettings({ [key]: Math.max(1, Math.min(180, minutes + delta)) } as Partial<typeof s>);
  };

  // Finish-sound controls: pick a synthesized variant, import one custom file,
  // preview the current choice, or mute the timer alert. Every pick/preview
  // runs inside a click so the shared audio context is unlocked.
  const soundOn = s.focus_sound;
  const choice: FocusSoundChoice = s.focus_sound_choice ?? "chime";
  const hasCustomChoice = FOCUS_SOUNDS.some((entry) => entry.id === choice) || (choice === "custom" && !!s.focus_sound_custom_file);
  const customFile = s.focus_sound_custom_file ?? "";
  const hasCustom = customFile.length > 0;
  const customName = s.focus_sound_custom_name || customFile || "Custom";
  const previewSound = () => {
    primeChime();
    const next = hasCustomChoice ? choice : "chime";
    if (next === "custom") {
      if (!hasCustom) return;
      if (customChimeReady(customFile)) playChime("custom", customFile);
      else {
        void loadCustomChime(customFile)
          .then(() => playChime("custom", customFile))
          .catch((error) => setSoundError(errorText(error, "The custom sound could not be played.")));
      }
      return;
    }
    playChime(next);
  };
  const chooseSound = (next: Exclude<FocusSoundChoice, "custom">) => {
    setSoundError("");
    primeChime();
    void b.updateSettings({ focus_sound: true, focus_sound_choice: next });
    playChime(next);
  };
  const chooseCustom = () => {
    if (soundBusy) return;
    if (!hasCustom) {
      openSoundPicker();
      return;
    }
    setSoundError("");
    primeChime();
    void b.updateSettings({ focus_sound: true, focus_sound_choice: "custom" });
    if (customChimeReady(customFile)) {
      playChime("custom", customFile);
      return;
    }
    void loadCustomChime(customFile)
      .then(() => playChime("custom", customFile))
      .catch((error) => {
        setSoundError(errorText(error, "The custom sound is missing. Choose it again."));
        playChime("chime");
      });
  };
  const toggleSound = () => {
    if (soundBusy) return;
    setSoundError("");
    const next = !soundOn;
    void b.updateSettings({ focus_sound: next });
    if (next) previewSound();
  };
  const pickSoundFile = () => {
    if (soundBusy) return;
    setSoundError("");
    openSoundPicker();
  };
  const onSoundFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (importingSoundRef.current) return;
    importingSoundRef.current = true;
    disarmPickerRelease();
    if (!file || soundBusy) {
      finishSoundImport();
      return;
    }
    if (file.size > MAX_FOCUS_SOUND_BYTES) {
      setSoundError(`That sound is too large. Keep it under ${MAX_FOCUS_SOUND_BYTES / (1024 * 1024)} MB.`);
      finishSoundImport();
      return;
    }
    setSoundBusy(true);
    setSoundError("");
    primeChime();
    const reader = new FileReader();
    reader.onerror = () => {
      setSoundBusy(false);
      setSoundError("The selected file could not be read.");
      finishSoundImport();
    };
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : "";
      const comma = dataUrl.indexOf(",");
      const base64 = comma >= 0 ? dataUrl.slice(comma + 1) : "";
      if (!base64) {
        setSoundBusy(false);
        setSoundError("The selected file could not be read.");
        finishSoundImport();
        return;
      }
      void bridge
        .importFocusSound(base64, file.name)
        .then(async (stored) => {
          try {
            await adoptCustomChime(stored.file, stored.data_url);
          } catch {
            await bridge.removeFocusSound(stored.file).catch(() => undefined);
            throw new Error("That audio file could not be decoded. Try MP3, WAV, M4A, OGG or FLAC.");
          }
          setSoundBusy(false);
          finishSoundImport();
          void b.updateSettings({
            focus_sound: true,
            focus_sound_choice: "custom",
            focus_sound_custom_file: stored.file,
            focus_sound_custom_name: stored.name,
          });
          playChime("custom", stored.file);
        })
        .catch((error) => {
          setSoundBusy(false);
          setSoundError(errorText(error, "Could not import that sound."));
          finishSoundImport();
        });
    };
    reader.readAsDataURL(file);
  };
  const clearCustomSound = () => {
    if (soundBusy || !hasCustom) return;
    setSoundError("");
    const previousFile = customFile;
    const nextChoice: FocusSoundChoice = choice === "custom" ? "chime" : choice;
    void b.updateSettings({
      focus_sound_choice: nextChoice,
      focus_sound_custom_file: "",
      focus_sound_custom_name: "",
    });
    clearCustomChime(previousFile);
    void bridge.removeFocusSound(previousFile).catch(() => undefined);
  };

  // Keyboard shortcuts while the panel is open: Space toggles, R resets,
  // 1/2/3 pick a phase while idle. Buttons keep their own Space handling.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName ?? "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) return;
      if (event.code === "Space" || event.key === " ") {
        if (tag === "BUTTON" || tag === "A") return;
        event.preventDefault();
        toggle();
      } else if (event.key === "r" || event.key === "R") {
        if (active) resetTimer();
      } else if (!active && (event.key === "1" || event.key === "2" || event.key === "3")) {
        select(PHASES[Number(event.key) - 1].kind);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const mm = pad2(Math.floor(remaining / 60));
  const ss = pad2(remaining % 60);
  return (
    <div className="bloop-stop" data-kind={kind} data-state={state}>
      <div className="bloop-stop__tabs" role="group" aria-label="Timer phase">
        {PHASES.map((p) => (
          <button key={p.kind} type="button" data-on={kind === p.kind} disabled={busy} aria-pressed={kind === p.kind} onClick={() => select(p.kind)}>{p.label}</button>
        ))}
      </div>
      <div className="bloop-stop__dial">
        <div className="bloop-stop__time" role="timer" aria-label={`${clock} remaining`}>
          <span>{mm}</span><i aria-hidden="true">:</i><span>{ss}</span>
        </div>
        <div className="bloop-stop__track" aria-hidden="true"><i style={{ width: `${(progress * 100).toFixed(2)}%` }} /></div>
        <div className="bloop-stop__meta" aria-live="polite">
          <span className="bloop-stop__pulse" data-on={isRunning} />
          <span>{metaText}</span>
        </div>
      </div>
      <div className="bloop-stop__stepper">
        <button type="button" aria-label="Decrease minutes" title="Decrease minutes" disabled={active || busy || minutes <= 1} onClick={() => adjust(-1)}><BloopIcon name="minus" size={14} /></button>
        <b aria-label={`${minutes} minutes`}>{minutes} min</b>
        <button type="button" aria-label="Increase minutes" title="Increase minutes" disabled={active || busy || minutes >= 180} onClick={() => adjust(1)}><BloopIcon name="plus" size={14} /></button>
      </div>
      <div className="bloop-stop__controls">
        <button type="button" className="bloop-stop__main" aria-label={mainLabel} title={mainLabel} disabled={busy} onClick={toggle}><BloopIcon name={isRunning ? "pause" : "play"} size={20} /></button>
        <button type="button" className="bloop-stop__reset" aria-label="Reset timer" title="Reset timer (R)" disabled={busy || !active} onClick={resetTimer}><BloopIcon name="refresh" size={16} /></button>
      </div>
      <div className="bloop-sound" data-on={soundOn} data-busy={soundBusy || undefined}>
        <button
          type="button"
          className="bloop-sound__toggle"
          data-on={soundOn}
          aria-pressed={soundOn}
          aria-label={soundOn ? "Finish sound on" : "Finish sound off"}
          title={soundOn ? "Finish sound on" : "Finish sound off"}
          disabled={soundBusy}
          onClick={toggleSound}
        >
          <BloopIcon name="speaker" size={14} />
        </button>
        <div className="bloop-sound__choices" role="radiogroup" aria-label="Finish sound">
          {FOCUS_SOUNDS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="radio"
              aria-checked={hasCustomChoice && choice === entry.id}
              data-on={hasCustomChoice && choice === entry.id}
              title={`${entry.label} · ${entry.hint}`}
              disabled={soundBusy}
              onClick={() => chooseSound(entry.id)}
            >
              {entry.label}
            </button>
          ))}
          {hasCustom && (
            <button
              type="button"
              role="radio"
              aria-checked={choice === "custom"}
              data-on={choice === "custom"}
              title={`Custom · ${customName}`}
              disabled={soundBusy}
              onClick={chooseCustom}
            >
              <span className="bloop-sound__custom">{customName}</span>
            </button>
          )}
        </div>
        <input ref={soundInputRef} className="bloop-sound__file" type="file" accept={FOCUS_SOUND_ACCEPT} tabIndex={-1} aria-hidden="true" onChange={onSoundFile} />
        <button
          type="button"
          className="bloop-sound__icon bloop-sound__upload"
          aria-label={hasCustom ? "Replace custom sound" : "Upload custom MP3"}
          title={hasCustom ? "Replace custom MP3" : "Upload your own MP3"}
          disabled={soundBusy}
          onClick={pickSoundFile}
        >
          <BloopIcon name={soundBusy ? "refresh" : "plus"} size={14} />
        </button>
        {hasCustom && (
          <button
            type="button"
            className="bloop-sound__icon"
            aria-label={`Remove ${customName}`}
            title="Remove custom sound"
            disabled={soundBusy}
            onClick={clearCustomSound}
          >
            <BloopIcon name="trash" size={14} />
          </button>
        )}
        <button
          type="button"
          className="bloop-sound__icon bloop-sound__preview"
          aria-label="Preview finish sound"
          title="Preview finish sound"
          disabled={soundBusy}
          onClick={previewSound}
        >
          <BloopIcon name="play" size={12} />
        </button>
      </div>
      <div className="bloop-stop__foot">
        <span><b>{focus.completed}</b> {focus.completed === 1 ? "session" : "sessions"} completed</span>
        {soundError ? (
          <span className="bloop-sound__error" role="alert">{soundError}</span>
        ) : (
          <span className="bloop-stop__hint"><kbd>Space</kbd> play / pause <kbd>R</kbd> reset</span>
        )}
      </div>
    </div>
  );
}
