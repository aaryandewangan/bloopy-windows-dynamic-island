//! Global cursor tracking for Bloop's eyes.
//!
//! Polls `GetCursorPos` (which works even when Bloop is not focused) at display
//! cadence and emits:
//!
//! * `px` / `py`: the cursor's position in CSS pixels relative to the island
//!   window's client area. This is what drives the visi character's gaze, so
//!   the eyes follow the cursor anywhere on the desktop, not just inside the
//!   Bloop window.
//! * `x` / `y`: a normalized direction from the top-center of the primary
//!   screen (`x` -1 left to 1 right, `y` 0 top to 1 middle), kept for
//!   snapshots and older consumers.
//!
//! When the user turns eye tracking off in settings, the watcher sends one
//! zero vector and stops emitting until it is enabled again.

use std::sync::Arc;
use std::thread;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::core::state::AppState;

/// Event name carrying an [`EyeVector`] to the frontend.
pub const EYE_EVENT: &str = "bloop://eye";

/// ~8 ms keeps the sample rate at or above 60 Hz on Windows' 15.6 ms timer.
/// The frontend interpolates between samples on its own rAF loop, so this is
/// the target feed rather than the painted output.
const POLL_INTERVAL: Duration = Duration::from_millis(8);
const MIN_CHANGE: f32 = 0.0005;
const MIN_CHANGE_PX: f32 = 0.05;

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize)]
pub struct EyeVector {
    pub x: f32,
    pub y: f32,
    /// Cursor X in CSS pixels relative to the island window's client area.
    pub px: Option<f32>,
    /// Cursor Y in CSS pixels relative to the island window's client area.
    pub py: Option<f32>,
}

impl EyeVector {
    fn rounded(x: f32, y: f32) -> Self {
        Self {
            x: (x * 1000.0).round() / 1000.0,
            y: (y * 1000.0).round() / 1000.0,
            ..Self::default()
        }
    }

    /// Normalizes an absolute cursor position on a `width` x `height` screen.
    pub fn from_cursor(cursor_x: i32, cursor_y: i32, width: i32, height: i32) -> Self {
        if width <= 0 || height <= 0 {
            return Self::default();
        }
        let half_width = width as f32 / 2.0;
        let x = (cursor_x as f32 - half_width) / half_width;
        let y = cursor_y as f32 / (height as f32 * 0.5);
        Self::rounded(x.clamp(-1.0, 1.0), y.clamp(-1.0, 1.0))
    }

    fn differs_from(self, other: Self) -> bool {
        if (self.x - other.x).abs() > MIN_CHANGE || (self.y - other.y).abs() > MIN_CHANGE {
            return true;
        }
        match (self.px, other.px, self.py, other.py) {
            (Some(ax), Some(bx), Some(ay), Some(by)) => {
                (ax - bx).abs() > MIN_CHANGE_PX || (ay - by).abs() > MIN_CHANGE_PX
            }
            (None, None, None, None) => false,
            _ => true,
        }
    }
}

/// Starts the background thread that follows the mouse cursor.
pub fn spawn_watcher(app: AppHandle, state: Arc<AppState>) {
    let result = thread::Builder::new()
        .name("bloop-cursor".into())
        .spawn(move || {
            let zero = EyeVector::default();
            let mut last: Option<EyeVector> = None;

            loop {
                let enabled = state.settings.lock().unwrap().eye_tracking;
                if !enabled {
                    if last != Some(zero) {
                        *state.eye.lock().unwrap() = zero;
                        let _ = app.emit(EYE_EVENT, &zero);
                        last = Some(zero);
                    }
                    thread::sleep(Duration::from_millis(200));
                    continue;
                }

                if let Some(next) = read_cursor_vector(&app) {
                    let changed = match last {
                        Some(previous) => next.differs_from(previous),
                        None => true,
                    };
                    if changed {
                        *state.eye.lock().unwrap() = next;
                        let _ = app.emit(EYE_EVENT, &next);
                        last = Some(next);
                    }
                }
                thread::sleep(POLL_INTERVAL);
            }
        });

    if let Err(error) = result {
        eprintln!("failed to start cursor watcher: {error}");
    }
}

#[cfg(windows)]
fn read_cursor_vector(app: &AppHandle) -> Option<EyeVector> {
    use tauri::Manager;
    use windows::Win32::Foundation::POINT;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetCursorPos, GetSystemMetrics, SM_CXSCREEN, SM_CYSCREEN,
    };

    let mut point = POINT::default();
    unsafe { GetCursorPos(&mut point) }.ok()?;
    let width = unsafe { GetSystemMetrics(SM_CXSCREEN) };
    let height = unsafe { GetSystemMetrics(SM_CYSCREEN) };
    let mut vector = EyeVector::from_cursor(point.x, point.y, width, height);
    // The visi face looks at a DOM target placed at the cursor, so express
    // the cursor position in the island's own CSS pixel space.
    if let Some(window) = app.get_webview_window(crate::core::config::ISLAND_LABEL) {
        if let (Ok(origin), Ok(scale)) = (window.inner_position(), window.scale_factor()) {
            let scale = if scale > 0.0 { scale as f32 } else { 1.0 };
            vector.px = Some(round_px((point.x - origin.x) as f32 / scale));
            vector.py = Some(round_px((point.y - origin.y) as f32 / scale));
        }
    }
    Some(vector)
}

#[cfg(windows)]
fn round_px(value: f32) -> f32 {
    (value * 100.0).round() / 100.0
}

#[cfg(not(windows))]
fn read_cursor_vector(_app: &AppHandle) -> Option<EyeVector> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cursor_vectors_are_normalized_around_the_top_center() {
        let center = EyeVector::from_cursor(960, 0, 1920, 1080);
        assert_eq!(center, EyeVector { x: 0.0, y: 0.0, ..Default::default() });

        let right = EyeVector::from_cursor(1920, 540, 1920, 1080);
        assert_eq!(right, EyeVector { x: 1.0, y: 1.0, ..Default::default() });

        let left = EyeVector::from_cursor(0, 270, 1920, 1080);
        assert_eq!(left, EyeVector { x: -1.0, y: 0.5, ..Default::default() });

        let clamped = EyeVector::from_cursor(5000, -400, 1920, 1080);
        assert_eq!(clamped, EyeVector { x: 1.0, y: -0.741, ..Default::default() });
    }

    #[test]
    fn zero_sized_screens_are_safe() {
        assert_eq!(EyeVector::from_cursor(10, 10, 0, 0), EyeVector::default());
    }

    #[test]
    fn tiny_jitter_below_threshold_is_ignored() {
        let a = EyeVector { x: 0.5, y: 0.5, ..Default::default() };
        let b = EyeVector { x: 0.5002, y: 0.5, ..Default::default() };
        let c = EyeVector { x: 0.52, y: 0.5, ..Default::default() };
        assert!(!b.differs_from(a));
        assert!(c.differs_from(a));
    }

    #[test]
    fn viewport_position_changes_are_reported() {
        let a = EyeVector { x: 0.5, y: 0.5, px: Some(10.0), py: Some(20.0) };
        let same = EyeVector { x: 0.5, y: 0.5, px: Some(10.02), py: Some(20.0) };
        let moved = EyeVector { x: 0.5, y: 0.5, px: Some(14.0), py: Some(20.0) };
        assert!(!same.differs_from(a));
        assert!(moved.differs_from(a));
    }
}
