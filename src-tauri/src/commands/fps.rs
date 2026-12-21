//! Commands for the optional elevated FPS-capture helper (PresentMon).

use crate::integrations::fps::{self, FpsCaptureStatus};

#[tauri::command]
pub fn fps_capture_status() -> FpsCaptureStatus {
    fps::capture_status()
}

/// One UAC prompt registers or removes the logon helper task.
#[tauri::command]
pub async fn set_fps_capture(enabled: bool) -> Result<FpsCaptureStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if enabled {
            fps::enable_capture()?;
        } else {
            fps::disable_capture()?;
        }
        Ok::<(), String>(())
    })
    .await
    .map_err(|error| format!("FPS setup task failed: {error}"))??;
    Ok(fps::capture_status())
}
