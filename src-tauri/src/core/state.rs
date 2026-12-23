//! Shared runtime state managed by Tauri and locked by commands and
//! background integrations.

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Instant;

use serde::Serialize;

use crate::behavior::animation::AnimationCommand;
use crate::behavior::engine::BehaviorEngine;
use crate::core::config::{BloopSettings, CompactSize};
use crate::integrations::battery::BatteryInfo;
use crate::integrations::cursor::EyeVector;
use crate::integrations::bluetooth::BluetoothBattery;
use crate::integrations::devices::DeviceInfo;
use crate::integrations::focus::{FocusInfo, FocusTimer};
use crate::integrations::network::NetworkInfo;
use crate::integrations::game::GameInfo;
use crate::integrations::hardware::HardwareInfo;
use crate::integrations::media::MediaInfo;
use crate::integrations::notifications::{DismissRequest, NotificationEntry, NotificationInfo};

/// Monotonic millisecond clock. The behavior engine works with milliseconds
/// from an arbitrary epoch, so all timestamps come from one shared clock.
pub struct Clock(Instant);

impl Clock {
    pub fn new() -> Self {
        Self(Instant::now())
    }

    pub fn now_ms(&self) -> u64 {
        self.0.elapsed().as_millis() as u64
    }
}

impl Default for Clock {
    fn default() -> Self {
        Self::new()
    }
}

pub struct AppState {
    pub clock: Clock,
    pub engine: Mutex<BehaviorEngine>,
    pub settings: Mutex<BloopSettings>,
    pub media: Mutex<MediaInfo>,
    pub notification: Mutex<NotificationInfo>,
    pub notifications: Mutex<Vec<NotificationEntry>>,
    /// Notification ids snoozed in Bloop until a Unix-millisecond deadline.
    pub notification_snoozed: Mutex<BTreeMap<String, u64>>,
    /// Channel to the notification watcher, used to dismiss toasts in Windows.
    pub notification_dismiss: Mutex<Option<std::sync::mpsc::Sender<DismissRequest>>>,
    pub battery: Mutex<BatteryInfo>,
    pub hardware: Mutex<HardwareInfo>,
    pub game: Mutex<GameInfo>,
    pub devices: Mutex<DeviceInfo>,
    pub eye: Mutex<EyeVector>,
    /// Mirrors the window shape; `true` while the expanded panel is showing.
    pub expanded: AtomicBool,
    /// Current visible size of the compact pill in logical pixels, measured
    /// from its content by the frontend so the window can stretch to fit.
    /// Starts as the mini Bloop-only pill to avoid a full-pill flash at launch.
    pub compact_size: Mutex<CompactSize>,
    pub focus: FocusTimer,
    pub bluetooth: Mutex<Vec<BluetoothBattery>>,
    pub network: Mutex<NetworkInfo>,
}

impl AppState {
    pub fn new(settings: BloopSettings, seed: u64) -> Self {
        Self {
            clock: Clock::new(),
            engine: Mutex::new(BehaviorEngine::new(settings.clone(), seed)),
            settings: Mutex::new(settings),
            media: Mutex::new(MediaInfo::default()),
            notification: Mutex::new(NotificationInfo::default()),
            notifications: Mutex::new(Vec::new()),
            notification_snoozed: Mutex::new(BTreeMap::new()),
            notification_dismiss: Mutex::new(None),
            battery: Mutex::new(BatteryInfo::default()),
            hardware: Mutex::new(HardwareInfo::default()),
            game: Mutex::new(GameInfo::default()),
            devices: Mutex::new(DeviceInfo::default()),
            eye: Mutex::new(EyeVector::default()),
            expanded: AtomicBool::new(false),
            compact_size: Mutex::new(CompactSize::MINI),
            focus: FocusTimer::new(),
            bluetooth: Mutex::new(Vec::new()),
            network: Mutex::new(NetworkInfo::default()),
        }
    }

    pub fn is_expanded(&self) -> bool {
        self.expanded.load(Ordering::SeqCst)
    }

    /// Visible size of the compact pill in logical pixels.
    pub fn compact_size(&self) -> CompactSize {
        *self.compact_size.lock().unwrap()
    }

    pub fn set_compact_size(&self, size: CompactSize) {
        *self.compact_size.lock().unwrap() = size;
    }
}

/// Everything the frontend needs to render its first frame.
#[derive(Debug, Clone, Serialize)]
pub struct Snapshot {
    pub command: Option<AnimationCommand>,
    pub media: MediaInfo,
    pub notification: NotificationInfo,
    pub notifications: Vec<NotificationEntry>,
    pub battery: BatteryInfo,
    pub hardware: HardwareInfo,
    pub game: GameInfo,
    pub devices: DeviceInfo,
    pub eye: EyeVector,
    pub settings: BloopSettings,
    pub expanded: bool,
    pub focus: FocusInfo,
    pub bluetooth: Vec<BluetoothBattery>,
    pub network: NetworkInfo,
}

impl Snapshot {
    pub fn capture(state: &AppState) -> Self {
        Self {
            command: state.engine.lock().unwrap().current_command().cloned(),
            media: state.media.lock().unwrap().clone(),
            notification: state.notification.lock().unwrap().clone(),
            notifications: state.notifications.lock().unwrap().clone(),
            battery: state.battery.lock().unwrap().clone(),
            hardware: state.hardware.lock().unwrap().clone(),
            game: state.game.lock().unwrap().clone(),
            devices: state.devices.lock().unwrap().clone(),
            eye: *state.eye.lock().unwrap(),
            settings: state.settings.lock().unwrap().clone(),
            expanded: state.is_expanded(),
            focus: state.focus.info(),
            bluetooth: state.bluetooth.lock().unwrap().clone(),
            network: state.network.lock().unwrap().clone(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn snapshot_contains_live_state() {
        let settings = BloopSettings::default();
        let state = AppState::new(settings.clone(), 1);
        // Put the engine into its idle base like the first tick would.
        state.engine.lock().unwrap().tick(0);

        let snapshot = Snapshot::capture(&state);
        assert_eq!(snapshot.settings, settings);
        assert_eq!(snapshot.command.unwrap().animation, "breathe");
        assert!(!snapshot.expanded);
        assert!(!snapshot.media.playing);
        assert_eq!(snapshot.notification, NotificationInfo::default());
        assert_eq!(snapshot.battery.percent, None);
        assert_eq!(snapshot.hardware, HardwareInfo::default());
        assert_eq!(snapshot.devices, DeviceInfo::default());
        assert_eq!(snapshot.eye, EyeVector::default());
    }
}
