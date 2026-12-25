import type { EyeVector } from "../services/bridge";
import "../animations/blob.css";

interface BlobProps {
  size?: "mini" | "compact" | "hero";
  mood?: string;
  animation?: string;
  nonce?: number;
  eye?: EyeVector | null;
  emotion?: unknown;
}

/** Bloop's orb face: black circle with two white pill eyes (TwoCode-style). */
export function Blob({ size = "compact", mood = "idle" }: BlobProps) {
  const m = (mood || "idle").toLowerCase();
  const happy = /happy|delight|cheer|warm/.test(m);
  const closed = /sleep|calm|low|docile/.test(m);
  const wow = /wow|surprised|startle|alert|notify|curious/.test(m);
  const angry = /angry|annoy|determined/.test(m);
  return (
    <div className="blob" data-size={size} data-mood={m}>
      <svg className="orb" viewBox="0 0 100 100" role="img" aria-label="Bloop">
        <circle className="orb__face" cx="50" cy="50" r="48.5" />
        <g className="orb__eyes">
          {happy ? (
            <>
              <path d="M33 54 Q41 40 49 54" />
              <path d="M51 54 Q59 40 67 54" />
            </>
          ) : closed ? (
            <>
              <path d="M34 49 Q41 57 48 49" />
              <path d="M52 49 Q59 57 66 49" />
            </>
          ) : (
            <>
              <rect className={angry ? "orb__eye-tilt-l" : undefined} x="37" y={wow ? "35" : "40"} width="9" height={wow ? "30" : "22"} rx="4.5" />
              <rect className={angry ? "orb__eye-tilt-r" : undefined} x="54" y={wow ? "35" : "40"} width="9" height={wow ? "30" : "22"} rx="4.5" />
            </>
          )}
        </g>
      </svg>
    </div>
  );
}
