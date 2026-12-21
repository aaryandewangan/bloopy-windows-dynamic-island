//! The Bloop behavior engine and its Tauri event plumbing.

pub mod animation;
pub mod engine;
pub mod personality;
pub mod priorities;
pub mod randomizer;

use std::sync::Arc;
use std::time::Duration;

use tauri::{AppHandle, Emitter};

use crate::core::events::ActivityEvent;
use crate::core::state::AppState;

/// Event name carrying an [`AnimationCommand`] to the frontend.
pub const COMMAND_EVENT: &str = "bloop://command";

/// Routes an activity event through the engine and publishes the resulting
/// animation command, if any.
pub fn dispatch(app: &AppHandle, state: &Arc<AppState>, event: ActivityEvent) {
    let command = {
        let mut engine = state.engine.lock().unwrap();
        engine.handle(&event, state.clock.now_ms())
    };
    if let Some(command) = command {
        let _ = app.emit(COMMAND_EVENT, &command);
    }
}

/// Lets the engine handle expiring reactions and spontaneous idle animations.
pub fn tick(app: &AppHandle, state: &Arc<AppState>) {
    let command = {
        let mut engine = state.engine.lock().unwrap();
        engine.tick(state.clock.now_ms())
    };
    if let Some(command) = command {
        let _ = app.emit(COMMAND_EVENT, &command);
    }
}

/// Background task that wakes the engine exactly when it next needs attention
/// (a reaction ending or a spontaneous animation becoming due).
pub fn spawn_ticker(app: AppHandle, state: Arc<AppState>) {
    tauri::async_runtime::spawn(async move {
        loop {
            let wait = {
                let engine = state.engine.lock().unwrap();
                engine.next_wake(state.clock.now_ms())
            };
            tokio::time::sleep(Duration::from_millis(wait)).await;
            tick(&app, &state);
        }
    });
}
