//! Live network throughput and Wi-Fi link info (no admin required).

use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::core::state::AppState;

pub const NETWORK_EVENT: &str = "bloop://network";

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct NetworkInfo {
    pub available: bool,
    pub is_wifi: bool,
    pub ssid: String,
    /// Wi-Fi signal quality 0..100.
    pub signal: Option<u8>,
    pub down_bps: u64,
    pub up_bps: u64,
}

#[cfg(windows)]
mod win {
    use windows::Win32::NetworkManagement::IpHelper::{FreeMibTable, GetIfTable2, MIB_IF_TABLE2};
    use windows::Win32::NetworkManagement::Ndis::IfOperStatusUp;
    use windows::Win32::NetworkManagement::WiFi::{
        wlan_intf_opcode_current_connection, WlanCloseHandle, WlanEnumInterfaces,
        WlanFreeMemory, WlanOpenHandle, WlanQueryInterface, WLAN_CONNECTION_ATTRIBUTES,
        WLAN_INTERFACE_INFO_LIST,
    };

    /// Returns (rx_bytes, tx_bytes, any_wifi_up, any_ethernet_up).
    pub fn totals() -> (u64, u64, bool, bool) {
        let mut table: *mut MIB_IF_TABLE2 = std::ptr::null_mut();
        if unsafe { GetIfTable2(&mut table) }.is_err() || table.is_null() {
            return (0, 0, false, false);
        }
        let mut rx = 0u64;
        let mut tx = 0u64;
        let mut wifi = false;
        let mut eth = false;
        unsafe {
            let count = (*table).NumEntries as usize;
            let rows = std::ptr::slice_from_raw_parts((*table).Table.as_ptr(), count);
            for row in &*rows {
                if row.OperStatus != IfOperStatusUp {
                    continue;
                }
                if row.Type == 71 {
                    wifi = true;
                } else if row.Type == 6 {
                    eth = true;
                } else {
                    continue;
                }
                rx += row.InOctets;
                tx += row.OutOctets;
            }
            FreeMibTable(table as *const _);
        }
        (rx, tx, wifi, eth)
    }

    /// Returns `(ssid, signal_quality)` for the connected Wi-Fi network.
    pub fn wifi_info() -> Option<(String, u8)> {
        let mut negotiated = 0u32;
        let mut handle = windows::Win32::Foundation::HANDLE::default();
        if unsafe { WlanOpenHandle(2, None, &mut negotiated, &mut handle) } != 0 {
            return None;
        }
        let mut list: *mut WLAN_INTERFACE_INFO_LIST = std::ptr::null_mut();
        let enum_err = unsafe { WlanEnumInterfaces(handle, None, &mut list) };
        let mut result = None;
        if enum_err == 0 && !list.is_null() {
            unsafe {
                let count = (*list).dwNumberOfItems as usize;
                let first = (*list).InterfaceInfo.as_ptr();
                for index in 0..count {
                    let info = &*first.add(index);
                    let mut size = 0u32;
                    let mut data: *mut core::ffi::c_void = std::ptr::null_mut();
                    let q = WlanQueryInterface(
                        handle,
                        &info.InterfaceGuid,
                        wlan_intf_opcode_current_connection,
                        None,
                        &mut size,
                        &mut data,
                        None,
                    );
                    if q == 0 && !data.is_null() {
                        if size as usize >= core::mem::size_of::<WLAN_CONNECTION_ATTRIBUTES>() {
                            let attrs = &*(data as *const WLAN_CONNECTION_ATTRIBUTES);
                            if attrs.isState.0 == 1 {
                                let assoc = &attrs.wlanAssociationAttributes;
                                let len = (assoc.dot11Ssid.uSSIDLength as usize).min(32);
                                let ssid = String::from_utf8_lossy(&assoc.dot11Ssid.ucSSID[..len])
                                    .to_string();
                                let signal = assoc.wlanSignalQuality.min(100) as u8;
                                result = Some((ssid, signal));
                            }
                        }
                        WlanFreeMemory(data as *const _);
                    }
                    if result.is_some() {
                        break;
                    }
                }
                WlanFreeMemory(list as *const _);
            }
        }
        unsafe {
            let _ = WlanCloseHandle(handle, None);
        }
        result
    }
}

/// Samples throughput every second and Wi-Fi link info every few seconds.
pub fn spawn_watcher(app: AppHandle, state: Arc<AppState>) {
    let result = thread::Builder::new()
        .name("bloop-network".into())
        .spawn(move || {
            let mut previous: Option<(u64, u64, Instant)> = None;
            let mut wifi_cache: Option<(String, u8)> = None;
            let mut ticks: u32 = 0;
            loop {
                #[cfg(windows)]
                let (rx, tx, is_wifi, is_eth) = win::totals();
                #[cfg(not(windows))]
                let (rx, tx, is_wifi, is_eth) = (0u64, 0u64, false, false);
                let now = Instant::now();
                let (mut down, mut up) = (0u64, 0u64);
                if let Some((prev_rx, prev_tx, prev_at)) = previous {
                    let secs = now.duration_since(prev_at).as_secs_f64().max(0.05);
                    if rx >= prev_rx {
                        down = ((rx - prev_rx) as f64 / secs) as u64;
                    }
                    if tx >= prev_tx {
                        up = ((tx - prev_tx) as f64 / secs) as u64;
                    }
                }
                previous = Some((rx, tx, now));
                if ticks % 5 == 0 {
                    #[cfg(windows)]
                    {
                        wifi_cache = if is_wifi { win::wifi_info() } else { None };
                    }
                }
                ticks = ticks.wrapping_add(1);
                let info = NetworkInfo {
                    available: is_wifi || is_eth,
                    is_wifi,
                    ssid: wifi_cache.as_ref().map(|(s, _)| s.clone()).unwrap_or_default(),
                    signal: wifi_cache.as_ref().map(|(_, q)| *q),
                    down_bps: down,
                    up_bps: up,
                };
                let changed = {
                    let mut slot = state.network.lock().unwrap();
                    let changed = *slot != info;
                    *slot = info.clone();
                    changed
                };
                if changed {
                    let _ = app.emit(NETWORK_EVENT, &info);
                }
                thread::sleep(Duration::from_secs(1));
            }
        });
    if let Err(error) = result {
        eprintln!("failed to start network watcher: {error}");
    }
}

/// Formats a byte rate for compact chips (`0 B/s`, `84 KB/s`, `1.2 MB/s`).
pub fn format_rate(bytes_per_sec: u64) -> String {
    let v = bytes_per_sec as f64;
    if v < 1024.0 {
        format!("{bytes_per_sec} B/s")
    } else if v < 1024.0 * 1024.0 {
        format!("{:.0} KB/s", v / 1024.0)
    } else {
        format!("{:.1} MB/s", v / (1024.0 * 1024.0))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_rates() {
        assert_eq!(format_rate(512), "512 B/s");
        assert_eq!(format_rate(84 * 1024), "84 KB/s");
        assert_eq!(format_rate(1_258_291), "1.2 MB/s");
    }
}
