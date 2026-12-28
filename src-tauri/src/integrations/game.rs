//! Automatic game detection for the performance HUD.
//!
//! Polls visible top-level windows in z-order, resolves each process path and
//! treats a non-excluded process as a game when it owns a monitor-filling
//! window or lives in a well-known games folder (Steam, Epic, GOG, ...).
//! Detection does not depend on focus, so opening Bloop while playing does not
//! end the session. No process injection or administrator rights are used.

use std::sync::Arc;
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::core::state::AppState;

/// Event name carrying a [`GameInfo`] snapshot to the frontend.
pub const GAME_EVENT: &str = "bloop://game";

const POLL_INTERVAL: Duration = Duration::from_millis(1500);

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct GameInfo {
    pub active: bool,
    /// Window title, e.g. "Path of Exile 2".
    pub name: String,
    pub exe: String,
    pub pid: u32,
    /// Process creation time as Unix milliseconds (0 when unknown).
    pub started_at_ms: u64,
    /// When this watcher first saw the game (Unix milliseconds).
    pub detected_at_ms: u64,
    pub fullscreen: bool,
    /// CPU used by the game process across all logical cores, 0..100.
    pub cpu_percent: f32,
    /// Bounding monitor of the game window in physical pixels (0 when unknown).
    pub monitor_left: i32,
    pub monitor_top: i32,
    pub monitor_width: i32,
    pub monitor_height: i32,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Starts the background thread that detects the running game and emits
/// [`GAME_EVENT`] snapshots.
pub fn spawn_watcher(app: AppHandle, state: Arc<AppState>) {
    let result = thread::Builder::new()
        .name("bloop-game".into())
        .spawn(move || {
            let mut previous = GameInfo::default();
            let mut cpu = CpuTracker::default();
            loop {
                // Detection always runs so the Performance page and the
                // "No Bloop while gaming" option work even when the automatic
                // overlay is turned off; the frontend decides whether to show
                // the overlay based on `auto_game_hud`.
                let next = read_game(&mut cpu);
                if next != previous {
                    *state.game.lock().unwrap() = next.clone();
                    let _ = app.emit(GAME_EVENT, &next);
                    // Move the compact HUD onto the game's monitor while a
                    // game is running, and back to the island's saved spot
                    // when the game exits.
                    crate::island::sync_game_overlay(&app, &state);
                    previous = next;
                }
                thread::sleep(POLL_INTERVAL);
            }
        });

    if let Err(error) = result {
        eprintln!("failed to start game watcher: {error}");
    }
}

/// Per-process CPU sampler using `GetProcessTimes` deltas.
#[derive(Debug, Default)]
struct CpuTracker {
    pid: u32,
    last_total: u64,
    last_at: Option<std::time::Instant>,
    percent: f32,
    session_pid: u32,
    session_detected_at: u64,
}

impl CpuTracker {
    fn reset(&mut self) {
        *self = Self::default();
    }

    #[cfg(windows)]
    fn sample(&mut self, pid: u32) -> (f32, u64) {
        let Some((kernel, user, started_at_ms)) = read_process_times(pid) else {
            self.reset();
            return (0.0, 0);
        };
        let total = kernel.saturating_add(user);
        if self.pid != pid {
            self.pid = pid;
            self.last_total = total;
            self.last_at = Some(std::time::Instant::now());
            self.percent = 0.0;
            return (0.0, started_at_ms);
        }
        let Some(last_at) = self.last_at else {
            self.last_total = total;
            self.last_at = Some(std::time::Instant::now());
            return (self.percent, started_at_ms);
        };
        let elapsed = last_at.elapsed().as_secs_f64();
        if elapsed >= 0.2 {
            let busy_ticks = total.saturating_sub(self.last_total) as f64;
            let cores = std::thread::available_parallelism()
                .map(|n| n.get() as f64)
                .unwrap_or(1.0);
            // FILETIMEs are 100 ns ticks.
            let busy_ratio = busy_ticks / (elapsed * 10_000_000.0 * cores);
            self.percent = busy_ratio.clamp(0.0, 1.0) as f32 * 100.0;
            self.last_total = total;
            self.last_at = Some(std::time::Instant::now());
        }
        (self.percent, started_at_ms)
    }
}

#[cfg(windows)]
mod win {
    use windows::core::{BOOL, PWSTR};
    use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, RECT};
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST,
    };
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetClassNameW, GetWindowLongPtrW, GetWindowRect, GetWindowTextW,
        GetWindowThreadProcessId, IsWindowVisible, GWL_STYLE, WS_CAPTION, WS_THICKFRAME,
    };

    /// Windows ink/handwriting overlays that cover the whole monitor borderless
    /// without being games (TabTip's "Shell Handwriting Canvas").
    fn is_ink_overlay_class(hwnd: HWND) -> bool {
        let mut buffer = [0u16; 128];
        let len = unsafe { GetClassNameW(hwnd, &mut buffer) }.max(0) as usize;
        let class = String::from_utf16_lossy(&buffer[..len.min(buffer.len())]);
        class.starts_with("ShellHandwritingCanvas")
    }

    #[derive(Clone, Copy)]
    struct Candidate {
        hwnd: isize,
        pid: u32,
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }

    thread_local! {
        static CANDIDATES: std::cell::RefCell<Vec<Candidate>> =
            const { std::cell::RefCell::new(Vec::new()) };
    }

    unsafe extern "system" fn enum_window(hwnd: HWND, _: LPARAM) -> BOOL {
        if !IsWindowVisible(hwnd).as_bool() {
            return BOOL(1);
        }
        if is_ink_overlay_class(hwnd) {
            return BOOL(1);
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == 0 {
            return BOOL(1);
        }
        let mut rect = RECT::default();
        if GetWindowRect(hwnd, &mut rect).is_err() {
            return BOOL(1);
        }
        let width = rect.right - rect.left;
        let height = rect.bottom - rect.top;
        if width < 320 || height < 200 {
            return BOOL(1);
        }
        CANDIDATES.with(|list| {
            list.borrow_mut().push(Candidate {
                hwnd: hwnd.0 as isize,
                pid,
                left: rect.left,
                top: rect.top,
                right: rect.right,
                bottom: rect.bottom,
            })
        });
        BOOL(1)
    }

    fn collect_candidates() -> Vec<Candidate> {
        CANDIDATES.with(|list| list.borrow_mut().clear());
        // SAFETY: the callback only touches this thread's candidate list.
        let _ = unsafe { EnumWindows(Some(enum_window), LPARAM(0)) };
        CANDIDATES.with(|list| list.borrow().clone())
    }

    pub fn exe_path(pid: u32) -> Option<String> {
        unsafe {
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
            let mut buffer = [0u16; 1024];
            let mut len = buffer.len() as u32;
            let result = QueryFullProcessImageNameW(
                handle,
                PROCESS_NAME_WIN32,
                PWSTR(buffer.as_mut_ptr()),
                &mut len,
            );
            let _ = CloseHandle(handle);
            result.ok()?;
            Some(String::from_utf16_lossy(&buffer[..len as usize]))
        }
    }

    pub fn window_title(hwnd: isize) -> String {
        let mut buffer = [0u16; 256];
        let handle = HWND(hwnd as *mut core::ffi::c_void);
        let len = unsafe { GetWindowTextW(handle, &mut buffer) }.max(0) as usize;
        String::from_utf16_lossy(&buffer[..len.min(buffer.len())])
    }

    /// Physical bounds `(left, top, width, height)` of the monitor holding `hwnd`.
    pub fn monitor_rect(hwnd: isize) -> (i32, i32, i32, i32) {
        let handle = HWND(hwnd as *mut core::ffi::c_void);
        let monitor = unsafe { MonitorFromWindow(handle, MONITOR_DEFAULTTONEAREST) };
        let mut info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if unsafe { GetMonitorInfoW(monitor, &mut info) }.as_bool() {
            let rect = info.rcMonitor;
            return (rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top);
        }
        (0, 0, 0, 0)
    }

    /// Visible top-level windows in z-order: `(pid, hwnd, borderless_fullscreen)`.
    /// A maximized desktop window keeps its caption/resize frame and stops at
    /// the taskbar, so it never counts as fullscreen.
    pub fn windows() -> Vec<(u32, isize, bool)> {
        collect_candidates()
            .into_iter()
            .map(|c| {
                let handle = HWND(c.hwnd as *mut core::ffi::c_void);
                let monitor = unsafe { MonitorFromWindow(handle, MONITOR_DEFAULTTONEAREST) };
                let mut info = MONITORINFO {
                    cbSize: std::mem::size_of::<MONITORINFO>() as u32,
                    ..Default::default()
                };
                let mut full = false;
                if unsafe { GetMonitorInfoW(monitor, &mut info) }.as_bool() {
                    let style = unsafe { GetWindowLongPtrW(handle, GWL_STYLE) } as u32;
                    let framed = (style & (WS_CAPTION.0 | WS_THICKFRAME.0)) != 0;
                    full = !framed
                        && super::covers_monitor(
                            c.left,
                            c.top,
                            c.right,
                            c.bottom,
                            info.rcMonitor.left,
                            info.rcMonitor.top,
                            info.rcMonitor.right - info.rcMonitor.left,
                            info.rcMonitor.bottom - info.rcMonitor.top,
                        );
                }
                (c.pid, c.hwnd, full)
            })
            .collect()
    }
}

