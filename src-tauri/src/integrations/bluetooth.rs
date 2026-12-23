//! Bluetooth device battery levels via PnP device properties.
//! Windows exposes the Bluetooth battery service as device property
//! `{104EA319-6EE2-4701-BD47-8DDBF425BBE5} 2` on paired, connected devices.

use std::sync::Arc;
use std::thread;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

use crate::core::state::AppState;

pub const BLUETOOTH_EVENT: &str = "bloop://bluetooth";
const POLL_INTERVAL: Duration = Duration::from_secs(40);

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct BluetoothBattery {
    pub name: String,
    pub percent: u8,
}

/// Parses `name<TAB>percent` lines emitted by the query script.
pub fn parse_devices(output: &str) -> Vec<BluetoothBattery> {
    let mut devices: Vec<BluetoothBattery> = output
        .lines()
        .filter_map(|line| {
            let (name, value) = line.split_once('\t')?;
            let percent: u8 = value.trim().parse().ok()?;
            let name = name.trim();
            if name.is_empty() || percent > 100 {
                return None;
            }
            Some(BluetoothBattery {
                name: name.to_string(),
                percent,
            })
        })
        .collect();
    devices.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    devices.dedup_by(|a, b| a.name.eq_ignore_ascii_case(&b.name));
    devices
}

#[cfg(windows)]
fn query_devices() -> Vec<BluetoothBattery> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    // The script prints one `name<TAB>battery` line per connected device.
    let script = r#"[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-PnpDevice -Class Bluetooth -PresentOnly -ErrorAction SilentlyContinue | ForEach-Object { $b=(Get-PnpDeviceProperty -InstanceId $_.InstanceId -KeyName '{104EA319-6EE2-4701-BD47-8DDBF425BBE5} 2' -ErrorAction SilentlyContinue).Data; if ($null -ne $b -and "$b" -match '^\d+$') { "{0}`t{1}" -f $_.FriendlyName, [int]$b } }"#;
    let output = Command::new("powershell.exe")
        .args(["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
    match output {
        Ok(out) if out.status.success() => parse_devices(&String::from_utf8_lossy(&out.stdout)),
        _ => Vec::new(),
    }
}

#[cfg(not(windows))]
fn query_devices() -> Vec<BluetoothBattery> {
    Vec::new()
}

/// Polls connected Bluetooth devices every 40 seconds.
pub fn spawn_watcher(app: AppHandle, state: Arc<AppState>) {
    let result = thread::Builder::new()
        .name("bloop-bluetooth".into())
        .spawn(move || loop {
            let devices = query_devices();
            let changed = {
                let mut slot = state.bluetooth.lock().unwrap();
                let changed = *slot != devices;
                *slot = devices.clone();
                changed
            };
            if changed {
                let _ = app.emit(BLUETOOTH_EVENT, &devices);
            }
            thread::sleep(POLL_INTERVAL);
        });
    if let Err(error) = result {
        eprintln!("failed to start bluetooth watcher: {error}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_and_dedups_battery_lines() {
        let devices = parse_devices("WH-1000XM4\t78\nMX Master 3S\t64\nBad\tline\nBad\tline\nFoo\t150\n");
        assert_eq!(devices.len(), 2);
        assert_eq!(devices[0].percent, 64); // sorted by name: MX before WH
        assert_eq!(devices[1].name, "WH-1000XM4");
    }
}
