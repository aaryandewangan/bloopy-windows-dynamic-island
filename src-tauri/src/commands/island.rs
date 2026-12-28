//! Commands that drive the island window and character interactions.

use std::sync::atomic::Ordering;
use std::sync::Arc;

use tauri::{AppHandle, Emitter, Manager, State};

use crate::behavior;
use crate::core::config::{CompactSize, IslandMode, ISLAND_LABEL};
use crate::core::events::ActivityEvent;
use crate::core::state::{AppState, Snapshot};
use crate::island;

/// Returns the current animation command, media, battery and settings so the
/// freshly loaded frontend can render its first frame without waiting for an
/// event.
#[tauri::command]
pub fn get_snapshot(state: State<'_, Arc<AppState>>) -> Snapshot {
    Snapshot::capture(state.inner())
}

/// A pointer interaction with the island. Routed through the behavior engine
/// so hover and click reactions obey the same priority and interruption rules
/// as every other activity.
#[tauri::command]
pub fn interaction(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    kind: String,
) -> Result<(), String> {
    let event = match kind.as_str() {
        "clicked" => ActivityEvent::UserClicked,
        "hovered" => ActivityEvent::UserHovered,
        other => return Err(format!("unknown interaction kind: {other}")),
    };
    behavior::dispatch(&app, state.inner(), event);
    Ok(())
}

/// Expands or collapses the island. The window tweens between the compact and
/// expanded logical sizes; the pill itself fills the window, so its shape
/// follows the window size in the frontend with no extra synchronization.
#[tauri::command]
pub fn set_expanded(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    expanded: bool,
) -> Result<(), String> {
    let mode = IslandMode::from_expanded(expanded);
    let compact = state.compact_size();
    if let Some(window) = app.get_webview_window(ISLAND_LABEL) {
        island::transition_to(&window, mode, compact)
            .map_err(|error| format!("could not resize the island: {error}"))?;
    }
    state.expanded.store(expanded, Ordering::SeqCst);
    // A locked compact pill must stay click-through; expanding (or the reverse)
    // changes whether the window accepts the mouse.
    island::apply_overlay_mode(&app, state.inner());
    Ok(())
}

/// Records the compact pill size measured from its content (mini Bloop, full
/// pill or game HUD). While collapsed this tweens the window to that size
/// (keeping it centered); while expanded the size is only stored so the next
/// collapse uses it.
#[tauri::command]
pub fn set_compact_size(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    width: f64,
    height: f64,
) -> Result<(), String> {
    let size = CompactSize { width, height }.clamped();
    // The first measurement lands after WebView2 finishes styling the window;
    // re-apply the locked click-through style here as a second safety net.
    island::apply_overlay_mode(&app, state.inner());
    let previous = state.compact_size();
    if (size.width - previous.width).abs() < 0.5 && (size.height - previous.height).abs() < 0.5 {
        return Ok(());
    }
    state.set_compact_size(size);
    if !state.is_expanded() {
        if let Some(window) = app.get_webview_window(ISLAND_LABEL) {
            island::resize_compact(&window, size)
                .map_err(|error| format!("could not resize the compact pill: {error}"))?;
        }
    }
    Ok(())
}

/// Moves the island window by a screen-space delta (physical pixels) while
/// the user drags the move handle. Does not persist yet.
#[tauri::command]
pub fn move_island(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    dx: f64,
    dy: f64,
) -> Result<(), String> {
    if !dx.is_finite() || !dy.is_finite() {
        return Ok(());
    }
    // Top Notch is pinned to the top-center of the primary monitor.
    if state.settings.lock().unwrap().ui_style != "bloop" {
        return Ok(());
    }
    if let Some(window) = app.get_webview_window(ISLAND_LABEL) {
        island::move_by(&window, dx.round() as i32, dy.round() as i32)
            .map_err(|error| format!("could not move the island: {error}"))?;
    }
    Ok(())
}

/// Saves the island's current position once a drag ends.
#[tauri::command]
pub fn finish_island_move(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<(), String> {
    // Top Notch never persists a drag position; the Rounded anchor is kept.
    if state.settings.lock().unwrap().ui_style != "bloop" {
        return Ok(());
    }
    // While the HUD follows a game, dragging moves the overlay for this game
    // session only; the saved island position stays untouched.
    if island::game_overlay_follow_active(state.inner()) {
        return Ok(());
    }
    let anchor = island::current_anchor();
    persist_anchor(&app, state.inner(), anchor)
}

/// Puts the island back at the top-center of the primary monitor.
#[tauri::command]
pub fn reset_island_position(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<(), String> {
    if island::reset_game_overlay_anchor(&app, state.inner()) {
        return Ok(());
    }
    // Top Notch stays top-center; leave the saved Rounded anchor untouched.
    if state.settings.lock().unwrap().ui_style != "bloop" {
        island::set_anchor(None);
        island::resync(&app);
        return Ok(());
    }
    island::set_anchor(None);
    persist_anchor(&app, state.inner(), None)?;
    island::resync(&app);
    Ok(())
}

fn persist_anchor(
    app: &AppHandle,
    state: &AppState,
    anchor: Option<island::IslandAnchor>,
) -> Result<(), String> {
    let mut settings = state.settings.lock().unwrap().clone();
    settings.island_anchor_x = anchor.map(|point| point.x);
    settings.island_anchor_y = anchor.map(|point| point.y);
    let next = settings.sanitized();
    crate::core::config::save_settings(app, &next)
        .map_err(|error| format!("could not save the island position: {error}"))?;
    *state.settings.lock().unwrap() = next.clone();
    state.engine.lock().unwrap().apply_settings(next.clone());
    let _ = app.emit(crate::commands::settings::SETTINGS_EVENT, &next);
    Ok(())
}

/// Mutes or unmutes the default Windows microphone (Core Audio endpoint).
/// Emits a fresh device snapshot so every pill updates immediately.
#[tauri::command]
pub async fn set_mic_muted(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    muted: bool,
) -> Result<(), String> {
    let muted = tauri::async_runtime::spawn_blocking(move || {
        crate::integrations::microphone::set_muted(muted)
    })
    .await
    .map_err(|error| format!("microphone task failed: {error}"))??;
    let snapshot = {
        let mut devices = state.devices.lock().unwrap();
        devices.mic_muted = Some(muted);
        devices.clone()
    };
    let _ = app.emit(crate::integrations::devices::DEVICES_EVENT, &snapshot);
    Ok(())
}

/// Sends play/pause, next or previous to the active media session.
/// Runs on a blocking worker: WinRT calls wait for the media app's answer.
#[tauri::command]
pub async fn media_control(action: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || crate::integrations::media::control(&action))
        .await
        .map_err(|error| format!("media control task failed: {error}"))?
}
