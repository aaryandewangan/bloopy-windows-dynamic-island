//! The island window: a transparent, always-on-top overlay pinned to the top
//! center of the primary monitor.
//!
//! Compact and expanded are the same window at different logical sizes. The
//! pill fills the window (minus its transparent shadow margin), so resizing
//! the window with a short ease-out tween is what makes the pill morph
//! between its compact and expanded shapes.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use tauri::{LogicalSize, Manager, Monitor, PhysicalPosition, WebviewWindow};

use crate::core::config::{
    CompactSize, IslandMode, ISLAND_LABEL, TOP_MARGIN,
};
use crate::core::state::AppState;

/// Label of the island window declared in `tauri.conf.json`.
pub const LABEL: &str = ISLAND_LABEL;

/// Generation of the most recent resize. A tween stops as soon as a newer one
/// starts, so rapid toggling never fights over the final window size.
static TRANSITION_GENERATION: AtomicU64 = AtomicU64::new(0);

/// Where the island is anchored in physical pixels: `x` is the point the
/// window stays horizontally centered on, `y` the top edge. `None` means the
/// default top-center of the primary monitor's work area.
static ISLAND_ANCHOR: Mutex<Option<IslandAnchor>> = Mutex::new(None);

/// Game HUD monitor-follow override, active only while a game is running.
static GAME_OVERLAY: Mutex<Option<GameOverlay>> = Mutex::new(None);

#[derive(Debug, Clone, Copy, PartialEq)]
struct GameOverlay {
    pid: u32,
    detected_at_ms: u64,
    anchor: IslandAnchor,
}

/// Custom placement of the island window, in physical screen pixels.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct IslandAnchor {
    pub x: f64,
    pub y: f64,
}

/// Replaces the in-memory island anchor.
pub fn set_anchor(anchor: Option<IslandAnchor>) {
    *ISLAND_ANCHOR.lock().unwrap() = anchor;
}

/// Reads the in-memory island anchor.
pub fn current_anchor() -> Option<IslandAnchor> {
    *ISLAND_ANCHOR.lock().unwrap()
}

/// Top-center of the monitor holding the game window, when known.
fn game_monitor_anchor(game: &crate::integrations::game::GameInfo) -> Option<IslandAnchor> {
    (game.monitor_width > 0 && game.monitor_height > 0).then(|| IslandAnchor {
        x: game.monitor_left as f64 + game.monitor_width as f64 / 2.0,
        y: game.monitor_top as f64,
    })
}

/// True while the compact HUD is following a running game's monitor.
pub fn game_overlay_follow_active(state: &AppState) -> bool {
    let game = state.game.lock().unwrap();
    let settings = state.settings.lock().unwrap();
    game.active
        && settings.auto_game_hud
        && settings.game_overlay_follow_game
        && game.monitor_width > 0
        && game.monitor_height > 0
}

/// Keeps the island on the game's monitor while the automatic game HUD is
/// showing, and restores the saved position when the game exits.
pub fn sync_game_overlay(app: &tauri::AppHandle, state: &AppState) {
    let game = state.game.lock().unwrap().clone();
    let settings = state.settings.lock().unwrap().clone();
    let follow = game.active
        && settings.auto_game_hud
        && settings.game_overlay_follow_game
        && game.monitor_width > 0
        && game.monitor_height > 0;
    let desired = if follow {
        let key = (game.pid, game.detected_at_ms);
        let mut overlay = GAME_OVERLAY.lock().unwrap();
        match overlay.as_mut() {
            Some(current) if (current.pid, current.detected_at_ms) == key => Some(current.anchor),
            _ => {
                let anchor = game_monitor_anchor(&game);
                *overlay = anchor.map(|anchor| GameOverlay {
                    pid: key.0,
                    detected_at_ms: key.1,
                    anchor,
                });
                anchor
            }
        }
    } else {
        *GAME_OVERLAY.lock().unwrap() = None;
        anchor_from_settings(&settings)
    };
    let current = current_anchor();
    let same = match (current, desired) {
        (Some(a), Some(b)) => (a.x - b.x).abs() < 0.5 && (a.y - b.y).abs() < 0.5,
        (None, None) => true,
        _ => false,
    };
    if same {
        return;
    }
    set_anchor(desired);
    resync(app);
}

