import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

export type OrbMood = "idle" | "happy" | "sleepy" | "surprised" | "focus" | string;

interface OrbProps {
  size?: number | string;
  mood?: OrbMood;
  className?: string;
  title?: string;
  bare?: boolean;
}

const EyeTrackingContext = createContext(true);

/** Shares the user's eye-tracking setting with every orb on screen. */
export function EyeTrackingProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  return <EyeTrackingContext.Provider value={enabled}>{children}</EyeTrackingContext.Provider>;
}

/**
 * TwoCode-style orb face: a matte black disc with two white pill eyes.
 * Mood only changes the eyes, never the disc colour.
 */
export function Orb({ size = 40, mood = "idle", className = "", title = "Bloop", bare = false }: OrbProps) {
  const m = (mood || "idle").toLowerCase();
  const happy = /happy|delight|music|cheer|warm|done/.test(m);
  const sleepy = /sleep|calm|rest|quiet|paused/.test(m);
  const wow = /wow|surprise|startle|alert|notify/.test(m);
  const track = useContext(EyeTrackingContext);
  const hostRef = useRef<HTMLSpanElement>(null);
  const [look, setLook] = useState({ x: 0, y: 0 });

  useEffect(() => {
    if (!track) {
      setLook({ x: 0, y: 0 });
      return;
    }
    let raf = 0;
    let next = { x: 0, y: 0 };
    const flush = () => {
      raf = 0;
      setLook((prev) => (prev.x === next.x && prev.y === next.y ? prev : next));
    };
    const onMove = (e: PointerEvent) => {
      const el = hostRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      const dist = Math.hypot(dx, dy);
      if (dist < 1) {
        next = { x: 0, y: 0 };
      } else {
        const reach = Math.min(1, dist / 180);
        next = {
          x: Math.round((dx / dist) * reach * 80) / 10,
          y: Math.round((dy / dist) * reach * 55) / 10,
        };
      }
      if (!raf) raf = requestAnimationFrame(flush);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [track]);

  const style = { "--orb-size": typeof size === "number" ? `${size}px` : size } as CSSProperties;
  return (
    <span ref={hostRef} className={`tc-orbface${bare ? " tc-orbface--bare" : ""} ${className}`} style={style} role="img" aria-label={title}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        {!bare && <circle className="tc-orbface__disc" cx="50" cy="50" r="48.5" />}
        <g transform={`translate(${look.x} ${look.y})`}>
          <g className="tc-orbface__eyes">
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
