import { useEffect, type CSSProperties } from "react";

import { useMicTester, type CaptureStatus } from "../../hooks/useMediaCapture";
import type { DeviceInfo } from "../../services/bridge";
import { Icon } from "../icons";
import { friendlyAppLabel } from "./shared";

const STATUS_LABEL: Record<CaptureStatus, string> = {
  idle: "Off",
  requesting: "Requesting…",
  live: "Live",
  error: "Unavailable",
};

const WAVE_WIDTH = 300;
const WAVE_HEIGHT = 84;
const WAVE_POINTS = 46;
const SEGMENTS = 24;

/** Builds a symmetric waveform ribbon around the center line. */
function waveformGeometry(history: number[]) {
  const values = [
    ...Array.from({ length: Math.max(0, WAVE_POINTS - history.length) }, () => 0),
    ...history.slice(-WAVE_POINTS),
  ];
  const middle = WAVE_HEIGHT / 2;
  const amplitude = WAVE_HEIGHT / 2 - 5;
  const top = values.map((raw, index) => {
    const value = Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : 0;
    const x = (index / (values.length - 1)) * WAVE_WIDTH;
    const y = middle - value * amplitude;
    return [x, y] as const;
  });
  const bottom = [...top]
    .reverse()
    .map(([x, y]) => [x, middle + (middle - y)] as const);
  const line = top
    .map(([x, y], index) => `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`)
    .join(" ");
  const polygon = `${[...top, ...bottom]
    .map(([x, y], index) => `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`)
    .join(" ")} Z`;
  return { line, polygon };
}

interface MicPanelProps {
  devices: DeviceInfo;
  /** Mirrors "this panel is capturing" up to the header indicator. */
  onLive: (live: boolean) => void;
}

/** Mic Tester tab: live local input level and waveform via Web Audio. */
export function MicPanel({ devices, onLive }: MicPanelProps) {
  const { status, error, level, db, history, start, stop } = useMicTester();

  useEffect(() => {
    onLive(status === "live");
    return () => onLive(false);
  }, [status, onLive]);

  const live = status === "live";
  const activeApps = Array.from(new Set(devices.microphone_apps.map(friendlyAppLabel)));
  if (live && !activeApps.some((app) => app.toLowerCase().startsWith("bloop"))) {
    activeApps.unshift("Bloop (this test)");
  }
  const inUse = devices.microphone || live;
  const { line, polygon } = waveformGeometry(history);
  const shownLevel = live ? level : 0;

  return (
    <div className="view view--capture">
      <div className="capture-layout">
        <div className="capture-left">
          <div className="capture-stage mic-stage" data-state={status} data-live={live}>
            <div className="capture-badges">
              {live ? (
                <span className="capture-badge capture-badge--live">
                  <span className="capture-badge__dot" aria-hidden="true" /> LIVE · never recorded
                </span>
              ) : (
                <span className="capture-badge">
                  {status === "requesting"
                    ? "Requesting microphone…"
                    : status === "error"
                      ? "Unavailable"
                      : "Test off"}
                </span>
              )}
            </div>

            <div className="mic-top">
              <div
                className="mic-orb"
                style={{ "--level": shownLevel } as CSSProperties}
                aria-hidden="true"
              >
                <span className="mic-orb__halo" />
                <span className="mic-orb__ring" />
                <span className="mic-orb__core">
                  <Icon name="mic" size={30} />
                </span>
              </div>

              <div className="mic-readout">
                <span className="mic-db">
                  {live && db !== null ? db.toFixed(1) : "—"}
                  <small>dBFS</small>
                </span>
                <div
                  className="mic-segments"
                  role="meter"
                  aria-label="Microphone input level"
                  aria-valuemin={-60}
                  aria-valuemax={0}
                  aria-valuenow={live && db !== null ? Math.round(Math.max(-60, Math.min(0, db))) : -60}
                >
                  {Array.from({ length: SEGMENTS }, (_, index) => {
                    const threshold = (index + 1) / SEGMENTS;
                    const tone = index >= 20 ? "high" : index >= 14 ? "mid" : "low";
                    return (
                      <span
                        key={index}
                        className="mic-seg"
                        data-tone={tone}
                        data-active={live && shownLevel >= threshold}
                      />
                    );
                  })}
                </div>
                <span className="mic-readout__hint">
                  {live
                    ? "0 dBFS is full scale; −60 dBFS is near silence. Try speaking or clapping."
                    : status === "requesting"
                      ? "Waiting for Windows to hand over the default microphone."
                      : status === "error"
                        ? "Fix the issue shown on the right, then start the test again."
                        : "Press Start test to open the default microphone."}
                </span>
              </div>
            </div>

            <div className="mic-wave" data-live={live}>
              <svg
                className="mic-wave__svg"
                viewBox={`0 0 ${WAVE_WIDTH} ${WAVE_HEIGHT}`}
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path className="mic-wave__fill" d={polygon} />
                <path className="mic-wave__line" d={line} />
              </svg>
              <div className="mic-wave__labels">
                <span>Input waveform</span>
                <span>last ~2.5 s</span>
              </div>
            </div>
          </div>

          <p className="privacy-note">
            <Icon name="shield" size={15} />
            <span>
              Local only. Web Audio measures the input level in real time; audio is never played
              back, recorded or uploaded. The microphone is released on Stop, tab switch or
              collapse.
            </span>
          </p>
        </div>

        <aside className="capture-side">
          <section className="card capture-controls">
            <div className="capture-controls__buttons">
              {live || status === "requesting" ? (
                <button type="button" className="btn btn--danger" onClick={stop}>
                  <Icon name="stop" size={13} />
                  {status === "requesting" ? "Cancel" : "Stop test"}
                </button>
              ) : (
                <button type="button" className="btn btn--primary" onClick={start}>
                  <Icon name="mic" size={15} /> Start test
                </button>
              )}
            </div>
            <div className="capture-status" data-live={live}>
              <span className="capture-status__dot" aria-hidden="true" />
              <span className="capture-status__label">Microphone</span>
              <strong className="capture-status__value">{STATUS_LABEL[status]}</strong>
            </div>
          </section>

          {status === "error" && error && (
            <div className="banner banner--error" role="alert">
              <Icon name="alert" size={14} />
              <span>{error}</span>
            </div>
          )}

          <section className="card apps-card">
            <span className="eyebrow">Using the microphone right now</span>
            {inUse ? (
              <div className="app-chips">
                {activeApps.length > 0 ? (
                  activeApps.map((app) => (
                    <span className="app-chip" key={app}>
                      <span className="app-chip__dot" aria-hidden="true" />
                      {app}
                    </span>
                  ))
                ) : (
                  <span className="app-chip">
                    <span className="app-chip__dot" aria-hidden="true" /> In use
                  </span>
                )}
              </div>
            ) : (
              <p className="apps-card__empty">No app is using the microphone right now.</p>
            )}
            <p className="apps-card__hint">
              Detected from Windows' privacy registry for every app on the PC; refreshes about once
              a second. Bloop's test appears as WebView2.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
