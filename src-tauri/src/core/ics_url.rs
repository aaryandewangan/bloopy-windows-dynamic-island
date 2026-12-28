//! Validation and normalisation for iCalendar (ICS) subscription links.
//!
//! One parser guards both `settings.json` (via [`normalize_ics_url`]) and the
//! WinHTTP fetch (via [`parse_ics_url`]) so a pasted link can only ever point
//! the backend at a plain web host: no local files, no custom protocol
//! handlers, no credentials in the URL, no fragments.

/// Longest accepted calendar link, in characters.
pub const MAX_ICS_URL_CHARS: usize = 2048;

/// A validated ICS link split into the pieces WinHTTP needs.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedIcsUrl {
    /// Normalised absolute URL (`webcal://` becomes `https://`, no fragment).
    pub url: String,
    /// Host name without IPv6 brackets.
    pub host: String,
    /// Effective TCP port (443 for https, 80 for http).
    pub port: u16,
    /// Path and query string, always starting with `/`.
    pub path: String,
    /// True when the URL uses https (or was given as webcal/webcals).
    pub secure: bool,
}

fn invalid_host() -> String {
    "That calendar link has an invalid host.".to_string()
}

/// Validates an ICS link and splits it for WinHTTP. Error strings are shown
/// to the user as-is and never echo the link itself (it is a secret).
pub fn parse_ics_url(raw: &str) -> Result<ParsedIcsUrl, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Paste your calendar's private ICS link first.".into());
    }
    if trimmed.chars().count() > MAX_ICS_URL_CHARS {
        return Err("That calendar link is too long.".into());
    }
    if trimmed.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err("That calendar link contains spaces or control characters. Paste it on one line without spaces.".into());
    }
    if !trimmed.is_ascii() {
        return Err("That calendar link contains unsupported characters. Copy the link exactly as your calendar provider shows it.".into());
    }
    let (scheme, rest) = trimmed
        .split_once("://")
        .ok_or_else(|| "That calendar link must start with https://, http:// or webcal://.".to_string())?;
    let secure = match scheme.to_ascii_lowercase().as_str() {
        "https" | "webcal" | "webcals" => true,
        "http" => false,
        _ => return Err("Calendar links must start with https://, http:// or webcal://.".into()),
    };

    // Fragments are never sent to the server; drop them before parsing the host.
    let rest = rest.split('#').next().unwrap_or("");
    let authority_end = rest.find(['/', '?']).unwrap_or(rest.len());
    let authority = &rest[..authority_end];
    let tail = &rest[authority_end..];
    if authority.is_empty() {
        return Err("That calendar link has no host.".into());
    }
    if authority.contains('@') {
        return Err("That calendar link must not contain a username or password.".into());
    }

    let (host_raw, port_raw, bracketed) = if let Some(stripped) = authority.strip_prefix('[') {
        let (host, after) = stripped
            .split_once(']')
            .ok_or_else(invalid_host)?;
        if after.is_empty() {
            (host, None, true)
        } else if let Some(port) = after.strip_prefix(':') {
            (host, Some(port), true)
        } else {
            return Err(invalid_host());
        }
    } else if let Some((host, port)) = authority.split_once(':') {
        if port.contains(':') {
            return Err(invalid_host());
        }
        (host, Some(port), false)
    } else {
        (authority, None, false)
    };

    let host = host_raw.to_ascii_lowercase();
    if bracketed {
        // IPv6 literal: hex digits, colons and IPv4-mapped dots only.
        if !host.contains(':')
            || host.is_empty()
            || host.len() > 45
            || !host
                .bytes()
                .all(|b| b.is_ascii_hexdigit() || b == b':' || b == b'.')
        {
            return Err(invalid_host());
        }
    } else {
        if host.is_empty() || host.len() > 253 {
            return Err(invalid_host());
        }
        for label in host.split('.') {
            if label.is_empty()
                || label.len() > 63
                || label.starts_with('-')
                || label.ends_with('-')
                || !label
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-')
            {
                return Err(invalid_host());
            }
        }
    }

    let port = match port_raw {
        Some(port) => {
            if port.is_empty() || !port.bytes().all(|b| b.is_ascii_digit()) {
                return Err("That calendar link has an invalid port.".into());
            }
            let parsed: u32 = port
                .parse()
                .map_err(|_| "That calendar link has an invalid port.".to_string())?;
            if parsed == 0 || parsed > 65_535 {
                return Err("That calendar link has an invalid port.".into());
            }
            parsed as u16
        }
        None => {
            if secure {
                443
            } else {
                80
            }
        }
    };

    let path = if tail.is_empty() {
        "/".to_string()
    } else if tail.starts_with('?') {
        format!("/{tail}")
    } else {
        tail.to_string()
    };

    let host_for_url = if bracketed {
        format!("[{host}]")
    } else {
        host.clone()
    };
    let default_port = if secure { 443 } else { 80 };
    let port_part = if port == default_port {
        String::new()
    } else {
        format!(":{port}")
    };
    let scheme_out = if secure { "https" } else { "http" };
    let url = format!("{scheme_out}://{host_for_url}{port_part}{path}");
    if url.chars().count() > MAX_ICS_URL_CHARS {
        return Err("That calendar link is too long.".into());
    }

    Ok(ParsedIcsUrl {
        url,
        host,
        port,
        path,
        secure,
    })
}

