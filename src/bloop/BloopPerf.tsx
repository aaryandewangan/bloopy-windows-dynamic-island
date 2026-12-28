import { useState } from "react";
import type { HardwareSample } from "../hooks/useBloop";
import type { BloopState } from "./BloopPanel";
import { HUD_STATS, IS_MOCK, type HudStat } from "../services/bridge";
import { Orb } from "./Orb";

type MetricId = "cpu" | "gpu" | "memory" | "fps";
interface Metric {
  id: MetricId;
  label: string;
  color: string;
  unit: string;
  get: (s: HardwareSample) => number | null;
}

const METRICS: Metric[] = [
  { id: "cpu", label: "CPU", color: "#ffffff", unit: "%", get: (s) => s.cpu_percent },
  { id: "gpu", label: "GPU", color: "#ff9ec8", unit: "%", get: (s) => s.gpu_percent },
  { id: "memory", label: "Memory", color: "#bfaeff", unit: "%", get: (s) => s.memory_percent },
  { id: "fps", label: "FPS", color: "#ffd48a", unit: "", get: (s) => s.fps },
];

const W = 600;
const H = 140;
const PAD = 10;

function buildPoints(samples: HardwareSample[], metric: Metric, max: number) {
  const n = samples.length;
  const usable = samples
    .map((sample, index) => ({ index, value: metric.get(sample) }))
    .filter((p): p is { index: number; value: number } => p.value != null && Number.isFinite(p.value));
  const yOf = (v: number) => H - PAD - (Math.max(0, Math.min(1, v / max)) * (H - PAD * 2));
  if (usable.length === 1) {
    const y = yOf(usable[0].value);
    return [
      { x: 0, y },
      { x: W, y },
    ];
  }
  return usable.map((p) => ({
    x: n <= 1 ? W : (p.index / (n - 1)) * W,
    y: yOf(p.value),
  }));
}

function linePath(points: { x: number; y: number }[]) {
  return points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(" ");
}

function fmt(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return "—";
  return String(Math.round(value));
}

