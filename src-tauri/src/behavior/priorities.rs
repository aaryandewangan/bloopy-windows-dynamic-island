//! Priority levels and interruption rules.
//!
//! Lower numbers win. The order mirrors the product spec:
//! 1 critical system events, 2 user interactions, 3 notifications, 4 active
//! media, 5 battery/system events, 6 spontaneous idle animations.

/// Reserved for critical system events in the product's priority scale; no
/// current integration emits a priority-1 event yet.
#[allow(dead_code)]
pub const CRITICAL: u8 = 1;
pub const USER: u8 = 2;
pub const NOTIFICATION: u8 = 3;
pub const MEDIA: u8 = 4;
pub const SYSTEM: u8 = 5;
pub const SPONTANEOUS: u8 = 6;

/// A command with `new_priority` may replace an active command with
/// `current_priority` only when it is at least as important. A low-priority
/// spontaneous idle animation can therefore never cut into a reaction, while
/// a notification (3) can interrupt media (4) or idle behaviour (6).
pub const fn can_interrupt(current_priority: u8, new_priority: u8) -> bool {
    new_priority <= current_priority
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn higher_priority_number_cannot_interrupt_lower() {
        assert!(!can_interrupt(NOTIFICATION, MEDIA));
        assert!(!can_interrupt(USER, NOTIFICATION));
        assert!(!can_interrupt(MEDIA, SYSTEM));
        assert!(can_interrupt(SPONTANEOUS, SPONTANEOUS));
    }

    #[test]
    fn more_important_events_can_interrupt() {
        assert!(can_interrupt(SPONTANEOUS, NOTIFICATION));
        assert!(can_interrupt(NOTIFICATION, USER));
        assert!(can_interrupt(MEDIA, MEDIA));
        assert!(can_interrupt(SYSTEM, SYSTEM));
    }
}
