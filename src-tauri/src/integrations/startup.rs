//! Launch-at-sign-in registration.
//!
//! Bloop supports two mechanisms and picks whichever applies to how it is
//! installed:
//!
//! * Packaged (MSIX / Microsoft Store): the package manifest declares a
//!   `windows.startupTask` extension with the task id below. Windows owns the
//!   entry (it shows up under Settings > Apps > Startup and Task Manager >
//!   Startup apps, where the user can also turn it off) and the WinRT
//!   `StartupTask` API enables or disables it.
//! * Portable executable and local sparse-identity builds: the per-user
//!   `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` value `Bloop` points
//!   at the running executable, so no administrator rights are needed and the
//!   entry is easy to inspect or remove with Task Manager or `regedit`.
//!
//! The WinRT calls run on a short-lived MTA thread so they never block the
//! UI thread or deadlock in a single-threaded apartment.

#[cfg(windows)]
const STARTUP_TASK_ID: &str = "BloopStartup";

#[cfg(windows)]
const DISABLED_BY_USER: &str =
    "Windows startup is turned off for Bloop. Turn it on in Settings > Apps > Startup or Task Manager > Startup apps.";
#[cfg(windows)]
const DISABLED_BY_POLICY: &str = "Startup is blocked by a system policy on this PC.";

#[cfg(windows)]
const RUN_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
#[cfg(windows)]
const VALUE_NAME: &str = "Bloop";

/// Adds or removes the startup entry for the running executable.
#[cfg(windows)]
pub fn set_enabled(enabled: bool) -> Result<(), String> {
    match set_startup_task(enabled) {
        Some(result) => result,
        None => set_run_key(enabled),
    }
}

/// Tries the packaged `StartupTask` API.
///
/// Returns `None` when this build has no startup task (no package identity, or
/// a manifest without the `windows.startupTask` extension), telling the caller
/// to fall back to the Run key.
#[cfg(windows)]
fn set_startup_task(enabled: bool) -> Option<Result<(), String>> {
    let worker = std::thread::Builder::new()
        .name("bloop-startup".into())
        .spawn(move || {
            crate::integrations::init_winrt();
            startup_task_windows(enabled)
        });

    match worker {
        Ok(handle) => handle
            .join()
            .unwrap_or_else(|_| Some(Err("the startup helper thread panicked".into()))),
        Err(error) => Some(Err(format!("could not start the startup helper thread: {error}"))),
    }
}

#[cfg(windows)]
fn startup_task_windows(enabled: bool) -> Option<Result<(), String>> {
    use windows::ApplicationModel::{StartupTask, StartupTaskState as State};
    use windows::core::HSTRING;

    let task_id = HSTRING::from(STARTUP_TASK_ID);
    let task = match StartupTask::GetAsync(&task_id).and_then(|operation| operation.join()) {
        Ok(task) => task,
        // No package identity, or the manifest has no startup task with this id.
        Err(_) => return None,
    };

    if !enabled {
        return Some(
            task.Disable()
                .map_err(|error| format!("could not disable startup: {error}")),
        );
    }

    match task.State().unwrap_or(State::Disabled) {
        State::Enabled | State::EnabledByPolicy => return Some(Ok(())),
        State::DisabledByUser => return Some(Err(DISABLED_BY_USER.into())),
        State::DisabledByPolicy => return Some(Err(DISABLED_BY_POLICY.into())),
        _ => {}
    }

    // Packaged desktop apps do not get a consent dialog here; the task simply
    // turns on unless the user or a policy has disabled it.
    match task.RequestEnableAsync().and_then(|operation| operation.join()) {
        Ok(State::Enabled) | Ok(State::EnabledByPolicy) => Some(Ok(())),
        Ok(State::DisabledByUser) => Some(Err(DISABLED_BY_USER.into())),
        Ok(State::DisabledByPolicy) => Some(Err(DISABLED_BY_POLICY.into())),
        Ok(_) => Some(Err("Windows did not enable startup for Bloop".into())),
        Err(error) => Some(Err(format!("could not enable startup: {error}"))),
    }
}

