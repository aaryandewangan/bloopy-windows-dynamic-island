//! Commands for audio outputs, radios (Wi-Fi / Bluetooth) and the visualizer.

use crate::integrations::audio::{self, OutputDevice};
use crate::integrations::radios::{self, RadioInfo};
use crate::integrations::visualizer;

#[tauri::command]
pub async fn audio_outputs() -> Result<Vec<OutputDevice>, String> {
    tauri::async_runtime::spawn_blocking(audio::list)
        .await
        .map_err(|error| format!("audio task failed: {error}"))?
}

#[tauri::command]
pub async fn set_audio_output(id: String) -> Result<Vec<OutputDevice>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        audio::set_default(&id)?;
        // Give Windows a moment to apply the default before listing again.
        std::thread::sleep(std::time::Duration::from_millis(150));
        audio::list()
    })
    .await
    .map_err(|error| format!("audio task failed: {error}"))?
}

#[tauri::command]
pub async fn radios_status() -> Result<Vec<RadioInfo>, String> {
    tauri::async_runtime::spawn_blocking(radios::list)
        .await
        .map_err(|error| format!("radio task failed: {error}"))?
}

#[tauri::command]
pub async fn set_radio(kind: String, on: bool) -> Result<Vec<RadioInfo>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        radios::set(&kind, on)?;
        std::thread::sleep(std::time::Duration::from_millis(250));
        radios::list()
    })
    .await
    .map_err(|error| format!("radio task failed: {error}"))?
}

#[tauri::command]
pub fn start_visualizer(app: tauri::AppHandle) -> Result<(), String> {
    visualizer::start(app)
}

#[tauri::command]
pub fn stop_visualizer() {
    visualizer::stop();
}
