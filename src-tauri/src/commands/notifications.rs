//! Commands for the Notifications page: click a notification to open its app.

use std::path::Path;
use std::process::Command;
use std::sync::Arc;

use tauri::{AppHandle, Emitter, State};

use crate::core::state::AppState;
use crate::integrations::notifications::{toast_id_from_entry, DismissRequest};

/// Extracts a runnable executable path from Win32-style AppUserModelIds such
/// as `{GUID}\C:\Program Files\App\app.exe`, a plain `C:\...\app.exe` path, or
/// `{GUID}\WindowsPowerShell\v1.0\powershell.exe`.
fn exe_from_app_id(app_id: &str) -> Option<String> {
    let lower = app_id.to_ascii_lowercase();
    let end = lower.find(".exe")? + 4;
    let head = &app_id[..end];
    let candidate = if let Some(colon) = head.find(":\\") {
        head[colon.saturating_sub(1)..].to_string()
    } else if let Some(brace) = head.rfind('}') {
        let tail = &head[brace + 1..];
        if tail.starts_with('\\') {
            format!(
                "{}{}",
                std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into()),
                tail
            )
        } else {
            tail.to_string()
        }
    } else {
        head.to_string()
    };
    let candidate = candidate.trim_matches('"').to_string();
    Path::new(&candidate).is_file().then_some(candidate)
}

/// How Bloop will launch the app that posted a notification.
#[derive(Debug, PartialEq, Eq)]
enum Launch {
    /// Run an executable directly (Win32 apps whose AppUserModelId carries a path).
    Exe(String),
    /// Activate a registered AppUserModelId through the AppsFolder shell namespace
    /// (packaged apps and Win32 apps with a Start Menu shortcut).
    ShellApp(String),
}

fn launch_for_app_id(app_id: &str) -> Option<Launch> {
    let app_id = app_id.trim().trim_matches('"');
    if app_id.is_empty() {
        return None;
    }
    if let Some(exe) = exe_from_app_id(app_id) {
        return Some(Launch::Exe(exe));
    }
    // A drive-letter path that is not a real executable is a stale Win32
    // AUMID; the shell namespace cannot resolve it either.
    let bytes = app_id.as_bytes();
    if bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && bytes[2] == b'\\'
    {
        return None;
    }
    // Plain AUMIDs and known-folder-relative Win32 AUMIDs (for example
    // `{1AC14E77-...}\WindowsPowerShell\v1.0\powershell.exe`) both live in
    // the AppsFolder namespace, which Explorer resolves for Bloop.
    Some(Launch::ShellApp(app_id.to_string()))
}

fn open_app(app_id: &str) -> Result<(), String> {
    match launch_for_app_id(app_id) {
        Some(Launch::Exe(exe)) => {
            Command::new(&exe)
                .spawn()
                .map_err(|error| format!("could not open {exe}: {error}"))?;
            Ok(())
        }
        Some(Launch::ShellApp(id)) => {
            Command::new("explorer.exe")
                .arg(format!("shell:AppsFolder\\{id}"))
                .spawn()
                .map_err(|error| format!("could not open {id}: {error}"))?;
            Ok(())
        }
        None => Err("This notification doesn't say which app sent it, so Bloop can't open it.".into()),
    }
}

/// Opens the app that posted the notification with the given id.
#[tauri::command]
pub fn open_notification(state: State<'_, Arc<AppState>>, id: String) -> Result<(), String> {
    let app_id = {
        let list = state
            .notifications
            .lock()
            .map_err(|_| "notification list is unavailable".to_string())?;
        list.iter()
            .find(|entry| entry.id == id)
            .map(|entry| entry.app_id.clone())
            .ok_or_else(|| "That notification is no longer available.".to_string())?
    };
    open_app(&app_id)
}

/// Dismisses one notification from Bloop's list and the Windows Action Center.
/// Returns the remaining list so the page can update immediately.
#[tauri::command]
pub fn dismiss_notification(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    id: String,
) -> Result<Vec<crate::integrations::notifications::NotificationEntry>, String> {
    let toast_id = toast_id_from_entry(&id);
    let remaining = {
        let mut list = state
            .notifications
            .lock()
            .map_err(|_| "notification list is unavailable".to_string())?;
        list.retain(|entry| entry.id != id);
        list.clone()
    };
    if let Ok(mut snoozed) = state.notification_snoozed.lock() {
        snoozed.remove(&id);
    }
    if let Some(toast_id) = toast_id {
        if let Ok(channel) = state.notification_dismiss.lock() {
            if let Some(sender) = channel.as_ref() {
                let _ = sender.send(DismissRequest::One(toast_id));
            }
        }
    }
    let _ = app.emit(crate::integrations::notifications::NOTIFICATIONS_EVENT, &remaining);
    Ok(remaining)
}

