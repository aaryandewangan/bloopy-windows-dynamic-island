import { useState } from "react";

import type { DeviceInfo } from "../../services/bridge";
import { Icon } from "../icons";
import { CameraPanel } from "./CameraPanel";
import { MicPanel } from "./MicPanel";

interface PrivacyPanelProps {
  devices: DeviceInfo;
  onCameraLive: (live: boolean) => void;
  onMicLive: (live: boolean) => void;
}

/**
 * Privacy page: camera preview and microphone tester behind a segmented switch.
 * Only the selected tool is mounted, so switching releases the other device.
 */
export function PrivacyPanel({ devices, onCameraLive, onMicLive }: PrivacyPanelProps) {
  const [mode, setMode] = useState<"camera" | "mic">("camera");

  return (
    <div className="privacy-page">
      <div className="segmented privacy-switch" role="group" aria-label="Privacy tool">
        <button
          type="button"
          aria-pressed={mode === "camera"}
          onClick={() => setMode("camera")}
        >
          <Icon name="camera" size={13} /> Camera
        </button>
        <button
          type="button"
          aria-pressed={mode === "mic"}
          onClick={() => setMode("mic")}
        >
          <Icon name="mic" size={13} /> Mic
        </button>
      </div>
      <div className="privacy-body">
        {mode === "camera" ? (
          <CameraPanel key="camera" devices={devices} onLive={onCameraLive} />
        ) : (
          <MicPanel key="mic" devices={devices} onLive={onMicLive} />
        )}
      </div>
    </div>
  );
}
