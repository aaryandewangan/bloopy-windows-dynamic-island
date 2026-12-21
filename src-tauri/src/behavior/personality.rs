//! Bloop's personality: how events translate into moods and animations, which
//! spontaneous behaviours exist, and how weights, cooldowns and intervals are
//! tuned.

use super::animation::Mood;
use super::engine::Context;
use super::priorities::*;

/// A reaction to an external event.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Reaction {
    pub mood: Mood,
    pub animation: &'static str,
    pub priority: u8,
    pub duration_ms: u64,
}

/// A resting (looping) state Bloop returns to when nothing else is happening.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BaseState {
    pub mood: Mood,
    pub animation: &'static str,
    pub priority: u8,
    pub duration_ms: u64,
}

/// One candidate for a spontaneous idle animation.
#[derive(Debug, Clone, Copy)]
pub struct SpontaneousKind {
    pub animation: &'static str,
    pub weight: u32,
    /// Minimum time before this animation may be chosen again.
    pub cooldown_ms: u64,
    pub duration_ms: u64,
}

/// Resting idle animation. It is also the marker the engine uses to recognise
/// that Bloop is free to do something spontaneous.
pub const BASE_IDLE_ANIMATION: &str = "breathe";

/// Base gap between spontaneous animations at frequency 3.
pub const MIN_SPONTANEOUS_INTERVAL_MS: u64 = 12_000;
pub const MAX_SPONTANEOUS_INTERVAL_MS: u64 = 30_000;

/// Spontaneous idle animations. Weights favour gentle "looking around" over
/// big actions like dozing off, and cooldowns make sure the same trick does
/// not repeat back-to-back.
pub const SPONTANEOUS: &[SpontaneousKind] = &[
    SpontaneousKind { animation: "look_around", weight: 26, cooldown_ms: 12_000, duration_ms: 2_600 },
    SpontaneousKind { animation: "stretch", weight: 14, cooldown_ms: 30_000, duration_ms: 2_200 },
    SpontaneousKind { animation: "tilt", weight: 14, cooldown_ms: 20_000, duration_ms: 2_000 },
    SpontaneousKind { animation: "hop", weight: 14, cooldown_ms: 18_000, duration_ms: 1_300 },
    SpontaneousKind { animation: "wiggle", weight: 12, cooldown_ms: 20_000, duration_ms: 1_500 },
    SpontaneousKind { animation: "yawn", weight: 10, cooldown_ms: 40_000, duration_ms: 3_000 },
    SpontaneousKind { animation: "doze", weight: 10, cooldown_ms: 60_000, duration_ms: 5_500 },
];

/// Multiplier applied to the spontaneous interval for a liveliness setting.
pub const fn frequency_multiplier(frequency: u8) -> f64 {
    match frequency {
        1 => 2.2,
        2 => 1.5,
        3 => 1.0,
        4 => 0.72,
        5 => 0.5,
        _ => 1.0,
    }
}

// --- Reactions -------------------------------------------------------------

pub fn on_user_hovered() -> Reaction {
    Reaction { mood: Mood::Curious, animation: "peek", priority: USER, duration_ms: 1_100 }
}

pub fn on_user_clicked() -> Reaction {
    Reaction { mood: Mood::Happy, animation: "bounce", priority: USER, duration_ms: 900 }
}

pub fn on_media_started() -> Reaction {
    Reaction { mood: Mood::Music, animation: "dance", priority: MEDIA, duration_ms: 2_400 }
}

pub fn on_track_changed() -> Reaction {
    Reaction { mood: Mood::Music, animation: "nod", priority: MEDIA, duration_ms: 1_800 }
}

pub fn on_media_paused() -> Reaction {
    Reaction { mood: Mood::Idle, animation: "settle", priority: MEDIA, duration_ms: 1_200 }
}

pub fn on_notification() -> Reaction {
    Reaction { mood: Mood::Curious, animation: "notice", priority: NOTIFICATION, duration_ms: 2_600 }
}

pub fn on_download_completed() -> Reaction {
    Reaction { mood: Mood::Happy, animation: "celebrate", priority: SYSTEM, duration_ms: 2_400 }
}

pub fn on_battery_low() -> Reaction {
    // A little startled at first, then the sleepy base state takes over.
    Reaction { mood: Mood::Surprised, animation: "startle", priority: SYSTEM, duration_ms: 1_500 }
}

pub fn on_charging_started() -> Reaction {
    Reaction { mood: Mood::Happy, animation: "perk", priority: SYSTEM, duration_ms: 2_000 }
}

pub fn on_battery_full() -> Reaction {
    Reaction { mood: Mood::Happy, animation: "celebrate", priority: SYSTEM, duration_ms: 2_400 }
}

/// The state Bloop rests in given the current environment.
pub fn base_state(context: &Context) -> BaseState {
    if context.media_playing {
        BaseState { mood: Mood::Music, animation: "groove", priority: MEDIA, duration_ms: 3_600 }
    } else if context.battery_low && !context.charging {
        BaseState { mood: Mood::Sleepy, animation: "sleepy", priority: SYSTEM, duration_ms: 6_000 }
    } else {
        BaseState { mood: Mood::Idle, animation: BASE_IDLE_ANIMATION, priority: super::priorities::SPONTANEOUS, duration_ms: 3_600 }
    }
}
