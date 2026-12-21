//! Windows Global System Media Transport Controls (GSMTC) integration.
//!
//! GSMTC is the official Windows API that media apps (Spotify, browsers,
//! Groove, ...) expose to show their now-playing state and accept playback
//! commands. Bloop only reads the session Windows shares with every media
//! app and never touches the apps' private data.
//!
//! The WinRT API is polling-based: every second the watcher asks the session
//! manager for the current session, its playback status and its metadata. The
//! blocking WinRT calls run on a dedicated MTA thread so they never stall the
//! UI thread.

use std::sync::Arc;
use std::thread;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::behavior;
use crate::core::events::ActivityEvent;
use crate::core::state::AppState;

/// Event name carrying a [`MediaInfo`] snapshot to the frontend.
pub const MEDIA_EVENT: &str = "bloop://media";

const POLL_INTERVAL: Duration = Duration::from_secs(1);

/// Now-playing state of the current media session.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct MediaInfo {
    pub has_session: bool,
    pub playing: bool,
    pub title: String,
    pub artist: String,
    pub album: String,
    /// Playback position within the timeline, in milliseconds.
    pub position_ms: u64,
    /// Timeline duration in milliseconds; 0 when the session has no timeline.
    pub duration_ms: u64,
    /// AppUserModelId of the app that owns the session (for example
    /// `SpotifyAB.SpotifyMusic_...` or a browser's AUMID).
    pub source_app: String,
    /// `music`, `video`, `image` or `unknown` as reported by the session.
    pub media_type: String,
    /// `none`, `track` or `list` repeat mode reported by the session.
    pub repeat: String,
    /// Session artwork as an image data URL, or empty when the app exposes
    /// none (for example Netflix through Opera).
    pub thumbnail: String,
}

impl MediaInfo {
    fn track_key(&self) -> (&str, &str, &str) {
        (&self.title, &self.artist, &self.album)
    }
}

/// Translates a change between two playback snapshots into engine events.
///
/// Only transitions matter: the playback status or the track changed. Plain
/// metadata refreshes while paused do not disturb Bloop.
pub fn events_between(previous: &MediaInfo, next: &MediaInfo) -> Vec<ActivityEvent> {
    let mut events = Vec::new();

    if next.playing && !previous.playing {
        events.push(ActivityEvent::MediaStarted);
    } else if !next.playing && previous.playing {
        events.push(ActivityEvent::MediaPaused);
    } else if next.playing && previous.playing && next.track_key() != previous.track_key() {
        events.push(ActivityEvent::TrackChanged);
    }

    events
}

/// Starts the background thread that keeps [`MediaInfo`] up to date.
pub fn spawn_watcher(app: AppHandle, state: Arc<AppState>) {
    let result = thread::Builder::new()
        .name("bloop-media".into())
        .spawn(move || {
            #[cfg(windows)]
            super::init_winrt();

            let mut previous = MediaInfo::default();
            loop {
                let next = read_system_media();
                if next != previous {
                    let events = events_between(&previous, &next);
                    *state.media.lock().unwrap() = next.clone();
                    let _ = app.emit(MEDIA_EVENT, &next);
                    for event in events {
                        behavior::dispatch(&app, &state, event);
                    }
                    previous = next;
                }
                thread::sleep(POLL_INTERVAL);
            }
        });

    if let Err(error) = result {
        eprintln!("failed to start media watcher: {error}");
    }
}

