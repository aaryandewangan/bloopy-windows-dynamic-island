import type { CSSProperties } from "react";

import type { HardwareSample } from "../../hooks/useBloop";
import { useNow } from "../../hooks/useNow";
import { HUD_STATS } from "../../services/bridge";
import type {
  BatteryInfo,
  BloopSettings,
  GameInfo,
  HardwareInfo,
  HudStat,
} from "../../services/bridge";
import { Icon } from "../icons";
import { Meter, Sparkline } from "./shared";

interface PerformancePanelProps {
  hardware: HardwareInfo;
  history: HardwareSample[];
  game: GameInfo;
  battery: BatteryInfo;
  settings: BloopSettings;
  onSettings: (patch: Partial<BloopSettings>) => void;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function formatGameTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${pad2(m)}:${pad2(s)}`;
}

function formatMb(mb: number): string {
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  return `${Math.round(mb)} MB`;
}

function uptime(secs: number): string {
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  const m = Math.floor((secs % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

interface HudStatView {
  label: string;
  value: string;
  icon: "cpu" | "gpu" | "gauge" | "thermometer" | "memory" | "hardware" | "clock";
  title: string;
}

function statFor(id: HudStat, hw: HardwareInfo, clock: string): HudStatView | null {
  switch (id) {
    case "cpu":
      return { label: "CPU", value: `${Math.round(hw.cpu_percent)}%`, icon: "cpu", title: "System CPU load" };
    case "gpu":
      return { label: "GPU", value: hw.gpu_percent != null ? `${Math.round(hw.gpu_percent)}%` : "—", icon: "gpu", title: hw.gpu_source === "windows-counters" ? "GPU 3D load (Windows GPU counters)" : "GPU utilization (NVIDIA via nvidia-smi)" };
    case "fps":
      return {
        label: "FPS",
        value: hw.fps != null ? `${Math.round(hw.fps)}` : "—",
        icon: "gauge",
        title: hw.fps != null ? "Live frame rate (PresentMon)" : "Enable FPS capture in Settings → Game HUD",
      };
    case "fps_low":
      return {
        label: "1% Low",
        value: hw.fps_low != null ? `${Math.round(hw.fps_low)}` : "—",
        icon: "gauge",
        title: hw.fps_low != null ? "1% low FPS: slowest 1% of frames (PresentMon)" : "Enable FPS capture in Settings → Game HUD for 1% lows",
      };
    case "temp":
      return { label: "Heat", value: hw.gpu_temp_c != null ? `${Math.round(hw.gpu_temp_c)}°C` : "—", icon: "thermometer", title: "GPU temperature via nvidia-smi" };
    case "ram":
      return { label: "RAM", value: `${Math.round(hw.memory_percent)}%`, icon: "memory", title: "System memory in use" };
    case "vram":
      return { label: "VRAM", value: hw.gpu_mem_used_mb != null && hw.gpu_mem_total_mb ? `${(hw.gpu_mem_used_mb / 1024).toFixed(1)}/${(hw.gpu_mem_total_mb / 1024).toFixed(0)}G` : "—", icon: "hardware", title: "GPU memory used / total" };
    case "clock":
      return { label: "Time", value: clock, icon: "clock", title: "Local time" };
    default:
      return null;
  }
}

/** Performance: auto game HUD plus live CPU/GPU/heat/history from Windows. */
export function PerformancePanel({ hardware, history, game, battery, settings, onSettings }: PerformancePanelProps) {
  const now = useNow(1000);
  const running = game.active;
  const elapsed = running ? Math.max(0, now.getTime() - game.detected_at_ms) : 0;
  const clock = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  const gpuAvailable = hardware.gpu_percent != null;
  const cpuHistory = history.map((sample) => sample.cpu_percent);
  const pick = (select: (sample: HardwareSample) => number | null): number[] =>
    history
      .map(select)
      .filter((value): value is number => value != null && Number.isFinite(value));
  const gpuHistory = pick((sample) => sample.gpu_percent);
  const tempHistory = pick((sample) => sample.gpu_temp_c);
  const fpsHistory = pick((sample) => sample.fps);
  const frameTimes = hardware.frame_times_ms ?? [];
  const ramHistory = history.map((sample) => sample.memory_percent);
  const vramHistory = pick((sample) => sample.vram_percent);
  const diskHistory = history.map((sample) => sample.disk_percent);
  const gameCpuHistory = pick((sample) => sample.game_cpu_percent);
  const fpsMax = Math.max(
    60,
    Math.ceil(Math.max(0, hardware.fps ?? 0, ...fpsHistory) / 30) * 30,
  );
  const vramPercent =
    hardware.gpu_mem_used_mb != null && hardware.gpu_mem_total_mb
      ? Math.max(
          0,
          Math.min(100, (hardware.gpu_mem_used_mb / hardware.gpu_mem_total_mb) * 100),
        )
      : null;
  // While a game is running, the compact HUD uses that game's profile when
  // one is saved; otherwise the global stats apply. The picker in the HUD
  // card edits the running game's profile directly.
  const profileKey = game.exe.trim().toLowerCase();
  const savedProfile = profileKey ? settings.game_hud_profiles[profileKey] : undefined;
  const statIds = running && savedProfile ? savedProfile : settings.game_hud_stats;
  const selected = statIds
    .map((id) => ({ id, stat: statFor(id, hardware, clock) }))
    .filter((item): item is { id: HudStat; stat: HudStatView } => item.stat !== null);
  const toggleHudStat = (id: HudStat) => {
    const current = savedProfile ?? settings.game_hud_stats;
    const next = current.includes(id)
      ? current.filter((stat) => stat !== id)
      : [...current, id];
    if (running && profileKey) {
      onSettings({ game_hud_profiles: { ...settings.game_hud_profiles, [profileKey]: next } });
    } else {
      onSettings({ game_hud_stats: next });
    }
  };
  const resetProfile = () => {
    if (!running || !profileKey) return;
    const next = { ...settings.game_hud_profiles };
    delete next[profileKey];
    onSettings({ game_hud_profiles: next });
  };
  const frameMax = Math.max(33.3, Math.ceil(Math.max(0, ...frameTimes) / 10) * 10);
  const gpuSourceLabel =
    hardware.gpu_source === "windows-counters"
      ? "Windows GPU counters (3D engine load)"
      : hardware.gpu_source === "nvidia-smi"
        ? "nvidia-smi"
        : "No GPU telemetry";

  return (
    <div className="view view--perf">
      <section className={`perf-hero card${running ? " perf-hero--live" : ""}`}>
        <div className="perf-hero__main">
          <span className="eyebrow">{running ? "In game" : "Game overlay"}</span>
          <div className="perf-hero__name">{running ? game.name : "No game detected"}</div>
          <div className="perf-hero__meta">
            <span className="pill" data-live={running}>
              <span className="pill__dot" aria-hidden="true" />
              {running ? "Auto HUD active" : "Waiting for a game"}
            </span>
            <span className="perf-hero__hint">
              {running
                ? "A live stat overlay with its own graph is shown over the game. Drag its move handle to reposition it and use the pin chip (or the Settings switch) to lock it in place."
                : "Start a game and the overlay appears automatically; it disappears when you exit the game."}
            </span>
          </div>
        </div>
        <div className="perf-hero__timer" role="timer" aria-label="Game session time">
          <span className="perf-timer__value">{running ? formatGameTime(elapsed) : "--:--"}</span>
          <span className="perf-timer__label">Session</span>
        </div>
      </section>

      <section className="perf-hud card">
        <div className="perf-card-head">
          <span className="eyebrow">Compact game HUD</span>
          <span className="perf-card-hint">{running ? "Live in the compact pill" : "Preview · starts with a game"}</span>
        </div>
        <div className="hud-strip" data-live={running}>
          <span className="hud-strip__brand">
            <span className="hud-strip__dot" data-live={running} aria-hidden="true" />
            {running ? game.name : "BLOOP HUD"}
          </span>
          <span className="hud-strip__timer">{running ? formatGameTime(elapsed) : "00:00"}</span>
          <span className="hud-strip__stats">
            {selected.map(({ id, stat }) => (
              <span key={id} title={stat.title}>
                <Icon name={stat.icon} size={12} />
                {stat.label} <strong>{stat.value}</strong>
              </span>
            ))}
          </span>
        </div>
        <div className="hud-editor" role="group" aria-label="Stats shown in the compact game HUD">
          <span className="hud-editor__label">
            {running
              ? `Stats for ${game.name}${savedProfile ? " · custom profile" : " · using default stats"}`
              : "Default HUD stats (saved per game while one is running)"}
          </span>
          <div className="hud-editor__chips">
            {HUD_STATS.map((stat) => {
              const on = statIds.includes(stat.id);
              return (
                <button
                  key={stat.id}
                  type="button"
                  className="stat-chip"
                  aria-pressed={on}
                  onClick={() => toggleHudStat(stat.id)}
                >
                  <span className="stat-chip__dot" aria-hidden="true" />
                  {stat.label}
                </button>
              );
            })}
            {running && savedProfile && (
              <button
                type="button"
                className="btn btn--ghost btn--sm hud-editor__reset"
                title="Use the default HUD stats for this game again"
                onClick={resetProfile}
              >
                <Icon name="reset" size={12} /> Use defaults
              </button>
            )}
          </div>
        </div>
        <p className="perf-card-note">
          <Icon name="info" size={13} />
          <span>
            FPS, 1% lows and frame times are captured through PresentMon (ETW, no game injection)
            once you enable FPS capture in Settings → Game HUD; they show “—” until then or when no
            game is running. CPU, GPU, heat, RAM and VRAM are real Windows / nvidia-smi readings;
            AMD and Intel GPUs report load and VRAM through Windows GPU counters (no temperature).
          </span>
        </p>
      </section>

      <div className="perf-grid">
        <section className="perf-card card" style={{ "--tone": "var(--accent)" } as CSSProperties}>
          <div className="perf-card__head">
            <span className="perf-card__icon"><Icon name="cpu" size={16} /></span>
            <span className="perf-card__label">CPU load</span>
            <span className="perf-card__value">{Math.round(hardware.cpu_percent)}%</span>
          </div>
          <div className="perf-card__chart">
            <Sparkline values={cpuHistory} label="CPU load history" />
          </div>
          <Meter value={hardware.cpu_percent} label="CPU load" />
        </section>

        <section className="perf-card card" style={{ "--tone": "#7cc4ff" } as CSSProperties}>
          <div className="perf-card__head">
            <span className="perf-card__icon"><Icon name="gpu" size={16} /></span>
            <span className="perf-card__label">GPU load</span>
            <span className="perf-card__value">{gpuAvailable ? `${Math.round(hardware.gpu_percent ?? 0)}%` : "—"}</span>
          </div>
          <span className="perf-card__sub">
            {hardware.gpu_name ? `${hardware.gpu_name} · ${gpuSourceLabel}` : "No GPU telemetry"}
          </span>
          <div className="perf-card__chart">
            <Sparkline values={gpuHistory} color="#7cc4ff" label="GPU load history" />
          </div>
          <Meter value={hardware.gpu_percent ?? 0} color="#7cc4ff" label="GPU load" />
        </section>

        <section className="perf-card card" style={{ "--tone": "#ffb86b" } as CSSProperties}>
          <div className="perf-card__head">
            <span className="perf-card__icon"><Icon name="thermometer" size={16} /></span>
            <span className="perf-card__label">GPU heat</span>
            <span className="perf-card__value">{hardware.gpu_temp_c != null ? `${Math.round(hardware.gpu_temp_c)}°C` : "—"}</span>
          </div>
          <span className="perf-card__sub">{hardware.gpu_temp_c != null ? (hardware.gpu_temp_c >= 80 ? "Running hot" : "Within normal range") : "No GPU temperature sensor"}</span>
          <div className="perf-card__chart">
            <Sparkline values={tempHistory} color="#ffb86b" max={100} label="GPU temperature history (°C)" />
          </div>
          <Meter value={hardware.gpu_temp_c ?? 0} color="#ffb86b" label="GPU temperature" />
        </section>

        <section className="perf-card card" style={{ "--tone": "#c9b8ff" } as CSSProperties}>
          <div className="perf-card__head">
            <span className="perf-card__icon"><Icon name="gauge" size={16} /></span>
            <span className="perf-card__label">Frame rate</span>
            <span className="perf-card__value">{hardware.fps != null ? Math.round(hardware.fps) : "—"}</span>
          </div>
          <span className="perf-card__sub">
            {hardware.fps != null
              ? `PresentMon · 1% low ${hardware.fps_low != null ? Math.round(hardware.fps_low) : "—"} FPS${frameTimes.length >= 2 ? " · frame time (ms)" : ""}`
              : "Enable FPS capture in Settings → Game HUD"}
          </span>
          <div className="perf-card__chart">
            {frameTimes.length >= 2 ? (
              <Sparkline values={frameTimes} color="#c9b8ff" max={frameMax} label={`Frame-time graph in milliseconds (0-${frameMax} ms, lower is smoother)`} />
            ) : (
              <Sparkline values={fpsHistory} color="#c9b8ff" max={fpsMax} label={`Frame rate history (0-${fpsMax} FPS)`} />
            )}
          </div>
          <Meter
            value={hardware.fps != null ? (hardware.fps / fpsMax) * 100 : 0}
            color="#c9b8ff"
            label="Frame rate"
          />
        </section>

        <section className="perf-card card" style={{ "--tone": "#6fe3b0" } as CSSProperties}>
          <div className="perf-card__head">
            <span className="perf-card__icon"><Icon name="memory" size={16} /></span>
            <span className="perf-card__label">RAM used</span>
            <span className="perf-card__value">{Math.round(hardware.memory_percent)}%</span>
          </div>
          <span className="perf-card__sub">{formatMb(hardware.memory_used_mb)} of {formatMb(hardware.memory_total_mb)}</span>
          <div className="perf-card__chart">
            <Sparkline values={ramHistory} color="#6fe3b0" label="RAM usage history" />
          </div>
          <Meter value={hardware.memory_percent} color="#6fe3b0" label="RAM used" />
        </section>

        <section className="perf-card card" style={{ "--tone": "#a78bfa" } as CSSProperties}>
          <div className="perf-card__head">
            <span className="perf-card__icon"><Icon name="hardware" size={16} /></span>
            <span className="perf-card__label">VRAM used</span>
            <span className="perf-card__value">{vramPercent != null ? `${Math.round(vramPercent)}%` : "—"}</span>
          </div>
          <span className="perf-card__sub">
            {hardware.gpu_mem_used_mb != null && hardware.gpu_mem_total_mb
              ? `${formatMb(hardware.gpu_mem_used_mb)} of ${formatMb(hardware.gpu_mem_total_mb)}`
              : "No GPU memory telemetry"}
          </span>
          <div className="perf-card__chart">
            <Sparkline values={vramHistory} color="#a78bfa" label="VRAM usage history" />
          </div>
          <Meter value={vramPercent ?? 0} color="#a78bfa" label="VRAM used" />
        </section>

        <section className="perf-card card" style={{ "--tone": "#ff9f7a" } as CSSProperties}>
          <div className="perf-card__head">
            <span className="perf-card__icon"><Icon name="disk" size={16} /></span>
            <span className="perf-card__label">Disk usage</span>
            <span className="perf-card__value">{Math.round(hardware.disk_percent)}%</span>
          </div>
          <span className="perf-card__sub">
            {hardware.disk_label || "System drive"} · {hardware.disk_free_gb.toFixed(0)} GB free of {hardware.disk_total_gb.toFixed(0)} GB
          </span>
          <div className="perf-card__chart">
            <Sparkline values={diskHistory} color="#ff9f7a" label="Disk usage history" />
          </div>
          <Meter value={hardware.disk_percent} color="#ff9f7a" label="Disk usage" />
        </section>

        <section className="perf-card card" style={{ "--tone": "var(--accent)" } as CSSProperties}>
          <div className="perf-card__head">
            <span className="perf-card__icon"><Icon name="game" size={16} /></span>
            <span className="perf-card__label">Game CPU</span>
            <span className="perf-card__value">{running ? `${Math.round(game.cpu_percent)}%` : "—"}</span>
          </div>
          <span className="perf-card__sub">
            {running ? `${game.name} share of system CPU` : "Recorded while a game is running"}
          </span>
          <div className="perf-card__chart">
            <Sparkline values={gameCpuHistory} color="var(--accent)" label="Game CPU history" />
          </div>
          <Meter value={running ? game.cpu_percent : 0} label="Game CPU" />
        </section>
      </div>

      <section className="perf-facts" aria-label="More live stats">
        <div className="fact card">
          <span className="fact__label">Uptime</span>
          <span className="fact__value">{hardware.uptime_secs > 0 ? uptime(hardware.uptime_secs) : "—"}</span>
        </div>
        <div className="fact card">
          <span className="fact__label">Game CPU</span>
          <span className="fact__value">{running ? `${Math.round(game.cpu_percent)}%` : "—"}</span>
        </div>
        <div className="fact card">
          <span className="fact__label">1% low</span>
          <span className="fact__value">{hardware.fps_low != null ? `${Math.round(hardware.fps_low)} FPS` : "—"}</span>
        </div>
        <div className="fact card">
          <span className="fact__label">Game monitor</span>
          <span className="fact__value">
            {running && game.monitor_width > 0 ? `${game.monitor_width}×${game.monitor_height}` : "—"}
          </span>
        </div>
      </section>

      <p className="footnote">
        CPU from GetSystemTimes, memory from GlobalMemoryStatusEx, disk from GetDiskFreeSpaceExW.
        GPU load, heat and VRAM come from nvidia-smi when it is installed; otherwise load and VRAM
        come from Windows GPU performance counters (AMD, Intel or NVIDIA, no temperature). Game
        detection watches visible top-level windows and launcher folders — no injection or admin
        rights. Battery: {battery.percent != null ? `${battery.percent}%${battery.charging ? " charging" : ""}` : "AC / none"}.
      </p>
    </div>
  );
}