/// Double-click reset: during game monitor-follow, return the overlay to the
/// game monitor's top-center and return true; otherwise false so the caller
/// can reset the saved island position.
pub fn reset_game_overlay_anchor(app: &tauri::AppHandle, state: &AppState) -> bool {
    if !game_overlay_follow_active(state) {
        return false;
    }
    let game = state.game.lock().unwrap().clone();
    let Some(anchor) = game_monitor_anchor(&game) else {
        return false;
    };
    if let Some(overlay) = GAME_OVERLAY.lock().unwrap().as_mut() {
        overlay.anchor = anchor;
    }
    if current_anchor() != Some(anchor) {
        set_anchor(Some(anchor));
        resync(app);
    }
    true
}

const TRANSITION_STEPS: u32 = 14;
const TRANSITION_STEP: Duration = Duration::from_millis(14);

/// Applies the compact layout, positions the window, and reveals it.
pub fn setup(app: &tauri::AppHandle) -> tauri::Result<()> {
    let window = app
        .get_webview_window(LABEL)
        .expect("the \"island\" window is declared in tauri.conf.json");

    let compact = {
        let state = app.state::<Arc<AppState>>();
        let (anchor, compact) = {
            let settings = state.settings.lock().unwrap();
            (
                anchor_from_settings(&settings),
                if settings.ui_style == "bloop" {
                    CompactSize::ROUNDED_MINI
                } else {
                    CompactSize::MINI
                },
            )
        };
        set_anchor(anchor);
        state.set_compact_size(compact);
        compact
    };

    place(&window, IslandMode::Compact, compact)?;

    #[cfg(windows)]
    {
        crate::platform::windows::apply_island_style(&window)?;
        // Shown without activation: the island is a passive overlay on startup.
        crate::platform::windows::show_without_activating(&window)?;
    }
    #[cfg(not(windows))]
    window.show()?;

    Ok(())
}

/// Makes the island window click-through while the compact pill is locked, so
/// it behaves like a pure overlay: mouse clicks, hovers and wheel input land
/// on whatever is underneath (desktop, game, other apps). Expanding to the
/// panel or unlocking restores normal interaction.
pub fn apply_overlay_mode(app: &tauri::AppHandle, state: &AppState) {
    let locked = state.settings.lock().unwrap().compact_locked;
    let ignore = locked && !state.is_expanded();
    if let Some(window) = app.get_webview_window(LABEL) {
        #[cfg(windows)]
        let applied = crate::platform::windows::set_click_through(&window, ignore);
        #[cfg(not(windows))]
        let applied = window.set_ignore_cursor_events(ignore);
        if let Err(error) = applied {
            eprintln!("failed to update island click-through: {error}");
        }
    }
    crate::sync_tray_lock(locked);
}

/// Re-snaps the window to its current shape and position, e.g. after a DPI or
/// monitor change. Cancels any tween in flight.
pub fn resync(app: &tauri::AppHandle) {
    let state = app.state::<Arc<AppState>>();
    let mode = IslandMode::from_expanded(state.is_expanded());
    let compact = state.compact_size();
    if let Some(window) = app.get_webview_window(LABEL) {
        TRANSITION_GENERATION.fetch_add(1, Ordering::SeqCst);
        if let Err(error) = place(&window, mode, compact) {
            eprintln!("failed to reposition island: {error}");
        }
    }
}

/// Logical window size for `mode`, using the measured compact pill size when
/// collapsed and the fixed expanded size otherwise.
fn target_window_size(mode: IslandMode, compact: CompactSize) -> (f64, f64) {
    match mode {
        IslandMode::Compact => compact.window_size(),
        IslandMode::Expanded => mode.window_size(),
    }
}

