//! Best-effort frame-rate capture for the game HUD.
//!
//! Windows does not expose another process' frame rate without hooking the
//! game (Bloop never does) or reading ETW frame events through PresentMon.
//! PresentMon needs elevation for its trace session, so Bloop splits the work:
//! normal Bloop writes the detected game's exe name to `fps/request.txt` and
//! reads `fps/status.json`; an elevated `Bloop.exe --fps-helper` (installed
//! once as a logon scheduled task with highest privileges) runs PresentMon
//! for that process and keeps `status.json` up to date.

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
    /// Process currently captured (or attempted).
    pub process: Option<String>,
    /// Human-readable reason FPS is unavailable.
    pub error: Option<String>,
    /// Unix milliseconds when the helper last updated the status.
    pub updated_ms: u64,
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
                    if ms > 0.05 && ms < 2000.0 && tx.send((1000.0 / ms).clamp(1.0, 1000.0)).is_err() {
                        break;
                    }
                }
            }
        });
        Ok(Self { child, samples })
    }

    /// Latest frame-rate samples received from PresentMon's stdout.
    fn poll(&mut self) -> Option<f64> {
        let mut latest = None;
        while let Ok(v) = self.samples.try_recv() {
            latest = Some(v);
        }
        latest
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

/// Entry point for `Bloop.exe --fps-helper` (runs elevated via Task Scheduler).
pub fn run_helper() {
    use std::time::Instant;
    let mut current: Option<String> = None;
    let mut capture: Option<Capture> = None;
    let mut smoothed: Option<f64> = None;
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
            capture_error = None;
            current = wanted;
            if let (Some(name), Some(pm)) = (current.as_ref(), presentmon.as_ref()) {
                match Capture::start(pm, name) {
                    Ok(cap) => capture = Some(cap),
                    Err(error) => {
                        capture_error = Some(error.clone());
                        write_status(&FpsStatus {
                            fps: None,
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
                if let Some(v) = cap.poll() {
                    smoothed = Some(smoothed.map_or(v, |prev| prev * 0.55 + v * 0.45));
                }
            }
            let exited = capture
                .as_mut()
                .map(|cap| matches!(cap.child.try_wait(), Ok(Some(_))))
                .unwrap_or(false);
            if exited {
                capture = None;
                smoothed = None;
                capture_error =
                    Some("PresentMon stopped; the game did not expose frame timings".into());
                write_status(&FpsStatus {
                    fps: None,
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
                let fps = if presentmon.is_some() && capture.is_some() { smoothed } else { None };
                write_status(&FpsStatus {
                    fps,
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
        let mut last_error: Option<String> = None;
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
            let matching = status.as_ref().filter(|s| {
                s.process.as_deref().is_some_and(|p| p.eq_ignore_ascii_case(&request))
            });
            let fps = if request.is_empty() { None } else { matching.and_then(|s| s.fps) };
            let error = if request.is_empty() { None } else { matching.and_then(|s| s.error.clone()) };
            let changed = match (fps, last_fps) {
                (Some(a), Some(b)) => (a - b).abs() >= 0.35,
                (None, None) => false,
                _ => true,
            };
            if changed || error != last_error || last_emit.elapsed() >= Duration::from_millis(900) {
                let snapshot = {
                    let mut hardware = state.hardware.lock().unwrap();
                    hardware.fps = fps.map(|v| (v * 10.0).round() / 10.0);
                    hardware.clone()
                };
                let _ = app.emit(HARDWARE_EVENT, &snapshot);
                last_fps = fps;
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

fn task_matches_current_exe(task_command: &str) -> bool {
    let Ok(current) = std::env::current_exe() else {
        return true;
    };
    normalize_exe_path(&current.to_string_lossy()) == normalize_exe_path(task_command)
}

fn query_task_executable() -> Option<String> {
    let script = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; \
        (Get-ScheduledTask -TaskName 'BloopFpsHelper' -ErrorAction SilentlyContinue) \
        .Actions | ForEach-Object { $_.Execute }";
    let output = Command::new("powershell.exe")
        .args(["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script])
        .creation_flags(0x0800_0000)
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    String::from_utf8_lossy(&output.stdout)
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .map(str::to_string)
}

fn task_is_stale(installed: bool) -> bool {
    if !installed {
        return false;
    }
    static CACHE: std::sync::Mutex<Option<(std::time::Instant, Option<String>)>> =
        std::sync::Mutex::new(None);
    let now = std::time::Instant::now();
    let Ok(mut cache) = CACHE.lock() else {
        return false;
    };
    let expired = cache
        .as_ref()
        .map_or(true, |(at, _)| now.duration_since(*at) >= Duration::from_secs(10));
    if expired {
        *cache = Some((now, query_task_executable()));
    }
    match &*cache {
        Some((_, Some(command))) => !task_matches_current_exe(command),
        _ => false,
    }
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
        error: status.as_ref().and_then(|s| s.error.clone()),
    }
}

fn run_elevated_ps1(name: &str, script: &str) -> Result<(), String> {
    let dir = fps_dir();
    let _ = fs::create_dir_all(&dir);
    let file = dir.join(name);
    fs::write(&file, script).map_err(|e| format!("could not write setup script: {e}"))?;
    let path = file.to_string_lossy().replace('\'', "''");
    let command = format!(
        "$ErrorActionPreference='Stop'; Start-Process -FilePath 'powershell.exe' -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','{path}'"
    );
    let output = Command::new("powershell.exe")
        .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &command])
        .stdin(Stdio::null())
        .output()
        .map_err(|e| format!("could not start elevation prompt: {e}"))?;
    let _ = fs::remove_file(&file);
    if output.status.success() {
        Ok(())
    } else {
        let detail = String::from_utf8_lossy(&output.stderr).trim().to_string();
        Err(if detail.is_empty() { "FPS setup was cancelled or failed".into() } else { detail })
    }
}

/// Registers the logon helper task (one UAC prompt) and starts it now.
pub fn enable_capture() -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| format!("could not locate Bloop.exe: {e}"))?;
    let exe = exe.to_string_lossy().replace('\'', "''");
    let script = format!(
        "$ErrorActionPreference='Stop'\n\
         $exe='{exe}'\n\
         $user=\"$env:USERDOMAIN\\$env:USERNAME\"\n\
         $action=New-ScheduledTaskAction -Execute $exe -Argument '--fps-helper'\n\
         $trigger=New-ScheduledTaskTrigger -AtLogOn -User $user\n\
         $principal=New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Highest\n\
         $settings=New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew\n\
         Register-ScheduledTask -TaskName '{TASK_NAME}' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null\n\
         Start-ScheduledTask -TaskName '{TASK_NAME}'\n"
    );
    run_elevated_ps1("bloop-fps-enable.ps1", &script)?;
    if helper_installed() { Ok(()) } else { Err("FPS capture task was not registered".into()) }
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
        let result = run_elevated_ps1("bloop-fps-disable.ps1", &script);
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
}
