//! Wi-Fi / Bluetooth radio state and quick toggles (WinRT Radio API).

use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RadioInfo {
    /// `wifi` or `bluetooth`.
    pub kind: String,
    pub name: String,
    /// `on`, `off`, `disabled` or `unknown`.
    pub state: String,
    pub available: bool,
}

#[cfg(windows)]
mod win {
    use windows::Devices::Radios::{Radio, RadioAccessStatus, RadioKind, RadioState};

    use super::RadioInfo;

    fn kind_name(kind: RadioKind) -> Option<&'static str> {
        if kind == RadioKind::WiFi {
            Some("wifi")
        } else if kind == RadioKind::Bluetooth {
            Some("bluetooth")
        } else {
            None
        }
    }

    fn state_name(state: RadioState) -> &'static str {
        if state == RadioState::On {
            "on"
        } else if state == RadioState::Off {
            "off"
        } else if state == RadioState::Disabled {
            "disabled"
        } else {
            "unknown"
        }
    }

    fn all() -> Result<Vec<Radio>, String> {
        crate::integrations::init_winrt();
        let radios = Radio::GetRadiosAsync()
            .and_then(|op| op.join())
            .map_err(|e| format!("could not read radios: {e}"))?;
        let size = radios.Size().map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for index in 0..size {
            if let Ok(radio) = radios.GetAt(index) {
                out.push(radio);
            }
        }
        Ok(out)
    }

    pub fn list() -> Result<Vec<RadioInfo>, String> {
        let mut out = Vec::new();
        for radio in all()? {
            let (Ok(kind), Ok(name), Ok(state)) = (radio.Kind(), radio.Name(), radio.State())
            else {
                continue;
            };
            let Some(kind) = kind_name(kind) else {
                continue;
            };
            out.push(RadioInfo {
                kind: kind.into(),
                name: name.to_string_lossy(),
                state: state_name(state).into(),
                available: state != RadioState::Disabled && state != RadioState::Unknown,
            });
        }
        Ok(out)
    }

    pub fn set(kind: &str, on: bool) -> Result<(), String> {
        for radio in all()? {
            let Ok(radio_kind) = radio.Kind() else {
                continue;
            };
            if kind_name(radio_kind) != Some(kind) {
                continue;
            }
            let state = radio.State().map_err(|e| e.to_string())?;
            if state == RadioState::Disabled {
                return Err("Windows disabled this radio in Settings".into());
            }
            let target = if on { RadioState::On } else { RadioState::Off };
            if state == target {
                return Ok(());
            }
            let status = radio
                .SetStateAsync(target)
                .and_then(|op| op.join())
                .map_err(|e| format!("could not change the radio: {e}"))?;
            if status != RadioAccessStatus::Allowed {
                return Err("Windows did not allow the radio change".into());
            }
            return Ok(());
        }
        Err(format!("no {kind} radio was found"))
    }
}

#[cfg(windows)]
pub use win::{list, set};

#[cfg(not(windows))]
pub fn list() -> Result<Vec<RadioInfo>, String> {
    Ok(Vec::new())
}

#[cfg(not(windows))]
pub fn set(_kind: &str, _on: bool) -> Result<(), String> {
    Err("Radio toggles are only available on Windows.".into())
}
