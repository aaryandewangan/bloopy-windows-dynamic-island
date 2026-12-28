//! Prevents an additional console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use tauri::menu::{CheckMenuItem, Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager, RunEvent, WindowEvent, Wry};

use crate::commands::settings::SETTINGS_EVENT;
use crate::core::config::{load_settings, save_settings, ISLAND_LABEL};
use crate::core::state::AppState;

/// Tray checkbox mirroring `compact_locked`, kept in sync from `island`.
static TRAY_LOCK_ITEM: Mutex<Option<CheckMenuItem<Wry>>> = Mutex::new(None);

mod behavior;
mod commands;
mod core;
mod glass;
mod integrations;
mod island;
mod platform;

pub fn run() {
    // Elevated helper mode launched by the logon scheduled task; it never
    // creates windows or runs the Tauri app.
    if std::env::args().any(|arg| arg == "--fps-helper") {
        integrations::fps::run_helper();
        return;
    }

    // Only one island per signed-in Windows session. A second launch (for
    // example double-clicking the Start menu entry again) exits quietly
    // instead of stacking another Bloop on top of the first.
    if !acquire_single_instance() {
        return;
    }

    tauri::Builder::default()
        // Local-only UI: let the camera and microphone tester panels open the
        // default devices through WebView2 without an extra browser prompt.
        // Every other web permission keeps the platform default.
        .on_permission_request(|_, kind| {
            use tauri::webview::{PermissionKind, PermissionResponse};
            match kind {
                PermissionKind::Microphone | PermissionKind::Camera => PermissionResponse::Allow,
                _ => PermissionResponse::Default,
            }
        })
        .setup(|app| {
            let handle = app.handle().clone();
            let settings = load_settings(&handle);

            // Seed the RNG from the wall clock so every launch has its own
            // spontaneous rhythm; tests use fixed seeds instead.
            let seed = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|elapsed| elapsed.as_nanos() as u64)
                .unwrap_or(0x5EED);
            let initial_hotkey = settings.hotkey.clone();
            let state = Arc::new(AppState::new(settings, seed));
            app.manage(state.clone());

            island::setup(&handle)?;
            app.manage(glass::spawn(&handle)?);
            #[cfg(windows)]
            {
                // Right-click does nothing anywhere: no WebView2 browser menu.
                if let Some(window) = handle.get_webview_window(ISLAND_LABEL) {
                    if let Err(error) = platform::windows::disable_default_context_menus(&window) {
                        eprintln!("failed to disable WebView2 context menus: {error}");
                    }
                }
                platform::native_drop::spawn(&handle);
                platform::hotkey::spawn(&handle, &initial_hotkey);
            }
            setup_tray(&handle)?;
            // A locked pill starts as a click-through overlay right away.
            island::apply_overlay_mode(&handle, &state);
            // WebView2/tao finish styling the window just after setup and can
            // reset the extended style, so re-apply once the window is live.
            let overlay_handle = handle.clone();
            let _ = std::thread::Builder::new()
                .name("bloop-overlay-reapply".into())
                .spawn(move || {
                    for delay in [350_u64, 900, 1800] {
                        std::thread::sleep(Duration::from_millis(delay));
                        let state = overlay_handle.state::<Arc<AppState>>();
                        island::apply_overlay_mode(&overlay_handle, &state);
                    }
                });

            // First tick puts the engine into its resting state right away so
            // the snapshot already contains a command for the first frame.
            behavior::tick(&handle, &state);
            behavior::spawn_ticker(handle.clone(), state.clone());
            integrations::media::spawn_watcher(handle.clone(), state.clone());
            integrations::focus::spawn_watcher(handle.clone(), state.clone());
            integrations::bluetooth::spawn_watcher(handle.clone(), state.clone());
            integrations::network::spawn_watcher(handle.clone(), state.clone());
            integrations::notifications::spawn_watcher(handle.clone(), state.clone());
            commands::clipboard::spawn_watcher(handle.clone());
            integrations::battery::spawn_watcher(handle.clone(), state.clone());
            integrations::hardware::spawn_watcher(handle.clone(), state.clone());
            integrations::game::spawn_watcher(handle.clone(), state.clone());
            integrations::fps::spawn_watcher(handle.clone(), state.clone());
            integrations::devices::spawn_watcher(handle.clone(), state.clone());
            integrations::cursor::spawn_watcher(handle.clone(), state.clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::island::get_snapshot,
            commands::island::interaction,
            commands::island::set_expanded,
            commands::island::set_compact_size,
            commands::island::move_island,
            commands::island::finish_island_move,
            commands::island::reset_island_position,
            commands::island::media_control,
            commands::island::set_mic_muted,
            commands::notifications::open_notification,
            commands::notifications::notification_access_status,
            commands::notifications::request_notification_access,
            commands::notifications::dismiss_notification,
            commands::notifications::clear_notifications,
            commands::notifications::snooze_notification,
            commands::notifications::unsnooze_notification,
            commands::fps::fps_capture_status,
            commands::fps::set_fps_capture,
            commands::glass::set_liquid_glass,
            commands::settings::update_settings,
            commands::focus::focus_status,
            commands::focus::focus_start,
            commands::focus::focus_pause,
            commands::focus::focus_resume,
            commands::focus::focus_reset,
            commands::focus_sound::import_focus_sound,
            commands::focus_sound::load_focus_sound,
            commands::focus_sound::remove_focus_sound,
            commands::store::store_list,
            commands::store::store_add_files,
            commands::store::store_remove,
            commands::store::store_drag_out,
            commands::store::store_save_text,
            commands::convert::store_convert,
            commands::compress::store_compress,
            commands::transfer::store_transfer_start,
            commands::transfer::store_transfer_status,
            commands::transfer::store_transfer_stop,
            commands::clipboard::clipboard_get_text,
            commands::clipboard::clipboard_set_text,
            commands::clipboard::clipboard_list,
            commands::clipboard::clipboard_remove,
            commands::clipboard::clipboard_clear,
            commands::clipboard::clipboard_restore,
            commands::clipboard::clipboard_save_to_shelf,
            commands::clipboard::clipboard_drag_out,
            commands::calendar::open_calendar_url,
            commands::outlook_calendar::outlook_calendar_events,
            commands::extras::audio_outputs,
            commands::extras::set_audio_output,
            commands::extras::radios_status,
            commands::extras::set_radio,
            commands::extras::start_visualizer,
            commands::extras::stop_visualizer,
        ])
        .build(tauri::generate_context!())
        .expect("failed to build Bloop")
        .run(|app, event| {
            if let RunEvent::Ready = event {
                // Applied once the event loop is live, after tauri has finished
                // configuring the window (later style writes would undo it).
                let state = app.state::<Arc<AppState>>();
                island::apply_overlay_mode(app, &state);
            }
            if let RunEvent::Exit = event {
                commands::transfer::stop_all();
                #[cfg(windows)]
                {
                    platform::hotkey::shutdown();
                    platform::native_drop::revoke_all();
                }
            }
            if let RunEvent::WindowEvent {
                label,
                event: WindowEvent::ScaleFactorChanged { .. },
                ..
            } = event
            {
                // Keep the island centered and correctly sized when Windows
                // scaling changes (for example when moved to another monitor).
                if label == ISLAND_LABEL {
                    island::resync(app);
                }
            }
        });
}

