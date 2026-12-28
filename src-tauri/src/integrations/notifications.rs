//! Windows notification listener integration.
//!
//! Windows only lets an app read other apps' toast notifications through the
//! WinRT `UserNotificationListener` API, and only when the app has a package
//! identity and the user has granted notification access. Bloop detects both
//! at runtime: when identity or access is missing the watcher stays quiet and
//! Bloop keeps running as usual, just without notification reactions.
//!
//! The API is pull-based, so the watcher polls the Action Center every two
//! seconds on a dedicated MTA thread. Notifications that were already waiting
//! when Bloop started are recorded silently; only notifications that show up
//! while Bloop is running reach the behavior engine and the UI.

use std::collections::{HashMap, HashSet};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::sync::Arc;
use std::thread;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::core::events::ActivityEvent;
use crate::core::state::AppState;
use crate::behavior;

/// Event name carrying a [`NotificationInfo`] snapshot to the frontend.
pub const NOTIFICATION_EVENT: &str = "bloop://notification";
/// Event name carrying the full notification list to the frontend.
pub const NOTIFICATIONS_EVENT: &str = "bloop://notifications";

/// One notification shown on Bloop's Notifications page.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct NotificationEntry {
    /// Stable id built from the Action Center toast id and creation time.
    pub id: String,
    /// Windows AppUserModelId of the app that posted it, when available.
    pub app_id: String,
    pub app: String,
    pub title: String,
    pub body: String,
    /// PNG data URL of the app icon; empty when Windows did not expose one.
    #[serde(default)]
    pub logo: String,
    /// UNIX epoch milliseconds; 0 when Windows did not report a time.
    pub created_at_ms: u64,
    /// UNIX epoch milliseconds until which Bloop hides this notification, or
    /// 0 when it is not snoozed. Snoozing never removes it from Windows.
    #[serde(default)]
    pub snoozed_until_ms: u64,
}

/// Maximum notifications kept for the Notifications page.
pub const MAX_NOTIFICATIONS: usize = 40;

/// A request from the Notifications page to remove toasts from the Windows
/// Action Center (and therefore from Bloop's list).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DismissRequest {
    /// Dismiss one toast by its Windows notification id.
    One(u32),
    /// Dismiss every toast.
    All,
}

/// Extracts the Windows notification id from a [`NotificationEntry::id`]
/// (`"<toast id>:<creation ticks>"`).
#[cfg_attr(not(windows), allow(dead_code))]
pub fn toast_id_from_entry(id: &str) -> Option<u32> {
    id.split(':').next()?.trim().parse::<u32>().ok()
}

const POLL_INTERVAL: Duration = Duration::from_secs(2);
/// How often access is re-checked while the user has not (yet) allowed it.
/// Access can be granted in Windows Settings without restarting Bloop.
const ACCESS_RECHECK_INTERVAL: Duration = Duration::from_secs(5);

/// Text content of a notification that just arrived.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct NotificationInfo {
    /// Display name of the app that posted the notification.
    pub app: String,
    /// First line of the toast (usually the sender or heading).
    pub title: String,
    /// Any further lines of the toast, joined with newlines.
    pub body: String,
    /// PNG data URL of the app icon; empty when Windows did not expose one.
    #[serde(default)]
    pub logo: String,
}

/// Notification access state: `allowed`, `denied`, `unspecified` or `unavailable`.
pub fn access_status() -> &'static str {
    #[cfg(windows)]
    {
        super::init_winrt();
        use windows::UI::Notifications::Management::{
            UserNotificationListener, UserNotificationListenerAccessStatus as Access,
        };
        let Ok(listener) = UserNotificationListener::Current() else {
            return "unavailable";
        };
        map_access(listener.GetAccessStatus().unwrap_or(Access::Unspecified))
    }
    #[cfg(not(windows))]
    {
        "unavailable"
    }
}

