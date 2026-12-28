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
        assert!(!started.paused);
        assert_eq!(started.remaining_secs, 60);
        let paused = timer.pause();
        assert!(!paused.running);
        assert!(paused.paused);
        assert!(paused.remaining_secs > 0);
        let resumed = timer.resume();
        assert!(resumed.running);
        assert!(!resumed.paused);
        let reset = timer.reset();
        assert_eq!(reset.remaining_secs, 60);
        assert!(!reset.running);
        assert!(!reset.paused);
        assert!(timer.start("bogus", 25).is_err());
    }

    #[test]
    fn focus_timer_resume_requires_a_pause() {
        let timer = crate::integrations::focus::FocusTimer::new();
        let idle_resume = timer.resume();
        assert!(!idle_resume.running);
        assert!(!idle_resume.paused);

        let _ = timer.start("short", 1).unwrap();
        let paused = timer.pause();
        assert!(paused.paused);
        let reset = timer.reset();
        assert!(!reset.paused);
        let resumed_after_reset = timer.resume();
        assert!(!resumed_after_reset.running);
        assert_eq!(resumed_after_reset.remaining_secs, 60);
    }
}