/// Sends a play/pause, next or previous command to the current session.
///
/// Blocking: callers run this on a worker thread. Returns a human-readable
/// error when there is no session or the media app rejects the request.
pub fn control(action: &str) -> Result<(), String> {
    if !matches!(action, "toggle" | "next" | "prev" | "repeat") {
        return Err(format!("unknown media action: {action}"));
    }

    #[cfg(windows)]
    {
        use windows::Media::Control::GlobalSystemMediaTransportControlsSessionManager;
        use windows::Media::MediaPlaybackAutoRepeatMode;

        super::init_winrt();

        let manager = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
            .and_then(|operation| operation.join())
            .map_err(|error| format!("could not reach the Windows media service: {error}"))?;
        let session = manager
            .GetCurrentSession()
            .map_err(|_| "no active media session".to_string())?;

        let operation = match action {
            "toggle" => session.TryTogglePlayPauseAsync(),
            "next" => session.TrySkipNextAsync(),
            "repeat" => {
                let current = session
                    .GetPlaybackInfo()
                    .ok()
                    .and_then(|info| info.AutoRepeatMode().ok())
                    .and_then(|mode| mode.Value().ok());
                let next = if current == Some(MediaPlaybackAutoRepeatMode::Track) {
                    MediaPlaybackAutoRepeatMode::None
                } else {
                    MediaPlaybackAutoRepeatMode::Track
                };
                session.TryChangeAutoRepeatModeAsync(next)
            }
            _ => session.TrySkipPreviousAsync(),
        };
        let accepted = operation
            .and_then(|operation| operation.join())
            .map_err(|error| format!("media request failed: {error}"))?;

        if accepted {
            Ok(())
        } else {
            Err("the media app did not accept the request".to_string())
        }
    }

    #[cfg(not(windows))]
    {
        Err("media controls are only available on Windows".to_string())
    }
}

#[cfg(windows)]
fn read_system_media() -> MediaInfo {
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSessionManager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus as PlaybackStatus,
    };
    use windows::Media::{MediaPlaybackAutoRepeatMode, MediaPlaybackType};

    let Ok(manager) =
        GlobalSystemMediaTransportControlsSessionManager::RequestAsync().and_then(|op| op.join())
    else {
        return MediaInfo::default();
    };

    // `GetCurrentSession` fails when no app currently exposes a session.
    let Ok(session) = manager.GetCurrentSession() else {
        return MediaInfo::default();
    };

    let Ok(playback) = session.GetPlaybackInfo() else {
        return MediaInfo::default();
    };
    let Ok(status) = playback.PlaybackStatus() else {
        return MediaInfo::default();
    };
    let repeat = playback
        .AutoRepeatMode()
        .ok()
        .and_then(|mode| mode.Value().ok())
        .map(|mode| match mode {
            MediaPlaybackAutoRepeatMode::Track => "track",
            MediaPlaybackAutoRepeatMode::List => "list",
            _ => "none",
        })
        .unwrap_or("none")
        .to_string();

    let source_app = session
        .SourceAppUserModelId()
        .map(|id| id.to_string_lossy())
        .unwrap_or_default();

    let (mut title, mut artist, mut album) = (String::new(), String::new(), String::new());
    let mut media_type = String::from("unknown");
    let mut thumbnail = String::new();
    if let Ok(properties) = session.TryGetMediaPropertiesAsync().and_then(|op| op.join()) {
        title = properties.Title().map(|s| s.to_string_lossy()).unwrap_or_default();
        artist = properties.Artist().map(|s| s.to_string_lossy()).unwrap_or_default();
        album = properties
            .AlbumTitle()
            .map(|s| s.to_string_lossy())
            .unwrap_or_default();
        if let Ok(kind) = properties.PlaybackType().and_then(|kind| kind.Value()) {
            media_type = match kind {
                MediaPlaybackType::Music => "music",
                MediaPlaybackType::Video => "video",
                MediaPlaybackType::Image => "image",
                _ => "unknown",
            }
            .to_string();
        }
        if let Ok(reference) = properties.Thumbnail() {
            if let Some(data_url) = read_thumbnail_data_url(&reference) {
                thumbnail = data_url;
            }
        }
    }

    // Timeline values are WinRT TimeSpans in 100-nanosecond ticks. Sessions
    // without seek/end information report zero, which the UI treats as unknown.
    let (mut position_ms, mut duration_ms) = (0u64, 0u64);
    if let Ok(timeline) = session.GetTimelineProperties() {
        let start = timeline.StartTime().map(|t| t.Duration).unwrap_or(0);
        let end = timeline.EndTime().map(|t| t.Duration).unwrap_or(0);
        let position = timeline.Position().map(|t| t.Duration).unwrap_or(0);
        if end > start {
            duration_ms = ((end - start) as u64) / 10_000;
        }
        if position > start {
            position_ms = ((position - start) as u64) / 10_000;
        }
        if duration_ms > 0 && position_ms > duration_ms {
            position_ms = duration_ms;
        }
    }

    MediaInfo {
        has_session: true,
        playing: status == PlaybackStatus::Playing,
        title: title.trim().to_string(),
        artist: artist.trim().to_string(),
        album: album.trim().to_string(),
        position_ms,
        duration_ms,
        source_app: source_app.trim().to_string(),
        media_type,
        repeat,
        thumbnail,
    }
}

