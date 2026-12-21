//! Microphone and camera "in use" detection from Windows' capability registry.
//!
//! When an app starts using the microphone or camera, Windows updates the
//! per-user `CapabilityAccessManager\ConsentStore\<capability>` registry keys.
//! An entry is currently active when it has a `LastUsedTimeStart` and its
//! `LastUsedTimeStop` is `0`. Packaged apps live directly under the capability
//! key; desktop apps live one level deeper under `NonPackaged` with `#` used in
//! place of path separators.
//!
//! This is the same signal Windows uses for the taskbar privacy indicators, so
//! it covers every app on the PC and needs no administrator rights. Apps are
//! polled once a second rather than hooking device access directly.

use std::sync::Arc;
use std::thread;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::core::state::AppState;

/// Event name carrying a [`DeviceInfo`] snapshot to the frontend.
pub const DEVICES_EVENT: &str = "bloop://devices";

const POLL_INTERVAL: Duration = Duration::from_secs(1);
const MAX_REPORTED_APPS: usize = 6;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct DeviceInfo {
    /// True while any app (including Bloop during a test) is using the mic.
    pub microphone: bool,
    /// True while any app (including Bloop during a preview) is using the camera.
    pub camera: bool,
    pub microphone_apps: Vec<String>,
    pub camera_apps: Vec<String>,
    /// Whether the default capture device is muted (`None` when unavailable).
    pub mic_muted: Option<bool>,
}

/// Starts the background thread that watches microphone and camera usage.
pub fn spawn_watcher(app: AppHandle, state: Arc<AppState>) {
    let result = thread::Builder::new()
        .name("bloop-devices".into())
        .spawn(move || {
            let mut previous = DeviceInfo::default();
            loop {
                let next = read_device_info();
                if next != previous {
                    *state.devices.lock().unwrap() = next.clone();
                    let _ = app.emit(DEVICES_EVENT, &next);
                    previous = next;
                }
                thread::sleep(POLL_INTERVAL);
            }
        });

    if let Err(error) = result {
        eprintln!("failed to start device watcher: {error}");
    }
}

#[cfg(any(windows, test))]
fn apps_are_limited(apps: &mut Vec<String>) {
    apps.truncate(MAX_REPORTED_APPS);
}

#[cfg(any(windows, test))]
fn push_unique(apps: &mut Vec<String>, label: String) {
    if apps.len() < MAX_REPORTED_APPS && !label.is_empty() && !apps.iter().any(|a| a == &label) {
        apps.push(label);
    }
}

/// `true` when the registry entry represents a currently open device handle.
#[cfg(any(windows, test))]
fn entry_is_active(start: Option<u64>, stop: Option<u64>) -> bool {
    matches!((start, stop), (Some(start), Some(stop)) if start > 0 && stop == 0)
}

/// Turns a `NonPackaged` encoded executable path into a friendly app name.
#[cfg(any(windows, test))]
fn label_for_desktop_app(key: &str) -> String {
    let decoded = key.replace('#', "\\");
    let file = decoded.rsplit('\\').next().unwrap_or(&decoded);
    if file.len() > 4 && file.as_bytes()[file.len() - 4..].eq_ignore_ascii_case(b".exe") {
        file[..file.len() - 4].to_string()
    } else if file.is_empty() {
        decoded
    } else {
        file.to_string()
    }
}

/// Turns a packaged app's package-family name into its publisher-qualified id.
#[cfg(any(windows, test))]
fn label_for_packaged_app(key: &str) -> String {
    key.split('_').next().unwrap_or(key).to_string()
}

#[cfg(windows)]
mod windows_impl {
    use super::{
        apps_are_limited, entry_is_active, label_for_desktop_app, label_for_packaged_app,
        push_unique, DeviceInfo,
    };
    use windows::core::{PCWSTR, PWSTR};
    use windows::Win32::System::Registry::{
        RegCloseKey, RegEnumKeyExW, RegGetValueW, RegOpenKeyExW, HKEY, HKEY_CURRENT_USER, KEY_READ,
        RRF_RT_REG_QWORD, RRF_RT_REG_SZ,
    };

    const CONSENT_STORE_ROOT: &str =
        r"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore";

    fn wide(value: &str) -> Vec<u16> {
        value.encode_utf16().chain(std::iter::once(0)).collect()
    }

    struct KeyGuard(HKEY);

    impl Drop for KeyGuard {
        fn drop(&mut self) {
            unsafe {
                let _ = RegCloseKey(self.0);
            }
        }
    }

