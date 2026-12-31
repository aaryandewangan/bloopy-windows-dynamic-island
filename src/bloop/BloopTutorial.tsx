import { useEffect, useState } from "react";
import {
  bridge,
  DEFAULT_FPS_CAPTURE,
  DEFAULT_HOTKEY,
  type BloopSettings,
  type FpsCaptureStatus,
} from "../services/bridge";
import { Orb } from "./Orb";
import { BloopIcon } from "./icons";

interface BloopTutorialProps {
  settings: BloopSettings;
  updateSettings: (patch: Partial<BloopSettings>) => unknown;
  setBlurHold: (hold: boolean) => void;
  isReplay: boolean;
  onDone: () => void;
}

const TOUR_STEPS = ["island", "tabs", "controls", "games", "notices", "setup"] as const;
type TourStep = (typeof TOUR_STEPS)[number];
const STEP_COUNT = TOUR_STEPS.length;

const TAB_GUIDE = [
  { icon: "home", name: "Home", hint: "Clock, weather, 7-day forecast" },
  { icon: "performance", name: "Performance", hint: "CPU, GPU, memory and FPS" },
  { icon: "music", name: "Music", hint: "Playback and synced lyrics" },
  { icon: "timer", name: "Timer", hint: "Focus sessions and breaks" },
  { icon: "tray", name: "Shelf", hint: "Drop files here to keep them" },
  { icon: "test", name: "Test", hint: "Mic and camera awareness" },
  { icon: "calendar", name: "Calendar", hint: "Events, notes and reminders" },
  { icon: "bell", name: "Notifications", hint: "Snooze, dismiss or open" },
  { icon: "more", name: "Settings", hint: "Look, hotkey, weather, tutorial" },
] as const;

const CONTROLS = [
  { icon: "pin", title: "Stay visible", hint: "Keeps the compact pill on screen instead of resting as eyes only." },
  { icon: "lock", title: "Lock pill", hint: "Makes the pill click-through; unlock it again from the tray icon." },
  { icon: "move", title: "Move", hint: "Drag Floating Bloop by this handle; double-click it to recenter." },
  { icon: "down", title: "Minimize", hint: "Drops straight to the eyes-only mini without waiting for the hover linger." },
] as const;

const HUD_POINTS = "0,18 6,14 12,16 18,9 24,12 30,6 36,10 42,7 48,13 54,8 60,11 66,4 72,9 80,6";

function notificationCopy(status: string) {
  if (status === "allowed") return "Enabled. Bloop reacts to new alerts; click one to open its app.";
  if (status === "denied") return "Blocked in Windows Settings. You can change this later.";
  if (status === "unavailable") return "Needs the Microsoft Store version (or notifications-setup.cmd for the portable build).";
  if (status === "asking") return "Waiting for Windows…";
  return "See alerts from your apps. Windows will ask for permission.";
}

export function fpsCopy(status: FpsCaptureStatus, error: string | null) {
  if (error) return error;
  if (status.task_stale) return "Re-enable FPS to refresh the helper after the Bloop update (one administrator prompt).";
  if (status.installed) {
    return status.helper_running
      ? "Enabled and running."
      : "Enabled; starts with Windows and when a game launches.";
  }
  return "Off. Shows live FPS in games; enabling asks for administrator approval once (PresentMon, no game hooking).";
}

/**
 * First-run walkthrough and replayable tour inside the expanded island.
 * Replaces the panel while open; finishing only flips `onboarding_completed`
 * through the parent so a replay never resets existing settings.
 */