/// Largest session thumbnail Bloop carries to the frontend as a data URL.
const MAX_THUMBNAIL_BYTES: u64 = 1_500_000;

#[cfg(windows)]
fn read_thumbnail_data_url(
    reference: &windows::Storage::Streams::IRandomAccessStreamReference,
) -> Option<String> {
    use windows::Storage::Streams::DataReader;
    let stream = reference.OpenReadAsync().ok()?.join().ok()?;
    let size = stream.Size().ok()?;
    if size == 0 || size > MAX_THUMBNAIL_BYTES {
        return None;
    }
    let kind = stream
        .ContentType()
        .map(|value| value.to_string_lossy())
        .unwrap_or_default();
    let kind = if kind.starts_with("image/") {
        kind
    } else {
        "image/jpeg".to_string()
    };
    let input = stream.GetInputStreamAt(0).ok()?;
    let reader = DataReader::CreateDataReader(&input).ok()?;
    let loaded = reader.LoadAsync(size as u32).ok()?.join().ok()? as usize;
    if loaded == 0 {
        return None;
    }
    let mut bytes = vec![0u8; loaded];
    reader.ReadBytes(&mut bytes).ok()?;
    Some(format!("data:{kind};base64,{}", base64_encode(&bytes)))
}

/// Minimal RFC 4648 base64 encoder for thumbnails (no extra crate).
fn base64_encode(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = *chunk.get(1).unwrap_or(&0) as u32;
        let b2 = *chunk.get(2).unwrap_or(&0) as u32;
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3f) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3f) as usize] as char);
        out.push(if chunk.len() > 1 { TABLE[((triple >> 6) & 0x3f) as usize] as char } else { '=' });
        out.push(if chunk.len() > 2 { TABLE[(triple & 0x3f) as usize] as char } else { '=' });
    }
    out
}

#[cfg(not(windows))]
fn read_system_media() -> MediaInfo {
    MediaInfo::default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn playing(title: &str) -> MediaInfo {
        MediaInfo {
            has_session: true,
            playing: true,
            title: title.into(),
            artist: "Artist".into(),
            album: "Album".into(),
            ..MediaInfo::default()
        }
    }

    #[test]
    fn play_start_pause_and_stop_transitions() {
        let paused = MediaInfo {
            has_session: true,
            playing: false,
            title: "Song".into(),
            ..MediaInfo::default()
        };

        // Starting from nothing -> paused session: nothing happens yet.
        assert!(events_between(&MediaInfo::default(), &paused).is_empty());

        // Play.
        assert_eq!(
            events_between(&paused, &playing("Song")),
            vec![ActivityEvent::MediaStarted]
        );

        // Pause.
        assert_eq!(
            events_between(&playing("Song"), &paused),
            vec![ActivityEvent::MediaPaused]
        );

        // Session disappears (app closed) while playing -> treated as pause.
        assert_eq!(
            events_between(&playing("Song"), &MediaInfo::default()),
            vec![ActivityEvent::MediaPaused]
        );
    }

    #[test]
    fn track_change_only_matters_while_playing() {
        assert_eq!(
            events_between(&playing("Song A"), &playing("Song B")),
            vec![ActivityEvent::TrackChanged]
        );

        let paused_a = MediaInfo {
            playing: false,
            ..playing("Song A")
        };
        let paused_b = MediaInfo {
            playing: false,
            ..playing("Song B")
        };
        assert!(events_between(&paused_a, &paused_b).is_empty());
        // Resuming a *different* track still counts as music starting.
        assert_eq!(
            events_between(&paused_a, &playing("Song B")),
            vec![ActivityEvent::MediaStarted]
        );
    }

    #[test]
    fn identical_snapshots_emit_nothing() {
        let state = playing("Song");
        assert!(events_between(&state, &state).is_empty());
    }

    #[test]
    fn base64_encoder_matches_rfc4648_vectors() {
        assert_eq!(base64_encode(b""), "");
        assert_eq!(base64_encode(b"f"), "Zg==");
        assert_eq!(base64_encode(b"fo"), "Zm8=");
        assert_eq!(base64_encode(b"foo"), "Zm9v");
        assert_eq!(base64_encode(b"foobar"), "Zm9vYmFy");
    }
}