/// True when the window bounds cover essentially the whole monitor.
fn covers_monitor(
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
    monitor_left: i32,
    monitor_top: i32,
    monitor_width: i32,
    monitor_height: i32,
) -> bool {
    if monitor_width <= 0 || monitor_height <= 0 {
        return false;
    }
    let mw = monitor_width as i64;
    let mh = monitor_height as i64;
    let ml = monitor_left as i64;
    let mt = monitor_top as i64;
    let w = (right as i64) - (left as i64);
    let h = (bottom as i64) - (top as i64);
    w >= mw * 99 / 100
        && h >= mh * 99 / 100
        && (left as i64) <= ml
        && (top as i64) <= mt
        && (left as i64) + w >= ml + mw
        && (top as i64) + h >= mt + mh
}

/// Window-owning desktop apps that should never be mistaken for a game.
fn is_excluded(exe: &str) -> bool {
    const EXCLUDED: &[&str] = &[
        // Shell, taskbar and Bloop itself. TabTip is the touch keyboard and
        // handwriting panel; its "Shell Handwriting Canvas" window is a
        // borderless full-monitor overlay, not a game.
        "bloop", "explorer", "searchhost", "searchapp", "startmenuexperiencehost",
        "applicationframehost", "textinputhost", "shellexperiencehost", "systemsettings",
        "taskmgr", "dwm", "lockapp", "widgets", "widgetservice", "msedgewebview2",
        "tabtip", "tabtip32", "inputapp",
        // Browsers
        "brave", "chrome", "msedge", "firefox", "opera", "vivaldi", "arc", "zen", "tor",
        // Editors and IDEs
        "code", "code - insiders", "cursor", "windsurf", "zed", "fleet", "trae", "kiro",
        "opencode", "devenv", "sublime_text", "notepad++", "notepad3", "atom", "eclipse",
        "idea64", "clion64", "pycharm64", "webstorm64", "phpstorm64", "rider64", "goland64",
        "datagrip64", "rubymine64", "rustrover64", "studio64", "androidstudio", "javaw", "java",
        // Terminals and shells
        "windowsterminal", "wt", "powershell", "pwsh", "cmd", "conhost", "mintty",
        "alacritty", "wezterm", "hyper", "wsl", "ubuntu", "debian",
        // Chat, calls and music
        "steam", "steamwebhelper", "steamservice", "discord", "spotify", "telegram", "signal",
        "whatsapp", "whatsapp.root", "slack", "ms-teams", "teams", "messenger", "zoom",
        "skype", "wechat", "wxwork", "qq", "line", "viber",
        "vlc", "wmplayer", "music.ui", "microsoft.media.player", "mpv", "potplayer",
        "foobar2000", "itunes", "applemusic", "tidal", "obs64", "obs32", "streamlabs",
        // Launchers and overlays
        "gamebar", "gamebarftserver", "xboxgamebar", "nvidia overlay", "overwolf",
        "epicgameslauncher", "riotclientservices", "battle.net", "galaxyclient",
        // Office, PDF, notes and media tools
        "notepad", "wordpad", "winword", "word", "excel", "powerpnt", "outlook", "olk",
        "onenote", "msaccess", "thunderbird", "soffice", "wps", "et", "wpp", "wpspdf",
        "acrord32", "acrobat", "sumatrapdf", "foxitpdfreader", "obsidian", "notion", "evernote",
        "calculatorapp", "calculator", "snippingtool", "screenclippinghost", "photos",
        "microsoft.photos", "photoapp", "mspaint", "paintdotnet", "photoshop", "illustrator",
        "figma", "gimp", "krita", "inkscape", "blender", "postman", "insomnia",
        "filezilla", "putty", "anydesk", "teamviewer", "everything", "listary",
    ];
    EXCLUDED.contains(&exe)
}

