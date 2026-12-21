//! Activity events understood by the behavior engine.

/// Something that happened on the system or in the UI and may change how Bloop
/// feels. System integrations translate raw platform signals into these events
/// so the behavior layer stays independent of Windows APIs.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ActivityEvent {
    // Media (priority 4)
    MediaStarted,
    MediaPaused,
    /// Reserved for a session that stops without passing through paused.
    #[allow(dead_code)]
    MediaStopped,
    TrackChanged,
    // Notifications (priority 3)
    /// Posted by the Windows notification watcher when a new toast appears.
    NotificationReceived { app: String, title: String },
    // Battery / system (priority 5)
    BatteryLow { percent: u8 },
    BatteryChargingStarted,
    BatteryChargingEnded,
    BatteryFull,
    BatteryOk,
    // Downloads (priority 5, future integrations)
    /// Reserved for a future downloads integration.
    #[allow(dead_code)]
    DownloadCompleted,
    // User interaction (priority 2)
    UserClicked,
    UserHovered,
}
