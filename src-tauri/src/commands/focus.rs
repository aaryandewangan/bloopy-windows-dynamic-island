//! Commands for the Focus / Pomodoro timer.

use std::sync::Arc;

use tauri::{AppHandle, Emitter, State};

use crate::core::state::AppState;
use crate::integrations::focus::{FocusInfo, FOCUS_EVENT};

fn publish(app: &AppHandle, info: &FocusInfo) -> FocusInfo {
    let _ = app.emit(FOCUS_EVENT, info);
    info.clone()
}

#[tauri::command]
pub fn focus_status(state: State<'_, Arc<AppState>>) -> FocusInfo {
    state.focus.info()
}

#[tauri::command]
pub fn focus_start(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    kind: String,
    minutes: u32,
) -> Result<FocusInfo, String> {
    let info = state.focus.start(&kind, minutes)?;
    Ok(publish(&app, &info))
}

#[tauri::command]
pub fn focus_pause(app: AppHandle, state: State<'_, Arc<AppState>>) -> FocusInfo {
    publish(&app, &state.focus.pause())
}

#[tauri::command]
pub fn focus_resume(app: AppHandle, state: State<'_, Arc<AppState>>) -> FocusInfo {
    publish(&app, &state.focus.resume())
}

#[tauri::command]
pub fn focus_reset(app: AppHandle, state: State<'_, Arc<AppState>>) -> FocusInfo {
    publish(&app, &state.focus.reset())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn focus_timer_counts_down_and_finishes() {
        let timer = crate::integrations::focus::FocusTimer::new();
        let started = timer.start("focus", 1).unwrap();
        assert!(started.running);
        assert_eq!(started.remaining_secs, 60);
        let paused = timer.pause();
        assert!(!paused.running);
        assert!(paused.remaining_secs > 0);
        let resumed = timer.resume();
        assert!(resumed.running);
        let reset = timer.reset();
        assert_eq!(reset.remaining_secs, 60);
        assert!(!reset.running);
        assert!(timer.start("bogus", 25).is_err());
    }
}