fn exe_stem(path: &str) -> String {
    let file = path.rsplit(['\\', '/']).next().unwrap_or(path);
    let stem = file.strip_suffix(".exe").or_else(|| file.strip_suffix(".EXE")).unwrap_or(file);
    stem.to_ascii_lowercase()
}

fn looks_like_game_path(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    [
        "\\steamapps\\common\\",
        "\\epic games\\",
        "\\gog games\\",
        "\\gog galaxy\\games\\",
        "\\riot games\\",
        "\\battle.net\\",
        "\\xboxgames\\",
        "\\ubisoft game launcher\\games\\",
        "\\ea games\\",
        "\\origin games\\",
    ]
    .iter()
    .any(|marker| lower.contains(marker))
}

fn clean_name(title: &str, fallback: &str) -> String {
    let title = title.trim();
    let name = if title.is_empty() { fallback } else { title };
    name.chars().take(80).collect()
}

/// Returns `(kernel+user 100ns ticks, process creation as Unix ms)`.
#[cfg(windows)]
fn read_process_times(pid: u32) -> Option<(u64, u64, u64)> {
    use windows::Win32::Foundation::{CloseHandle, FILETIME};
    use windows::Win32::System::Threading::{
        GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    fn ticks(time: FILETIME) -> u64 {
        ((time.dwHighDateTime as u64) << 32) | time.dwLowDateTime as u64
    }
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut creation = FILETIME::default();
        let mut exit = FILETIME::default();
        let mut kernel = FILETIME::default();
        let mut user = FILETIME::default();
        let ok = GetProcessTimes(handle, &mut creation, &mut exit, &mut kernel, &mut user).is_ok();
        let _ = CloseHandle(handle);
        if !ok {
            return None;
        }
        const EPOCH_DIFF: u64 = 116_444_736_000_000_000;
        let created = ticks(creation);
        let created_ms = created.saturating_sub(EPOCH_DIFF) / 10_000;
        Some((ticks(kernel), ticks(user), created_ms))
    }
}

