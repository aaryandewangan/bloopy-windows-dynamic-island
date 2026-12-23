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
    /// Best-effort GPU counters: nvidia-smi when present, otherwise Windows
    /// GPU performance counters (works for AMD, Intel and NVIDIA adapters).
    pub gpu_name: String,
    pub gpu_percent: Option<f32>,
    pub gpu_temp_c: Option<f32>,
    pub gpu_mem_used_mb: Option<u64>,
    pub gpu_mem_total_mb: Option<u64>,
    /// Where the GPU readings came from: `nvidia-smi`, `windows-counters` or empty.
    pub gpu_source: String,
    /// Live game frame rate from the optional PresentMon helper.
    pub fps: Option<f64>,
    /// 99th-percentile frame-time low (the "1% low" FPS) from PresentMon.
    pub fps_low: Option<f64>,
    /// Recent frame times in milliseconds for the HUD / Performance graph.
    pub frame_times_ms: Vec<f64>,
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
                // FPS fields are owned by the fps watcher; keep the latest values.
                {
                    let previous = state.hardware.lock().unwrap();
                    info.fps = previous.fps;
                    info.fps_low = previous.fps_low;
                    info.frame_times_ms = previous.frame_times_ms.clone();
                }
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
    pdh_gpu: Option<PdhGpu>,
    ticks: u32,
}

#[derive(Debug, Clone, Default, PartialEq)]
struct GpuStats {
    name: String,
    percent: f32,
    temp_c: Option<f32>,
    mem_used_mb: Option<u64>,
    mem_total_mb: Option<u64>,
    source: &'static str,
}

impl Sampler {
    fn new() -> Self {
        Self {
            previous: read_cpu_times(),
            gpu: None,
            pdh_gpu: PdhGpu::open(),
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
            } else if let Some(gpu) = self.pdh_gpu.as_mut().and_then(PdhGpu::read) {
                self.gpu = Some(gpu);
            }
        }
        self.ticks = self.ticks.wrapping_add(1);
        let gpu = self.gpu.as_ref();
        HardwareInfo {
            cpu_percent,
            gpu_name: gpu.map(|g| g.name.clone()).unwrap_or_default(),
            gpu_percent: gpu.map(|g| g.percent),
            gpu_temp_c: gpu.and_then(|g| g.temp_c),
            gpu_mem_used_mb: gpu.and_then(|g| g.mem_used_mb),
            gpu_mem_total_mb: gpu.and_then(|g| g.mem_total_mb),
            gpu_source: gpu.map(|g| g.source.to_string()).unwrap_or_default(),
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
        temp_c: parts[2].parse().ok(),
        mem_used_mb: parts[3].parse().ok(),
        mem_total_mb: parts[4].parse().ok(),
        source: "nvidia-smi",
    })
}

#[cfg(not(windows))]
fn read_gpu_stats() -> Option<GpuStats> {
    None
}

#[cfg(windows)]
use pdh::PdhGpu;

#[cfg(not(windows))]
struct PdhGpu;

#[cfg(not(windows))]
impl PdhGpu {
    fn open() -> Option<Self> {
        None
    }

    fn read(&mut self) -> Option<GpuStats> {
        None
    }
}

/// GPU load and dedicated memory through Windows' own GPU performance
/// counters. Works for AMD, Intel and NVIDIA adapters without admin rights;
/// temperature is not exposed by these counters and stays unavailable.
#[cfg(windows)]
mod pdh {
    use windows::core::PCWSTR;
    use windows::Win32::Graphics::Dxgi::{CreateDXGIFactory1, IDXGIFactory1};
    use windows::Win32::System::Performance::{
        PdhAddEnglishCounterW, PdhCloseQuery, PdhCollectQueryData, PdhGetFormattedCounterArrayW,
        PdhOpenQueryW, PDH_CSTATUS_VALID_DATA, PDH_FMT, PDH_FMT_COUNTERVALUE_ITEM_W,
        PDH_FMT_DOUBLE, PDH_HCOUNTER, PDH_HQUERY, PDH_MORE_DATA,
    };

    use super::GpuStats;

    const GPU_ENGINE_COUNTER: &str = r"\GPU Engine(*)\Utilization Percentage";
    const GPU_MEMORY_COUNTER: &str = r"\GPU Adapter Memory(*)\Dedicated Usage";
    /// `PDH_FMT_DOUBLE | PDH_FMT_NOCAP100` so per-process engine values can be summed.
    const PDH_FMT_DOUBLE_NOCAP: PDH_FMT = PDH_FMT(PDH_FMT_DOUBLE.0 | 0x8000);

    struct AdapterInfo {
        luid: String,
        name: String,
        vram_total_bytes: u64,
    }

    pub struct PdhGpu {
        query: PDH_HQUERY,
        engine: PDH_HCOUNTER,
        memory: PDH_HCOUNTER,
        adapter: AdapterInfo,
    }

    fn wide(text: &str) -> Vec<u16> {
        text.encode_utf16().chain(std::iter::once(0)).collect()
    }

    impl PdhGpu {
        pub fn open() -> Option<Self> {
            let adapter = pick_adapter()?;
            let mut query = PDH_HQUERY::default();
            if unsafe { PdhOpenQueryW(PCWSTR::null(), 0, &mut query) } != 0 {
                return None;
            }
            let engine_path = wide(GPU_ENGINE_COUNTER);
            let memory_path = wide(GPU_MEMORY_COUNTER);
            let mut engine = PDH_HCOUNTER::default();
            let mut memory = PDH_HCOUNTER::default();
            unsafe {
                let a = PdhAddEnglishCounterW(query, PCWSTR(engine_path.as_ptr()), 0, &mut engine);
                let b = PdhAddEnglishCounterW(query, PCWSTR(memory_path.as_ptr()), 0, &mut memory);
                if a != 0 || b != 0 {
                    let _ = PdhCloseQuery(query);
                    return None;
                }
                // Percentage counters need two samples; prime the query now.
                let _ = PdhCollectQueryData(query);
            }
            Some(Self {
                query,
                engine,
                memory,
                adapter,
            })
        }

