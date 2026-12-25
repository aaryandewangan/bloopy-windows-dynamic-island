//! Google Calendar ICS fetching (local, keyless: uses the calendar's secret iCal URL).

fn parse_url(raw: &str) -> Result<(String, u16, String, bool), String> {
    let trimmed = raw.trim();
    let normalized = if let Some(rest) = trimmed.strip_prefix("webcal://") {
        format!("https://{rest}")
    } else {
        trimmed.to_string()
    };
    let (scheme, rest) = normalized
        .split_once("://")
        .ok_or_else(|| "That calendar link is not a full URL.".to_string())?;
    let secure = match scheme.to_ascii_lowercase().as_str() {
        "https" => true,
        "http" => false,
        _ => return Err("Use an https:// Google Calendar iCal link.".to_string()),
    };
    let (hostport, path) = match rest.find('/') {
        Some(index) => (&rest[..index], &rest[index..]),
        None => (rest, "/"),
    };
    if hostport.is_empty() || hostport.contains('@') || hostport.contains(' ') {
        return Err("That calendar link has no valid host.".to_string());
    }
    let default_port = if secure { 443 } else { 80 };
    let (host, port) = match hostport.rsplit_once(':') {
        Some((h, p)) if !h.contains(']') => (
            h.to_string(),
            p.parse::<u16>().map_err(|_| "That calendar link has an invalid port.".to_string())?,
        ),
        _ => (hostport.to_string(), default_port),
    };
    if host.is_empty() {
        return Err("That calendar link has no valid host.".to_string());
    }
    Ok((host, port, path.to_string(), secure))
}
#[cfg(windows)]
fn fetch_ics(url: &str) -> Result<String, String> {
    use windows::core::PCWSTR;
    use windows::Win32::Networking::WinHttp::*;
    let (host, port, path, secure) = parse_url(url)?;
    let agent: Vec<u16> = "Bloop/0.2\0".encode_utf16().collect();
    let host_w: Vec<u16> = host.encode_utf16().chain(std::iter::once(0)).collect();
    let path_w: Vec<u16> = path.encode_utf16().chain(std::iter::once(0)).collect();
    let verb_w: Vec<u16> = "GET\0".encode_utf16().collect();
    unsafe {
        let session = WinHttpOpen(
            PCWSTR(agent.as_ptr()),
            WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
            PCWSTR::null(),
            PCWSTR::null(),
            0,
        );
        if session.is_null() {
            return Err("Could not start a network session.".into());
        }
        let _ = WinHttpSetTimeouts(session, 8000, 8000, 8000, 15000);
        let result = fetch_request(session, &host_w, port, &path_w, &verb_w, secure);
        let _ = WinHttpCloseHandle(session);
        result
    }
}
#[cfg(windows)]
unsafe fn fetch_request(
    session: *mut core::ffi::c_void,
    host_w: &[u16],
    port: u16,
    path_w: &[u16],
    verb_w: &[u16],
    secure: bool,
) -> Result<String, String> {
    use windows::core::PCWSTR;
    use windows::Win32::Networking::WinHttp::*;
    let connect = WinHttpConnect(session, PCWSTR(host_w.as_ptr()), port, 0);
    if connect.is_null() {
        return Err("Could not reach the calendar host.".into());
    }
    let flags = WINHTTP_OPEN_REQUEST_FLAGS(if secure { 0x0080_0000 } else { 0 });
    let request = WinHttpOpenRequest(
        connect,
        PCWSTR(verb_w.as_ptr()),
        PCWSTR(path_w.as_ptr()),
        PCWSTR::null(),
        PCWSTR::null(),
        std::ptr::null(),
        flags,
    );
    if request.is_null() {
        let _ = WinHttpCloseHandle(connect);
        return Err("Could not create the calendar request.".into());
    }
    let result = read_response(request);
    let _ = WinHttpCloseHandle(request);
    let _ = WinHttpCloseHandle(connect);
    result
}
#[cfg(windows)]
unsafe fn read_response(request: *mut core::ffi::c_void) -> Result<String, String> {
    use windows::core::PCWSTR;
    use windows::Win32::Networking::WinHttp::*;
    WinHttpSendRequest(request, None, None, 0, 0, 0)
        .map_err(|_| "Could not send the calendar request.".to_string())?;
    WinHttpReceiveResponse(request, std::ptr::null_mut())
        .map_err(|_| "Google Calendar did not respond.".to_string())?;
    let mut status: u32 = 0;
    let mut status_len = 4u32;
    let _ = WinHttpQueryHeaders(
        request,
        WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
        PCWSTR::null(),
        Some(&mut status as *mut u32 as *mut core::ffi::c_void),
        &mut status_len,
        std::ptr::null_mut(),
    );
    if status != 200 {
        return Err(format!("Google Calendar returned HTTP {status}. Check that the secret iCal link is still active."));
    }
    let mut bytes = Vec::new();
    let mut buf = [0u8; 8192];
    loop {
        let mut read = 0u32;
        let ok = WinHttpReadData(request, buf.as_mut_ptr() as *mut core::ffi::c_void, buf.len() as u32, &mut read);
        if ok.is_err() || read == 0 {
            break;
        }
        bytes.extend_from_slice(&buf[..read as usize]);
        if bytes.len() > 2_000_000 {
            break;
        }
    }
    if bytes.is_empty() {
        return Err("Google Calendar sent an empty calendar.".into());
    }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}
#[tauri::command]
pub async fn fetch_google_calendar(url: String) -> Result<String, String> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(move || fetch_ics(&url))
            .await
            .map_err(|e| format!("calendar fetch failed: {e}"))?
    }
    #[cfg(not(windows))]
    {
        let _ = url;
        Err("Google Calendar sync is only available on Windows.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_https_and_webcal_links() {
        let (host, port, path, secure) =
            parse_url("https://calendar.google.com/calendar/ical/abc/basic.ics").unwrap();
        assert_eq!(host, "calendar.google.com");
        assert_eq!(port, 443);
        assert_eq!(path, "/calendar/ical/abc/basic.ics");
        assert!(secure);
        let (host, _, _, _) = parse_url("webcal://calendar.google.com/x.ics").unwrap();
        assert_eq!(host, "calendar.google.com");
        assert!(parse_url("ftp://example.com/x.ics").is_err());
        assert!(parse_url("not a url").is_err());
    }
}