#[cfg(windows)]
fn read_game(cpu: &mut CpuTracker) -> GameInfo {
    let own = std::process::id();
    // (from_games_folder, pid, hwnd, fullscreen, title, exe_path)
    let mut best: Option<(bool, u32, isize, bool, String, String)> = None;
    for (pid, hwnd, full) in win::windows() {
        if pid == own {
            continue;
        }
        let Some(path) = win::exe_path(pid) else { continue };
        let exe = exe_stem(&path);
        if is_excluded(&exe) {
            continue;
        }
        let from_games_folder = looks_like_game_path(&path);
        if !from_games_folder && !full {
            continue;
        }
        let title = win::window_title(hwnd);
        let take = match &best {
            None => true,
            Some((previous, ..)) => from_games_folder && !previous,
        };
        if take {
            best = Some((from_games_folder, pid, hwnd, full, title, path));
            if from_games_folder {
                break;
            }
        }
    }
    let Some((_, pid, hwnd, fullscreen, title, path)) = best else {
        cpu.reset();
        return GameInfo::default();
    };
    let exe = exe_stem(&path);
    let (cpu_percent, started_at_ms) = cpu.sample(pid);
    if cpu.session_pid != pid {
        cpu.session_pid = pid;
        cpu.session_detected_at = now_ms();
    }
    let (monitor_left, monitor_top, monitor_width, monitor_height) = win::monitor_rect(hwnd);
    GameInfo {
        active: true,
        name: clean_name(&title, &exe),
        exe,
        pid,
        started_at_ms,
        detected_at_ms: cpu.session_detected_at,
        fullscreen,
        cpu_percent,
        monitor_left,
        monitor_top,
        monitor_width,
        monitor_height,
    }
}