export function Performance({ b }: { b: BloopState }) {
  const [active, setActive] = useState<MetricId>("cpu");
  const h = b.hardware;
  const g = b.game;
  const samples = b.hardwareHistory;
  const metric = METRICS.find((m) => m.id === active) ?? METRICS[0];
  const live: Record<MetricId, number | null | undefined> = {
    cpu: h.cpu_percent,
    gpu: h.gpu_percent,
    memory: h.memory_percent,
    fps: h.fps,
  };
  const seriesMax = samples.reduce((top, sample) => {
    const v = metric.get(sample);
    return v != null && Number.isFinite(v) ? Math.max(top, v) : top;
  }, 0);
  const max = metric.id === "fps" ? Math.max(60, Math.ceil((seriesMax * 1.1) / 30) * 30) : 100;
  const points = buildPoints(samples, metric, max);
  const line = linePath(points);
  const area = points.length
    ? `${line} L${points[points.length - 1].x.toFixed(2)} ${H - PAD} L${points[0].x.toFixed(2)} ${H - PAD} Z`
    : "";
  const gpuTemp = h.gpu_temp_c != null ? `${Math.round(h.gpu_temp_c)}°C` : null;
  const details = [
    h.gpu_name || "No GPU telemetry exposed",
    gpuTemp,
    `Disk ${Math.round(h.disk_percent)}%`,
    h.fps_low != null ? `1% low ${Math.round(h.fps_low)} fps` : null,
  ].filter(Boolean);
  const s = b.settings;
  const profileKey = g.exe.trim().toLowerCase();
  const savedProfile = profileKey ? s.game_hud_profiles[profileKey] : undefined;
  const hudIds = g.active && savedProfile ? savedProfile : s.game_hud_stats;
  const toggleHudStat = (id: HudStat) => {
    const current = g.active && savedProfile ? savedProfile : s.game_hud_stats;
    const next = current.includes(id) ? current.filter((value) => value !== id) : [...current, id];
    if (g.active && profileKey) b.updateSettings({ game_hud_profiles: { ...s.game_hud_profiles, [profileKey]: next } });
    else b.updateSettings({ game_hud_stats: next });
  };
  const resetHudProfile = () => {
    if (!g.active || !profileKey) return;
    const next = { ...s.game_hud_profiles };
    delete next[profileKey];
    b.updateSettings({ game_hud_profiles: next });
  };

  return (
    <div className="bloop-page bloop-perf">
      <div className="bloop-page__head">
        <Orb size={58} mood={g.active ? "happy" : "idle"} />
        <div>
          <h1>{g.active ? g.name : "Performance"}</h1>
          <p>
            {g.active ? "Game session running" : IS_MOCK ? "Browser preview · sample telemetry" : "Live hardware and frame data"}
          </p>
        </div>
        <div className="bloop-hudpick" role="group" aria-label="Game HUD stats">
          <span className="bloop-hudpick__label">
            Game HUD{g.active && <em>{savedProfile ? "this game" : "default"}</em>}
            {g.active && savedProfile && <button type="button" onClick={resetHudProfile} title="Use the default HUD stats for this game again">Defaults</button>}
          </span>
          <div className="bloop-hudpick__chips">
            {HUD_STATS.map((stat) => {
              const on = hudIds.includes(stat.id);
              return (
                <button key={stat.id} type="button" className="bloop-hudchip" data-on={on} aria-pressed={on} title={`Show ${stat.label} in the compact game HUD`} onClick={() => toggleHudStat(stat.id)}>
                  {stat.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="bloop-perf__chips" role="tablist" aria-label="Performance metric">
        {METRICS.map((m) => (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={active === m.id}
            className="bloop-metric"
            data-on={active === m.id}
            onClick={() => setActive(m.id)}
          >
            <span className="bloop-metric__label">
              <span className="bloop-metric__dot" style={{ background: m.color }} />
              {m.label}
            </span>
            <b>
              {fmt(live[m.id])}
              {m.unit && live[m.id] != null && <small>{m.unit}</small>}
            </b>
          </button>
        ))}
      </div>

      <div className="bloop-graph">
        <div className="bloop-graph__head">
          <div>
            <span className="bloop-graph__kicker">{metric.label} history</span>
            <b className="bloop-graph__now">
              {fmt(live[active])}
              {metric.unit && live[active] != null && <small>{metric.unit}</small>}
            </b>
          </div>
          <span className="bloop-graph__meta">
            0–{metric.id === "fps" ? `${max} fps` : "100%"} · {samples.length} sample{samples.length === 1 ? "" : "s"}
            {IS_MOCK && <span className="bloop-graph__badge">SAMPLE DATA</span>}
          </span>
        </div>
        <div className="bloop-graph__plot">
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id="bloop-graph-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={metric.color} stopOpacity="0.3" />
                <stop offset="100%" stopColor={metric.color} stopOpacity="0" />
              </linearGradient>
            </defs>
            {[0, 0.5, 1].map((f) => {
              const y = PAD + f * (H - PAD * 2);
              return (
                <line
                  key={f}
                  x1="0"
                  x2={W}
                  y1={y}
                  y2={y}
                  stroke="rgba(255,255,255,.16)"
                  strokeWidth="1"
                  strokeDasharray={f === 1 ? undefined : "4 6"}
                  vectorEffect="non-scaling-stroke"
                />
              );
            })}
            {points.length > 0 && (
              <>
                <path d={area} fill="url(#bloop-graph-fill)" />
                <path
                  d={line}
                  fill="none"
                  stroke={metric.color}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              </>
            )}
          </svg>
          {points.length === 0 && (
            <div className="bloop-graph__empty">
              <b>No {metric.label} samples yet</b>
              <span>
                {metric.id === "fps"
                  ? "Frame-rate samples appear while PresentMon captures a game."
                  : "This reading is not exposed on this PC."}
              </span>
            </div>
          )}
        </div>
        <div className="bloop-graph__axis">
          <span>Oldest</span>
          <span>Latest</span>
        </div>
      </div>

      <p className="bloop-note bloop-perf__foot">{details.join(" · ")}</p>
    </div>
  );
}
