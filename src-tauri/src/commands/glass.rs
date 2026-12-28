//! Command for driving the native Liquid Glass renderer from the island UI.

use tauri::State;

use crate::glass::{LiquidGlass, LiquidGlassConfig};

/// Stores the latest island look. The glass worker wakes on change and renders
/// the lens at its own frame rate; the CSS layers stay as the fallback until
/// the first native frame arrives.
#[tauri::command]
pub fn set_liquid_glass(state: State<'_, LiquidGlass>, config: LiquidGlassConfig) {
    state.apply(config);
}
