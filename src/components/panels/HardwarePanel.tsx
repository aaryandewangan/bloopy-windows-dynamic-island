import type { CSSProperties } from "react";

import type { HardwareSample } from "../../hooks/useBloop";
import type { BatteryInfo, HardwareInfo } from "../../services/bridge";
import { Icon } from "../icons";
import { LoadingState, Meter, Sparkline } from "./shared";

function formatMb(megabytes: number): string {
  if (megabytes >= 1024) return `${(megabytes / 1024).toFixed(1)} GB`;
  return `${Math.round(megabytes)} MB`;
}

function formatUptime(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m ${seconds % 60}s`;
}

function batteryValue(battery: BatteryInfo): string {
  if (battery.percent === null) return battery.ac_online ? "AC power" : "No battery";
  return `${battery.percent}%`;
}

function batteryDetail(battery: BatteryInfo): string {
  if (battery.percent === null) {
    return battery.ac_online ? "Running on wall power" : "No battery detected on this PC";
  }
  if (battery.charging) return "Charging";
  if (battery.low) return "Low — plug in soon";
  return battery.ac_online ? "Plugged in, not charging" : "Running on battery";
}

interface HardwarePanelProps {
  hardware: HardwareInfo;
  history: HardwareSample[];
  battery: BatteryInfo;
}

/** Hardware Monitor tab: CPU, memory, disk, uptime and battery from Win32. */
export function HardwarePanel({ hardware, history, battery }: HardwarePanelProps) {
  const ready =
    hardware.logical_cores > 0 ||
    hardware.memory_total_mb > 0 ||
    hardware.uptime_secs > 0 ||
    hardware.disk_total_gb > 0;

  if (!ready) {
    return (
      <div className="view view--hardware">
        <div className="state-card card">
          <LoadingState
            title="Reading your hardware…"
            text="Bloop samples Windows performance counters every 1.5 seconds — no administrator rights needed."
          />
        </div>
      </div>
    );
  }

  const cpuHistory = history.map((sample) => sample.cpu_percent);
  const memoryHistory = history.map((sample) => sample.memory_percent);
  const diskUsedGb = Math.max(0, hardware.disk_total_gb - hardware.disk_free_gb);
  const sampleWindow = Math.round((history.length * 1.5));

  return (
    <div className="view view--hardware">
      <div className="hw-top">
        <section className="hw-card card" style={{ "--tone": "var(--accent)" } as CSSProperties}>
          <div className="hw-card__head">
            <span className="hw-card__icon">
              <Icon name="cpu" size={18} />
            </span>
            <span className="hw-card__label">CPU load</span>
            <span className="hw-card__value">{Math.round(hardware.cpu_percent)}%</span>
          </div>
          <span className="hw-card__sub">
            {hardware.logical_cores} logical {hardware.logical_cores === 1 ? "core" : "cores"} ·
            system-wide
          </span>
          <div className="hw-card__chart">
            <Sparkline values={cpuHistory} label="CPU load history" />
          </div>
          <Meter value={hardware.cpu_percent} label="CPU load" />
        </section>

        <section className="hw-card card" style={{ "--tone": "#7cc4ff" } as CSSProperties}>
          <div className="hw-card__head">
            <span className="hw-card__icon">
              <Icon name="memory" size={18} />
            </span>
            <span className="hw-card__label">Memory</span>
            <span className="hw-card__value">{Math.round(hardware.memory_percent)}%</span>
          </div>
          <span className="hw-card__sub">
            {formatMb(hardware.memory_used_mb)} used of {formatMb(hardware.memory_total_mb)}
          </span>
          <div className="hw-card__chart">
            <Sparkline values={memoryHistory} color="#7cc4ff" label="Memory usage history" />
          </div>
          <Meter value={hardware.memory_percent} color="#7cc4ff" label="Memory usage" />
        </section>

        <section className="hw-card card" style={{ "--tone": "#c9b8ff" } as CSSProperties}>
          <div className="hw-card__head">
            <span className="hw-card__icon">
              <Icon name="disk" size={18} />
            </span>
            <span className="hw-card__label">Disk {hardware.disk_label || "C:"}</span>
            <span className="hw-card__value">{Math.round(hardware.disk_percent)}%</span>
          </div>
          <span className="hw-card__sub">used on the system drive</span>
          <div className="hw-card__chart hw-card__chart--disk">
            <div className="disk-split">
              <div>
                <span>Free</span>
                <strong>{hardware.disk_free_gb.toFixed(1)} GB</strong>
              </div>
              <div>
                <span>Used</span>
                <strong>{diskUsedGb.toFixed(1)} GB</strong>
              </div>
              <div>
                <span>Total</span>
                <strong>{hardware.disk_total_gb.toFixed(1)} GB</strong>
              </div>
            </div>
          </div>
          <Meter value={hardware.disk_percent} color="#c9b8ff" label="System drive usage" />
        </section>
      </div>

      <div className="hw-bottom">
        <div className="hw-mini card">
          <span className="hw-mini__icon" style={{ color: "var(--accent)" }}>
            <Icon name="timer" size={16} />
          </span>
          <div className="hw-mini__text">
            <span className="hw-mini__label">Uptime</span>
            <span className="hw-mini__value">{formatUptime(hardware.uptime_secs)}</span>
          </div>
        </div>
        <div className="hw-mini card">
          <span className="hw-mini__icon" style={{ color: "#ffd166" }}>
            <Icon name="bolt" size={16} />
          </span>
          <div className="hw-mini__text">
            <span className="hw-mini__label">Battery · {batteryDetail(battery)}</span>
            <span className="hw-mini__value">{batteryValue(battery)}</span>
          </div>
        </div>
        <div className="hw-mini card">
          <span className="hw-mini__icon" style={{ color: "#7cc4ff" }}>
            <Icon name="activity" size={16} />
          </span>
          <div className="hw-mini__text">
            <span className="hw-mini__label">History window</span>
            <span className="hw-mini__value">
              {history.length < 2 ? "Collecting…" : `~${sampleWindow}s · ${history.length} samples`}
            </span>
          </div>
        </div>
      </div>

      <p className="footnote">
        CPU from GetSystemTimes deltas, memory from GlobalMemoryStatusEx, disk from
        GetDiskFreeSpaceExW, uptime from GetTickCount64. GPU load and temperatures have no reliable
        unprivileged Windows API — Bloop shows nothing rather than guessing.
      </p>
    </div>
  );
}
