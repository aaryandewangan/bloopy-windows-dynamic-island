import type { HardwareInfo, HudStat } from "./bridge";
import type { IconName } from "../components/icons";

export interface HudStatView {
  label: string;
  value: string;
  icon: IconName;
  title: string;
}

export function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function formatGameTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${pad2(m)}:${pad2(s)}`;
}

export function statFor(
  id: HudStat,
  hw: HardwareInfo,
  clock: string,
): HudStatView | null {
  switch (id) {
    case "cpu":
      return { label: "CPU", value: `${Math.round(hw.cpu_percent)}%`, icon: "cpu", title: "System CPU load" };
    case "gpu":
      return { label: "GPU", value: hw.gpu_percent != null ? `${Math.round(hw.gpu_percent)}%` : "—", icon: "gpu", title: hw.gpu_source === "windows-counters" ? "GPU 3D load (Windows GPU counters)" : "GPU utilization (nvidia-smi)" };
    case "fps":
      return {
        label: "FPS",
        value: hw.fps != null ? `${Math.round(hw.fps)}` : "—",
        icon: "gauge",
        title: hw.fps != null ? "Live frame rate (PresentMon)" : "No FPS capture — enable it in Settings → Game HUD",
      };
    case "fps_low":
      return {
        label: "1% Low",
        value: hw.fps_low != null ? `${Math.round(hw.fps_low)}` : "—",
        icon: "gauge",
        title: hw.fps_low != null ? "1% low FPS — slowest 1% of frames (PresentMon)" : "No 1% low yet — enable FPS capture in Settings → Game HUD",
      };
    case "temp":
      return { label: "Heat", value: hw.gpu_temp_c != null ? `${Math.round(hw.gpu_temp_c)}°C` : "—", icon: "thermometer", title: "GPU temperature (nvidia-smi)" };
    case "ram":
      return { label: "RAM", value: `${Math.round(hw.memory_percent)}%`, icon: "memory", title: "System memory in use" };
    case "vram":
      return {
        label: "VRAM",
        value:
          hw.gpu_mem_used_mb != null && hw.gpu_mem_total_mb
            ? `${(hw.gpu_mem_used_mb / 1024).toFixed(1)}/${(hw.gpu_mem_total_mb / 1024).toFixed(0)}G`
            : "—",
        icon: "hardware",
        title: "GPU memory used / total",
      };
    case "clock":
      return { label: "Time", value: clock, icon: "clock", title: "Local time" };
    default:
      return null;
  }
}
