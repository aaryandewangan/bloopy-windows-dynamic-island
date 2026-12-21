import { useEffect } from "react";

import { useCameraPreview, type CaptureStatus } from "../../hooks/useMediaCapture";
import type { DeviceInfo } from "../../services/bridge";
import { Icon } from "../icons";
import { friendlyAppLabel } from "./shared";

const STATUS_LABEL: Record<CaptureStatus, string> = {
  idle: "Off",
  requesting: "Requesting…",
  live: "Live",
  error: "Unavailable",
};

interface CameraPanelProps {
  devices: DeviceInfo;
  /** Mirrors "this panel is capturing" up to the header indicator. */
  onLive: (live: boolean) => void;
}

/** Camera tab: optional local preview using WebView2's getUserMedia. */
export function CameraPanel({ devices, onLive }: CameraPanelProps) {
  const { status, error, videoRef, start, stop } = useCameraPreview();

  useEffect(() => {
    onLive(status === "live");
    return () => onLive(false);
  }, [status, onLive]);

  const activeApps = Array.from(new Set(devices.camera_apps.map(friendlyAppLabel)));
  if (
    status === "live" &&
    !activeApps.some((app) => app.toLowerCase().startsWith("bloop"))
  ) {
    activeApps.unshift("Bloop (this preview)");
  }
  const cameraInUse = devices.camera || status === "live";

  return (
    <div className="view view--capture">
      <div className="capture-layout">
        <div className="capture-left">
          <div className="capture-stage camera-stage" data-state={status}>
            <video
              ref={videoRef}
              className="camera__video"
              data-visible={status === "live"}
              playsInline
              muted
              autoPlay
              aria-label="Live camera preview"
            />

            {status !== "live" && (
              <div className="capture-placeholder">
                {status === "requesting" ? (
                  <span className="spinner" aria-hidden="true" />
                ) : (
                  <span className="capture-placeholder__icon" aria-hidden="true">
                    <Icon name="camera" size={26} />
                  </span>
                )}
                <span className="capture-placeholder__title">
                  {status === "requesting"
                    ? "Opening the camera…"
                    : status === "error"
                      ? "Preview unavailable"
                      : "Camera preview is off"}
                </span>
                <span className="capture-placeholder__text">
                  {status === "requesting"
                    ? "Waiting for the default camera reported by Windows."
                    : status === "error"
                      ? "Read the message on the right, then try again."
                      : "Nothing is opened or shown until you press Start camera."}
                </span>
              </div>
            )}

            <div className="capture-badges">
              {status === "live" && (
                <span className="capture-badge capture-badge--live">
                  <span className="capture-badge__dot" aria-hidden="true" /> LIVE · preview only
                </span>
              )}
              {status === "live" && <span className="capture-badge">Mirrored</span>}
            </div>
          </div>

          <p className="privacy-note">
            <Icon name="shield" size={15} />
            <span>
              Local only. Frames stay inside this window and are never recorded or uploaded. The
              camera is released when you press Stop, switch tabs or collapse Bloop.
            </span>
          </p>
        </div>

        <aside className="capture-side">
          <section className="card capture-controls">
            <div className="capture-controls__buttons">
              {status === "live" || status === "requesting" ? (
                <button type="button" className="btn btn--danger" onClick={stop}>
                  <Icon name="stop" size={13} />
                  {status === "requesting" ? "Cancel" : "Stop camera"}
                </button>
              ) : (
                <button type="button" className="btn btn--primary" onClick={start}>
                  <Icon name="camera" size={15} /> Start camera
                </button>
              )}
            </div>
            <div className="capture-status" data-live={status === "live"}>
              <span className="capture-status__dot" aria-hidden="true" />
              <span className="capture-status__label">Camera</span>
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
            <span className="eyebrow">Using the camera right now</span>
            {cameraInUse ? (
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
              <p className="apps-card__empty">No app is using the camera right now.</p>
            )}
            <p className="apps-card__hint">
              Detected from Windows' privacy registry for every app on the PC; refreshes about once
              a second. Bloop's preview appears as WebView2.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
