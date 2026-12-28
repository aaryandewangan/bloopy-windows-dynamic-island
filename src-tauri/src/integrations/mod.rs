//! Platform integrations that feed the behavior engine and the UI.
//!
//! Each integration runs in the background, keeps its slice of
//! [`crate::core::state::AppState`] up to date, emits updates to the frontend
//! and translates system changes into
//! [`crate::core::events::ActivityEvent`]s for the behavior engine.

pub mod app_logo;
pub mod audio;
pub mod battery;
pub mod bluetooth;
pub mod cursor;
pub mod devices;
pub mod fps;
pub mod focus;
pub mod game;
pub mod hardware;
pub mod media;
pub mod microphone;
pub mod network;
pub mod notifications;
pub mod radios;
pub mod startup;
pub mod visualizer;

/// Initializes the calling thread as a multi-threaded COM apartment for WinRT.
///
/// `S_FALSE` (the apartment was already initialized) is not an error, and the
/// apartment lives as long as the thread. Safe to call more than once.
///
/// Also holds one process-wide MTA reference for the lifetime of the process.
/// Without it, a short-lived helper thread (for example the one-shot thread a
/// settings toggle uses for `StartupTask`) would tear down the MTA when it
/// exits, which can invalidate WinRT activation factories that `windows-rs`
/// caches in process-wide statics.
#[cfg(windows)]
pub(crate) fn init_winrt() {
    use std::sync::Once;
    use windows::Win32::System::Com::CoIncrementMTAUsage;
    use windows::Win32::System::WinRT::{RoInitialize, RO_INIT_MULTITHREADED};

    static KEEP_MTA_ALIVE: Once = Once::new();
    KEEP_MTA_ALIVE.call_once(|| {
        // The cookie is intentionally never decremented: the MTA stays alive
        // until the process exits.
        let _ = unsafe { CoIncrementMTAUsage() };
    });

    // SAFETY: initializing the calling thread's COM apartment has no
    // preconditions.
    let _ = unsafe { RoInitialize(RO_INIT_MULTITHREADED) };
}
