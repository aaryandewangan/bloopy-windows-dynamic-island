//! Battery integration built on `GetSystemPowerStatus`.
//!
//! Desktops without a battery report "no system battery"; Bloop then simply
//! treats the machine as running on AC power and never fires battery events.

use std::sync::Arc;
use std::thread;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::behavior;
use crate::core::events::ActivityEvent;
use crate::core::state::AppState;

/// Event name carrying a [`BatteryInfo`] snapshot to the frontend.
pub const BATTERY_EVENT: &str = "bloop://battery";

/// Laptops at or below this charge (and not charging) make Bloop sleepy.
pub const LOW_BATTERY_PERCENT: u8 = 20;

const POLL_INTERVAL: Duration = Duration::from_secs(10);

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct BatteryInfo {
    /// Charge percentage, or `None` when there is no battery (desktop) or the
    /// battery level is unknown.
    pub percent: Option<u8>,
    pub charging: bool,
    /// Battery is low and not charging.
    pub low: bool,
    pub ac_online: bool,
}

/// Translates a change between two battery readings into engine events.
pub fn events_between(previous: &BatteryInfo, next: &BatteryInfo) -> Vec<ActivityEvent> {
    let mut events = Vec::new();

    if next.low && !previous.low {
        events.push(ActivityEvent::BatteryLow {
            percent: next.percent.unwrap_or(0),
        });
    } else if !next.low && previous.low {
        events.push(ActivityEvent::BatteryOk);
    }

    let just_filled = next.percent == Some(100) && previous.percent != Some(100);
    if previous.charging && !next.charging && next.ac_online && just_filled {
        events.push(ActivityEvent::BatteryFull);
    } else if next.charging && !previous.charging {
        events.push(ActivityEvent::BatteryChargingStarted);
    } else if !next.charging && previous.charging {
        events.push(ActivityEvent::BatteryChargingEnded);
    }

    events
}

/// Reads the current power status. Never fails: unsupported systems report
/// "no battery".
#[cfg(windows)]
pub fn read() -> BatteryInfo {
    use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};

    const NO_SYSTEM_BATTERY: u8 = 128;
    const UNKNOWN: u8 = 255;
    const BATTERY_FLAG_CHARGING: u8 = 8;

    let mut status = SYSTEM_POWER_STATUS::default();
    // SAFETY: `GetSystemPowerStatus` only writes into the provided struct.
    if unsafe { GetSystemPowerStatus(&mut status) }.is_err() {
        return BatteryInfo::default();
    }

    let ac_online = status.ACLineStatus == 1;

    // 128 = no battery; both 128 and 255 also mean the other fields are
    // meaningless (255 can show up on some virtual machines).
    if status.BatteryFlag == NO_SYSTEM_BATTERY || status.BatteryFlag == UNKNOWN {
        return BatteryInfo {
            percent: None,
            charging: false,
            low: false,
            ac_online,
        };
    }

    let percent = (status.BatteryLifePercent <= 100).then_some(status.BatteryLifePercent);
    let charging =
        ac_online && (status.BatteryFlag & BATTERY_FLAG_CHARGING) != 0 && percent != Some(100);
    let low = percent.is_some_and(|p| p <= LOW_BATTERY_PERCENT) && !charging;

    BatteryInfo {
        percent,
        charging,
        low,
        ac_online,
    }
}

#[cfg(not(windows))]
pub fn read() -> BatteryInfo {
    BatteryInfo::default()
}

/// Starts the background thread that polls the power status.
pub fn spawn_watcher(app: AppHandle, state: Arc<AppState>) {
    let result = thread::Builder::new()
        .name("bloop-battery".into())
        .spawn(move || {
            let mut previous = state.battery.lock().unwrap().clone();
            loop {
                let next = read();
                if next != previous {
                    let events = events_between(&previous, &next);
                    *state.battery.lock().unwrap() = next.clone();
                    let _ = app.emit(BATTERY_EVENT, &next);
                    for event in events {
                        behavior::dispatch(&app, &state, event);
                    }
                    previous = next;
                }
                thread::sleep(POLL_INTERVAL);
            }
        });

    if let Err(error) = result {
        eprintln!("failed to start battery watcher: {error}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn laptop(percent: u8, charging: bool, ac_online: bool) -> BatteryInfo {
        BatteryInfo {
            percent: Some(percent),
            charging,
            low: percent <= LOW_BATTERY_PERCENT && !charging,
            ac_online,
        }
    }

    #[test]
    fn low_battery_and_recovery_events() {
        let healthy = laptop(80, false, false);
        let low = laptop(15, false, false);
        assert!(events_between(&healthy, &low)
            .contains(&ActivityEvent::BatteryLow { percent: 15 }));
        assert!(events_between(&low, &healthy).contains(&ActivityEvent::BatteryOk));
        assert!(events_between(&healthy, &healthy).is_empty());
    }

    #[test]
    fn plugging_in_from_low_clears_low_and_starts_charging() {
        let low = laptop(15, false, false);
        let plugged = laptop(15, true, true);
        let events = events_between(&low, &plugged);
        assert_eq!(
            events,
            vec![
                ActivityEvent::BatteryOk,
                ActivityEvent::BatteryChargingStarted
            ]
        );
    }

    #[test]
    fn reaching_full_reports_battery_full_instead_of_ended() {
        let almost = laptop(99, true, true);
        let full = laptop(100, false, true);
        assert_eq!(events_between(&almost, &full), vec![ActivityEvent::BatteryFull]);

        // Unplugging while charging simply ends charging.
        let unplugged = laptop(60, false, false);
        assert_eq!(
            events_between(&laptop(60, true, true), &unplugged),
            vec![ActivityEvent::BatteryChargingEnded]
        );
    }

    #[test]
    fn desktops_without_a_battery_never_fire_events() {
        let desktop = BatteryInfo {
            percent: None,
            charging: false,
            low: false,
            ac_online: true,
        };
        assert!(events_between(&BatteryInfo::default(), &desktop).is_empty());
        assert!(events_between(&desktop, &desktop).is_empty());
    }
}
