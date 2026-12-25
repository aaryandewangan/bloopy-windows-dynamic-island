import { useEffect, useState, type CSSProperties, type RefObject } from "react";
import { useCameraPreview, useMicTester, type CaptureStatus } from "../hooks/useMediaCapture";
import type { DeviceInfo } from "../services/bridge";
import type { BloopState } from "./TCPanel";
import { TCIcon } from "./icons";

type Mode = "camera" | "mic";
const WAVE_W = 760;
const WAVE_H = 120;
const WAVE_POINTS = 54;
const METER_SEGMENTS = 30;

function friendly(name: string) {
  const lower = name.trim().toLowerCase();
  if (lower === "msedgewebview2") return "Bloop";
  if (lower === "msedge") return "Microsoft Edge";
  return name.trim() || "App";
}
function appsFor(mode: Mode, d: DeviceInfo, live: boolean) {
  const raw = mode === "camera" ? d.camera_apps : d.microphone_apps;
  const apps = Array.from(new Set(raw.map(friendly)));
  if (live && !apps.some((a) => a.toLowerCase().startsWith("bloop"))) apps.unshift("Bloop test");
  return apps;
}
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
  const copy = status === "requesting" ? "Approve the Windows camera prompt if it appears." : status === "error" ? "Check the message above, then try again." : "Nothing opens until you press Start. Preview stays on this PC.";
  return (
    <>
      <video ref={videoRef} className="tc-cam__video" data-visible={live} playsInline muted autoPlay aria-label="Live camera preview" />
      {!live && (
        <div className="tc-cam__placeholder" role="status">
          <span className="tc-cam__lens" aria-hidden="true">{status === "requesting" ? <span className="tc-spin" /> : <TCIcon name="camera" size={54} />}</span>
          <b className="tc-cam__title">{title}</b>
          <span className="tc-cam__copy">{copy}</span>
        </div>
      )}
    </>
  );
}
function MicView({ status, level, db, history }: { status: CaptureStatus; level: number; db: number | null; history: number[] }) {
  const live = status === "live";
  const shown = live ? level : 0;
  const { line, polygon } = waveform(history);
  return (
    <div className="tc-mic" data-live={live}>
      <div className="tc-mic__top">
        <div className="tc-mic__orb" style={{ "--level": shown } as CSSProperties} aria-hidden="true">
          <span className="tc-mic__ring" /><span className="tc-mic__ring tc-mic__ring--2" />
          <span className="tc-mic__core"><TCIcon name="mic" size={42} /></span>
        </div>
        <div className="tc-mic__readout">
          <div className="tc-mic__db">{live && db !== null ? db.toFixed(1) : "—"}<small>dBFS</small></div>
          <div className="tc-mic__meter" role="meter" aria-label="Microphone input level" aria-valuemin={-60} aria-valuemax={0} aria-valuenow={live && db !== null ? Math.round(Math.max(-60, Math.min(0, db))) : -60}>
            {Array.from({ length: METER_SEGMENTS }, (_, i) => (
              <i key={i} data-tone={i >= 26 ? "high" : i >= 18 ? "mid" : "low"} data-on={live && shown >= (i + 1) / METER_SEGMENTS} />
            ))}
          </div>
          <div className="tc-mic__scale"><span>−60</span><span>{status === "requesting" ? "Waiting for microphone…" : live ? "Input level · speak or clap" : status === "error" ? "Test unavailable" : "Press Start mic test"}</span><span>0 dBFS</span></div>
        </div>
      </div>
      <div className="tc-mic__wave" aria-hidden="true">
        <svg viewBox={`0 0 ${WAVE_W} ${WAVE_H}`} preserveAspectRatio="none"><path className="tc-mic__fill" d={polygon} /><path className="tc-mic__line" d={line} /></svg>
      </div>
    </div>
  );
}
export function TCPrivacy({ b }: { b: BloopState }) {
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
  const inUse = (camera ? b.devices.camera : b.devices.microphone) || live;
  const apps = appsFor(mode, b.devices, live);
  const label = camera ? "Camera" : "Mic";
  const cta = requesting ? "Cancel" : live ? `Stop ${camera ? "camera" : "mic test"}` : `Start ${camera ? "camera" : "mic test"}`;
  const toggle = () => { if (live || requesting) active.stop(); else active.start(); };
  return (
    <div className="tc-privacy" data-mode={mode} data-live={live}>
      <div className="tc-privacy__media">
        {camera ? <CameraView status={cam.status} videoRef={cam.videoRef} /> : <MicView status={mic.status} level={mic.level} db={mic.db} history={mic.history} />}
      </div>
      {error && status === "error" && <div className="tc-privacy__error" role="alert"><TCIcon name="alert" size={15} /><span>{error}</span></div>}
      <div className="tc-privacy__dock">
        <div className="tc-privacy__switch" role="group" aria-label="Privacy test">
          <button type="button" data-on={camera} aria-pressed={camera} onClick={() => setMode("camera")}><TCIcon name="camera" size={16} /> Camera</button>
          <button type="button" data-on={!camera} aria-pressed={!camera} onClick={() => setMode("mic")}><TCIcon name="mic" size={16} /> Mic</button>
        </div>
        <button type="button" className="tc-btn tc-privacy__cta" data-live={live || requesting} onClick={toggle}>
          <TCIcon name={live || requesting ? "stop" : camera ? "camera" : "mic"} size={17} />{cta}
        </button>
      </div>
      <div className="tc-privacy__foot">
        <span className="tc-privacy__status" data-live={live}><i />{live ? `Live · ${label}` : requesting ? `Opening ${label.toLowerCase()}…` : status === "error" ? "Unavailable" : `${label} off`}{inUse && !live ? " · in use by another app" : ""}</span>
        <span className="tc-privacy__apps">{apps.length ? `In use: ${apps.join(", ")}` : `No app is using the ${camera ? "camera" : "microphone"}`}</span>
        <span className="tc-privacy__safe"><TCIcon name="lock" size={12} /> Local only · never recorded · released on stop or tab change</span>
      </div>
    </div>
  );
}
