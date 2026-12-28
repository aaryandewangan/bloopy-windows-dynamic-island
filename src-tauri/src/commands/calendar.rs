//! Opening meeting links (Teams, Zoom, Google Meet, Webex) in the default
//! Windows handler. Calendar events themselves come from the configured ICS
//! subscription link via `commands::outlook_calendar`.

/// Upper bound for a calendar URL handed back to Windows to open.
const MAX_OPEN_URL_CHARS: usize = 2048;

/// Accepts only web links and mailto links so the shell opener cannot be
/// pointed at local files, UNC paths or custom protocol handlers.
fn validate_open_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("There is no link to open.".into());
    }
    if trimmed.chars().count() > MAX_OPEN_URL_CHARS {
        return Err("That link is too long to open.".into());
    }
    if trimmed.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err("That link contains characters a browser cannot open.".into());
    }
    let lower = trimmed.to_ascii_lowercase();
    let web = lower.starts_with("https://") || lower.starts_with("http://");
    if !web && !lower.starts_with("mailto:") {
        return Err("Only http(s) meeting links and mailto links can be opened.".into());
    }
    if web {
        let rest = trimmed.split_once("://").map(|(_, r)| r).unwrap_or("");
        let host = rest.split(['/', '?', '#']).next().unwrap_or("");
        if host.is_empty() || host.starts_with(':') || host.contains('@') {
            return Err("That link has no valid host.".into());
        }
    }
    Ok(trimmed.to_string())
}

#[cfg(windows)]
fn open_external(target: &str) -> Result<(), String> {
    use windows::core::PCWSTR;
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    let operation: Vec<u16> = "open\0".encode_utf16().collect();
    let wide: Vec<u16> = target.encode_utf16().chain(std::iter::once(0)).collect();
    let result = unsafe {
        ShellExecuteW(
            None,
            PCWSTR(operation.as_ptr()),
            PCWSTR(wide.as_ptr()),
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    };
    // ShellExecuteW returns a value greater than 32 on success; anything else
    // is an error code (no association, missing file, access denied...).
    if result.0 as isize > 32 {
        Ok(())
    } else {
        Err("Windows could not find an app to open that link.".into())
    }
}

#[cfg(not(windows))]
fn open_external(_target: &str) -> Result<(), String> {
    Err("Opening meeting links is only available on Windows.".into())
}

/// Opens a meeting (Teams, Zoom, Meet, Webex) or mailto link in the default
/// Windows handler. Used by the calendar's Join buttons and reminder toasts.
#[tauri::command]
pub async fn open_calendar_url(url: String) -> Result<(), String> {
    let target = validate_open_url(&url)?;
    tauri::async_runtime::spawn_blocking(move || open_external(&target))
        .await
        .map_err(|e| format!("could not open the link: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn open_url_validation_blocks_local_targets() {
        assert!(validate_open_url("https://teams.microsoft.com/l/meetup-join/abc").is_ok());
        assert!(validate_open_url("https://us02web.zoom.us/j/123?pwd=abc").is_ok());
        assert!(validate_open_url("mailto:host@example.com").is_ok());
        assert!(validate_open_url("").is_err());
        assert!(validate_open_url("file:///C:/Windows/System32/cmd.exe").is_err());
        assert!(validate_open_url("javascript:alert(1)").is_err());
        assert!(validate_open_url("ms-msdt:/id").is_err());
        assert!(validate_open_url("cmd.exe /c calc").is_err());
        assert!(validate_open_url("https://teams.microsoft.com/join a meeting").is_err());
        assert!(validate_open_url("https://").is_err());
    }
}