/// Snaps the window to the logical size of `mode` and pins it to the top
/// center of the primary monitor's work area, honoring the monitor's DPI.
pub fn place(window: &WebviewWindow, mode: IslandMode, compact: CompactSize) -> tauri::Result<()> {
    let (width, height) = target_window_size(mode, compact);
    let scale = window.scale_factor()?;

    window.set_size(LogicalSize::new(width, height))?;
    if let Some((x, y)) = top_left(window, width, scale)? {
        window.set_position(PhysicalPosition::new(x, y))?;
    }
    Ok(())
}

/// Animates the window from its current logical size to `mode`.
///
/// The top edge stays anchored to the top of the work area and the window
/// stays horizontally centered, so the pill grows downward when expanding and
/// returns upward when collapsing.
pub fn transition_to(
    window: &WebviewWindow,
    mode: IslandMode,
    compact: CompactSize,
) -> tauri::Result<()> {
    let generation = TRANSITION_GENERATION.fetch_add(1, Ordering::SeqCst) + 1;

    let scale = window.scale_factor()?;
    let from = window.inner_size()?.to_logical::<f64>(scale);
    let (to_width, to_height) = target_window_size(mode, compact);

    if (from.width - to_width).abs() < 0.5 && (from.height - to_height).abs() < 0.5 {
        return place(window, mode, compact);
    }

    let worker_window = window.clone();
    let spawned = thread::Builder::new()
        .name("bloop-island-tween".into())
        .spawn(move || {
            for step in 1..=TRANSITION_STEPS {
                if TRANSITION_GENERATION.load(Ordering::SeqCst) != generation {
                    // Superseded by a newer toggle; that tween owns the window now.
                    return;
                }

                let progress = step as f64 / TRANSITION_STEPS as f64;
                let eased = 1.0 - (1.0 - progress).powi(3);
                let width = from.width + (to_width - from.width) * eased;
                let height = from.height + (to_height - from.height) * eased;

                let _ = worker_window.set_size(LogicalSize::new(width, height));
                if let Ok(Some((x, y))) = top_left(&worker_window, width, scale) {
                    let _ = worker_window.set_position(PhysicalPosition::new(x, y));
                }

                if step < TRANSITION_STEPS {
                    thread::sleep(TRANSITION_STEP);
                }
            }

            // Land exactly on the target in case of rounding drift.
            let _ = worker_window.set_size(LogicalSize::new(to_width, to_height));
            if let Ok(Some((x, y))) = top_left(&worker_window, to_width, scale) {
                let _ = worker_window.set_position(PhysicalPosition::new(x, y));
            }
        });

    if let Err(error) = spawned {
        eprintln!("island tween thread failed to start: {error}");
        return place(window, mode, compact);
    }
    Ok(())
}

/// Smoothly morphs the compact pill to `compact` (mini Bloop, full pill or
/// game HUD). Only call this while the island is collapsed.
pub fn resize_compact(window: &WebviewWindow, compact: CompactSize) -> tauri::Result<()> {
    transition_to(window, IslandMode::Compact, compact)
}

/// Reads a saved custom anchor from settings. Top Notch is pinned to the
/// top-center of the primary monitor, so only the Rounded look drags.
pub fn anchor_from_settings(settings: &crate::core::config::BloopSettings) -> Option<IslandAnchor> {
    if settings.ui_style != "bloop" {
        return None;
    }
    match (settings.island_anchor_x, settings.island_anchor_y) {
        (Some(x), Some(y)) if x.is_finite() && y.is_finite() => Some(IslandAnchor { x, y }),
        _ => None,
    }
}