/// Normalised ICS link for persistence, or `None` when the input is invalid.
pub fn normalize_ics_url(raw: &str) -> Option<String> {
    parse_ics_url(raw).ok().map(|parsed| parsed.url)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn webcal_and_webcals_become_https() {
        let parsed = parse_ics_url("webcal://calendar.google.com/calendar/ical/abc/basic.ics").unwrap();
        assert_eq!(parsed.url, "https://calendar.google.com/calendar/ical/abc/basic.ics");
        assert_eq!(parsed.host, "calendar.google.com");
        assert_eq!(parsed.port, 443);
        assert_eq!(parsed.path, "/calendar/ical/abc/basic.ics");
        assert!(parsed.secure);

        let secure = parse_ics_url("webcals://outlook.office.com/owa/calendar/x/calendar.ics").unwrap();
        assert_eq!(secure.url, "https://outlook.office.com/owa/calendar/x/calendar.ics");
        assert!(secure.secure);
    }

    #[test]
    fn http_and_https_default_ports() {
        let https = parse_ics_url("https://calendar.google.com/cal.ics").unwrap();
        assert_eq!(https.port, 443);
        assert_eq!(https.url, "https://calendar.google.com/cal.ics");

        let http = parse_ics_url("http://example.com/cal.ics").unwrap();
        assert_eq!(http.port, 80);
        assert_eq!(http.url, "http://example.com/cal.ics");
        assert!(!http.secure);

        let custom = parse_ics_url("https://example.com:8443/cal.ics").unwrap();
        assert_eq!(custom.port, 8443);
        assert_eq!(custom.url, "https://example.com:8443/cal.ics");

        let explicit_http_default = parse_ics_url("http://example.com:80/cal.ics").unwrap();
        assert_eq!(explicit_http_default.url, "http://example.com/cal.ics");
    }

    #[test]
    fn scheme_host_and_whitespace_are_normalised() {
        let parsed = parse_ics_url("  HTTPS://Calendar.Google.COM/cal.ics#ignored  ").unwrap();
        assert_eq!(parsed.url, "https://calendar.google.com/cal.ics");
        assert_eq!(parsed.host, "calendar.google.com");
    }

    #[test]
    fn query_is_kept_and_fragment_is_dropped() {
        let parsed = parse_ics_url("https://example.com/cal?token=abc&x=1#frag").unwrap();
        assert_eq!(parsed.path, "/cal?token=abc&x=1");
        assert_eq!(parsed.url, "https://example.com/cal?token=abc&x=1");

        let query_only = parse_ics_url("https://example.com?token=abc").unwrap();
        assert_eq!(query_only.path, "/?token=abc");
        assert_eq!(query_only.url, "https://example.com/?token=abc");

        let no_path = parse_ics_url("https://example.com").unwrap();
        assert_eq!(no_path.path, "/");
        assert_eq!(no_path.url, "https://example.com/");
    }

    #[test]
    fn ipv6_literal_is_accepted_without_brackets_in_host() {
        let parsed = parse_ics_url("https://[2001:db8::1]:8443/cal.ics").unwrap();
        assert_eq!(parsed.host, "2001:db8::1");
        assert_eq!(parsed.port, 8443);
        assert_eq!(parsed.url, "https://[2001:db8::1]:8443/cal.ics");
    }

    #[test]
    fn invalid_schemes_are_rejected() {
        for raw in [
            "ftp://example.com/cal.ics",
            "file:///C:/secrets/cal.ics",
            "javascript:alert(1)",
            "ms-msdt:/id",
            "example.com/cal.ics",
            "",
            "   ",
        ] {
            assert!(parse_ics_url(raw).is_err(), "should reject {raw:?}");
        }
    }

    #[test]
    fn whitespace_and_control_characters_are_rejected() {
        assert!(parse_ics_url("https://example.com/cal .ics").is_err());
        assert!(parse_ics_url("https://example.com/cal.ics\n").is_ok(), "outer whitespace is trimmed");
        assert!(parse_ics_url("https://example.com/cal\n.ics").is_err());
        assert!(parse_ics_url("https://example.com/cal\t.ics").is_err());
        assert!(parse_ics_url("https://exa mple.com/cal.ics").is_err());
    }

    #[test]
    fn missing_or_bad_hosts_are_rejected() {
        for raw in [
            "https://",
            "https:///cal.ics",
            "https://:443/cal.ics",
            "https://user:pass@example.com/cal.ics",
            "https://user@example.com/cal.ics",
            "https://exa_mple.com/cal.ics",
            "https://-example.com/cal.ics",
            "https://example..com/cal.ics",
            "https://[not-ipv6]/cal.ics",
            "https://[2001:db8::1/cal.ics",
        ] {
            assert!(parse_ics_url(raw).is_err(), "should reject {raw:?}");
        }
    }

    #[test]
    fn bad_ports_are_rejected() {
        for raw in [
            "https://example.com:/cal.ics",
            "https://example.com:abc/cal.ics",
            "https://example.com:0/cal.ics",
            "https://example.com:99999/cal.ics",
        ] {
            assert!(parse_ics_url(raw).is_err(), "should reject {raw:?}");
        }
    }

    #[test]
    fn oversized_links_are_rejected() {
        let long = format!("https://example.com/{}", "a".repeat(MAX_ICS_URL_CHARS));
        assert!(parse_ics_url(&long).is_err());
        let padded = format!("  {}  ", "b".repeat(MAX_ICS_URL_CHARS + 1));
        assert!(parse_ics_url(&padded).is_err());
    }

    #[test]
    fn normalize_returns_none_for_invalid_links() {
        assert_eq!(
            normalize_ics_url(" webcal://calendar.google.com/cal.ics "),
            Some("https://calendar.google.com/cal.ics".to_string())
        );
        assert_eq!(normalize_ics_url("not a link"), None);
        assert_eq!(normalize_ics_url(""), None);
    }
}
