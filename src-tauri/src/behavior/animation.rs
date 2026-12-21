//! Animation command schema shared with the frontend over Tauri events.

use serde::{Deserialize, Serialize};

/// Broad emotional state of the blob. Serialized as `snake_case`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Mood {
    Idle,
    Happy,
    Music,
    Curious,
    Sleepy,
    Surprised,
    Working,
}

/// What the frontend should play right now.
///
/// `nonce` increments for every emitted command and lets the UI restart an
/// animation when the same animation is triggered again.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AnimationCommand {
    pub state: Mood,
    pub animation: String,
    pub priority: u8,
    pub duration_ms: u64,
    pub nonce: u64,
}
