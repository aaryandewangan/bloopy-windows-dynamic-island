import { useEffect, useState, type CSSProperties, type RefObject } from "react";
import { useNow } from "../hooks/useNow";
import { useCameraPreview, useMicTester, type CaptureStatus } from "../hooks/useMediaCapture";
import type { DeviceInfo } from "../services/bridge";
import type { BloopState } from "./TCPanel";
import { TCIcon } from "./icons";

type Mode = "camera" | "mic";
const WAVE_W = 420;
const WAVE_H = 84;
const WAVE_POINTS = 46;
const METER_SEGMENTS = 22;

function friendlyAppLabel(name: string) {
  const lower = name.trim().toLowerCase();
  if (lower === "msedgewebview2") return "Bloop (WebView2)";
  if (lower === "msedge") return "Microsoft Edge";
  return name.trim() || "Unknown app";
}

function appsFor(mode: Mode, devices: DeviceInfo, live: boolean): string[] {
  const raw = mode === "camera" ? devices.camera_apps : devices.microphone_apps;
  const apps = Array.from(new Set(raw.map(friendlyAppLabel)));
  if (live && !apps.some((app) => app.toLowerCase().startsWith("bloop"))) {
    apps.unshift(mode === "camera" ? "Bloop (this camera test)" : "Bloop (this mic test)");
  }
  return apps;
}