    fn open_subkey(parent: HKEY, path: &str) -> Option<KeyGuard> {
        let path_w = wide(path);
        let mut key = HKEY::default();
        let status = unsafe {
            RegOpenKeyExW(
                parent,
                PCWSTR(path_w.as_ptr()),
                Some(0),
                KEY_READ,
                &mut key,
            )
        };
        if status.0 == 0 {
            Some(KeyGuard(key))
        } else {
            None
        }
    }

    fn read_string_value(key: HKEY, name: &str) -> Option<String> {
        let name_w = wide(name);
        let mut buffer = [0u16; 64];
        let mut size = (buffer.len() * std::mem::size_of::<u16>()) as u32;
        let status = unsafe {
            RegGetValueW(
                key,
                PCWSTR(std::ptr::null()),
                PCWSTR(name_w.as_ptr()),
                RRF_RT_REG_SZ,
                None,
                Some(buffer.as_mut_ptr().cast()),
                Some(&mut size),
            )
        };
        if status.0 != 0 {
            return None;
        }
        let chars = (size as usize / 2).min(buffer.len());
        let value = String::from_utf16_lossy(&buffer[..chars]);
        Some(value.trim_end_matches('\0').to_string())
    }

    fn read_qword_value(key: HKEY, name: &str) -> Option<u64> {
        let name_w = wide(name);
        let mut data = 0u64;
        let mut size = std::mem::size_of::<u64>() as u32;
        let status = unsafe {
            RegGetValueW(
                key,
                PCWSTR(std::ptr::null()),
                PCWSTR(name_w.as_ptr()),
                RRF_RT_REG_QWORD,
                None,
                Some((&mut data as *mut u64).cast()),
                Some(&mut size),
            )
        };
        if status.0 == 0 {
            Some(data)
        } else {
            None
        }
    }

    fn enumerate_subkeys(key: HKEY) -> Vec<String> {
        let mut names = Vec::new();
        let mut index = 0u32;
        let mut buffer = [0u16; 512];
        loop {
            let mut length = buffer.len() as u32;
            let status = unsafe {
                RegEnumKeyExW(
                    key,
                    index,
                    Some(PWSTR(buffer.as_mut_ptr())),
                    &mut length,
                    None,
                    None,
                    None,
                    None,
                )
            };
            if status.0 != 0 {
                break;
            }
            names.push(String::from_utf16_lossy(&buffer[..length as usize]));
            index += 1;
        }
        names
    }

    fn key_is_active(key: HKEY) -> bool {
        let start = read_qword_value(key, "LastUsedTimeStart");
        let stop = read_qword_value(key, "LastUsedTimeStop");
        entry_is_active(start, stop)
    }

    /// The executable path encoded in a `NonPackaged` registry key.
    fn desktop_app_path(key: &str) -> String {
        key.replace('#', "\\")
    }

