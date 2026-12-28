import { useEffect, useState, type RefObject } from "react";
import { useCameraPreview, useMicTester, type CaptureStatus } from "../hooks/useMediaCapture";
import { BloopIcon } from "./icons";

type Mode = "camera" | "mic";
const WAVE_W = 760;
const WAVE_H = 120;
const WAVE_POINTS = 54;
const METER_SEGMENTS = 30;
/** Peak-hold tick falls about 0.07/s at the hook's 55ms UI cadence. */
const PEAK_DECAY = 0.004;

function waveform(history: number[]) {
  const values = [...Array.from({ length: Math.max(0, WAVE_POINTS - history.length) }, () => 0), ...history.slice(-WAVE_POINTS)];
  const mid = WAVE_H / 2; const amp = WAVE_H / 2 - 6;
  const top = values.map((raw, i) => {
    const v = Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : 0;
    return [(i / (values.length - 1)) * WAVE_W, mid - v * amp] as const;
  });
  const bottom = [...top].reverse().map(([x, y]) => [x, mid + (mid - y)] as const);
  const path = (pts: readonly (readonly [number, number])[]) => pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  return { line: path(top), polygon: `${path([...top, ...bottom])} Z` };
}
function CameraView({ status, videoRef }: { status: CaptureStatus; videoRef: RefObject<HTMLVideoElement | null> }) {
  const live = status === "live";
  const title = status === "requesting" ? "Opening camera…" : status === "error" ? "Camera unavailable" : "Camera is off";
  return (
    <div className="bloop-cam" data-live={live}>
      <video ref={videoRef} className="bloop-cam__video" data-visible={live} playsInline muted autoPlay aria-label="Live camera preview" />
      {live ? (
        <span className="bloop-cam__live"><i aria-hidden="true" />Live</span>
      ) : (
        <div className="bloop-cam__placeholder" role="status" data-tone={status}>
          {status === "requesting" ? <span className="bloop-spin" aria-hidden="true" /> : <BloopIcon name={status === "error" ? "alert" : "camera"} size={24} className="bloop-cam__icon" />}
          <span className="bloop-cam__title">{title}</span>
        </div>
      )}
    </div>
  );
}
function MicView({ status, level, db, history, peak }: { status: CaptureStatus; level: number; db: number | null; history: number[]; peak: number }) {
  const live = status === "live";
  const shown = live ? level : 0;
  const { line, polygon } = waveform(history);
  const peakDb = Math.round((Math.min(1, Math.max(0, peak)) * 60 - 60) * 10) / 10;
  return (
    <div className="bloop-mic" data-live={live}>
      <div className="bloop-mic__wave" aria-hidden="true">
        <svg viewBox={`0 0 ${WAVE_W} ${WAVE_H}`} preserveAspectRatio="none"><path className="bloop-mic__fill" d={polygon} /><path className="bloop-mic__line" d={line} /></svg>
      </div>
      <div className="bloop-mic__readout">
        <div className="bloop-mic__db">{live && db !== null ? db.toFixed(1) : "—"}<small>dBFS</small></div>
        <span className="bloop-mic__peak" aria-hidden="true">Peak <b>{peakDb.toFixed(1)}</b></span>
      </div>
      <div className="bloop-mic__meter" role="meter" aria-label="Microphone input level" aria-valuemin={-60} aria-valuemax={0} aria-valuenow={live && db !== null ? Math.round(Math.max(-60, Math.min(0, db))) : -60}>
        {Array.from({ length: METER_SEGMENTS }, (_, i) => (
          <i key={i} data-tone={i >= 26 ? "high" : i >= 18 ? "mid" : "low"} data-on={live && shown >= (i + 1) / METER_SEGMENTS} />
        ))}
        {live && <span className="bloop-mic__peakmark" style={{ left: `${Math.min(1, Math.max(0, peak)) * 100}%` }} />}
      </div>
      <div className="bloop-mic__scale">
        <span>−60</span>
        <span>{status === "requesting" ? "Waiting for permission" : live ? "Speak or clap" : status === "error" ? "Unavailable" : "Idle"}</span>
        <span>0 dBFS</span>
      </div>
    </div>
  );
}
export function BloopPrivacy() {
  const [mode, setMode] = useState<Mode>("camera");
  const cam = useCameraPreview();
  const mic = useMicTester();
  const [peak, setPeak] = useState(0);
  useEffect(() => {
    if (mode === "camera" && mic.status !== "idle") mic.stop();
    if (mode === "mic" && cam.status !== "idle") cam.stop();
  }, [mode, mic.status, cam.status, mic.stop, cam.stop]);
  useEffect(() => {
    if (mic.status !== "live") {
      setPeak(0);
      return;
    }
    setPeak((prev) => Math.max(mic.level, Math.max(0, prev - PEAK_DECAY)));
  }, [mic.status, mic.level]);
  const camera = mode === "camera";
  const active = camera ? cam : mic;
  const { status, error } = active;
  const live = status === "live";
  const requesting = status === "requesting";
  const cta = requesting ? "Cancel" : live ? (camera ? "Stop camera" : "Stop mic test") : camera ? "Start camera" : "Start mic test";
  const hint =
    status === "error"
      ? "Fix the issue above, then try again."
      : requesting
        ? `Approve the Windows ${camera ? "camera" : "microphone"} prompt if it appears.`
        : live
          ? "Local only — nothing is recorded."
          : camera
            ? "Local only — preview stays on this PC."
            : "Local only — opens the default microphone while testing.";
  const toggle = () => { if (live || requesting) active.stop(); else active.start(); };
  return (
    <div className="bloop-privacy" data-mode={mode} data-live={live}>
      <div className="bloop-privacy__tabs" role="group" aria-label="Camera and microphone tests">
        <button type="button" data-on={camera} aria-pressed={camera} onClick={() => setMode("camera")}><BloopIcon name="camera" size={14} />Camera</button>
        <button type="button" data-on={!camera} aria-pressed={!camera} onClick={() => setMode("mic")}><BloopIcon name="mic" size={14} />Mic</button>
      </div>
      <div className="bloop-privacy__stage">
        {camera ? <CameraView status={cam.status} videoRef={cam.videoRef} /> : <MicView status={mic.status} level={mic.level} db={mic.db} history={mic.history} peak={peak} />}
      </div>
      {error && status === "error" && <div className="bloop-privacy__error" role="alert"><BloopIcon name="alert" size={14} /><span>{error}</span></div>}
      <div className="bloop-privacy__foot">
        <button type="button" className="bloop-btn bloop-privacy__cta" data-live={live || requesting} onClick={toggle}>
          <BloopIcon name={requesting ? "close" : live ? "stop" : camera ? "camera" : "mic"} size={16} />{cta}
        </button>
        <span className="bloop-privacy__hint">
          {status !== "error" && !requesting && <BloopIcon name="shield" size={12} />}
          {hint}
        </span>
      </div>
    </div>
  );
}
