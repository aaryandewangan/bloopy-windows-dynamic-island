//! Custom focus-finish sound import and playback data.
//!
//! Only one custom sound is kept at a time under `<app data>/focus-sounds/` as
//! `custom.<ext>`. The frontend sends the picked file as base64, receives it
//! back as a data URL, and decodes it through Web Audio; nothing here ever
//! touches a path supplied by the frontend.

use std::fs;
use std::path::{Path, PathBuf};

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::core::config::{
    focus_sound_extension, focus_sound_mime, is_valid_focus_sound_file, FOCUS_SOUND_MAX_BYTES,
    FOCUS_SOUND_NAME_MAX_CHARS,
};

const SOUND_DIR: &str = "focus-sounds";
const FILE_STEM: &str = "custom";

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct FocusSoundImport {
    pub file: String,
    pub name: String,
    pub data_url: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct FocusSoundData {
    pub data_url: String,
}

fn sound_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("could not find app data folder: {e}"))?
        .join(SOUND_DIR);
    fs::create_dir_all(&dir).map_err(|e| format!("could not create focus sound folder: {e}"))?;
    Ok(dir)
}

fn display_name(raw: &str, fallback: &str) -> String {
    let base = raw.rsplit(['/', '\\']).next().unwrap_or(raw);
    let cleaned: String = base
        .chars()
        .filter(|c| !c.is_control())
        .take(FOCUS_SOUND_NAME_MAX_CHARS)
        .collect();
    let cleaned = cleaned.trim();
    if cleaned.is_empty() {
        fallback.to_string()
    } else {
        cleaned.to_string()
    }
}

fn encode_data_url(file: &str, bytes: &[u8]) -> String {
    format!("data:{};base64,{}", focus_sound_mime(file), BASE64.encode(bytes))
}

fn remove_existing(dir: &Path) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(name) = name.to_str() else {
            continue;
        };
        if is_valid_focus_sound_file(name) {
            let _ = fs::remove_file(entry.path());
        }
    }
}

/// Stores a picked audio file as the active custom focus sound.
#[tauri::command]
pub fn import_focus_sound(
    app: AppHandle,
    data_base64: String,
    file_name: String,
) -> Result<FocusSoundImport, String> {
    let ext = focus_sound_extension(&file_name)
        .ok_or_else(|| "Choose an MP3, WAV, M4A, OGG or FLAC file.".to_string())?;
    let encoded = data_base64.trim();
    if encoded.is_empty() {
        return Err("The selected file is empty.".to_string());
    }
    // Reject oversized uploads before allocating the decoded buffer.
    if encoded.len() > ((FOCUS_SOUND_MAX_BYTES + 2) / 3) * 4 + 4 {
        return Err(format!(
            "That sound is too large. Keep it under {} MB.",
            FOCUS_SOUND_MAX_BYTES / (1024 * 1024)
        ));
    }
    let bytes = BASE64
        .decode(encoded)
        .map_err(|_| "The selected file could not be read.".to_string())?;
    if bytes.is_empty() {
        return Err("The selected file is empty.".to_string());
    }
    if bytes.len() > FOCUS_SOUND_MAX_BYTES {
        return Err(format!(
            "That sound is too large. Keep it under {} MB.",
            FOCUS_SOUND_MAX_BYTES / (1024 * 1024)
        ));
    }

    let dir = sound_dir(&app)?;
    let file = format!("{FILE_STEM}.{ext}");
    remove_existing(&dir);
    let path = dir.join(&file);
    fs::write(&path, &bytes).map_err(|e| format!("could not save the custom sound: {e}"))?;

    Ok(FocusSoundImport {
        name: display_name(&file_name, &file),
        data_url: encode_data_url(&file, &bytes),
        file,
    })
}

/// Returns the stored custom sound as a data URL for Web Audio decoding.
#[tauri::command]
pub fn load_focus_sound(app: AppHandle, file: String) -> Result<FocusSoundData, String> {
    let file = file.trim().to_ascii_lowercase();
    if !is_valid_focus_sound_file(&file) {
        return Err("Unknown custom focus sound.".to_string());
    }
    let path = sound_dir(&app)?.join(&file);
    let meta = fs::metadata(&path)
        .map_err(|_| "The custom sound file is missing. Choose it again.".to_string())?;
    if !meta.is_file() {
        return Err("The custom sound file is missing. Choose it again.".to_string());
    }
    if meta.len() > FOCUS_SOUND_MAX_BYTES as u64 {
        return Err("The custom sound file is too large.".to_string());
    }
    let bytes = fs::read(&path).map_err(|e| format!("could not read the custom sound: {e}"))?;
    Ok(FocusSoundData {
        data_url: encode_data_url(&file, &bytes),
    })
}

/// Deletes the stored custom sound; a missing file is not an error.
#[tauri::command]
pub fn remove_focus_sound(app: AppHandle, file: String) -> Result<(), String> {
    let file = file.trim().to_ascii_lowercase();
    if !is_valid_focus_sound_file(&file) {
        return Err("Unknown custom focus sound.".to_string());
    }
    let path = sound_dir(&app)?.join(&file);
    match fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(format!("could not remove the custom sound: {error}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::config::{focus_sound_extension, is_valid_focus_sound_file};

    #[test]
    fn only_imported_custom_file_names_are_accepted() {
        assert!(is_valid_focus_sound_file("custom.mp3"));
        assert!(is_valid_focus_sound_file("custom.flac"));
        assert!(!is_valid_focus_sound_file("custom"));
        assert!(!is_valid_focus_sound_file("custom.exe"));
        assert!(!is_valid_focus_sound_file("custom.mp3.exe"));
        assert!(!is_valid_focus_sound_file("../custom.mp3"));
        assert!(!is_valid_focus_sound_file("custom.mp3.bak"));
    }

    #[test]
    fn extension_accepts_picked_audio_paths_only() {
        assert_eq!(focus_sound_extension("C:\\Music\\Bell.MP3").as_deref(), Some("mp3"));
        assert_eq!(focus_sound_extension("song.mpeg").as_deref(), Some("mp3"));
        assert_eq!(focus_sound_extension("clip.wav").as_deref(), Some("wav"));
        assert_eq!(focus_sound_extension("cover.png"), None);
        assert_eq!(focus_sound_extension("noext"), None);
    }

    #[test]
    fn display_name_uses_the_base_name_and_falls_back() {
        assert_eq!(display_name("C:\\sounds\\morning bell.mp3", "custom.mp3"), "morning bell.mp3");
        assert_eq!(display_name("  ", "custom.mp3"), "custom.mp3");
        assert_eq!(display_name("a\u{0007}b.mp3", "custom.mp3"), "ab.mp3");
    }

    #[test]
    fn data_url_carries_audio_mime_and_payload() {
        let url = encode_data_url("custom.mp3", b"abc");
        assert_eq!(url, "data:audio/mpeg;base64,YWJj");
    }
}
