import type { CSSProperties, ReactNode } from "react";

import { Icon, type IconName } from "../icons";

/** Friendly labels for process names Windows reports for active devices. */
export function friendlyAppLabel(name: string): string {
  const lower = name.toLowerCase();
  if (lower === "msedgewebview2") return "Bloop (WebView2)";
  if (lower === "msedge") return "Microsoft Edge";
  return name;
}

/** Centered empty / informational state used inside panel cards. */
export function EmptyState({
  icon,
  title,
  text,
  children,
}: {
  icon: IconName;
  title: string;
  text: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty__icon">
        <Icon name={icon} size={24} />
      </span>
      <span className="empty__title">{title}</span>
      <span className="empty__text">{text}</span>
      {children ? <div className="empty__actions">{children}</div> : null}
    </div>
  );
}

/** Loading state with a compact spinner. */
export function LoadingState({ title, text }: { title: string; text?: string }) {
  return (
    <div className="empty" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span className="empty__title">{title}</span>
      {text ? <span className="empty__text">{text}</span> : null}
    </div>
  );
}

/** Error state with an optional retry button. */
export function ErrorState({
  title,
  text,
  actionLabel,
  onAction,
}: {
  title: string;
  text: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="empty empty--error" role="alert">
      <span className="empty__icon empty__icon--error">
        <Icon name="alert" size={22} />
      </span>
      <span className="empty__title">{title}</span>
      <span className="empty__text">{text}</span>
      {actionLabel && onAction ? (
        <div className="empty__actions">
          <button type="button" className="btn btn--ghost btn--sm" onClick={onAction}>
            <Icon name="refresh" size={13} /> {actionLabel}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** Thin accent-tinted meter used by hardware and weather-ish meters. */
export function Meter({
  value,
  color = "var(--accent)",
  label,
}: {
  value: number;
  color?: string;
  label?: string;
}) {
  const clamped = Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
  return (
    <div
      className="meter"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
      aria-label={label}
      style={{ "--tone": color } as CSSProperties}
    >
      <span className="meter__fill" style={{ width: `${clamped}%` }} />
    </div>
  );
}

/** Miniature line + area chart scaled from `min`..`max` (default 0..100). */
export function Sparkline({
  values,
  color = "var(--accent)",
  label,
  max = 100,
  min = 0,
  compact = false,
}: {
  values: number[];
  color?: string;
  label?: string;
  max?: number;
  min?: number;
  compact?: boolean;
}) {
  if (values.length < 2) {
    return (
      <div className={`spark spark--waiting${compact ? " spark--compact" : ""}`} aria-hidden="true">
        Collecting samples…
      </div>
    );
  }
  const width = 120;
  const height = 30;
  const span = Math.max(0.0001, max - min);
  const points = values.map((raw, index) => {
    const value = Math.max(min, Math.min(max, raw));
    const x = (index / (values.length - 1)) * width;
    const y = height - 3 - ((value - min) / span) * (height - 6);
    return [x, y] as const;
  });
  const line = points
    .map(([x, y], index) => `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`)
    .join(" ");
  const area = `${line} L${width} ${height} L0 ${height} Z`;
  const last = points[points.length - 1];
  return (
    <svg
      className={`spark${compact ? " spark--compact" : ""}`}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={label}
      style={{ color }}
    >
      <line
        x1="0"
        y1={height - 1}
        x2={width}
        y2={height - 1}
        stroke="currentColor"
        strokeWidth="0.6"
        opacity="0.18"
      />
      <line
        x1="0"
        y1={height / 2}
        x2={width}
        y2={height / 2}
        stroke="currentColor"
        strokeWidth="0.5"
        strokeDasharray="2 3"
        opacity="0.14"
      />
      <path d={area} fill="currentColor" opacity="0.16" />
      <path
        d={line}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
      <circle cx={last[0]} cy={last[1]} r="2.1" fill="currentColor" stroke="none" />
    </svg>
  );
}