#[cfg(windows)]
fn map_access(status: windows::UI::Notifications::Management::UserNotificationListenerAccessStatus) -> &'static str {
    use windows::UI::Notifications::Management::UserNotificationListenerAccessStatus as Access;
    match status {
        Access::Allowed => "allowed",
        Access::Denied => "denied",
        _ => "unspecified",
    }
}

/// Shows the Windows notification-access prompt. Only called from an explicit
/// user action (onboarding or Settings), never on launch.
pub fn request_access() -> &'static str {
    #[cfg(windows)]
    {
        super::init_winrt();
        use windows::UI::Notifications::Management::{
            UserNotificationListener, UserNotificationListenerAccessStatus as Access,
        };
        let Ok(listener) = UserNotificationListener::Current() else {
            return "unavailable";
        };
        let status = listener.GetAccessStatus().unwrap_or(Access::Unspecified);
        let status = if status == Access::Unspecified {
            listener
                .RequestAccessAsync()
                .and_then(|operation| operation.join())
                .unwrap_or(Access::Unspecified)
        } else {
            status
        };
        map_access(status)
    }
    #[cfg(not(windows))]
    {
        "unavailable"
    }
}

/// Starts the background thread that watches for new Windows notifications.
pub fn spawn_watcher(app: AppHandle, state: Arc<AppState>) {
    let (dismiss_tx, dismiss_rx) = mpsc::channel::<DismissRequest>();
    *state.notification_dismiss.lock().unwrap() = Some(dismiss_tx);
    let result = thread::Builder::new()
        .name("bloop-notifications".into())
        .spawn(move || {
            #[cfg(windows)]
            {
                super::init_winrt();
                run_windows(app, state, dismiss_rx);
            }
            #[cfg(not(windows))]
            {
                let _ = (app, state, dismiss_rx);
            }
        });

    if let Err(error) = result {
        eprintln!("failed to start notification watcher: {error}");
    }
}

/// One toast read from the Action Center.
#[cfg_attr(not(windows), allow(dead_code))]
#[derive(Debug, Clone, PartialEq, Eq)]
struct Toast {
    id: u32,
    /// WinRT `DateTime` ticks (100 ns units); higher means newer.
    creation_time: i64,
    app_id: String,
    info: NotificationInfo,
}

/// Returns the newest toast that was not present in the previous poll.
///
/// Notifications are matched by id and creation time: ids are only unique
/// among the notifications currently in the Action Center, so Windows may
/// reuse an id once the previous toast is gone. `seen` is replaced by the
/// current keys after every poll rather than accumulating forever.
#[cfg_attr(not(windows), allow(dead_code))]
fn newest_unseen<'a>(seen: &HashSet<(u32, i64)>, current: &'a [Toast]) -> Option<&'a Toast> {
    current
        .iter()
        .filter(|toast| !seen.contains(&(toast.id, toast.creation_time)))
        .max_by_key(|toast| toast.creation_time)
}

#[cfg_attr(not(windows), allow(dead_code))]
fn toast_keys(toasts: &[Toast]) -> HashSet<(u32, i64)> {
    toasts
        .iter()
        .map(|toast| (toast.id, toast.creation_time))
        .collect()
}

/// WinRT `DateTime` ticks are 100 ns units since 1601-01-01 UTC.
const UNIX_EPOCH_TICKS: i64 = 11_644_473_600_000 * 10_000;

