import { createContext, useContext, useEffect, useMemo, useRef, type CSSProperties, type ReactNode } from "react";
import type { EyeVector } from "../services/bridge";

export type OrbMood = "idle" | "happy" | "sleepy" | "surprised" | "focus" | string;

interface OrbProps {
  size?: number | string;
  mood?: OrbMood;
  className?: string;
  title?: string;
  bare?: boolean;
  /** Set false to render the eyes alone, without the matte black disc. */
  disc?: boolean;
  /** Keep the gaze locked to centre (used by compact pills where travel reads as misalignment). */
  still?: boolean;
}

type EyeSubscriber = (eye: EyeVector) => void;

interface EyeTrackingState {
  enabled: boolean;
  subscribe: (listener: EyeSubscriber) => () => void;
}

const noopSubscribe = () => () => {};

const EyeTrackingContext = createContext<EyeTrackingState>({ enabled: false, subscribe: noopSubscribe });

/** Shares the user's eye-tracking setting and cursor feed with every orb on screen. */
export function EyeTrackingProvider({ enabled, subscribe, children }: EyeTrackingState & { children: ReactNode }) {
  const value = useMemo(() => ({ enabled, subscribe }), [enabled, subscribe]);
  return <EyeTrackingContext.Provider value={value}>{children}</EyeTrackingContext.Provider>;
}

const axis = (value: number | undefined) =>
  typeof value === "number" && Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;

/** Gaze travel in SVG viewBox units, matching the original static offsets. */
const LOOK_X = 8;
const LOOK_Y = 5.5;
/** Exponential smoothing time constant; reaches ~95% of a jump in ~165 ms. */
const LOOK_TAU_MS = 55;
const LOOK_EPSILON = 0.0005;

/**
 * Bloop-style orb face: a matte black disc with two white pill eyes.
 * Mood only changes the eyes, never the disc colour.
 */
export function Orb({ size = 40, mood = "idle", className = "", title = "Bloop", bare = false, disc = true, still = false }: OrbProps) {
  const m = (mood || "idle").toLowerCase();
  const happy = /happy|delight|music|cheer|warm|done/.test(m);
  const sleepy = /sleep|calm|rest|quiet|paused/.test(m);
  const wow = /wow|surprise|startle|alert|notify/.test(m);
  const tracking = useContext(EyeTrackingContext);
  const lookRef = useRef<SVGGElement | null>(null);
  const subscribeRef = useRef(tracking.subscribe);
  subscribeRef.current = tracking.subscribe;

  // Cursor samples arrive faster than React should re-render. Each sample
  // updates a target, and one rAF loop writes the SVG group transform directly
  // with frame-rate exponential smoothing. The loop parks itself once the
  // gaze has converged, so a still cursor costs nothing.
  useEffect(() => {
    const node = lookRef.current;
    if (!node) return;
    if (!tracking.enabled || still) {
      node.setAttribute("transform", "translate(0.00 0.00)");
      return;
    }
    const target = { x: 0, y: 0 };
    const current = { x: 0, y: 0 };
    let primed = false;
    let raf: number | null = null;
    let last = 0;
    let shownX = 0;
    let shownY = 0;

    const writeLook = () => {
      const x = Math.round(current.x * LOOK_X * 100) / 100;
      const y = Math.round(current.y * LOOK_Y * 100) / 100;
      if (x === shownX && y === shownY) return;
      shownX = x;
      shownY = y;
      node.setAttribute("transform", `translate(${x.toFixed(2)} ${y.toFixed(2)})`);
    };

    const tick = (now: number) => {
      raf = null;
      const dt = last === 0 ? 16 : Math.min(100, Math.max(0, now - last));
      last = now;
      if (!primed) {
        current.x = target.x;
        current.y = target.y;
        primed = true;
      } else {
        const k = 1 - Math.exp(-dt / LOOK_TAU_MS);
        current.x += (target.x - current.x) * k;
        current.y += (target.y - current.y) * k;
      }
      if (Math.abs(target.x - current.x) < LOOK_EPSILON && Math.abs(target.y - current.y) < LOOK_EPSILON) {
        current.x = target.x;
        current.y = target.y;
        writeLook();
        last = 0;
        return;
      }
      writeLook();
      raf = requestAnimationFrame(tick);
    };

    const kick = () => {
      if (raf == null) {
        last = 0;
        raf = requestAnimationFrame(tick);
      }
    };

    const off = subscribeRef.current((eye) => {
      target.x = axis(eye?.x);
      target.y = axis(eye?.y);
      kick();
    });

    return () => {
      off();
      if (raf != null) cancelAnimationFrame(raf);
      node.setAttribute("transform", "translate(0.00 0.00)");
    };
  }, [tracking.enabled, still]);

  const style = { "--orb-size": typeof size === "number" ? `${size}px` : size } as CSSProperties;
  return (
    <span className={`bloop-orbface${bare ? " bloop-orbface--bare" : ""}${className ? ` ${className}` : ""}`} style={style} role="img" aria-label={title}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        {!bare && disc && <circle className="bloop-orbface__disc" cx="50" cy="50" r="48.5" />}
        <g ref={lookRef} transform="translate(0.00 0.00)">
          <g className="bloop-orbface__eyes">
            {bare ? (
              <>
                <rect x="38" y="34" width="10" height="32" rx="5" />
                <rect x="55" y="34" width="10" height="32" rx="5" />
              </>
            ) : happy ? (
              <>
                <path d="M26 53 Q34 37 42 53" />
                <path d="M58 53 Q66 37 74 53" />
              </>
            ) : sleepy ? (
              <>
                <path d="M27 49 Q35 58 43 49" />
                <path d="M57 49 Q65 58 73 49" />
              </>
            ) : (
              <>
                <rect x="36.5" y={wow ? "34" : "39"} width="9.5" height={wow ? "32" : "23"} rx="4.75" />
                <rect x="54" y={wow ? "34" : "39"} width="9.5" height={wow ? "32" : "23"} rx="4.75" />
              </>
            )}
          </g>
        </g>
      </svg>
    </span>
  );
}