#[cfg(not(windows))]
fn read_game(_cpu: &mut CpuTracker) -> GameInfo {
    GameInfo::default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exe_stem_and_exclusions() {
        assert_eq!(exe_stem(r"C:\Games\PoE\PathOfExileSteam.EXE"), "pathofexilesteam");
        assert!(is_excluded("steam"));
        assert!(is_excluded("bloop"));
        assert!(!is_excluded("pathofexilesteam"));
    }

    #[test]
    fn game_folder_heuristics() {
        assert!(looks_like_game_path(r"D:\SteamLibrary\steamapps\common\Game\game.exe"));
        assert!(looks_like_game_path(r"C:\Program Files\Epic Games\Foo\foo.exe"));
        assert!(!looks_like_game_path(r"C:\Windows\explorer.exe"));
        assert_eq!(clean_name("  Path of Exile 2 ", "x"), "Path of Exile 2");
        assert_eq!(clean_name("   ", "game"), "game");
    }

    #[test]
    fn fullscreen_requires_full_monitor_coverage() {
        // Borderless game covering the whole 1920x1080 monitor.
        assert!(covers_monitor(0, 0, 1920, 1080, 0, 0, 1920, 1080));
        // Window rect may overhang by invisible DWM borders.
        assert!(covers_monitor(-8, -8, 1928, 1088, 0, 0, 1920, 1080));
        // Maximized desktop window stops at the 40px taskbar.
        assert!(!covers_monitor(-8, -8, 1928, 1040, 0, 0, 1920, 1080));
        // Windowed app.
        assert!(!covers_monitor(100, 100, 1500, 900, 0, 0, 1920, 1080));
        // Secondary monitor offset.
        assert!(covers_monitor(1920, 0, 3840, 1080, 1920, 0, 1920, 1080));
        assert!(!covers_monitor(0, 0, 1920, 1080, 1920, 0, 1920, 1080));
        // Unknown monitor.
        assert!(!covers_monitor(0, 0, 1920, 1080, 0, 0, 0, 0));
    }

    #[test]
    fn desktop_apps_are_excluded() {
        for exe in [
            "code", "cursor", "windsurf", "whatsapp", "whatsapp.root", "slack", "chrome",
            "msedge", "windowsterminal", "winword", "vlc", "explorer", "tabtip", "tabtip32",
            "inputapp",
        ] {
            assert!(is_excluded(exe), "{exe} should be excluded");
        }
        assert!(!is_excluded("pathofexilesteam"));
        assert!(!is_excluded("cs2"));
        assert!(!is_excluded("eldenring"));
    }

    #[test]
    fn idle_game_snapshot_is_inactive() {
        let game = GameInfo::default();
        assert!(!game.active);
        assert_eq!(game.detected_at_ms, 0);
    }
}