/// Takes the per-session single-instance mutex. Returns `false` when another
/// Bloop already holds it; the handle is intentionally kept for process life.
#[cfg(windows)]
fn acquire_single_instance() -> bool {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{CloseHandle, GetLastError, ERROR_ALREADY_EXISTS};
    use windows::Win32::System::Threading::CreateMutexW;

    const MUTEX_NAME: &str = "Local\\Bloop.Island.SingleInstance";
    let wide: Vec<u16> = MUTEX_NAME.encode_utf16().chain(std::iter::once(0)).collect();
    // SAFETY: `wide` is a NUL-terminated UTF-16 string that outlives the call.
    match unsafe { CreateMutexW(None, false, PCWSTR(wide.as_ptr())) } {
        Ok(handle) => {
            let already_exists = unsafe { GetLastError() } == ERROR_ALREADY_EXISTS;
            if already_exists {
                // SAFETY: `handle` was just returned by CreateMutexW.
                unsafe {
                    let _ = CloseHandle(handle);
                }
                false
            } else {
                // Hold the mutex (and its kernel object) until the process ends.
                std::mem::forget(handle);
                true
            }
        }
        // If the mutex cannot be created, let Bloop run rather than refusing.
        Err(_) => true,
    }
}

#[cfg(not(windows))]
fn acquire_single_instance() -> bool {
    true
}

/// A tray icon provides the only way to quit Bloop, since the island window has
/// no title bar and is intentionally not closable.
fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let locked = app
        .state::<Arc<AppState>>()
        .settings
        .lock()
        .unwrap()
        .compact_locked;
    let lock = CheckMenuItem::with_id(
        app,
        "lock_pill",
        "Lock pill (click-through overlay)",
        true,
        locked,
        None::<&str>,
    )?;
    let quit = MenuItem::with_id(app, "quit", "Quit Bloop", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&lock, &quit])?;
    *TRAY_LOCK_ITEM.lock().unwrap() = Some(lock);

    let mut builder = TrayIconBuilder::with_id("bloop")
        .tooltip("Bloop")
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| {
            if event.id() == "quit" {
                app.exit(0);
            } else if event.id() == "lock_pill" {
                toggle_compact_lock(app);
            }
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    builder.build(app)?;
    Ok(())
}

/// Flips the compact-pill lock from the tray menu, persists it, tells the
/// frontend and applies (or clears) click-through immediately.
///
/// The tray is the way back out of a locked pill: while locked the island is a
/// pure overlay, so the pill's own padlock cannot be clicked.
fn toggle_compact_lock(app: &AppHandle) {
    let state = app.state::<Arc<AppState>>();
    let mut next = state.settings.lock().unwrap().clone();
    next.compact_locked = !next.compact_locked;
    let next = next.sanitized();
    if let Err(error) = save_settings(app, &next) {
        eprintln!("failed to save compact lock setting: {error}");
        return;
    }
    *state.settings.lock().unwrap() = next.clone();
    state.engine.lock().unwrap().apply_settings(next.clone());
    let _ = app.emit(SETTINGS_EVENT, &next);
    island::apply_overlay_mode(app, &state);
}

/// Keeps the tray checkbox in sync when the lock is changed from the UI.
pub fn sync_tray_lock(locked: bool) {
    if let Some(item) = TRAY_LOCK_ITEM.lock().unwrap().as_ref() {
        let _ = item.set_checked(locked);
    }
}
