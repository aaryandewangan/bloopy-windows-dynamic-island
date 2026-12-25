import type { CSSProperties } from "react";

export type OrbMood = "idle" | "happy" | "sleepy" | "surprised" | "focus" | string;

interface OrbProps {
  size?: number | string;
  mood?: OrbMood;
  className?: string;
  title?: string;
  bare?: boolean;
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
  const style = { "--orb-size": typeof size === "number" ? `${size}px` : size } as CSSProperties;
  return (
    <span className={`tc-orbface${bare ? " tc-orbface--bare" : ""} ${className}`} style={style} role="img" aria-label={title}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        {!bare && <circle className="tc-orbface__disc" cx="50" cy="50" r="48.5" />}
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
      </svg>
    </span>
  );
}
