import { Visi } from "visi-react";

import type { EyeVector } from "../services/bridge";
import { useMascot } from "../services/mascot";
import { getBloopVisi, cursorTarget } from "../services/visi";
import { MascotFx } from "./MascotFx";
import "../animations/blob.css";

interface BlobProps {
  /** `hero` shows the full figure; smaller slots crop to the face. */
  size?: "mini" | "compact" | "hero";
  /** Kept for existing call sites; reactions are driven by `useBloopVisi`. */
  mood?: string;
  animation?: string;
  nonce?: number;
  /** Global cursor vector when eye tracking is on; null disables gaze. */
  eye?: EyeVector | null;
  emotion?: unknown;
}

/** Bloop's face: a visi character (https://github.com/joshkim456/visi, MIT). */
export function Blob({ size = "compact", eye = null }: BlobProps) {
  const { mode, burst } = useMascot();
  return (
    <div className="blob" data-size={size} data-act={mode} data-burst={burst ?? undefined}>
      <Visi
        visi={getBloopVisi()}
        framing={size === "hero" ? "bust" : "face"}
        target={eye ? cursorTarget : null}
        label="Bloop"
      />
      <MascotFx />
    </div>
  );
}
