import { useEffect, useState } from "react";
import { bridge, DEFAULT_FPS_CAPTURE, type BloopSettings, type FpsCaptureStatus, type SurfaceStyle } from "../services/bridge";
import { Blob } from "./Blob";
import "../styles/onboarding.css";

const ACCENTS = ["#B9F5D8", "#A8D8FF", "#C9B8FF", "#FFC6A5", "#FFE7A0", "#FFB1C8"];
const SURFACES: { value: SurfaceStyle; name: string }[] = [
  { value: "glass", name: "Glass" }, { value: "matte", name: "Matte" }, { value: "clear", name: "Clear" },
  { value: "midnight", name: "Midnight" }, { value: "aurora", name: "Aurora" },
];

interface OnboardingProps {
  settings: BloopSettings;
  onSettings: (patch: Partial<BloopSettings>) => void;
  onDone: () => void;
}

/** First-run welcome: city, look, notifications and optional FPS capture. */
export function Onboarding({ settings, onSettings, onDone }: OnboardingProps) {
  const [step, setStep] = useState<0 | 1>(0);
  const [city, setCity] = useState(settings.weather_location);
  const [notif, setNotif] = useState("checking");
  const [fps, setFps] = useState<FpsCaptureStatus>(DEFAULT_FPS_CAPTURE);
  const [fpsBusy, setFpsBusy] = useState(false);
  const [fpsError, setFpsError] = useState<string | null>(null);

  useEffect(() => {
    if (step !== 1) return;
    let alive = true;
    void bridge.notificationAccessStatus().then((s) => alive && setNotif(s)).catch(() => undefined);
    void bridge.fpsCaptureStatus().then((s) => alive && setFps(s)).catch(() => undefined);
    return () => { alive = false; };
  }, [step]);

  const finish = () => {
    onSettings({ weather_location: city.trim(), onboarding_completed: true });
    onDone();
  };

  const allowNotifications = () => {
    setNotif("asking");
    void bridge.requestNotificationAccess().then(setNotif).catch(() => setNotif("unavailable"));
  };

  const toggleFps = () => {
    if (fpsBusy) return;
    setFpsBusy(true);
    setFpsError(null);
    void bridge.setFpsCapture(!fps.installed)
      .then(setFps)
      .catch((e: unknown) => setFpsError(e instanceof Error ? e.message : String(e)))
      .finally(() => setFpsBusy(false));
  };

  return (
    <div className="onboarding" data-step={step} data-no-toggle>
      {step === 0 ? (
        <div className="onboarding__welcome">
          <div className="onboarding__bloop">
            <Blob size="hero" />
          </div>
          <span className="onboarding__eyebrow">Welcome to Bloop</span>
          <h1 className="onboarding__title">A little life at the top of your desktop.</h1>
          <p className="onboarding__lead">
            Hover me for time, weather, music and system status. Click to open every control:
            music, performance graphs, notifications, privacy checks and more.
          </p>
          <div className="onboarding__actions">
            <button type="button" className="btn btn--ghost btn--sm" onClick={finish}>Skip</button>
            <button type="button" className="btn btn--primary" onClick={() => setStep(1)}>
              Get started
            </button>
          </div>
        </div>
      ) : (
        <div className="onboarding__setup">
          <div className="onboarding__setup-head">
            <span className="onboarding__eyebrow">Step 2 of 2</span>
            <h1 className="onboarding__title">Make yourself at home</h1>
          </div>

          <div className="onboarding__grid">
            <div className="onboarding__field">
              <label className="onboarding__label" htmlFor="bloop-onboarding-city">Your city (optional)</label>
              <input
                id="bloop-onboarding-city"
                className="text-input"
                type="text"
                value={city}
                maxLength={80}
                placeholder="Leave empty to auto-detect"
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => setCity(e.target.value)}
              />
              <p className="onboarding__hint">Used for the weather on the pill and Home. Needs internet.</p>
            </div>
            <div className="onboarding__field">
              <span className="onboarding__label">Temperature</span>
              <div className="segmented" role="group" aria-label="Temperature unit">
                <button type="button" aria-pressed={settings.weather_unit === "celsius"} onClick={() => onSettings({ weather_unit: "celsius" })}>°C</button>
                <button type="button" aria-pressed={settings.weather_unit === "fahrenheit"} onClick={() => onSettings({ weather_unit: "fahrenheit" })}>°F</button>
              </div>
            </div>
          </div>

          <div className="onboarding__row">
            <span className="onboarding__label">Accent</span>
            <div className="onboarding__swatches" role="group" aria-label="Accent colour">
              {ACCENTS.map((color) => (
                <button
                  key={color}
                  type="button"
                  className="onboarding__swatch"
                  style={{ background: color }}
                  aria-label={color}
                  aria-pressed={settings.accent.toLowerCase() === color.toLowerCase()}
                  onClick={() => onSettings({ accent: color })}
                />
              ))}
            </div>
          </div>

          <div className="onboarding__row">
            <span className="onboarding__label">Surface</span>
            <div className="onboarding__surfaces" role="group" aria-label="Surface style">
              {SURFACES.map((s) => (
                <button
                  key={s.value}
                  type="button"
                  className="onboarding__surface"
                  data-style={s.value}
                  aria-pressed={settings.surface_style === s.value}
                  onClick={() => onSettings({ surface_style: s.value })}
                >
                  {s.name}
                </button>
              ))}
            </div>
          </div>

          <div className="onboarding__perms">
            <div className="onboarding__perm">
              <span className="onboarding__perm-text">
                <strong>Notifications</strong>
                <span>
                  {notif === "allowed" ? "Enabled. Bloop reacts to new alerts; click one to open its app."
                    : notif === "denied" ? "Blocked in Windows Settings. You can change this later in Settings."
                    : notif === "unavailable" ? "Needs the Microsoft Store version (or notifications-setup.cmd for the portable build)."
                    : notif === "asking" ? "Waiting for Windows…"
                    : "See alerts from your apps. Windows will ask for permission."}
                </span>
              </span>
              {notif !== "allowed" && notif !== "denied" && notif !== "unavailable" && (
                <button type="button" className="btn btn--sm btn--primary" disabled={notif === "asking"} onClick={allowNotifications}>
                  {notif === "asking" ? "Waiting…" : "Allow notifications"}
                </button>
              )}
            </div>
            <div className="onboarding__perm">
              <span className="onboarding__perm-text">
                <strong>FPS capture (optional)</strong>
                <span>
                  {fpsError ? fpsError
                    : fps.task_stale ? "Re-enable FPS to refresh the helper after the Bloop update (one administrator prompt)."
                    : fps.installed ? (fps.helper_running ? "Enabled and running." : "Enabled; starts with Windows and when a game launches.")
                    : "Off. Shows live FPS in games; enabling asks for administrator approval once (PresentMon, no game hooking)."}
                </span>
              </span>
              <button type="button" className="btn btn--sm" disabled={fpsBusy} onClick={toggleFps}>
                {fpsBusy ? "Waiting…" : fps.task_stale ? "Re-enable FPS" : fps.installed ? "Disable" : "Enable FPS"}
              </button>
            </div>
          </div>

          <div className="onboarding__actions">
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => setStep(0)}>Back</button>
            <button type="button" className="btn btn--primary" onClick={finish}>Start using Bloop</button>
          </div>
        </div>
      )}
    </div>
  );
}