/** Symmetric waveform ribbon around the horizontal centre line. */
function waveformGeometry(history: number[]) {
  const values = [
    ...Array.from({ length: Math.max(0, WAVE_POINTS - history.length) }, () => 0),
    ...history.slice(-WAVE_POINTS),
  ];
  const middle = WAVE_H / 2;
  const amplitude = WAVE_H / 2 - 5;
  const top = values.map((raw, index) => {
    const value = Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : 0;
    const x = (index / (values.length - 1)) * WAVE_W;
    const y = middle - value * amplitude;
    return [x, y] as const;
  });
  const bottom = [...top].reverse().map(([x, y]) => [x, middle + (middle - y)] as const);
  const path = (points: readonly (readonly [number, number])[]) =>
    points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  return { line: path(top), polygon: `${path([...top, ...bottom])} Z` };
}
function CameraStage({
  status,
  error,
  videoRef,
}: {
  status: CaptureStatus;
  error: string | null;
  videoRef: RefObject<HTMLVideoElement | null>;
}) {
  const live = status === "live";
  const title =
    status === "requesting"
      ? "Waiting for the camera…"
      : status === "error"
        ? "Camera unavailable"
        : "Camera is off";
  const copy =
    status === "requesting"
      ? "Approve the camera prompt from Windows if it appears."
      : status === "error"
        ? error ?? "Fix the issue on the right, then start the test again."
        : "Nothing opens until you start the test. Preview stays on this PC.";
  return (
    <>
      <video
        ref={videoRef}
        className="tc-cam__video"
        data-visible={live}
        playsInline
        muted
        autoPlay
        aria-label="Live camera preview"
      />
      {!live && (
        <div className="tc-cam__placeholder" role="status">
          <span className="tc-cam__lens" data-wait={status === "requesting"} aria-hidden="true">
            {status === "requesting" ? (
              <span className="tc-spin" />
            ) : (
              <>
                <span className="tc-cam__glass" />
                <TCIcon name="camera" size={42} />
              </>
            )}
          </span>
          <b className="tc-cam__title">{title}</b>
          <span className="tc-cam__copy">{copy}</span>
        </div>
      )}
      <span className="tc-vf" aria-hidden="true"><i /><i /><i /><i /></span>
      <div className="tc-priv__badges">
        {live ? (
          <span className="tc-priv__badge tc-priv__badge--live"><i className="tc-priv__dot" /> Live preview</span>
        ) : (
          <span className="tc-priv__badge">
            {status === "requesting" ? "Requesting camera" : status === "error" ? "Preview unavailable" : "Preview off"}
          </span>
        )}
        <span className="tc-priv__badge">{live ? "Preview only · mirrored" : "Never recorded"}</span>
      </div>
    </>
  );
}
function MicStage({
  status,
  level,
  db,
  history,
}: {
  status: CaptureStatus;
  level: number;
  db: number | null;
  history: number[];
}) {
  const live = status === "live";
  const shown = live ? level : 0;
  const { line, polygon } = waveformGeometry(history);
  const statusLabel =
    status === "requesting"
      ? "Requesting microphone"
      : status === "error"
        ? "Test unavailable"
        : live
          ? "Live · never recorded"
          : "Test off";
  return (
    <>
      <div className="tc-priv__micwrap">
        <div className="tc-priv__micmain">
          <div className="tc-priv__micorb" data-live={live} style={{ "--level": shown } as CSSProperties} aria-hidden="true">
            <span className="tc-priv__micring" />
            <span className="tc-priv__micring tc-priv__micring--2" />
            <span className="tc-priv__miccore"><TCIcon name="mic" size={32} /></span>
          </div>
          <div className="tc-priv__readout">
            <div className="tc-priv__db">
              {live && db !== null ? db.toFixed(1) : "—"}
              <small>dBFS</small>
            </div>
            <div
              className="tc-priv__meter"
              role="meter"
              aria-label="Microphone input level"
              aria-valuemin={-60}
              aria-valuemax={0}
              aria-valuenow={live && db !== null ? Math.round(Math.max(-60, Math.min(0, db))) : -60}
            >
              {Array.from({ length: METER_SEGMENTS }, (_, i) => {
                const threshold = (i + 1) / METER_SEGMENTS;
                const tone = i >= 19 ? "high" : i >= 13 ? "mid" : "low";
                return <i key={i} data-tone={tone} data-on={live && shown >= threshold} />;
              })}
            </div>
            <div className="tc-priv__scale">
              <span>−60</span><span>Input level</span><span>0 dBFS</span>
            </div>
            <p className="tc-priv__micmsg">
              {status === "requesting"
                ? "Waiting for Windows to hand over the default microphone."
                : live
                  ? "Speak or clap to move the meter."
                  : status === "error"
                    ? "Fix the issue on the right, then start the test again."
                    : "Press Start mic test to open the default microphone."}
            </p>
          </div>
        </div>
        <div className="tc-priv__wave" data-live={live}>
          <svg viewBox={`0 0 ${WAVE_W} ${WAVE_H}`} preserveAspectRatio="none" aria-hidden="true">
            <path className="tc-priv__wavefill" d={polygon} />
            <path className="tc-priv__waveline" d={line} />
          </svg>
          <div className="tc-priv__wavelabels"><span>Input waveform</span><span>Last ~2.5 s</span></div>
        </div>
      </div>
      <div className="tc-priv__badges">
        {live ? (
          <span className="tc-priv__badge tc-priv__badge--live"><i className="tc-priv__dot" /> {statusLabel}</span>
        ) : (
          <span className="tc-priv__badge">{statusLabel}</span>
        )}
        <span className="tc-priv__badge">Local only</span>
      </div>
    </>
  );
}
export function TCPrivacy({ b }: { b: BloopState }) {
  const now = useNow(1000);
  const [mode, setMode] = useState<Mode>("camera");
  const cam = useCameraPreview();
  const mic = useMicTester();

  useEffect(() => {
    if (mode === "camera" && mic.status !== "idle") mic.stop();
    if (mode === "mic" && cam.status !== "idle") cam.stop();
  }, [mode, mic.status, cam.status, mic.stop, cam.stop]);

  const camera = mode === "camera";
  const active = camera ? cam : mic;
  const { status, error } = active;
  const live = status === "live";
  const requesting = status === "requesting";
  const devices = b.devices;
  const inUse = (camera ? devices.camera : devices.microphone) || live;
  const apps = appsFor(mode, devices, live);
  const stateText = live
    ? `Live · ${camera ? "Camera" : "Mic"}`
    : requesting
      ? `Opening ${camera ? "camera" : "mic"}…`
      : status === "error"
        ? "Test unavailable"
        : "Idle · nothing open";
  const cta = requesting
    ? "Cancel"
    : live
      ? camera ? "Stop camera" : "Stop mic test"
      : camera ? "Start camera" : "Start mic test";
  const pad = (n: number) => String(n).padStart(2, "0");
  const clock = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const date = now.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  const toggle = () => {
    if (live || requesting) active.stop();
    else active.start();
  };
  return (
    <div className="tc-privacy" data-mode={mode} data-live={live}>
      <div className="tc-privacy__top">
        <span className="tc-privacy__src"><TCIcon name="shield" size={14} /> On-device tests · nothing leaves this PC</span>
        <span className="tc-privacy__clock">{date} <b>{clock}</b></span>
        <span className="tc-privacy__state" data-live={live} data-busy={requesting}><i /> {stateText}</span>
      </div>
      <div className="tc-privacy__body">
        <div className="tc-priv__stage" data-mode={mode} data-state={status}>
          {camera ? (
            <CameraStage status={cam.status} error={cam.error} videoRef={cam.videoRef} />
          ) : (
            <MicStage status={mic.status} level={mic.level} db={mic.db} history={mic.history} />
          )}
        </div>
        <aside className="tc-priv__side">
          <div className="tc-priv__switch" role="group" aria-label="Privacy test">
            <button type="button" data-on={camera} aria-pressed={camera} onClick={() => setMode("camera")}>
              <TCIcon name="camera" size={16} /> Camera
            </button>
            <button type="button" data-on={!camera} aria-pressed={!camera} onClick={() => setMode("mic")}>
              <TCIcon name="mic" size={16} /> Microphone
            </button>
          </div>
          <header className="tc-priv__head">
            <h1>{camera ? "Camera test" : "Microphone test"}</h1>
            <p>{camera ? "See exactly what your camera sees — preview only." : "Speak or clap to watch your input level in real time."}</p>
          </header>
          <button
            type="button"
            className="tc-btn tc-priv__cta"
            data-live={live || requesting}
            onClick={toggle}
          >
            <TCIcon name={live || requesting ? "stop" : camera ? "camera" : "mic"} size={17} />
            {cta}
          </button>
          {status === "error" && error && (
            <div className="tc-priv__error" role="alert"><TCIcon name="alert" size={15} /><span>{error}</span></div>
          )}
          <div className="tc-priv__use">
            <div className="tc-priv__usetop">
              <span>{camera ? "Using the camera right now" : "Using the microphone right now"}</span>
              <em data-on={inUse}>{inUse ? "In use" : "Free"}</em>
            </div>
            {inUse ? (
              <div className="tc-priv__chips">
                {apps.length > 0 ? apps.map((app) => (
                  <span className="tc-priv__chip" key={app}><i /> {app}</span>
                )) : (
                  <span className="tc-priv__chip"><i /> In use</span>
                )}
              </div>
            ) : (
              <p className="tc-priv__freetext">
                {camera ? "No app is using the camera right now." : "No app is using the microphone right now."}
              </p>
            )}
            <p className="tc-priv__usehint">Windows' privacy registry · refreshes about once a second</p>
          </div>
          <p className="tc-priv__note">
            <TCIcon name="lock" size={14} />
            <span>Nothing is recorded, stored or uploaded. The device is released when you stop, switch tests, change tabs or collapse Bloop.</span>
          </p>
        </aside>
      </div>
    </div>
  );
}

