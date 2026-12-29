//! Best-effort frame-rate capture for the game HUD.
//!
//! Windows does not expose another process' frame rate without hooking the
//! game (Bloop never does) or reading ETW frame events through PresentMon.
//! PresentMon needs elevation for its trace session, so Bloop splits the work:
//! normal Bloop writes the detected game's exe name to `fps/request.txt` and
//! reads `fps/status.json`; an elevated `Bloop.exe --fps-helper` (installed
//! once as a logon scheduled task with highest privileges) runs PresentMon
//! for that process and keeps `status.json` up to date.
//!
//! Portable builds register the task against `Bloop.exe` directly. Microsoft
//! Store installs live in a versioned `WindowsApps\<PackageFullName>\` folder
//! that changes on every update, so those register the same fixed system
//! `powershell.exe` task instead: its inline command resolves the installed
//! package by family name at each logon and starts that copy's
//! `Bloop.exe --fps-helper`. No user-writable executable is ever run elevated.

use std::fs;
use std::io::{BufRead, BufReader};
use std::path::PathBuf;
#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::process::{Child, Command, Stdio};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

use crate::core::state::AppState;
use crate::integrations::hardware::HARDWARE_EVENT;
#[cfg(windows)]
use crate::platform::package;

const TASK_NAME: &str = "BloopFpsHelper";
const SESSION_NAME: &str = "BloopFps";
const POLL: Duration = Duration::from_millis(350);
const PRESENTMON_PATHS: &[&str] = &[
    r"C:\Program Files\NVIDIA Corporation\FrameViewSDK\bin\PresentMon_x64.exe",
    r"C:\Program Files\NVIDIA Corporation\FrameViewSDK\bin\PresentMon.exe",
    r"C:\Program Files\Intel\PresentMon\PresentMon.exe",
    r"C:\Program Files\PresentMon\PresentMon.exe",
];

/// Written by the helper (`status.json`) and read by Bloop.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct FpsStatus {
    /// Smoothed frames per second, or null when no game is being captured.
    pub fps: Option<f64>,
    /// 1% low: FPS from the slowest 1% of frames in the recent window.
    #[serde(default)]
    pub fps_low: Option<f64>,
    /// Recent frame times in milliseconds (oldest to newest, compressed for
    /// graphing), empty when no game is being captured.
    #[serde(default)]
    pub frame_times_ms: Vec<f64>,
    /// Process currently captured (or attempted).
    pub process: Option<String>,
    /// Human-readable reason FPS is unavailable.
    pub error: Option<String>,
    /// Unix milliseconds when the helper last updated the status.
    pub updated_ms: u64,
}

/// Frames kept for the 1% low calculation (about 2-10 seconds).
const LOW_WINDOW_FRAMES: usize = 600;
/// Points in the frame-time graph written to status.json.
const FRAME_GRAPH_POINTS: usize = 60;

/// Number of slowest frames that make up the 1% low (at least one).
fn low_sample_count(frames: usize) -> usize {
    ((frames as f64 * 0.01).ceil() as usize).max(1)
}

/// 1% low FPS: average of the slowest 1% frame times in the window.
fn low_fps(frame_times_ms: &[f64]) -> Option<f64> {
    if frame_times_ms.is_empty() {
        return None;
    }
    let mut sorted: Vec<f64> = frame_times_ms
        .iter()
        .copied()
        .filter(|ms| ms.is_finite() && *ms > 0.0)
        .collect();
    if sorted.is_empty() {
        return None;
    }
    sorted.sort_by(|a, b| b.total_cmp(a));
    let count = low_sample_count(sorted.len()).min(sorted.len());
    let worst = &sorted[..count];
    let average = worst.iter().sum::<f64>() / count as f64;
    (average > 0.01).then(|| ((1000.0 / average) * 10.0).round() / 10.0)
}

/// Averages consecutive frame times into at most `max_points` buckets so the
/// graph shows the recent shape without sending hundreds of samples.
fn graph_frames(frame_times_ms: &[f64], max_points: usize) -> Vec<f64> {
    if frame_times_ms.is_empty() || max_points == 0 {
        return Vec::new();
    }
    let points = frame_times_ms.len().min(max_points);
    let mut out = Vec::with_capacity(points);
    for bucket in 0..points {
        let start = bucket * frame_times_ms.len() / points;
        let end = ((bucket + 1) * frame_times_ms.len() / points).max(start + 1);
        let slice = &frame_times_ms[start..end.min(frame_times_ms.len())];
        if slice.is_empty() {
            continue;
        }
        let average = slice.iter().sum::<f64>() / slice.len() as f64;
        out.push((average * 100.0).round() / 100.0);
    }
    out
}