        pub fn read(&mut self) -> Option<GpuStats> {
            if unsafe { PdhCollectQueryData(self.query) } != 0 {
                return None;
            }
            let luid = self.adapter.luid.to_ascii_lowercase();
            let engines = counter_array(self.engine)?;
            let mut util = 0.0_f64;
            for (name, value) in &engines {
                let lower = name.to_ascii_lowercase();
                if lower.contains(&luid) && lower.contains("engtype_3d") {
                    util += *value;
                }
            }
            let memory = counter_array(self.memory).unwrap_or_default();
            let mut used_bytes = 0.0_f64;
            for (name, value) in &memory {
                if name.to_ascii_lowercase().starts_with(&luid) {
                    used_bytes += *value;
                }
            }
            let total_mb = if self.adapter.vram_total_bytes > 0 {
                Some(self.adapter.vram_total_bytes / (1024 * 1024))
            } else {
                None
            };
            let used_mb = total_mb.map(|_| (used_bytes.max(0.0) / (1024.0 * 1024.0)).round() as u64);
            Some(GpuStats {
                name: self.adapter.name.clone(),
                percent: (util.clamp(0.0, 100.0) * 10.0).round() as f32 / 10.0,
                temp_c: None,
                mem_used_mb: used_mb,
                mem_total_mb: total_mb,
                source: "windows-counters",
            })
        }
    }

    impl Drop for PdhGpu {
        fn drop(&mut self) {
            unsafe {
                let _ = PdhCloseQuery(self.query);
            }
        }
    }

    fn pick_adapter() -> Option<AdapterInfo> {
        unsafe {
            let factory: IDXGIFactory1 = CreateDXGIFactory1().ok()?;
            let mut best: Option<AdapterInfo> = None;
            for index in 0..32u32 {
                let Ok(adapter) = factory.EnumAdapters1(index) else {
                    break;
                };
                let Ok(desc) = adapter.GetDesc1() else {
                    continue;
                };
                // Skip software adapters (Microsoft Basic Render Driver).
                if desc.Flags & 2 != 0 {
                    continue;
                }
                let end = desc
                    .Description
                    .iter()
                    .position(|&c| c == 0)
                    .unwrap_or(desc.Description.len());
                let name = String::from_utf16_lossy(&desc.Description[..end])
                    .trim()
                    .to_string();
                if name.is_empty() {
                    continue;
                }
                let candidate = AdapterInfo {
                    luid: format!(
                        "luid_0x{:08x}_0x{:08x}",
                        desc.AdapterLuid.HighPart as u32, desc.AdapterLuid.LowPart
                    ),
                    name,
                    vram_total_bytes: desc.DedicatedVideoMemory as u64,
                };
                if best
                    .as_ref()
                    .map_or(true, |b| candidate.vram_total_bytes > b.vram_total_bytes)
                {
                    best = Some(candidate);
                }
            }
            best
        }
    }

    /// Reads a wildcard counter as `(instance name, double value)` pairs.
    fn counter_array(counter: PDH_HCOUNTER) -> Option<Vec<(String, f64)>> {
        let mut size = 0u32;
        let mut count = 0u32;
        unsafe {
            let first = PdhGetFormattedCounterArrayW(
                counter,
                PDH_FMT_DOUBLE_NOCAP,
                &mut size,
                &mut count,
                None,
            );
            if first != PDH_MORE_DATA && first != 0 {
                return None;
            }
            if count == 0 || size == 0 {
                return Some(Vec::new());
            }
            // u64 words keep the buffer aligned for PDH_FMT_COUNTERVALUE_ITEM_W.
            let mut buffer = vec![0u64; (size as usize).div_ceil(8)];
            let items = buffer.as_mut_ptr() as *mut PDH_FMT_COUNTERVALUE_ITEM_W;
            let second = PdhGetFormattedCounterArrayW(
                counter,
                PDH_FMT_DOUBLE_NOCAP,
                &mut size,
                &mut count,
                Some(items),
            );
            if second != 0 {
                return None;
            }
            let slice = std::slice::from_raw_parts(items, count as usize);
            let mut out = Vec::with_capacity(slice.len());
            for item in slice {
                if item.FmtValue.CStatus != PDH_CSTATUS_VALID_DATA {
                    continue;
                }
                let name = if item.szName.is_null() {
                    String::new()
                } else {
                    item.szName.to_string().ok()?
                };
                let value = item.FmtValue.Anonymous.doubleValue;
                if value.is_finite() {
                    out.push((name, value));
                }
            }
            Some(out)
        }
    }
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

    #[cfg(windows)]
    #[test]
    fn windows_gpu_counters_fallback_reports_adapter() {
        if let Some(mut gpu) = PdhGpu::open() {
            std::thread::sleep(std::time::Duration::from_millis(300));
            let stats = gpu.read().expect("PDH GPU counters should read after two samples");
            println!("pdh gpu: {stats:?}");
            assert!(!stats.name.is_empty());
            assert_eq!(stats.source, "windows-counters");
            assert!((0.0..=100.0).contains(&stats.percent));
            assert!(stats.mem_total_mb.is_some());
            assert!(stats.temp_c.is_none());
        } else {
            println!("PDH GPU counters are unavailable on this PC");
        }
    }
}