export function BloopTutorial({ settings, updateSettings, setBlurHold, isReplay, onDone }: BloopTutorialProps) {
  const [step, setStep] = useState(0);
  const [notif, setNotif] = useState("checking");
  const [fps, setFps] = useState<FpsCaptureStatus>(DEFAULT_FPS_CAPTURE);
  const [fpsBusy, setFpsBusy] = useState(false);
  const [fpsError, setFpsError] = useState<string | null>(null);
  const [city, setCity] = useState(settings.weather_location ?? "");
  const [cityDirty, setCityDirty] = useState(false);

  // Keep focus-loss collapse paused for the whole tour: OS permission prompts
  // (notifications, UAC for FPS capture) take focus away from the island.
  useEffect(() => {
    setBlurHold(true);
    return () => setBlurHold(false);
  }, [setBlurHold]);

  useEffect(() => {
    if (!cityDirty) setCity(settings.weather_location ?? "");
  }, [settings.weather_location, cityDirty]);

  const stepKey: TourStep | "welcome" = step === 0 ? "welcome" : TOUR_STEPS[step - 1];

  useEffect(() => {
    if (stepKey !== "games") return;
    let alive = true;
    void bridge.fpsCaptureStatus()
      .then((status) => { if (alive) setFps(status); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [stepKey]);

  useEffect(() => {
    if (stepKey !== "notices") return;
    let alive = true;
    void bridge.notificationAccessStatus()
      .then((status) => { if (alive) setNotif(status); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [stepKey]);

  const commitCity = () => {
    const next = city.trim();
    setCity(next);
    setCityDirty(false);
    if (next !== (settings.weather_location ?? "")) void updateSettings({ weather_location: next });
  };

  const finish = () => {
    commitCity();
    onDone();
  };

  const advance = () => {
    if (step >= STEP_COUNT) finish();
    else setStep((current) => current + 1);
  };

  const allowNotifications = () => {
    setNotif("asking");
    void bridge.requestNotificationAccess().then(setNotif).catch(() => setNotif("unavailable"));
  };

  const toggleFps = () => {
    if (fpsBusy) return;
    setFpsBusy(true);
    setFpsError(null);
    const enable = !fps.installed || fps.task_stale;
    void bridge.setFpsCapture(enable)
      .then(setFps)
      .catch((error: unknown) => setFpsError(error instanceof Error ? error.message : String(error)))
      .finally(() => setFpsBusy(false));
  };

  const stop = (event: { stopPropagation: () => void }) => event.stopPropagation();

  if (step === 0) {
    return (
      <div
        className="bloop-tour bloop-tour--welcome"
        data-no-toggle
        onPointerDown={stop}
        onClick={stop}
      >
        <div className="bloop-tour__welcome">
          <div className="bloop-tour__orb">
            <span className="bloop-tour__orb-halo" aria-hidden="true" />
            <Orb size={124} mood="happy" />
          </div>
          <span className="bloop-tour__eyebrow">{isReplay ? "Bloop tour" : "Welcome to Bloop"}</span>
          <h1 className="bloop-tour__title">A little life at the top of your desktop.</h1>
          <p className="bloop-tour__lead bloop-tour__lead--wide">
            Hover the island for the pill, click it to open everything. This short tour shows where each
            feature lives, how to move Bloop out of your way, and how to make it yours.
          </p>
          <div className="bloop-tour__welcome-actions">
            <button type="button" className="bloop-tour__btn bloop-tour__btn--ghost" onClick={finish}>
              {isReplay ? "Close" : "Skip tour"}
            </button>
            <button type="button" className="bloop-tour__btn bloop-tour__btn--primary" onClick={() => setStep(1)}>
              Start tour
              <BloopIcon name="right" size={14} />
            </button>
          </div>
        </div>
      </div>
    );
  }

  const tourIndex = step - 1;
  const hotkey = settings.hotkey || DEFAULT_HOTKEY;

  return (
    <div
      className="bloop-tour"
      data-step={stepKey}
      data-no-toggle
      onPointerDown={stop}
      onClick={stop}
    >
      <header className="bloop-tour__head">
        <span className="bloop-tour__count">
          <b>{String(step).padStart(2, "0")}</b> / {String(STEP_COUNT).padStart(2, "0")}
        </span>
        <div className="bloop-tour__dots" aria-hidden="true">
          {TOUR_STEPS.map((key, index) => (
            <i key={key} data-on={index === tourIndex} data-done={index < tourIndex} />
          ))}
        </div>
        <span className="bloop-tour__brand">Bloop tour</span>
      </header>

      <div className="bloop-tour__body">
        {stepKey === "island" && (
          <>
            <div className="bloop-tour__copy">
              <span className="bloop-tour__eyebrow">The island</span>
              <h1 className="bloop-tour__title">Always there, never in the way.</h1>
              <p className="bloop-tour__lead">
                Bloop rests at the top of your screen as a pair of eyes. Hover to wake the pill, then click
                it — or press your hotkey — to open the full panel. Move the pointer away and it settles
                back down on its own.
              </p>
              <p className="bloop-tour__fine">
                A playing track, a running timer or a new notification can keep the pill awake for you.
              </p>
            </div>
            <div className="bloop-tour__stage">
              <div className="bloop-tour__demo">
                <div className="bloop-tour__demo-row">
                  <span className="bloop-tour__demo-tag">Resting</span>
                  <div className="bloop-tour__shape bloop-tour__shape--mini">
                    <Orb size={34} mood="sleepy" bare still />
                  </div>
                </div>
                <div className="bloop-tour__demo-row">
                  <span className="bloop-tour__demo-tag">Hover</span>
                  <div className="bloop-tour__shape bloop-tour__shape--pill">
                    <Orb size={28} mood="idle" bare still />
                    <span className="bloop-tour__demo-lines">
                      <b>Good morning</b>
                      <i>Hovering · click to open</i>
                    </span>
                    <span className="bloop-tour__demo-meta">09:41</span>
                  </div>
                </div>
                <div className="bloop-tour__demo-row">
                  <span className="bloop-tour__demo-tag">Click</span>
                  <div className="bloop-tour__shape bloop-tour__shape--panel">
                    <div className="bloop-tour__demo-panelrail" aria-hidden="true">
                      <i /><i /><i /><i /><i /><i /><i /><i /><i />
                    </div>
                    <div className="bloop-tour__demo-panelbody">
                      <Orb size={46} mood="happy" />
                      <span>Every control, one click away</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </>
        )}

        {stepKey === "tabs" && (
          <>
            <div className="bloop-tour__copy">
              <span className="bloop-tour__eyebrow">The rail</span>
              <h1 className="bloop-tour__title">Nine tabs, one rail.</h1>
              <p className="bloop-tour__lead">
                Every feature lives behind the icon rail. Click an icon to switch tabs — the active tab
                shows its name — and use the round close button to fold Bloop back into the pill.
              </p>
            </div>
            <div className="bloop-tour__stage">
              <div className="bloop-tour__tabs">
                {TAB_GUIDE.map((tab) => (
                  <div key={tab.name} className="bloop-tour__tab">
                    <span className="bloop-tour__tabicon"><BloopIcon name={tab.icon} size={15} /></span>
                    <span className="bloop-tour__tabtext">
                      <b>{tab.name}</b>
                      <small>{tab.hint}</small>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        {stepKey === "controls" && (
          <>
            <div className="bloop-tour__copy">
              <span className="bloop-tour__eyebrow">Shortcuts</span>
              <h1 className="bloop-tour__title">Keep it exactly where you want it.</h1>
              <p className="bloop-tour__lead">
                The compact pill carries its own controls, and one global shortcut summons Bloop from any
                app — even while the pill is locked or minimized.
              </p>
              <div className="bloop-tour__hotkey">
                <span>Global hotkey</span>
                <kbd className="bloop-kbd">{hotkey}</kbd>
              </div>
              <p className="bloop-tour__fine">Change it anytime from Settings → Behaviour.</p>
            </div>
            <div className="bloop-tour__stage">
              <div className="bloop-tour__controls">
                {CONTROLS.map((item) => (
                  <div key={item.title} className="bloop-tour__control">
                    <span className="bloop-tour__controlicon"><BloopIcon name={item.icon} size={15} /></span>
                    <span className="bloop-tour__controltext">
                      <b>{item.title}</b>
                      <small>{item.hint}</small>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        {stepKey === "games" && (
          <>
            <div className="bloop-tour__copy">
              <span className="bloop-tour__eyebrow">Game HUD</span>
              <h1 className="bloop-tour__title">Live stats, out of the way.</h1>
              <p className="bloop-tour__lead">
                While a game is running, Bloop can shrink into a slim HUD with session time, FPS, frame
                time and the stats you pick. FPS capture is optional and uses PresentMon — no game
                hooking.
              </p>
              <p className="bloop-tour__fine">
                HUD stats, per-game profiles and overlay pinning live in Settings → Behaviour and Performance.
              </p>
            </div>
            <div className="bloop-tour__stage">
              <div className="bloop-tour__hud" aria-hidden="true">
                <div className="bloop-tour__hud-top">
                  <span><i />VALORANT</span>
                  <span>00:42:18</span>
                </div>
                <div className="bloop-tour__hud-main">
                  <span>FPS <b>144</b></span>
                  <span>CPU <b>34%</b></span>
                  <span>GPU <b>62%</b></span>
                  <svg viewBox="0 0 80 24" preserveAspectRatio="none">
                    <polyline points={HUD_POINTS} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </div>
              </div>
              <div className="bloop-tour__perm">
                <span className="bloop-tour__perm-text">
                  <b>FPS capture</b>
                  <small>{fpsCopy(fps, fpsError)}</small>
                </span>
                <button
                  type="button"
                  className="bloop-tour__btn bloop-tour__btn--sm"
                  data-primary={!fps.installed || fps.task_stale}
                  disabled={fpsBusy}
                  onClick={toggleFps}
                >
                  {fpsBusy ? "Waiting…" : fps.task_stale ? "Re-enable FPS" : fps.installed ? "Disable" : "Enable FPS"}
                </button>
              </div>
            </div>
          </>
        )}

        {stepKey === "notices" && (
          <>
            <div className="bloop-tour__copy">
              <span className="bloop-tour__eyebrow">Alerts &amp; privacy</span>
              <h1 className="bloop-tour__title">Stay in the loop, stay private.</h1>
              <p className="bloop-tour__lead">
                Bloop shows new notifications in the pill and keeps recent ones a click away — snooze,
                dismiss or open the app. Everything else stays on your PC.
              </p>
            </div>
            <div className="bloop-tour__stage">
              <div className="bloop-tour__perm">
                <span className="bloop-tour__perm-text">
                  <b>Notifications</b>
                  <small>{notificationCopy(notif)}</small>
                </span>
                {notif !== "allowed" && notif !== "denied" && notif !== "unavailable" && (
                  <button
                    type="button"
                    className="bloop-tour__btn bloop-tour__btn--sm"
                    data-primary
                    disabled={notif === "asking"}
                    onClick={allowNotifications}
                  >
                    {notif === "asking" ? "Waiting…" : "Allow"}
                  </button>
                )}
              </div>
              <div className="bloop-tour__privacy">
                <div>
                  <BloopIcon name="shield" size={14} />
                  <span><b>Local by default.</b> Weather, lyrics and artwork are looked up online; a connected calendar is fetched from its private ICS link.</span>
                </div>
                <div>
                  <BloopIcon name="test" size={14} />
                  <span><b>Mic &amp; camera.</b> Test shows when they are in use; mute the microphone right from the pill.</span>
                </div>
                <div>
                  <BloopIcon name="tray" size={14} />
                  <span><b>Shelf.</b> Drop files anywhere on the island to keep them handy for later.</span>
                </div>
              </div>
            </div>
          </>
        )}

        {stepKey === "setup" && (
          <>
            <div className="bloop-tour__copy">
              <span className="bloop-tour__eyebrow">Almost done</span>
              <h1 className="bloop-tour__title">Make it yours.</h1>
              <p className="bloop-tour__lead">
                Set your weather city and a couple of defaults. You can change all of this later in
                Settings, and replay this tour from there whenever you like.
              </p>
              <p className="bloop-tour__fine">
                Look, surface, hotkey, startup and weather options all live in the Settings tab.
              </p>
            </div>
            <div className="bloop-tour__stage bloop-tour__stage--form">
              <label className="bloop-tour__label" htmlFor="bloop-tour-city">Weather city (optional)</label>
              <input
                id="bloop-tour-city"
                className="bloop-input"
                type="text"
                value={city}
                maxLength={80}
                placeholder="Leave empty to auto-detect"
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => { setCity(event.target.value); setCityDirty(true); }}
                onBlur={commitCity}
                onKeyDown={(event) => { if (event.key === "Enter") commitCity(); }}
              />
              <div className="bloop-tour__fieldrow">
                <span className="bloop-tour__label">Temperature</span>
                <div className="bloop-seg" role="group" aria-label="Temperature unit">
                  <button type="button" data-on={settings.weather_unit === "celsius"} onClick={() => updateSettings({ weather_unit: "celsius" })}>°C</button>
                  <button type="button" data-on={settings.weather_unit === "fahrenheit"} onClick={() => updateSettings({ weather_unit: "fahrenheit" })}>°F</button>
                </div>
              </div>
              <button
                type="button"
                className="bloop-row bloop-tour__row"
                onClick={() => updateSettings({ launch_on_startup: !settings.launch_on_startup })}
              >
                <span className="bloop-row__text">
                  <b>Launch on startup</b>
                  <small>Start Bloop when Windows signs in</small>
                </span>
                <span className="bloop-switch" data-on={settings.launch_on_startup}><i /></span>
              </button>
            </div>
          </>
        )}
      </div>

      <footer className="bloop-tour__foot">
        <button type="button" className="bloop-tour__btn bloop-tour__btn--ghost" onClick={finish}>
          {isReplay ? "Close" : "Skip tour"}
        </button>
        <div className="bloop-tour__nav">
          {step > 1 && (
            <button type="button" className="bloop-tour__btn bloop-tour__btn--ghost" onClick={() => setStep((current) => current - 1)}>
              Back
            </button>
          )}
          <button type="button" className="bloop-tour__btn bloop-tour__btn--primary" onClick={advance}>
            {step >= STEP_COUNT ? (isReplay ? "Finish tour" : "Start using Bloop") : "Next"}
            {step < STEP_COUNT && <BloopIcon name="right" size={14} />}
          </button>
        </div>
      </footer>
    </div>
  );
}