/// Returns the work-area bounds `(left, top, right, bottom)` in physical
/// pixels of the monitor containing `(x, y)`, or of the nearest monitor.
fn monitor_bounds(monitors: &[Monitor], x: i32, y: i32) -> Option<(i32, i32, i32, i32)> {
    let bounds = |monitor: &Monitor| {
        let area = monitor.work_area();
        (
            area.position.x,
            area.position.y,
            area.position.x + area.size.width as i32,
            area.position.y + area.size.height as i32,
        )
    };
    let chosen = monitors
        .iter()
        .find(|monitor| {
            let (left, top, right, bottom) = bounds(monitor);
            x >= left && x < right && y >= top && y < bottom
        })
        .or_else(|| {
            monitors.iter().min_by_key(|monitor| {
                let (left, top, right, bottom) = bounds(monitor);
                let dx = (x as i64) - ((left + right) / 2) as i64;
                let dy = (y as i64) - ((top + bottom) / 2) as i64;
                dx * dx + dy * dy
            })
        })?;
    Some(bounds(chosen))
}

/// Moves the island window by `(dx, dy)` physical pixels, keeping it inside
/// the work area of the monitor it lands on, and records the new anchor.
pub fn move_by(window: &WebviewWindow, dx: i32, dy: i32) -> tauri::Result<()> {
    let position = window.outer_position()?;
    let size = window.inner_size()?;
    let width = size.width as i32;
    let height = size.height as i32;
    let mut x = position.x + dx;
    let mut y = position.y + dy;

    let monitors = window.available_monitors().unwrap_or_default();
    let center_x = x + width / 2;
    let center_y = y + (height / 2).min(60);
    if let Some((left, top, right, bottom)) = monitor_bounds(&monitors, center_x, center_y) {
        let max_x = (right - width).max(left);
        let max_y = (bottom - height).max(top);
        x = x.clamp(left, max_x);
        y = y.clamp(top, max_y);
    }

    window.set_position(PhysicalPosition::new(x, y))?;
    let anchor = IslandAnchor {
        x: (x + width / 2) as f64,
        y: y as f64,
    };
    set_anchor(Some(anchor));
    // A dragged game HUD keeps its position for this game session; the saved
    // island anchor is restored when the game exits.
    if let Some(overlay) = GAME_OVERLAY.lock().unwrap().as_mut() {
        overlay.anchor = anchor;
    }
    Ok(())
}

/// Physical top-left corner for a window of logical width `width` so that it
/// sits centered on the saved anchor (or the top-center of the primary
/// monitor's work area when no custom position is set).
fn top_left(window: &WebviewWindow, width: f64, scale: f64) -> tauri::Result<Option<(i32, i32)>> {
    let physical_width = (width * scale).round() as i32;

    if let Some(anchor) = current_anchor() {
        let monitors = window.available_monitors().unwrap_or_default();
        if let Some((left, top, right, bottom)) = monitor_bounds(
            &monitors,
            anchor.x.round() as i32,
            anchor.y.round() as i32,
        ) {
            let x = (anchor.x.round() as i32 - physical_width / 2)
                .clamp(left, (right - physical_width).max(left));
            // Keep the top edge on screen; the compact island is at least
            // one pill tall so it can always be grabbed again.
            let min_visible = (72.0 * scale).round() as i32;
            let y = (anchor.y.round() as i32).clamp(top, (bottom - min_visible).max(top));
            return Ok(Some((x, y)));
        }
    }

    let Some(monitor) = window.primary_monitor()? else {
        // No monitor available (e.g. during session teardown); nothing to place.
        return Ok(None);
    };

    let area = monitor.work_area();
    let x = area.position.x + (area.size.width as i32 - physical_width) / 2;
    // The window has no top padding (the stage is flush with the window top),
    // so the island hangs directly from the top of the work area.
    let y = area.position.y + (TOP_MARGIN * scale).round() as i32;

    Ok(Some((x, y)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn game_monitor_anchor_centers_on_the_game_monitor() {
        let mut game = crate::integrations::game::GameInfo::default();
        assert!(game_monitor_anchor(&game).is_none());
        game.monitor_left = 1920;
        game.monitor_top = -120;
        game.monitor_width = 2560;
        game.monitor_height = 1440;
        assert_eq!(
            game_monitor_anchor(&game),
            Some(IslandAnchor { x: 3200.0, y: -120.0 })
        );
    }
}