/// Returned to the Settings UI.
#[derive(Debug, Clone, Default, Serialize)]
pub struct FpsCaptureStatus {
    /// The logon helper task is registered.
    pub installed: bool,
    /// The helper task still points at a different (older) Bloop.exe, e.g.
    /// after a Microsoft Store update changed the versioned package folder.
    pub task_stale: bool,
    /// The helper wrote a status recently.
    pub helper_running: bool,
    pub fps: Option<f64>,
    pub fps_low: Option<f64>,
    pub error: Option<String>,
}

fn fps_dir() -> PathBuf {
    let base = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    base.join("Bloop").join("fps")
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn read_request() -> String {
    fs::read_to_string(fps_dir().join("request.txt"))
        .unwrap_or_default()
        .trim()
        .to_string()
}

/// Only a bare executable filename is accepted, so the elevated helper can
/// never be tricked into running arbitrary PresentMon arguments.
fn sanitize_process_name(raw: &str) -> Option<String> {
    let name = raw.trim();
    if name.is_empty() || name.len() > 96 || name.starts_with("__") {
        return None;
    }
    let ok = name.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'));
    if ok && name.to_ascii_lowercase().ends_with(".exe") {
        Some(name.to_string())
    } else {
        None
    }
}

fn write_request(process: Option<&str>) {
    let dir = fps_dir();
    let _ = fs::create_dir_all(&dir);
    let text = process.map(sanitize_process_name).flatten().unwrap_or_default();
    let target = dir.join("request.txt");
    let temp = dir.join("request.tmp");
    if fs::write(&temp, text).is_ok() {
        let _ = fs::rename(temp, target);
    }
}

fn read_status() -> Option<FpsStatus> {
    let text = fs::read_to_string(fps_dir().join("status.json")).ok()?;
    serde_json::from_str(&text).ok()
}

fn write_status(status: &FpsStatus) {
    let dir = fps_dir();
    let _ = fs::create_dir_all(&dir);
    if let Ok(text) = serde_json::to_string(status) {
        let temp = dir.join("status.tmp");
        if fs::write(&temp, text).is_ok() {
            let _ = fs::rename(temp, dir.join("status.json"));
        }
    }
}

fn find_presentmon() -> Option<PathBuf> {
    const BUNDLED: [&str; 3] = [
        "PresentMon-2.3.1-x64.exe",
        "PresentMon-x64.exe",
        "PresentMon.exe",
    ];
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            for name in BUNDLED {
                let candidate = dir.join(name);
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        for name in BUNDLED {
            let candidate = PathBuf::from(&local).join("Bloop").join("bin").join(name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    for path in PRESENTMON_PATHS {
        let candidate = PathBuf::from(path);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    if let Ok(path_var) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_var) {
            for exe in ["PresentMon_x64.exe", "PresentMon.exe", "PresentMon-x64.exe"] {
                let candidate = dir.join(exe);
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }
    None
}

/// A running PresentMon capture for one game process.
struct Capture {
    child: Child,
    samples: std::sync::mpsc::Receiver<f64>,
}

impl Capture {
    fn start(pm: &PathBuf, process: &str) -> Result<Self, String> {
        // A killed PresentMon can leave its ETW session behind; the elevated
        // helper cleans it before starting a new capture.
        let _ = Command::new("logman")
            .args(["stop", SESSION_NAME, "-ets"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(0x0800_0000)
            .status();
        let mut child = Command::new(pm)
            .args([
                "--process_name",
                process,
                "--no_console_stats",
                "--v1_metrics",
                "--session_name",
                SESSION_NAME,
                "--terminate_on_proc_exit",
                "--output_stdout",
            ])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
            .spawn()
            .map_err(|e| format!("could not start PresentMon: {e}"))?;
        let stdout = child.stdout.take().ok_or("PresentMon gave no output")?;
        let (tx, samples) = std::sync::mpsc::channel::<f64>();
        thread::spawn(move || {
            let mut col: Option<usize> = None;
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                let f: Vec<&str> = line.split(',').collect();
                if col.is_none() {
                    col = f
                        .iter()
                        .position(|v| v.trim().eq_ignore_ascii_case("msBetweenPresents"));
                    continue;
                }
                let Some(i) = col else { continue };
                if let Some(ms) = f.get(i).and_then(|v| v.trim().parse::<f64>().ok()) {
                    if ms > 0.05 && ms < 2000.0 && tx.send(ms).is_err() {
                        break;
                    }
                }
            }
        });
        Ok(Self { child, samples })
    }

    /// Frame times (ms) received from PresentMon since the previous poll.
    fn poll(&mut self) -> Vec<f64> {
        let mut fresh = Vec::new();
        while let Ok(value) = self.samples.try_recv() {
            fresh.push(value);
        }
        fresh
    }

    fn stop(mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        let _ = Command::new("logman")
            .args(["stop", SESSION_NAME, "-ets"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(0x0800_0000)
            .status();
    }
}

/// The Store launcher task runs a short-lived PowerShell wrapper, so Task
/// Scheduler's own `MultipleInstances IgnoreNew` only deduplicates the wrapper.
/// This session-local mutex is what keeps a second helper from stacking.
#[cfg(windows)]
fn acquire_helper_instance() -> bool {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{CloseHandle, GetLastError, ERROR_ALREADY_EXISTS};
    use windows::Win32::System::Threading::CreateMutexW;

    const HELPER_MUTEX: &str = "Local\\Bloop.Fps.Helper";
    let wide: Vec<u16> = HELPER_MUTEX.encode_utf16().chain(std::iter::once(0)).collect();
    // SAFETY: `wide` is NUL-terminated and outlives the call.
    match unsafe { CreateMutexW(None, false, PCWSTR(wide.as_ptr())) } {
        Ok(handle) => {
            // SAFETY: querying the error of the CreateMutexW call just made.
            let already_exists = unsafe { GetLastError() } == ERROR_ALREADY_EXISTS;
            if already_exists {
                // SAFETY: `handle` came from CreateMutexW above.
                unsafe {
                    let _ = CloseHandle(handle);
                }
                false
            } else {
                // Kernel handles are not RAII; keep it open until process exit.
                let _ = handle;
                true
            }
        }
        // If the mutex cannot be created, run rather than silently doing nothing.
        Err(_) => true,
    }
}

#[cfg(not(windows))]
fn acquire_helper_instance() -> bool {
    true
}

/// Entry point for `Bloop.exe --fps-helper` (runs elevated via Task Scheduler).
pub fn run_helper() {
    if !acquire_helper_instance() {
        return;
    }
    use std::time::Instant;
    let mut current: Option<String> = None;
    let mut capture: Option<Capture> = None;
    let mut smoothed: Option<f64> = None;
    let mut frames: std::collections::VecDeque<f64> =
        std::collections::VecDeque::with_capacity(LOW_WINDOW_FRAMES);
    let mut capture_error: Option<String> = None;
    let mut last_write = Instant::now() - Duration::from_secs(5);
    let presentmon = find_presentmon();

    loop {
        let request = read_request();
        if request == "__exit__" {
            break;
        }
        let wanted = sanitize_process_name(&request);
        if wanted != current {
            if let Some(cap) = capture.take() {
                cap.stop();
            }
            smoothed = None;
            frames.clear();
            capture_error = None;
            current = wanted;
            if let (Some(name), Some(pm)) = (current.as_ref(), presentmon.as_ref()) {
                match Capture::start(pm, name) {
                    Ok(cap) => capture = Some(cap),
                    Err(error) => {
                        capture_error = Some(error.clone());
                        write_status(&FpsStatus {
                            fps: None,
                            fps_low: None,
                            frame_times_ms: Vec::new(),
                            process: Some(name.clone()),
                            error: Some(error),
                            updated_ms: now_ms(),
                        });
                    }
                }
            }
            last_write = Instant::now() - Duration::from_secs(5);
        }
        if let Some(name) = current.clone() {
            if let Some(cap) = capture.as_mut() {
                for ms in cap.poll() {
                    if frames.len() == LOW_WINDOW_FRAMES {
                        frames.pop_front();
                    }
                    frames.push_back(ms);
                    let fps = (1000.0 / ms).clamp(1.0, 1000.0);
                    smoothed = Some(smoothed.map_or(fps, |prev| prev * 0.55 + fps * 0.45));
                }
            }
            let exited = capture
                .as_mut()
                .map(|cap| matches!(cap.child.try_wait(), Ok(Some(_))))
                .unwrap_or(false);
            if exited {
                capture = None;
                smoothed = None;
                frames.clear();
                capture_error =
                    Some("PresentMon stopped; the game did not expose frame timings".into());
                write_status(&FpsStatus {
                    fps: None,
                    fps_low: None,
                    frame_times_ms: Vec::new(),
                    process: Some(name.clone()),
                    error: capture_error.clone(),
                    updated_ms: now_ms(),
                });
                last_write = Instant::now();
            }
            if last_write.elapsed() >= Duration::from_millis(450) {
                let error = if presentmon.is_none() {
                    Some("PresentMon was not found on this PC".to_string())
                } else {
                    capture_error.clone()
                };
                let active = presentmon.is_some() && capture.is_some();
                let fps = if active { smoothed } else { None };
                let (fps_low, frame_times_ms) = if active && !frames.is_empty() {
                    let recent = frames.make_contiguous();
                    (low_fps(recent), graph_frames(recent, FRAME_GRAPH_POINTS))
                } else {
                    (None, Vec::new())
                };
                write_status(&FpsStatus {
                    fps,
                    fps_low,
                    frame_times_ms,
                    process: Some(name),
                    error,
                    updated_ms: now_ms(),
                });
                last_write = Instant::now();
            }
        } else if last_write.elapsed() >= Duration::from_millis(900) {
            write_status(&FpsStatus {
                fps: None,
                process: None,
                error: None,
                updated_ms: now_ms(),
                ..FpsStatus::default()
            });
            last_write = Instant::now();
        }
        thread::sleep(Duration::from_millis(100));
    }
    if let Some(cap) = capture.take() {
        cap.stop();
    }
    write_status(&FpsStatus::default());
}

/// Normal-privilege watcher: tells the elevated helper which game is running
/// and copies its smoothed FPS into the shared hardware snapshot.
pub fn spawn_watcher(app: AppHandle, state: Arc<AppState>) {
    let result = thread::Builder::new().name("bloop-fps".into()).spawn(move || {
        use std::time::Instant;
        let mut request = String::new();
        let mut last_emit = Instant::now() - Duration::from_secs(5);
        let mut last_fps: Option<f64> = None;
        let mut last_fps_low: Option<f64> = None;
        let mut last_error: Option<String> = None;
        // The logon task is the only thing that starts the elevated helper.
        // If the helper stops (a rebuild, a crash, a killed task), FPS stays
        // blank until the next logon unless Bloop restarts the task itself.
        let mut last_restart = Instant::now() - Duration::from_secs(30);
        loop {
            let (active, exe) = {
                let game = state.game.lock().unwrap();
                (game.active, game.exe.clone())
            };
            let wanted = if active && !exe.is_empty() { format!("{exe}.exe") } else { String::new() };
            if wanted != request {
                write_request(if wanted.is_empty() { None } else { Some(&wanted) });
                request = wanted;
                last_emit = Instant::now() - Duration::from_secs(5);
            }
            let status = read_status();
            let helper_fresh = status
                .as_ref()
                .is_some_and(|s| now_ms().saturating_sub(s.updated_ms) < 4000);
            if !helper_fresh && last_restart.elapsed() >= Duration::from_secs(20) {
                last_restart = Instant::now();
                let installed = helper_installed();
                if installed && !task_is_stale(installed) {
                    let _ = Command::new("schtasks")
                        .args(["/Run", "/TN", TASK_NAME])
                        .stdin(Stdio::null())
                        .stdout(Stdio::null())
                        .stderr(Stdio::null())
                        .creation_flags(0x0800_0000)
                        .status();
                }
            }
            let matching = status.as_ref().filter(|s| {
                s.process.as_deref().is_some_and(|p| p.eq_ignore_ascii_case(&request))
            });
            let fps = if request.is_empty() { None } else { matching.and_then(|s| s.fps) };
            let fps_low = if request.is_empty() { None } else { matching.and_then(|s| s.fps_low) };
            let frames = if request.is_empty() {
                Vec::new()
            } else {
                matching.map(|s| s.frame_times_ms.clone()).unwrap_or_default()
            };
            let error = if request.is_empty() { None } else { matching.and_then(|s| s.error.clone()) };
            let changed = match (fps, last_fps) {
                (Some(a), Some(b)) => (a - b).abs() >= 0.35,
                (None, None) => false,
                _ => true,
            };
            let low_changed = match (fps_low, last_fps_low) {
                (Some(a), Some(b)) => (a - b).abs() >= 0.5,
                (None, None) => false,
                _ => true,
            };
            if changed
                || low_changed
                || error != last_error
                || last_emit.elapsed() >= Duration::from_millis(900)
            {
                let snapshot = {
                    let mut hardware = state.hardware.lock().unwrap();
                    hardware.fps = fps.map(|v| (v * 10.0).round() / 10.0);
                    hardware.fps_low = fps_low.map(|v| (v * 10.0).round() / 10.0);
                    hardware.frame_times_ms = frames;
                    hardware.clone()
                };
                let _ = app.emit(HARDWARE_EVENT, &snapshot);
                last_fps = fps;
                last_fps_low = fps_low;
                last_error = error;
                last_emit = Instant::now();
            }
            thread::sleep(POLL);
        }
    });
    if let Err(error) = result {
        eprintln!("failed to start fps watcher: {error}");
    }
}

/// True when the logon helper task is registered on this PC.
pub fn helper_installed() -> bool {
    Command::new("schtasks")
        .args(["/Query", "/TN", TASK_NAME])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(0x0800_0000)
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

fn normalize_exe_path(path: &str) -> String {
    let p = path.trim().trim_matches('"').trim();
    let p = p.strip_prefix(r"\\?\").unwrap_or(p);
    p.replace('/', "\\").trim_end_matches('\\').to_ascii_lowercase()
}

/// What the registered task looks like: executable plus its argument string.
#[derive(Debug, Clone, PartialEq, Eq)]
struct TaskAction {
    execute: String,
    arguments: String,
}

/// How the helper task should be registered for this install kind.
#[derive(Debug, Clone, PartialEq, Eq)]
enum HelperTask {
    /// Portable build: the task runs this exact `Bloop.exe --fps-helper`.
    Direct { exe: String },
    /// Store/MSIX build: a fixed system PowerShell resolves the installed
    /// package by family name at every logon, so Store updates never stale it.
    Packaged { family: String, powershell: String },
}

fn powershell_path() -> String {
    let root = std::env::var_os("SystemRoot")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(r"C:\Windows"));
    root.join(r"System32\WindowsPowerShell\v1.0\powershell.exe")
        .to_string_lossy()
        .into_owned()
}

fn packaged_command_body(family: &str) -> String {
    format!(
        "$ErrorActionPreference='Stop'; \
         $loc=(Get-AppxPackage -FamilyName '{family}' | Select-Object -First 1).InstallLocation; \
         if ($loc -and (Test-Path -LiteralPath (Join-Path $loc 'Bloop.exe'))) {{ \
         & (Join-Path $loc 'Bloop.exe') --fps-helper }}"
    )
}

fn packaged_task_arguments(family: &str) -> String {
    format!(
        "-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -Command \"{}\"",
        packaged_command_body(family)
    )
}

fn current_helper_task() -> Option<HelperTask> {
    #[cfg(windows)]
    if let Some(family) = package::current_family_name() {
        return Some(HelperTask::Packaged {
            family,
            powershell: powershell_path(),
        });
    }
    let exe = std::env::current_exe().ok()?;
    Some(HelperTask::Direct {
        exe: exe.to_string_lossy().into_owned(),
    })
}

/// True when a registered task action launches the helper for this install.
fn task_matches(action: &TaskAction, expected: &HelperTask) -> bool {
    match expected {
        HelperTask::Direct { exe } => {
            normalize_exe_path(&action.execute) == normalize_exe_path(exe)
                && action
                    .arguments
                    .split_whitespace()
                    .any(|arg| arg == "--fps-helper")
        }
        HelperTask::Packaged { family, powershell } => {
            normalize_exe_path(&action.execute) == normalize_exe_path(powershell)
                && action
                    .arguments
                    .contains(&format!("-FamilyName '{family}'"))
                && action.arguments.contains("'Bloop.exe'")
                && action.arguments.contains("--fps-helper")
        }
    }
}

fn parse_task_action(stdout: &str) -> Option<TaskAction> {
    let mut lines = stdout.lines().map(str::trim).filter(|line| !line.is_empty());
    let execute = lines.next()?.to_string();
    let arguments = lines.collect::<Vec<_>>().join(" ");
    Some(TaskAction {
        execute,
        arguments,
    })
}

fn query_task_action() -> Option<TaskAction> {
    let script = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; \
        $a = @((Get-ScheduledTask -TaskName 'BloopFpsHelper' -ErrorAction SilentlyContinue).Actions) \
        | Select-Object -First 1; \
        if ($a) { $a.Execute; $a.Arguments }";
    let output = Command::new("powershell.exe")
        .args(["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script])
        .creation_flags(0x0800_0000)
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    parse_task_action(&String::from_utf8_lossy(&output.stdout))
}

static TASK_ACTION_CACHE: std::sync::Mutex<Option<(std::time::Instant, Option<TaskAction>)>> =
    std::sync::Mutex::new(None);

fn invalidate_task_cache() {
    if let Ok(mut cache) = TASK_ACTION_CACHE.lock() {
        *cache = None;
    }
}

fn task_is_stale(installed: bool) -> bool {
    if !installed {
        return false;
    }
    let Some(expected) = current_helper_task() else {
        return false;
    };
    let now = std::time::Instant::now();
    let Ok(mut cache) = TASK_ACTION_CACHE.lock() else {
        return false;
    };
    let expired = cache
        .as_ref()
        .map_or(true, |(at, _)| now.duration_since(*at) >= Duration::from_secs(10));
    if expired {
        *cache = Some((now, query_task_action()));
    }
    match &*cache {
        Some((_, Some(action))) => !task_matches(action, &expected),
        _ => false,
    }
}

/// Elevated setup script that registers the logon task and starts it now.
fn enable_script(expected: &HelperTask) -> String {
    let action_line = match expected {
        HelperTask::Direct { exe } => {
            let exe = exe.replace('\'', "''");
            format!(
                "$exe='{exe}'\n\
                 $action=New-ScheduledTaskAction -Execute $exe -Argument '--fps-helper'\n"
            )
        }
        HelperTask::Packaged { family, powershell } => {
            if !package::is_valid_family_name(family) {
                return String::new();
            }
            let ps = powershell.replace('\'', "''");
            let args = packaged_task_arguments(family);
            format!(
                "$ps='{ps}'\n\
                 $taskArgs=@'\n\
                 {args}\n\
                 '@\n\
                 $taskArgs=$taskArgs.Trim()\n\
                 $action=New-ScheduledTaskAction -Execute $ps -Argument $taskArgs\n"
            )
        }
    };
    format!(
        "$ErrorActionPreference='Stop'\n\
         {action_line}\
         $user=\"$env:USERDOMAIN\\$env:USERNAME\"\n\
         $trigger=New-ScheduledTaskTrigger -AtLogOn -User $user\n\
         $principal=New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Highest\n\
         $settings=New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew\n\
         Register-ScheduledTask -TaskName '{TASK_NAME}' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null\n\
         Start-ScheduledTask -TaskName '{TASK_NAME}'\n"
    )
}

/// Current capture state for the Settings UI.
pub fn capture_status() -> FpsCaptureStatus {
    let installed = helper_installed();
    let status = read_status();
    let fresh = status
        .as_ref()
        .is_some_and(|s| now_ms().saturating_sub(s.updated_ms) < 4000);
    FpsCaptureStatus {
        installed,
        task_stale: task_is_stale(installed),
        helper_running: fresh,
        fps: status.as_ref().and_then(|s| s.fps),
        fps_low: status.as_ref().and_then(|s| s.fps_low),
        error: status.as_ref().and_then(|s| s.error.clone()),
    }
}

fn run_elevated_ps1(script: &str) -> Result<(), String> {
    use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};

    // Pass the fixed setup script as -EncodedCommand instead of writing a
    // user-writable .ps1 under %LOCALAPPDATA% and asking elevated PowerShell
    // to run it, which an unprivileged process could swap between write and run.
    let utf16: Vec<u8> = script
        .encode_utf16()
        .flat_map(|unit| unit.to_le_bytes())
        .collect();
    let encoded = BASE64.encode(utf16);
    let command = format!(
        "$ErrorActionPreference='Stop'; Start-Process -FilePath 'powershell.exe' -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-EncodedCommand','{encoded}'"
    );
    let output = Command::new("powershell.exe")
        .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &command])
        .stdin(Stdio::null())
        .output()
        .map_err(|e| format!("could not start elevation prompt: {e}"))?;
    if output.status.success() {
        Ok(())
    } else {
        let detail = String::from_utf8_lossy(&output.stderr).trim().to_string();
        Err(if detail.is_empty() { "FPS setup was cancelled or failed".into() } else { detail })
    }
}

/// Registers the logon helper task (one UAC prompt) and starts it now.
pub fn enable_capture() -> Result<(), String> {
    let expected = current_helper_task()
        .ok_or_else(|| "could not locate Bloop.exe or its package identity".to_string())?;
    let script = enable_script(&expected);
    if script.is_empty() {
        return Err("the package family name is not valid".into());
    }
    // Ask any helper left over from before an update/stale registration to
    // stop first, so the newly started helper is the only one running.
    let _ = fs::write(fps_dir().join("request.txt"), "__exit__");
    if helper_installed() {
        thread::sleep(Duration::from_millis(600));
    }
    run_elevated_ps1(&script)?;
    invalidate_task_cache();
    if helper_installed() {
        write_request(None);
        Ok(())
    } else {
        Err("FPS capture task was not registered".into())
    }
}

/// Stops the helper and removes its logon task (one UAC prompt if installed).
pub fn disable_capture() -> Result<(), String> {
    let installed = helper_installed();
    if installed {
        let dir = fps_dir();
        let _ = fs::create_dir_all(&dir);
        let _ = fs::write(dir.join("request.txt"), "__exit__");
        let script = format!(
            "$ErrorActionPreference='SilentlyContinue'\n\
             Unregister-ScheduledTask -TaskName '{TASK_NAME}' -Confirm:$false\n"
        );
        let result = run_elevated_ps1(&script);
        invalidate_task_cache();
        write_request(None);
        result?;
    } else {
        write_request(None);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_percent_low_uses_the_slowest_frames() {
        // 99 fast frames at 5 ms (200 FPS) and 1 slow frame at 50 ms (20 FPS).
        let mut frames = vec![5.0; 99];
        frames.push(50.0);
        // Slowest 1% of 100 frames = one frame -> 20 FPS.
        assert_eq!(low_fps(&frames), Some(20.0));
        // Flat 8 ms frames -> 125 FPS.
        assert_eq!(low_fps(&[8.0; 32]), Some(125.0));
        assert_eq!(low_fps(&[]), None);
    }

    #[test]
    fn frame_graph_compresses_into_buckets() {
        let frames: Vec<f64> = (1..=240).map(|i| i as f64).collect();
        let graph = graph_frames(&frames, 60);
        assert_eq!(graph.len(), 60);
        // First bucket averages frames 1..=4 = 2.5, last averages 237..=240 = 238.5.
        assert_eq!(graph[0], 2.5);
        assert_eq!(graph[59], 238.5);
        assert_eq!(graph_frames(&[4.0, 6.0], 60), vec![4.0, 6.0]);
        assert!(graph_frames(&[], 60).is_empty());
    }

    #[test]
    fn task_paths_compare_case_insensitively_and_ignore_quotes() {
        assert_eq!(
            normalize_exe_path(r#""C:\Program Files\WindowsApps\App_1\Bloop.exe""#),
            normalize_exe_path(r"\\?\c:\program files\windowsapps\app_1\bloop.exe")
        );
        assert_ne!(
            normalize_exe_path(r"C:\Program Files\WindowsApps\App_1\Bloop.exe"),
            normalize_exe_path(r"C:\Program Files\WindowsApps\App_2\Bloop.exe")
        );
    }

    #[test]
    fn packaged_launcher_resolves_the_installed_package_not_a_fixed_path() {
        let family = "Bloopy.Bloop-WindowsDynamicIsland_e5985f277cae";
        let args = packaged_task_arguments(family);
        assert!(args.contains("-WindowStyle Hidden"));
        assert!(args.contains(&format!("-FamilyName '{family}'")));
        assert!(args.contains("Get-AppxPackage"));
        assert!(args.contains("'Bloop.exe'"));
        assert!(args.contains("--fps-helper"));
        assert!(!args.contains("WindowsApps"));
        assert!(args.contains("{ & (Join-Path $loc 'Bloop.exe') --fps-helper }"));
    }

    #[test]
    fn packaged_task_matches_only_the_fixed_powershell_launcher() {
        let family = "Bloopy.Bloop-WindowsDynamicIsland_e5985f277cae".to_string();
        let expected = HelperTask::Packaged {
            family: family.clone(),
            powershell: r"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe".to_string(),
        };
        let good = TaskAction {
            execute: r"c:\windows\system32\windowspowershell\v1.0\powershell.exe".to_string(),
            arguments: packaged_task_arguments(&family),
        };
        assert!(task_matches(&good, &expected));

        // A direct task left over from a previous version points inside the
        // old versioned WindowsApps folder and must be offered for refresh.
        let old_direct = TaskAction {
            execute: r"C:\Program Files\WindowsApps\Bloopy.Bloop-WindowsDynamicIsland_3.0.0.0_x64__e5985f277cae\Bloop.exe".to_string(),
            arguments: "--fps-helper".to_string(),
        };
        assert!(!task_matches(&old_direct, &expected));

        // A launcher resolving some other package family is stale too.
        let other_family = TaskAction {
            execute: expected_powershell(&expected),
            arguments: packaged_task_arguments("Other.App_abc123"),
        };
        assert!(!task_matches(&other_family, &expected));

        // A launcher missing the expected command marker is not trusted.
        let truncated = TaskAction {
            execute: expected_powershell(&expected),
            arguments: format!("-FamilyName '{family}'"),
        };
        assert!(!task_matches(&truncated, &expected));

        // The earlier portable-style check ignored arguments; the direct
        // target requires `--fps-helper` to be present.
        let direct = HelperTask::Direct {
            exe: r"C:\Apps\Bloop\Bloop.exe".to_string(),
        };
        assert!(task_matches(
            &TaskAction {
                execute: r"C:\Apps\Bloop\Bloop.exe".to_string(),
                arguments: "--fps-helper".to_string(),
            },
            &direct
        ));
        assert!(!task_matches(
            &TaskAction {
                execute: r"C:\Apps\Bloop\Bloop.exe".to_string(),
                arguments: String::new(),
            },
            &direct
        ));
        assert!(!task_matches(
            &TaskAction {
                execute: r"C:\Apps\Bloop-old\Bloop.exe".to_string(),
                arguments: "--fps-helper".to_string(),
            },
            &direct
        ));
    }

    fn expected_powershell(task: &HelperTask) -> String {
        match task {
            HelperTask::Packaged { powershell, .. } => powershell.clone(),
            HelperTask::Direct { exe } => exe.clone(),
        }
    }

    #[test]
    fn packaged_enable_script_embeds_the_launcher_as_a_here_string() {
        let family = "Bloopy.Bloop-WindowsDynamicIsland_e5985f277cae".to_string();
        let expected = HelperTask::Packaged {
            family: family.clone(),
            powershell: r"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe".to_string(),
        };
        let script = enable_script(&expected);
        assert!(script.contains("$ps='C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'"));
        assert!(script.contains("$taskArgs=@'\n"));
        assert!(script.contains(&format!("-FamilyName '{family}'")));
        assert!(script.contains("'@\n$taskArgs=$taskArgs.Trim()"));
        assert!(script.contains("Register-ScheduledTask -TaskName 'BloopFpsHelper'"));
        assert!(script.contains("Start-ScheduledTask -TaskName 'BloopFpsHelper'"));
        assert!(!script.contains("$exe="));
    }

    #[test]
    fn task_query_output_splits_execute_and_arguments() {
        let parsed = parse_task_action(
            "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe\r\n\
             -NoProfile -NonInteractive -Command \"foo\"\r\n",
        )
        .unwrap();
        assert_eq!(
            parsed.execute,
            r"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe"
        );
        assert_eq!(parsed.arguments, r#"-NoProfile -NonInteractive -Command "foo""#);
        assert!(parse_task_action("\r\n").is_none());
    }
}