/// Converts one toast into the list entry shown on the Notifications page.
fn entry_from_toast(toast: &Toast) -> NotificationEntry {
    let unix_ms = (toast.creation_time - UNIX_EPOCH_TICKS) / 10_000;
    NotificationEntry {
        id: format!("{}:{}", toast.id, toast.creation_time),
        app_id: toast.app_id.clone(),
        app: toast.info.app.clone(),
        title: toast.info.title.clone(),
        body: toast.info.body.clone(),
        logo: toast.info.logo.clone(),
        created_at_ms: unix_ms.max(0) as u64,
        snoozed_until_ms: 0,
    }
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Applies active snoozes to freshly read entries and drops expired or
/// orphaned snoozes. Snoozed entries stay in the list (newest-first) marked
/// with `snoozed_until_ms`; the UI separates them.
fn apply_snoozes(
    mut entries: Vec<NotificationEntry>,
    snoozed: &mut std::collections::BTreeMap<String, u64>,
    now: u64,
) -> Vec<NotificationEntry> {
    let present: HashSet<String> = entries.iter().map(|entry| entry.id.clone()).collect();
    snoozed.retain(|id, until| *until > now && present.contains(id));
    for entry in &mut entries {
        entry.snoozed_until_ms = snoozed.get(&entry.id).copied().unwrap_or(0);
    }
    entries
}

/// Builds the newest-first notification list, capped at [`MAX_NOTIFICATIONS`].
fn notification_entries(toasts: &[Toast]) -> Vec<NotificationEntry> {
    let mut sorted: Vec<&Toast> = toasts.iter().collect();
    sorted.sort_by(|a, b| b.creation_time.cmp(&a.creation_time));
    sorted
        .into_iter()
        .take(MAX_NOTIFICATIONS)
        .map(entry_from_toast)
        .collect()
}

/// Waits up to `timeout` for the next dismiss request, returning one request
/// at a time so a burst of clicks is applied in order.
#[cfg_attr(not(windows), allow(dead_code))]
fn wait_for_dismiss(rx: &Receiver<DismissRequest>, timeout: Duration) -> Option<DismissRequest> {
    match rx.recv_timeout(timeout) {
        Ok(request) => Some(request),
        Err(RecvTimeoutError::Timeout) | Err(RecvTimeoutError::Disconnected) => None,
    }
}

/// Applies every pending dismiss request to the Action Center.
#[cfg(windows)]
fn apply_dismiss_requests(
    listener: &windows::UI::Notifications::Management::UserNotificationListener,
    first: DismissRequest,
    rx: &Receiver<DismissRequest>,
) {
    let mut pending = vec![first];
    while let Ok(next) = rx.try_recv() {
        pending.push(next);
    }
    for request in pending {
        let result = match request {
            DismissRequest::One(id) => listener.RemoveNotification(id),
            DismissRequest::All => listener.ClearNotifications(),
        };
        if let Err(error) = result {
            eprintln!("notifications: could not dismiss: {error}");
        }
    }
}

#[cfg(windows)]
fn run_windows(app: AppHandle, state: Arc<AppState>, dismiss_rx: Receiver<DismissRequest>) {
    use windows::UI::Notifications::Management::{
        UserNotificationListener, UserNotificationListenerAccessStatus as Access,
    };

    // Without package identity `Current` fails. There is nothing to retry:
    // identity is fixed for the lifetime of the process.
    let Ok(listener) = UserNotificationListener::Current() else {
        eprintln!(
            "notifications: off (Bloop has no app identity here; register it with notifications-setup.cmd)"
        );
        return;
    };

    let mut reported: Option<u8> = None;
    let mut seen: Option<HashSet<(u32, i64)>> = None;
    let mut last_published: Vec<NotificationEntry> = Vec::new();
    let mut logo_cache: HashMap<String, String> = HashMap::new();

    loop {
        let status = listener
            .GetAccessStatus()
            .unwrap_or(Access::Unspecified);

        /*
         * Access is requested only from the explicit "Enable notifications"
         * action (onboarding or Settings) via `request_access`; Bloop never
         * pops a consent dialog on its own.
         */

        if status != Access::Allowed {
            let code = status.0 as u8;
            if reported != Some(code) {
                reported = Some(code);
                let reason = if status == Access::Denied {
                    "denied in Windows Settings"
                } else {
                    "waiting for notification access"
                };
                eprintln!("notifications: off ({reason})");
            }
            while dismiss_rx.try_recv().is_ok() {}
            thread::sleep(ACCESS_RECHECK_INTERVAL);
            continue;
        }

        if reported != Some(Access::Allowed.0 as u8) {
            reported = Some(Access::Allowed.0 as u8);
            eprintln!("notifications: listening");
        }

        if let Ok(first) = dismiss_rx.try_recv() {
            apply_dismiss_requests(&listener, first, &dismiss_rx);
        }

        match read_toasts(&listener, &mut logo_cache) {
            Ok(current) => {
                if let Some(previous_keys) = &seen {
                    if let Some(newest) = newest_unseen(previous_keys, &current) {
                        let info = newest.info.clone();
                        *state.notification.lock().unwrap() = info.clone();
                        let _ = app.emit(NOTIFICATION_EVENT, &info);
                        behavior::dispatch(
                            &app,
                            &state,
                            ActivityEvent::NotificationReceived {
                                app: info.app,
                                title: info.title,
                            },
                        );
                    }
                }
                seen = Some(toast_keys(&current));
                let entries = notification_entries(&current);
                let entries = {
                    let mut snoozed = state.notification_snoozed.lock().unwrap();
                    apply_snoozes(entries, &mut snoozed, now_ms())
                };
                if entries != last_published {
                    *state.notifications.lock().unwrap() = entries.clone();
                    let _ = app.emit(NOTIFICATIONS_EVENT, &entries);
                    last_published = entries;
                }
            }
            Err(error) => {
                eprintln!("notifications: could not read notifications: {error}");
            }
        }

        // Sleep until the next poll or until the UI asks to dismiss something,
        // so dismissed notifications disappear from the Action Center at once.
        let _ = wait_for_dismiss(&dismiss_rx, POLL_INTERVAL);
    }
}

/// Reads every toast currently in the Action Center.
#[cfg(windows)]
fn read_toasts(
    listener: &windows::UI::Notifications::Management::UserNotificationListener,
    logo_cache: &mut HashMap<String, String>,
) -> windows::core::Result<Vec<Toast>> {
    use windows::UI::Notifications::NotificationKinds;

    let notifications = listener
        .GetNotificationsAsync(NotificationKinds::Toast)?
        .join()?;

    let mut toasts = Vec::new();
    let count = notifications.Size().unwrap_or(0);
    for index in 0..count {
        let Ok(notification) = notifications.GetAt(index) else {
            continue;
        };
        let Ok(id) = notification.Id() else {
            continue;
        };
        let creation_time = notification
            .CreationTime()
            .map(|time| time.UniversalTime)
            .unwrap_or(0);
        let app_info = notification.AppInfo().ok();
        // `AppUserModelId` holds the real AUMID (e.g. `ai.opencode.desktop` or a
        // path-style Win32 id); `Id` is usually empty on Windows 11.
        let app_id = match &app_info {
            Some(app) => {
                let aumid = app
                    .AppUserModelId()
                    .map(|id| id.to_string_lossy().trim().to_string())
                    .unwrap_or_default();
                if aumid.is_empty() {
                    app.Id()
                        .map(|id| id.to_string_lossy().trim().to_string())
                        .unwrap_or_default()
                } else {
                    aumid
                }
            }
            None => String::new(),
        };
        let Some(mut info) = read_toast_text(&notification, app_info.as_ref()) else {
            continue;
        };
        let cache_key = if app_id.is_empty() {
            format!("name:{}", info.app)
        } else {
            app_id.clone()
        };
        info.logo = match logo_cache.get(&cache_key) {
            Some(cached) => cached.clone(),
            None => {
                let logo = super::app_logo::resolve_logo(app_info.as_ref(), &app_id, &info.app);
                // Cache misses and empty results too: a missing icon should not
                // be re-queried every two seconds per toast.
                if logo_cache.len() >= 128 {
                    logo_cache.clear();
                }
                logo_cache.insert(cache_key, logo.clone());
                logo
            }
        };
        toasts.push(Toast {
            id,
            creation_time,
            app_id,
            info,
        });
    }
    Ok(toasts)
}

/// Prettifies an app id when its display name is unavailable.
///
/// Classic Win32 toasts often report an AppUserModelId such as
/// `{1AC14E77-...}\WindowsPowerShell\v1.0\powershell.exe`; the executable name
/// at the end is far more useful than the whole id. Other ids (for example
/// package family names) are returned unchanged.
#[cfg_attr(not(windows), allow(dead_code))]
fn friendly_app_id(id: &str) -> String {
    let id = id.trim();
    let tail = id.rsplit('\\').next().unwrap_or(id);
    let tail = tail
        .strip_suffix(".exe")
        .or_else(|| tail.strip_suffix(".EXE"))
        .unwrap_or(tail);
    tail.trim().to_string()
}

/// Extracts the app name and text lines from one toast.
#[cfg(windows)]
fn read_toast_text(
    notification: &windows::UI::Notifications::UserNotification,
    app_info: Option<&windows::ApplicationModel::AppInfo>,
) -> Option<NotificationInfo> {
    use windows::UI::Notifications::KnownNotificationBindings;

    let app = app_info
        .and_then(|app_info| {
            let display_name = app_info
                .DisplayInfo()
                .ok()
                .and_then(|display| display.DisplayName().ok())
                .map(|name| name.to_string_lossy().trim().to_string())
                .filter(|name| !name.is_empty());
            display_name.or_else(|| {
                app_info
                    .Id()
                    .ok()
                    .map(|id| friendly_app_id(&id.to_string_lossy()))
                    .filter(|id| !id.is_empty())
            })
        })
        .unwrap_or_else(|| "Notification".to_string());

    let visual = notification.Notification().ok()?.Visual().ok()?;

    // Modern toasts use the generic template. Older Win32 toasts may still
    // use the legacy text templates, so fall back to those if needed.
    let templates = [
        KnownNotificationBindings::ToastGeneric().ok(),
        Some("ToastText02".into()),
        Some("ToastText01".into()),
    ];

    let mut texts: Vec<String> = Vec::new();
    for template in templates.into_iter().flatten() {
        let Ok(binding) = visual.GetBinding(&template) else {
            continue;
        };
        let Ok(elements) = binding.GetTextElements() else {
            continue;
        };
        let count = elements.Size().unwrap_or(0);
        for index in 0..count {
            if let Ok(text) = elements.GetAt(index).and_then(|element| element.Text()) {
                let text = text.to_string_lossy().trim().to_string();
                if !text.is_empty() {
                    texts.push(text);
                }
            }
        }
        if !texts.is_empty() {
            break;
        }
    }

    let mut lines = texts.into_iter();
    let title = lines.next().unwrap_or_default();
    let body = lines.collect::<Vec<_>>().join("\n");

    Some(NotificationInfo {
        app,
        title,
        body,
        logo: String::new(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn toast(id: u32, creation_time: i64, title: &str) -> Toast {
        Toast {
            id,
            creation_time,
            app_id: String::new(),
            info: NotificationInfo {
                app: "Some App".into(),
                title: title.into(),
                body: String::new(),
                logo: String::new(),
            },
        }
    }

    fn ids(list: &[Toast]) -> HashSet<(u32, i64)> {
        toast_keys(list)
    }

    #[test]
    fn entries_are_newest_first_and_capped() {
        let mut list: Vec<Toast> = (0..MAX_NOTIFICATIONS as u32 + 5)
            .map(|i| toast(i, UNIX_EPOCH_TICKS + (i as i64) * 10_000_000, &format!("t{i}")))
            .collect();
        list.reverse();
        let entries = notification_entries(&list);
        assert_eq!(entries.len(), MAX_NOTIFICATIONS);
        assert_eq!(entries[0].title, format!("t{}", MAX_NOTIFICATIONS + 4));
        assert_eq!(entries[0].created_at_ms, (MAX_NOTIFICATIONS as u64 + 4) * 1000);
        assert!(entries[0].id.starts_with(&format!("{}:", MAX_NOTIFICATIONS + 4)));
    }

    #[test]
    fn newest_unseen_toast_is_selected() {
        let current = vec![toast(1, 10, "old"), toast(3, 30, "newest"), toast(2, 20, "middle")];
        let seen: HashSet<(u32, i64)> = [(1, 10), (2, 20)].into_iter().collect();

        let picked = newest_unseen(&seen, &current).unwrap();
        assert_eq!(picked.id, 3);
        assert_eq!(picked.info.title, "newest");
    }

    #[test]
    fn nothing_is_new_when_every_toast_was_seen() {
        let current = vec![toast(1, 10, "a"), toast(2, 20, "b")];
        let seen = ids(&current);
        assert!(newest_unseen(&seen, &current).is_none());
    }

    #[test]
    fn first_batch_is_silent_when_seen_is_seeded_from_it() {
        let current = vec![toast(1, 10, "already there"), toast(2, 20, "also there")];
        assert!(newest_unseen(&ids(&current), &current).is_none());
    }

    #[test]
    fn reused_id_with_new_creation_time_counts_as_new() {
        // The previous poll held ids 1 and 2. Notification 2 was dismissed and
        // a new notification later reused id 2 with a newer creation time;
        // only the new one is fresh.
        let previous = ids(&[toast(1, 10, "old"), toast(2, 20, "gone")]);
        let current = vec![toast(1, 10, "old"), toast(2, 50, "reused id")];
        let picked = newest_unseen(&previous, &current).unwrap();
        assert_eq!(picked.id, 2);
        assert_eq!(picked.info.title, "reused id");
    }

    #[test]
    fn empty_action_center_has_nothing_new() {
        let previous: HashSet<(u32, i64)> = [(1, 10)].into_iter().collect();
        assert!(newest_unseen(&previous, &[]).is_none());
    }

    #[test]
    fn entry_ids_map_back_to_toast_ids() {
        assert_eq!(toast_id_from_entry("42:133801234567890000"), Some(42));
        assert_eq!(toast_id_from_entry("7:1"), Some(7));
        assert_eq!(toast_id_from_entry("nope"), None);
        assert_eq!(toast_id_from_entry(":12"), None);
    }

    #[test]
    fn dismiss_requests_are_taken_one_at_a_time() {
        let (tx, rx) = mpsc::channel();
        tx.send(DismissRequest::One(3)).unwrap();
        tx.send(DismissRequest::All).unwrap();
        assert_eq!(wait_for_dismiss(&rx, Duration::from_millis(1)), Some(DismissRequest::One(3)));
        assert_eq!(wait_for_dismiss(&rx, Duration::from_millis(1)), Some(DismissRequest::All));
        assert_eq!(wait_for_dismiss(&rx, Duration::from_millis(1)), None);
    }

    #[test]
    fn snoozed_entries_are_marked_until_expiry() {
        let mut snoozed = std::collections::BTreeMap::new();
        snoozed.insert("1:10".to_string(), 5_000);
        snoozed.insert("2:20".to_string(), 500); // already expired
        snoozed.insert("gone:30".to_string(), 9_000); // no longer in the list
        let entries = vec![
            NotificationEntry { id: "1:10".into(), title: "one".into(), ..Default::default() },
            NotificationEntry { id: "2:20".into(), title: "two".into(), ..Default::default() },
        ];
        let out = apply_snoozes(entries, &mut snoozed, 1_000);
        assert_eq!(out[0].snoozed_until_ms, 5_000);
        assert_eq!(out[1].snoozed_until_ms, 0);
        assert_eq!(snoozed.len(), 1);
        assert!(snoozed.contains_key("1:10"));
        // Once the snooze passes the entry becomes active again and is pruned.
        let out = apply_snoozes(out, &mut snoozed, 6_000);
        assert_eq!(out[0].snoozed_until_ms, 0);
        assert!(snoozed.is_empty());
    }

    #[test]
    fn app_ids_become_readable() {
        assert_eq!(
            friendly_app_id(r"{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe"),
            "powershell"
        );
        assert_eq!(friendly_app_id("Some.App_hash"), "Some.App_hash");
        assert_eq!(friendly_app_id("  "), "");
    }
}
