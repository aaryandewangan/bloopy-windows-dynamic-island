//! Hardware monitor built on Win32 performance APIs.
//!
//! CPU load comes from deltas of `GetSystemTimes`, memory from
//! `GlobalMemoryStatusEx`, disk usage from `GetDiskFreeSpaceExW` on the system
//! drive and uptime from `GetTickCount64`. No administrator rights are needed.
//! GPU load/temperature are intentionally not reported: Windows has no
//! consistent unprivileged API for them.

use std::sync::Arc;
use std::thread;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::core::state::AppState;

/// Event name carrying a [`HardwareInfo`] snapshot to the frontend.
pub const HARDWARE_EVENT: &str = "bloop://hardware";

const POLL_INTERVAL: Duration = Duration::from_millis(1500);

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct HardwareInfo {
    /// Total CPU load across all logical processors, 0..100.
    pub cpu_percent: f32,
    pub logical_cores: u32,
    /// Physical memory in use, 0..100.
    pub memory_percent: f32,
    pub memory_used_mb: u64,
    pub memory_total_mb: u64,
    /// System drive usage, 0..100.
    pub disk_percent: f32,
    pub disk_free_gb: f64,
    pub disk_total_gb: f64,
    pub disk_label: String,
    pub uptime_secs: u64,
    /// Best-effort GPU counters read from `nvidia-smi` when available.
    pub gpu_name: String,
    pub gpu_percent: Option<f32>,
    pub gpu_temp_c: Option<f32>,
    pub gpu_mem_used_mb: Option<u64>,
    pub gpu_mem_total_mb: Option<u64>,
    /// Live game frame rate from the optional PresentMon helper.
    pub fps: Option<f64>,
}

/// Starts the background sampler that emits [`HARDWARE_EVENT`] snapshots.
pub fn spawn_watcher(app: AppHandle, state: Arc<AppState>) {
    let result = thread::Builder::new()
        .name("bloop-hardware".into())
        .spawn(move || {
            let mut sampler = Sampler::new();
            loop {
                thread::sleep(POLL_INTERVAL);
                let mut info = sampler.read();
                // FPS is owned by the fps watcher; keep the latest value.
                info.fps = state.hardware.lock().unwrap().fps;
                *state.hardware.lock().unwrap() = info.clone();
                let _ = app.emit(HARDWARE_EVENT, &info);
            }
        });

    if let Err(error) = result {
        eprintln!("failed to start hardware watcher: {error}");
    }
}

/// Keeps the previous CPU counters so the next sample can compute a delta.
#[cfg_attr(not(windows), allow(dead_code))]
struct Sampler {
    previous: Option<CpuTimes>,
    gpu: Option<GpuStats>,
    ticks: u32,
}

#[derive(Debug, Clone, Default, PartialEq)]
struct GpuStats {
    name: String,
    percent: f32,
    temp_c: f32,
    mem_used_mb: u64,
    mem_total_mb: u64,
}

impl Sampler {
    fn new() -> Self {
        Self {
            previous: read_cpu_times(),
            gpu: None,
            ticks: 0,
        }
    }

