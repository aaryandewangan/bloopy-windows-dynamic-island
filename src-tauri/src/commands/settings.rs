//! Commands for persistent user preferences.

use std::sync::Arc;

use tauri::{AppHandle, State};

use crate::core::config::{save_settings, BloopSettings};
use crate::core::state::AppState;
use crate::integrations::startup;

/// Event name carrying updated [`BloopSettings`] changed outside the UI (tray).
pub const SETTINGS_EVENT: &str = "bloop://settings";

/// Validates, persists and applies new settings. Returns the sanitized
/// settings that were actually stored, so the UI can show the real values even
/// if it sent something out of range.
#[tauri::command]
pub fn update_settings(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    settings: BloopSettings,
) -> Result<BloopSettings, String> {
    let next = settings.sanitized();
    let previous = state.settings.lock().unwrap().clone();

    let startup_changed = next.launch_on_startup != previous.launch_on_startup;
    if startup_changed {
        startup::set_enabled(next.launch_on_startup)?;
    }
    let previous_anchor = crate::island::anchor_from_settings(&previous);
    let next_anchor = crate::island::anchor_from_settings(&next);

    if let Err(error) = save_settings(&app, &next) {
        // Keep the registry entry in sync with the settings that are actually
        // stored if writing the settings file failed.
        if startup_changed {
            let _ = startup::set_enabled(previous.launch_on_startup);
        }
        return Err(error);
    }

    *state.settings.lock().unwrap() = next.clone();
    state.engine.lock().unwrap().apply_settings(next.clone());
    // Locking the compact pill flips the window to click-through overlay mode.
    crate::island::apply_overlay_mode(&app, state.inner());
    // A changed (or reset) position moves the island right away.
    if next_anchor != previous_anchor {
        crate::island::set_anchor(next_anchor);
        crate::island::resync(&app);
    }
    Ok(next)
}