/// Dismisses every notification from Bloop's list and the Windows Action Center.
#[tauri::command]
pub fn clear_notifications(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<Vec<crate::integrations::notifications::NotificationEntry>, String> {
    let mut list = state
        .notifications
        .lock()
        .map_err(|_| "notification list is unavailable".to_string())?;
    list.clear();
    let remaining = list.clone();
    drop(list);
    if let Ok(mut snoozed) = state.notification_snoozed.lock() {
        snoozed.clear();
    }
    if let Ok(channel) = state.notification_dismiss.lock() {
        if let Some(sender) = channel.as_ref() {
            let _ = sender.send(DismissRequest::All);
        }
    }
    let _ = app.emit(crate::integrations::notifications::NOTIFICATIONS_EVENT, &remaining);
    Ok(remaining)
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Hides one notification from Bloop's list for `minutes` (1..480) without
/// dismissing it in Windows. Returns the updated list so the page can update.
#[tauri::command]
pub fn snooze_notification(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    id: String,
    minutes: u32,
) -> Result<Vec<crate::integrations::notifications::NotificationEntry>, String> {
    let until = now_ms().saturating_add(u64::from(minutes.clamp(1, 480)) * 60_000);
    let remaining = {
        let mut list = state
            .notifications
            .lock()
            .map_err(|_| "notification list is unavailable".to_string())?;
        let entry = list
            .iter_mut()
            .find(|entry| entry.id == id)
            .ok_or_else(|| "That notification is no longer available.".to_string())?;
        entry.snoozed_until_ms = until;
        list.clone()
    };
    if let Ok(mut snoozed) = state.notification_snoozed.lock() {
        snoozed.insert(id, until);
    }
    let _ = app.emit(crate::integrations::notifications::NOTIFICATIONS_EVENT, &remaining);
    Ok(remaining)
}

/// Brings a snoozed notification back to the active list immediately.
#[tauri::command]
pub fn unsnooze_notification(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    id: String,
) -> Result<Vec<crate::integrations::notifications::NotificationEntry>, String> {
    let remaining = {
        let mut list = state
            .notifications
            .lock()
            .map_err(|_| "notification list is unavailable".to_string())?;
        if let Some(entry) = list.iter_mut().find(|entry| entry.id == id) {
            entry.snoozed_until_ms = 0;
        }
        list.clone()
    };
    if let Ok(mut snoozed) = state.notification_snoozed.lock() {
        snoozed.remove(&id);
    }
    let _ = app.emit(crate::integrations::notifications::NOTIFICATIONS_EVENT, &remaining);
    Ok(remaining)
}

/// Current Windows notification-access state for onboarding and Settings:
/// `allowed`, `denied`, `unspecified` or `unavailable`.
#[tauri::command]
pub fn notification_access_status() -> String {
    crate::integrations::notifications::access_status().to_string()
}

/// Asks Windows for notification access (shows the consent prompt). Run on a
/// worker because WinRT waits for the user's answer.
#[tauri::command]
pub async fn request_notification_access() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(|| {
        crate::integrations::notifications::request_access().to_string()
    })
    .await
    .map_err(|error| format!("notification access task failed: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plain_aumids_activate_through_apps_folder() {
        assert_eq!(
            launch_for_app_id("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"),
            Some(Launch::ShellApp(
                "SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify".into()
            ))
        );
        assert_eq!(
            launch_for_app_id("com.squirrel.Discord.Discord"),
            Some(Launch::ShellApp("com.squirrel.Discord.Discord".into()))
        );
    }

    #[test]
    fn path_styled_aumids_launch_the_executable() {
        let notepad = format!("{}\\System32\\notepad.exe", std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into()));
        assert_eq!(
            launch_for_app_id(&format!("{{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}}\\{notepad}")),
            Some(Launch::Exe(notepad.clone()))
        );
        assert_eq!(launch_for_app_id(&notepad), Some(Launch::Exe(notepad)));
    }

    #[test]
    fn missing_or_unusable_ids_are_rejected() {
        assert_eq!(launch_for_app_id(""), None);
        assert_eq!(launch_for_app_id("   "), None);
        assert_eq!(launch_for_app_id("C:\\does\\not\\exist\\app.exe"), None);
        assert_eq!(launch_for_app_id("\"D:\\missing\\app.exe\""), None);
    }

    #[test]
    fn known_folder_relative_aumids_go_through_the_shell() {
        let id = "{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe";
        if exe_from_app_id(id).is_none() {
            assert_eq!(launch_for_app_id(id), Some(Launch::ShellApp(id.into())));
        }
    }
}