    /// `true` when a live process is running from exactly this image path.
    ///
    /// Windows leaves `LastUsedTimeStop` at `0` when an app is force-closed or
    /// crashes mid-capture, and old Discord/Electron version folders stay behind
    /// as stale entries. Checking the running image keeps those from showing up
    /// as "using the microphone" while the app is not even open.
    fn process_path_is_running(path: &str) -> bool {
        use windows::Win32::Foundation::CloseHandle;
        use windows::Win32::System::Diagnostics::ToolHelp::{
            CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
            TH32CS_SNAPPROCESS,
        };
        use windows::Win32::System::Threading::{
            OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
            PROCESS_QUERY_LIMITED_INFORMATION,
        };

        let Some(file) = path.rsplit('\\').next() else {
            return true;
        };
        let mut name_seen = false;
        let mut path_unknown = false;
        let mut running = false;
        unsafe {
            let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
                // Fail open: keep Windows' answer when the process list is unreadable.
                return true;
            };
            let mut entry = PROCESSENTRY32W::default();
            entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
            if Process32FirstW(snapshot, &mut entry).is_ok() {
                loop {
                    let name = String::from_utf16_lossy(&entry.szExeFile);
                    let name = name.trim_end_matches('\0');
                    if name.eq_ignore_ascii_case(file) {
                        name_seen = true;
                        if let Ok(process) = OpenProcess(
                            PROCESS_QUERY_LIMITED_INFORMATION,
                            false,
                            entry.th32ProcessID,
                        ) {
                            let mut buffer = [0u16; 512];
                            let mut size = buffer.len() as u32;
                            if QueryFullProcessImageNameW(
                                process,
                                PROCESS_NAME_WIN32,
                                PWSTR(buffer.as_mut_ptr()),
                                &mut size,
                            )
                            .is_ok()
                            {
                                let image = String::from_utf16_lossy(&buffer[..size as usize]);
                                if image.eq_ignore_ascii_case(path) {
                                    running = true;
                                }
                            } else {
                                path_unknown = true;
                            }
                            let _ = CloseHandle(process);
                        } else {
                            path_unknown = true;
                        }
                        if running {
                            break;
                        }
                    }
                    if Process32NextW(snapshot, &mut entry).is_err() {
                        break;
                    }
                }
            }
            let _ = CloseHandle(snapshot);
        }
        name_seen && (running || path_unknown)
    }

    /// Returns whether the capability is not denied and which apps are active.
    fn read_capability(capability: &str) -> (bool, Vec<String>) {
        let path = format!("{CONSENT_STORE_ROOT}\\{capability}");
        let Some(root) = open_subkey(HKEY_CURRENT_USER, &path) else {
            return (false, Vec::new());
        };

        // `Value` is "Allow" or "Deny" for the capability as a whole.
        let denied = read_string_value(root.0, "Value")
            .map(|value| value.eq_ignore_ascii_case("Deny"))
            .unwrap_or(false);
        if denied {
            return (true, Vec::new());
        }

        let mut apps = Vec::new();
        for subkey in enumerate_subkeys(root.0) {
            if subkey.eq_ignore_ascii_case("NonPackaged") {
                let Some(non_packaged) = open_subkey(root.0, &subkey) else {
                    continue;
                };
                for app_key in enumerate_subkeys(non_packaged.0) {
                    let Some(entry) = open_subkey(non_packaged.0, &app_key) else {
                        continue;
                    };
                    if key_is_active(entry.0)
                        && process_path_is_running(&desktop_app_path(&app_key))
                    {
                        push_unique(&mut apps, label_for_desktop_app(&app_key));
                    }
                }
            } else if let Some(entry) = open_subkey(root.0, &subkey) {
                if key_is_active(entry.0) {
                    push_unique(&mut apps, label_for_packaged_app(&subkey));
                }
            }
        }
        apps_are_limited(&mut apps);
        (true, apps)
    }

    pub fn read() -> DeviceInfo {
        let (_, microphone_apps) = read_capability("microphone");
        let (_, camera_apps) = read_capability("webcam");
        DeviceInfo {
            microphone: !microphone_apps.is_empty(),
            camera: !camera_apps.is_empty(),
            microphone_apps,
            camera_apps,
            mic_muted: crate::integrations::microphone::is_muted().ok(),
        }
    }
}

#[cfg(windows)]
fn read_device_info() -> DeviceInfo {
    windows_impl::read()
}

#[cfg(not(windows))]
fn read_device_info() -> DeviceInfo {
    DeviceInfo::default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn active_means_started_and_never_stopped() {
        assert!(entry_is_active(Some(10), Some(0)));
        assert!(!entry_is_active(Some(10), Some(11)));
        assert!(!entry_is_active(Some(0), Some(0)));
        assert!(!entry_is_active(None, Some(0)));
        assert!(!entry_is_active(Some(10), None));
    }

    #[test]
    fn desktop_paths_become_executable_names() {
        assert_eq!(
            label_for_desktop_app(r"C:#Program Files#Microsoft#Edge#Application#msedge.exe"),
            "msedge"
        );
        assert_eq!(
            label_for_desktop_app(r"C:#Apps#Zoom#Zoom.exe"),
            "Zoom"
        );
        assert_eq!(label_for_desktop_app(r"C:#Tools#recorder.EXE"), "recorder");
        assert_eq!(label_for_desktop_app("python"), "python");
    }

    #[test]
    fn packaged_names_drop_the_family_hash() {
        assert_eq!(
            label_for_packaged_app("5319275A.WhatsAppDesktop_cv1g1gvanyjgm"),
            "5319275A.WhatsAppDesktop"
        );
        assert_eq!(label_for_packaged_app("OpenAI.Codex_2p2nqsd0c76g0"), "OpenAI.Codex");
    }

    #[test]
    fn app_lists_are_deduplicated_and_capped() {
        let mut apps = Vec::new();
        push_unique(&mut apps, "one".into());
        push_unique(&mut apps, "one".into());
        push_unique(&mut apps, "two".into());
        assert_eq!(apps, vec!["one", "two"]);
        for index in 0..20 {
            push_unique(&mut apps, format!("app{index}"));
        }
        assert_eq!(apps.len(), MAX_REPORTED_APPS);
    }
}