    fn read(&mut self) -> HardwareInfo {
        let cpu_percent = match (self.previous, read_cpu_times()) {
            (Some(previous), Some(current)) => {
                let percent = cpu_percent_between(previous, current);
                self.previous = Some(current);
                percent
            }
            (_, current) => {
                self.previous = current;
                0.0
            }
        };

        if self.ticks % 3 == 0 {
            if let Some(gpu) = read_gpu_stats() {
                self.gpu = Some(gpu);
            }
        }
        self.ticks = self.ticks.wrapping_add(1);
        let gpu = self.gpu.as_ref();
        HardwareInfo {
            cpu_percent,
            gpu_name: gpu.map(|g| g.name.clone()).unwrap_or_default(),
            gpu_percent: gpu.map(|g| g.percent),
            gpu_temp_c: gpu.map(|g| g.temp_c),
            gpu_mem_used_mb: gpu.map(|g| g.mem_used_mb),
            gpu_mem_total_mb: gpu.map(|g| g.mem_total_mb),
            ..read_other_stats()
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct CpuTimes {
    idle: u64,
    kernel: u64,
    user: u64,
}

fn cpu_percent_between(previous: CpuTimes, current: CpuTimes) -> f32 {
    let idle = current.idle.saturating_sub(previous.idle);
    let kernel = current.kernel.saturating_sub(previous.kernel);
    let user = current.user.saturating_sub(previous.user);
    // Kernel time includes idle time, so total = kernel + user.
    let total = kernel.saturating_add(user);
    if total == 0 {
        return 0.0;
    }
    let busy = total.saturating_sub(idle.min(total));
    clamp_percent(busy as f64 / total as f64 * 100.0) as f32
}

fn clamp_percent(value: f64) -> f64 {
    if value.is_finite() {
        value.clamp(0.0, 100.0)
    } else {
        0.0
    }
}

#[cfg(windows)]
fn read_gpu_stats() -> Option<GpuStats> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let output = Command::new("nvidia-smi")
        .args([
            "--query-gpu=name,utilization.gpu,temperature.gpu,memory.used,memory.total",
            "--format=csv,noheader,nounits",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let line = text.lines().next()?;
    let parts: Vec<&str> = line.split(',').map(str::trim).collect();
    if parts.len() < 5 {
        return None;
    }
    Some(GpuStats {
        name: parts[0].to_string(),
        percent: parts[1].parse().ok()?,
        temp_c: parts[2].parse().ok()?,
        mem_used_mb: parts[3].parse().ok()?,
        mem_total_mb: parts[4].parse().ok()?,
    })
}

#[cfg(not(windows))]
fn read_gpu_stats() -> Option<GpuStats> {
    None
}

#[cfg(windows)]
fn filetime_to_u64(time: windows::Win32::Foundation::FILETIME) -> u64 {
    ((time.dwHighDateTime as u64) << 32) | time.dwLowDateTime as u64
}

#[cfg(windows)]
fn read_cpu_times() -> Option<CpuTimes> {
    use windows::Win32::Foundation::FILETIME;
    use windows::Win32::System::Threading::GetSystemTimes;

    let mut idle = FILETIME::default();
    let mut kernel = FILETIME::default();
    let mut user = FILETIME::default();
    unsafe { GetSystemTimes(Some(&mut idle), Some(&mut kernel), Some(&mut user)) }.ok()?;
    Some(CpuTimes {
        idle: filetime_to_u64(idle),
        kernel: filetime_to_u64(kernel),
        user: filetime_to_u64(user),
    })
}

#[cfg(windows)]
fn read_other_stats() -> HardwareInfo {
    use windows::core::PCWSTR;
    use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
    use windows::Win32::System::SystemInformation::{
        GlobalMemoryStatusEx, GetTickCount64, MEMORYSTATUSEX,
    };

    let mut memory_total_mb = 0u64;
    let mut memory_used_mb = 0u64;
    let mut memory_percent = 0.0f32;

    // SAFETY: MEMORYSTATUSEX is a plain-old-data struct; zeroing is valid and
    // dwLength is set before the call as required by the API.
    let mut memory: MEMORYSTATUSEX = unsafe { std::mem::zeroed() };
    memory.dwLength = std::mem::size_of::<MEMORYSTATUSEX>() as u32;
    if unsafe { GlobalMemoryStatusEx(&mut memory) }.is_ok() {
        let total = memory.ullTotalPhys;
        let used = total.saturating_sub(memory.ullAvailPhys);
        memory_total_mb = total / (1024 * 1024);
        memory_used_mb = used / (1024 * 1024);
        memory_percent = clamp_percent(memory.dwMemoryLoad as f64) as f32;
    }

    let drive = std::env::var("SystemDrive").unwrap_or_else(|_| "C:".to_string());
    let label = format!("{drive}\\");
    let wide: Vec<u16> = label.encode_utf16().chain(std::iter::once(0)).collect();
    let mut free_available = 0u64;
    let mut total_bytes = 0u64;
    let mut total_free = 0u64;
    let mut disk_free_gb = 0.0f64;
    let mut disk_total_gb = 0.0f64;
    let mut disk_percent = 0.0f32;
    let disk_ok = unsafe {
        GetDiskFreeSpaceExW(
            PCWSTR(wide.as_ptr()),
            Some(&mut free_available),
            Some(&mut total_bytes),
            Some(&mut total_free),
        )
    }
    .is_ok();
    if disk_ok && total_bytes > 0 {
        disk_total_gb = total_bytes as f64 / 1_073_741_824.0;
        disk_free_gb = total_free as f64 / 1_073_741_824.0;
        let used = total_bytes.saturating_sub(total_free);
        disk_percent = clamp_percent(used as f64 / total_bytes as f64 * 100.0) as f32;
    }

    let logical_cores = std::thread::available_parallelism()
        .map(|count| count.get() as u32)
        .unwrap_or(1);

    HardwareInfo {
        cpu_percent: 0.0,
        logical_cores,
        memory_percent,
        memory_used_mb,
        memory_total_mb,
        disk_percent,
        disk_free_gb,
        disk_total_gb,
        disk_label: drive,
        uptime_secs: unsafe { GetTickCount64() } / 1000,
        ..HardwareInfo::default()
    }
}

#[cfg(not(windows))]
fn read_cpu_times() -> Option<CpuTimes> {
    None
}

#[cfg(not(windows))]
fn read_other_stats() -> HardwareInfo {
    HardwareInfo::default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cpu_percent_uses_kernel_plus_user_and_subtracts_idle() {
        let previous = CpuTimes {
            idle: 1_000,
            kernel: 2_000,
            user: 1_000,
        };
        let current = CpuTimes {
            idle: 1_300,
            kernel: 2_300,
            user: 1_200,
        };
        // Total delta = 500; idle delta = 300; busy = 200 -> 40%.
        assert_eq!(cpu_percent_between(previous, current), 40.0);
    }

    #[test]
    fn cpu_percent_handles_idle_and_zero_deltas() {
        let same = CpuTimes {
            idle: 10,
            kernel: 10,
            user: 10,
        };
        assert_eq!(cpu_percent_between(same, same), 0.0);
        let idle_only = CpuTimes {
            idle: 80,
            kernel: 70,
            user: 10,
        };
        assert_eq!(cpu_percent_between(same, idle_only), 0.0);
    }

    #[test]
    fn hardware_snapshot_is_serializable() {
        let info = HardwareInfo {
            cpu_percent: 12.5,
            logical_cores: 8,
            ..HardwareInfo::default()
        };
        let json = serde_json::to_string(&info).unwrap();
        assert!(json.contains("\"cpu_percent\":12.5"));
        assert!(json.contains("\"logical_cores\":8"));
    }
}