/// Reconciles the saved `launch_on_startup` preference with Windows' real
/// `StartupTask` state at launch.
///
/// Returns `None` when this build has no packaged startup task (portable
/// builds), otherwise `Some(effective)` where `effective` is what Windows
/// actually has enabled after reconciliation:
///
/// * Windows has the task on -> `true` (even if settings said false, for
///   example after the user enabled Bloop in Task Manager > Startup apps).
/// * Windows has it off and settings want it on, and the off state is the
///   plain `Disabled` state (a fresh Store install with settings carried over
///   from a portable copy) -> requests enable and reports the result.
/// * Windows disabled it by user or policy -> `false`; the saved preference is
///   corrected so the Settings toggle matches reality.
#[cfg(windows)]
pub fn reconcile_packaged_startup(desired: bool) -> Option<bool> {
    let worker = std::thread::Builder::new()
        .name("bloop-startup-sync".into())
        .spawn(move || {
            crate::integrations::init_winrt();
            reconcile_startup_task_windows(desired)
        })
        .ok()?;
    worker.join().ok().flatten()
}

#[cfg(windows)]
fn reconcile_startup_task_windows(desired: bool) -> Option<bool> {
    use windows::ApplicationModel::{StartupTask, StartupTaskState as State};
    use windows::core::HSTRING;

    let task_id = HSTRING::from(STARTUP_TASK_ID);
    let task = StartupTask::GetAsync(&task_id).ok()?.join().ok()?;
    let state = task.State().ok()?;

    if matches!(state, State::Enabled | State::EnabledByPolicy) {
        return Some(true);
    }
    if !desired {
        return Some(false);
    }
    match state {
        State::Disabled => match task.RequestEnableAsync().and_then(|operation| operation.join()) {
            Ok(State::Enabled) | Ok(State::EnabledByPolicy) => Some(true),
            _ => Some(false),
        },
        State::DisabledByUser | State::DisabledByPolicy => Some(false),
        _ => Some(false),
    }
}

#[cfg(not(windows))]
pub fn reconcile_packaged_startup(_desired: bool) -> Option<bool> {
    None
}

/// Store launches use the packaged `BloopStartup` task, so any `Bloop` value
/// under the per-user `Run` key belongs to a portable copy that could race the
/// Store build at sign-in. Remove it once a Store build starts.
#[cfg(windows)]
pub fn remove_portable_run_entry() {
    match reg(&["delete", RUN_KEY, "/v", VALUE_NAME, "/f"]) {
        Ok(()) => {}
        // Not present is the normal case on a clean Store install.
        Err(message) if message.to_lowercase().contains("unable to find") => {}
        Err(message) => eprintln!("could not remove the portable startup entry: {message}"),
    }
}

#[cfg(not(windows))]
pub fn remove_portable_run_entry() {}

/// Writes or removes the `Bloop` value under the per-user `Run` key.
#[cfg(windows)]
fn set_run_key(enabled: bool) -> Result<(), String> {
    if enabled {
        let exe = std::env::current_exe()
            .map_err(|error| format!("could not locate the Bloop executable: {error}"))?;
        let quoted = format!("\"{}\"", exe.display());
        reg(&[
            "add", RUN_KEY, "/v", VALUE_NAME, "/t", "REG_SZ", "/d", &quoted, "/f",
        ])
    } else {
        match reg(&["delete", RUN_KEY, "/v", VALUE_NAME, "/f"]) {
            Ok(()) => Ok(()),
            // Removing a value that does not exist already means "disabled".
            Err(message) if message.to_lowercase().contains("unable to find") => Ok(()),
            Err(message) => Err(format!("could not remove the startup entry: {message}")),
        }
    }
}

#[cfg(windows)]
fn reg(args: &[&str]) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;

    // CREATE_NO_WINDOW: don't flash a console window while editing the key.
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let output = Command::new("reg")
        .args(args)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|error| format!("could not run reg.exe: {error}"))?;

    if output.status.success() {
        Ok(())
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        Err(if stderr.is_empty() { stdout } else { stderr })
    }
}

#[cfg(not(windows))]
pub fn set_enabled(_enabled: bool) -> Result<(), String> {
    Ok(())
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn unpackaged_runs_have_no_startup_task_and_fall_back_to_the_run_key() {
        // `cargo test` binaries are not packaged, so the WinRT startup task
        // does not exist and the Run-key fallback is used instead.
        assert!(set_startup_task(true).is_none());
        assert!(set_startup_task(false).is_none());
    }
}
