//! Global hotkey chord parsing and canonical formatting.
//!
//! Settings store a single human-readable chord (for example
//! `Ctrl+Alt+Space`). The parser turns it into modifier flags plus a Windows
//! virtual-key code for `RegisterHotKey`, and [`HotkeyChord::label`] produces
//! the canonical spelling the UI displays. Frontend capture builds the same
//! canonical order: Ctrl, Alt, Shift, Win, Key.

/// Default summon chord; mirrored as `DEFAULT_HOTKEY` in
/// `src/services/bridge.ts`.
pub const DEFAULT_HOTKEY: &str = "Ctrl+Alt+Space";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct HotkeyChord {
    pub ctrl: bool,
    pub alt: bool,
    pub shift: bool,
    pub win: bool,
    pub vk: u32,
}

impl HotkeyChord {
    /// Canonical chord spelling, e.g. `Ctrl+Shift+K`.
    pub fn label(&self) -> String {
        let mut parts: Vec<String> = Vec::with_capacity(5);
        if self.ctrl {
            parts.push("Ctrl".to_string());
        }
        if self.alt {
            parts.push("Alt".to_string());
        }
        if self.shift {
            parts.push("Shift".to_string());
        }
        if self.win {
            parts.push("Win".to_string());
        }
        parts.push(key_name(self.vk));
        parts.join("+")
    }
}

/// Parses a chord string. Requires a single key and at least one of Ctrl, Alt
/// or Win so a bare letter or Shift+letter cannot hijack normal typing.
pub fn parse(raw: &str) -> Option<HotkeyChord> {
    let mut ctrl = false;
    let mut alt = false;
    let mut shift = false;
    let mut win = false;
    let mut vk: Option<u32> = None;

    for token in raw.split('+') {
        let token = token.trim();
        if token.is_empty() {
            return None;
        }
        match token.to_ascii_lowercase().as_str() {
            "ctrl" | "control" => ctrl = true,
            "alt" => alt = true,
            "shift" => shift = true,
            "win" | "windows" | "meta" | "super" => win = true,
            other => {
                if vk.is_some() {
                    return None;
                }
                vk = Some(key_vk(other)?);
            }
        }
    }

    let vk = vk?;
    if !(ctrl || alt || win) {
        return None;
    }
    Some(HotkeyChord { ctrl, alt, shift, win, vk })
}

/// Returns the canonical chord spelling, or `None` when the input is invalid.
pub fn normalize(raw: &str) -> Option<String> {
    parse(raw).map(|chord| chord.label())
}

fn key_vk(token: &str) -> Option<u32> {
    let vk = match token {
        "space" => 0x20,
        "tab" => 0x09,
        "enter" | "return" => 0x0D,
        "esc" | "escape" => 0x1B,
        "backspace" => 0x08,
        "delete" | "del" => 0x2E,
        "insert" | "ins" => 0x2D,
        "home" => 0x24,
        "end" => 0x23,
        "pageup" | "pgup" => 0x21,
        "pagedown" | "pgdn" => 0x22,
        "up" | "arrowup" => 0x26,
        "down" | "arrowdown" => 0x28,
        "left" | "arrowleft" => 0x25,
        "right" | "arrowright" => 0x27,
        _ => {
            if let Some(rest) = token.strip_prefix('f') {
                let number: u32 = rest.parse().ok()?;
                if (1..=24).contains(&number) && rest == number.to_string() {
                    return Some(0x70 + number - 1);
                }
                return None;
            }
            let bytes = token.as_bytes();
            if bytes.len() == 1 && bytes[0].is_ascii_alphabetic() {
                return Some(0x41 + (bytes[0].to_ascii_uppercase() - b'A') as u32);
            }
            if bytes.len() == 1 && bytes[0].is_ascii_digit() {
                return Some(0x30 + (bytes[0] - b'0') as u32);
            }
            return None;
        }
    };
    Some(vk)
}

fn key_name(vk: u32) -> String {
    match vk {
        0x20 => "Space".to_string(),
        0x09 => "Tab".to_string(),
        0x0D => "Enter".to_string(),
        0x1B => "Esc".to_string(),
        0x08 => "Backspace".to_string(),
        0x2E => "Delete".to_string(),
        0x2D => "Insert".to_string(),
        0x24 => "Home".to_string(),
        0x23 => "End".to_string(),
        0x21 => "PageUp".to_string(),
        0x22 => "PageDown".to_string(),
        0x26 => "Up".to_string(),
        0x28 => "Down".to_string(),
        0x25 => "Left".to_string(),
        0x27 => "Right".to_string(),
        0x30..=0x39 | 0x41..=0x5A => char::from(vk as u8).to_string(),
        0x70..=0x87 => format!("F{}", vk - 0x70 + 1),
        _ => "Key".to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_chord_parses_and_round_trips() {
        let chord = parse(DEFAULT_HOTKEY).expect("default chord");
        assert!(chord.ctrl && chord.alt && !chord.shift && !chord.win);
        assert_eq!(chord.vk, 0x20);
        assert_eq!(chord.label(), DEFAULT_HOTKEY);
        assert_eq!(normalize("  control + ALT + space ").as_deref(), Some(DEFAULT_HOTKEY));
    }

    #[test]
    fn modifiers_are_canonicalised() {
        assert_eq!(normalize("shift+win+ctrl+alt+k").as_deref(), Some("Ctrl+Alt+Shift+Win+K"));
        assert_eq!(normalize("meta+digit").as_deref(), None);
        assert_eq!(normalize("Ctrl+Alt+7").as_deref(), Some("Ctrl+Alt+7"));
        assert_eq!(normalize("Win+Shift+F12").as_deref(), Some("Shift+Win+F12"));
        assert_eq!(normalize("Ctrl+PageUp").as_deref(), Some("Ctrl+PageUp"));
        assert_eq!(normalize("Alt+ArrowLeft").as_deref(), Some("Alt+Left"));
    }

    #[test]
    fn invalid_chords_are_rejected() {
        assert_eq!(parse(""), None);
        assert_eq!(parse("K"), None);
        assert_eq!(parse("Shift+K"), None);
        assert_eq!(parse("Ctrl+Alt"), None);
        assert_eq!(parse("Ctrl+A+B"), None);
        assert_eq!(parse("Ctrl+Bogus"), None);
        assert_eq!(parse("Ctrl+F25"), None);
        assert_eq!(parse("Ctrl+F01"), None);
        assert_eq!(parse("Ctrl++A"), None);
        assert_eq!(parse("Ctrl+Alt+Space"), parse(DEFAULT_HOTKEY));
    }
}
