//! Direct ICS calendar sync. The user pastes their calendar's private ICS
//! subscription link once (Google Calendar "Secret address in iCal format",
//! Outlook.com published calendar, ...). Bloop fetches that link over WinHTTP,
//! expands recurring events inside the requested window and returns one JSON
//! snapshot. Nothing is sent anywhere except a GET for the feed; the link is
//! never echoed back in messages or logs.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;

use chrono::{DateTime, Duration as ChronoDuration, NaiveDate, NaiveDateTime, TimeZone as _, Utc};
use chrono_tz::Tz as IanaTz;
use icalendar::rrule::{RRule, RRuleSet, Tz, Unvalidated};
use icalendar::{Calendar, Component, EventLike, Property};
use serde::{Deserialize, Serialize};

use crate::core::ics_url::{parse_ics_url, ParsedIcsUrl};
use crate::core::state::AppState;

/// Hard ceiling on events returned for one range.
pub const MAX_EVENTS: usize = 400;
/// Widest span accepted by the command; the UI asks for a month plus padding.
pub const MAX_RANGE_MS: i64 = 70 * 86_400_000;
/// Cap on the downloaded feed (~400 events with bodies is well under this).
const MAX_ICS_BYTES: usize = 8 * 1024 * 1024;
/// Upper bound on recurrence steps examined per event, so an ancient
/// minutely rule or a never-ending series cannot wedge the command.
const MAX_STEPS_PER_EVENT: usize = 100_000;
/// Cap on parsed RDATE/EXDATE values per event.
const MAX_RDATE_EXDATE: usize = 2_000;
/// UID prefix kept in occurrence ids so a long UID cannot push the start
/// timestamp out of the id when it is truncated.
const MAX_UID_CHARS: usize = 300;

/// One meeting occurrence produced from the ICS feed.
/// Field names are camelCase on the wire (frontend `OutlookRawEvent`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutlookCalendarEvent {
    pub id: String,
    pub title: String,
    pub start_ms: i64,
    pub end_ms: i64,
    pub all_day: bool,
    pub location: String,
    pub body: String,
}

/// Result of one calendar read. `status` is one of `ok`, `not_configured`,
/// `unavailable` or `failed`; `message` explains non-ok states in a line the
/// UI can show as-is.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OutlookCalendarSnapshot {
    pub status: String,
    pub events: Vec<OutlookCalendarEvent>,
    pub message: String,
}

impl OutlookCalendarSnapshot {
    fn from_status(status: &str, message: impl Into<String>) -> Self {
        Self {
            status: status.to_string(),
            events: Vec::new(),
            message: message.into(),
        }
    }
}

fn truncate_chars(value: &str, max: usize) -> String {
    value.chars().take(max).collect()
}

/// Keeps events overlapping the requested range, normalises text and applies
/// the house caps before anything reaches the UI.
fn sanitize_events(
    events: Vec<OutlookCalendarEvent>,
    range_start_ms: i64,
    range_end_ms: i64,
) -> Vec<OutlookCalendarEvent> {
    let mut kept: Vec<OutlookCalendarEvent> = events
        .into_iter()
        .filter(|event| {
            if event.id.trim().is_empty() || event.start_ms > event.end_ms {
                return false;
            }
            event.end_ms >= range_start_ms && event.start_ms <= range_end_ms
        })
        .map(|mut event| {
            event.id = truncate_chars(event.id.trim(), 400);
            event.title = truncate_chars(event.title.trim(), 300);
            if event.title.is_empty() {
                event.title = "(No title)".to_string();
            }
            event.location = truncate_chars(event.location.trim(), 300);
            event.body = truncate_chars(event.body.trim(), 4000);
            event
        })
        .collect();
    kept.sort_by(|a, b| {
        a.start_ms
            .cmp(&b.start_ms)
            .then_with(|| a.title.cmp(&b.title))
    });
    kept.truncate(MAX_EVENTS);
    kept
}

/// Clamps the requested span so the expander never walks a huge date range.
fn clamp_range(range_start_ms: i64, range_end_ms: i64) -> Option<(i64, i64)> {
    if range_end_ms <= range_start_ms {
        return None;
    }
    Some((range_start_ms, range_end_ms.min(range_start_ms.saturating_add(MAX_RANGE_MS))))
}

// ---------------------------------------------------------------------------
// Command
// ---------------------------------------------------------------------------

/// Fetches and expands the configured ICS link for the given epoch-millisecond
/// range. Empty settings yield `not_configured` so the UI shows the link form.
#[tauri::command]
pub async fn outlook_calendar_events(
    state: tauri::State<'_, Arc<AppState>>,
    range_start_ms: i64,
    range_end_ms: i64,
) -> Result<OutlookCalendarSnapshot, String> {
    let Some((start, end)) = clamp_range(range_start_ms, range_end_ms) else {
        return Ok(OutlookCalendarSnapshot::from_status("failed", "Invalid calendar range."));
    };
    let saved = state
        .settings
        .lock()
        .map(|settings| settings.calendar_ics_url.clone())
        .unwrap_or_default();
    let parsed = match parse_ics_url(&saved) {
        Ok(parsed) => parsed,
        Err(_) => {
            return Ok(OutlookCalendarSnapshot::from_status(
                "not_configured",
                "Paste your calendar's private ICS link to see events here.",
            ));
        }
    };
    let snapshot = match tauri::async_runtime::spawn_blocking(move || load_snapshot(&parsed, start, end)).await {
        Ok(snapshot) => snapshot,
        Err(err) => OutlookCalendarSnapshot::from_status(
            "failed",
            format!("Calendar sync failed: {err}"),
        ),
    };
    Ok(snapshot)
}

fn load_snapshot(parsed: &ParsedIcsUrl, range_start_ms: i64, range_end_ms: i64) -> OutlookCalendarSnapshot {
    match http_get(parsed) {
        Ok(body) => snapshot_from_ics(&body, range_start_ms, range_end_ms),
        Err(message) => OutlookCalendarSnapshot::from_status("failed", message),
    }
}

/// Decodes a downloaded feed: honours UTF-16 BOMs (some Exchange exports are
/// UTF-16), otherwise treats the body as UTF-8 and strips a leading BOM.
fn decode_body(body: &[u8]) -> String {
    if let Some(rest) = body.strip_prefix(&[0xFF, 0xFE]) {
        let units: Vec<u16> = rest
            .chunks_exact(2)
            .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
            .collect();
        return String::from_utf16_lossy(&units).trim_start_matches('\u{feff}').to_string();
    }
    if let Some(rest) = body.strip_prefix(&[0xFE, 0xFF]) {
        let units: Vec<u16> = rest
            .chunks_exact(2)
            .map(|pair| u16::from_be_bytes([pair[0], pair[1]]))
            .collect();
        return String::from_utf16_lossy(&units).trim_start_matches('\u{feff}').to_string();
    }
    String::from_utf8_lossy(body).trim_start_matches('\u{feff}').to_string()
}

#[cfg(windows)]
fn http_get(parsed: &ParsedIcsUrl) -> Result<String, String> {
    use windows::core::{Error, PCWSTR};
    use windows::Win32::Networking::WinHttp::{
        WinHttpCloseHandle, WinHttpConnect, WinHttpOpen, WinHttpOpenRequest, WinHttpQueryDataAvailable,
        WinHttpQueryHeaders, WinHttpReadData, WinHttpReceiveResponse, WinHttpSendRequest, WinHttpSetOption,
        WinHttpSetTimeouts, WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, WINHTTP_ACCESS_TYPE_DEFAULT_PROXY,
        WINHTTP_FLAG_SECURE, WINHTTP_OPEN_REQUEST_FLAGS, WINHTTP_OPTION_REDIRECT_POLICY,
        WINHTTP_OPTION_REDIRECT_POLICY_DISALLOW_HTTPS_TO_HTTP, WINHTTP_QUERY_FLAG_NUMBER,
        WINHTTP_QUERY_STATUS_CODE,
    };

    /// Closes a WinHTTP handle on every exit path.
    struct Handle(*mut core::ffi::c_void);
    impl Drop for Handle {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    let _ = WinHttpCloseHandle(self.0);
                }
            }
        }
    }

    fn wide(value: &str) -> Vec<u16> {
        value.encode_utf16().chain(std::iter::once(0)).collect()
    }

    /// Turns a WinHTTP failure into a line the UI can show. The secret link is
    /// never included.
    fn describe(err: &Error) -> String {
        let hr = err.code().0 as u32;
        let win32 = if (hr & 0xFFFF_0000) == 0x8007_0000 {
            hr & 0x0000_FFFF
        } else {
            hr
        };
        match win32 {
            12002 => "The calendar link timed out. Check your connection and try again.".to_string(),
            12007 => "That calendar host could not be found. Check the link and try again.".to_string(),
            12029 => "Could not connect to the calendar server. Check your connection and try again.".to_string(),
            12156 => "The calendar link redirected to an address that is not allowed.".to_string(),
            12175 => "The calendar server's secure connection could not be verified.".to_string(),
            other => format!("The calendar link could not be fetched (network error {other})."),
        }
    }

    let agent = wide("Bloop/0.2");
    // AUTOMATIC_PROXY picks up WinINET/system proxy settings; older builds
    // reject the flag, so fall back to the default proxy configuration.
    let mut session = unsafe {
        WinHttpOpen(
            PCWSTR(agent.as_ptr()),
            WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
            PCWSTR::null(),
            PCWSTR::null(),
            0,
        )
    };
    if session.is_null() {
        session = unsafe {
            WinHttpOpen(
                PCWSTR(agent.as_ptr()),
                WINHTTP_ACCESS_TYPE_DEFAULT_PROXY,
                PCWSTR::null(),
                PCWSTR::null(),
                0,
            )
        };
    }
    if session.is_null() {
        return Err(describe(&Error::from_thread()));
    }
    let session = Handle(session);

    unsafe {
        WinHttpSetTimeouts(session.0, 10_000, 10_000, 10_000, 20_000).map_err(|e| describe(&e))?;
        // Default policy already blocks https -> http redirects; set it
        // explicitly so a downgrade never happens regardless of OS defaults.
        let policy = WINHTTP_OPTION_REDIRECT_POLICY_DISALLOW_HTTPS_TO_HTTP.to_le_bytes();
        let _ = WinHttpSetOption(
            Some(session.0 as *const core::ffi::c_void),
            WINHTTP_OPTION_REDIRECT_POLICY,
            Some(&policy),
        );
    }

    let host = wide(&parsed.host);
    let connect = unsafe { WinHttpConnect(session.0, PCWSTR(host.as_ptr()), parsed.port, 0) };
    if connect.is_null() {
        return Err(describe(&Error::from_thread()));
    }
    let connect = Handle(connect);

    let verb = wide("GET");
    let object = wide(&parsed.path);
    let flags = if parsed.secure {
        WINHTTP_FLAG_SECURE
    } else {
        WINHTTP_OPEN_REQUEST_FLAGS(0)
    };
    let request = unsafe {
        WinHttpOpenRequest(
            connect.0,
            PCWSTR(verb.as_ptr()),
            PCWSTR(object.as_ptr()),
            PCWSTR::null(),
            PCWSTR::null(),
            std::ptr::null(),
            flags,
        )
    };
    if request.is_null() {
        return Err(describe(&Error::from_thread()));
    }
    let request = Handle(request);

    unsafe {
        WinHttpSendRequest(request.0, None, None, 0, 0, 0).map_err(|e| describe(&e))?;
        WinHttpReceiveResponse(request.0, std::ptr::null_mut()).map_err(|e| describe(&e))?;
    }

    let mut status: u32 = 0;
    let mut status_len = std::mem::size_of::<u32>() as u32;
    unsafe {
        WinHttpQueryHeaders(
            request.0,
            WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
            PCWSTR::null(),
            Some(&mut status as *mut u32 as *mut core::ffi::c_void),
            &mut status_len,
            std::ptr::null_mut(),
        )
        .map_err(|e| describe(&e))?;
    }
    if status != 200 {
        return Err(match status {
            401 | 403 => format!(
                "The calendar link was refused (HTTP {status}). Republish the secret ICS address and paste the new link."
            ),
            404 | 410 => format!(
                "The calendar link was not found (HTTP {status}). Check that the calendar still publishes to this address."
            ),
            other => format!("The calendar link returned HTTP {other}. Check that the link is still published."),
        });
    }

    let mut body: Vec<u8> = Vec::new();
    loop {
        let mut available: u32 = 0;
        unsafe {
            WinHttpQueryDataAvailable(request.0, &mut available).map_err(|e| describe(&e))?;
        }
        if available == 0 {
            break;
        }
        let want = available.min(64 * 1024) as usize;
        let mut chunk = vec![0u8; want];
        let mut read: u32 = 0;
        unsafe {
            WinHttpReadData(
                request.0,
                chunk.as_mut_ptr() as *mut core::ffi::c_void,
                want as u32,
                &mut read,
            )
            .map_err(|e| describe(&e))?;
        }
        if read == 0 {
            break;
        }
        if body.len() + read as usize > MAX_ICS_BYTES {
            return Err("The calendar feed is larger than 8 MB and was not loaded.".to_string());
        }
        body.extend_from_slice(&chunk[..read as usize]);
    }
    if body.is_empty() {
        return Err("The calendar link returned an empty reply. Check the link and try again.".to_string());
    }
    Ok(decode_body(&body))
}

#[cfg(not(windows))]
fn http_get(_parsed: &ParsedIcsUrl) -> Result<String, String> {
    Err("Calendar sync is only available on Windows.".to_string())
}

// ---------------------------------------------------------------------------
// ICS parsing and recurrence expansion
// ---------------------------------------------------------------------------

/// A DTSTART/DTEND/RDATE/EXDATE value resolved onto the `rrule` timezone
/// wrapper, keeping whether it was a DATE-only (all-day) value.
#[derive(Debug, Clone, Copy)]
struct ResolvedTime {
    dt: DateTime<Tz>,
    all_day: bool,
}

/// One VEVENT reduced to the fields the expander needs.
#[derive(Debug, Clone)]
struct RawEvent {
    uid: String,
    title: String,
    location: String,
    body: String,
    start: ResolvedTime,
    end: Option<ResolvedTime>,
    duration_ms: Option<i64>,
    all_day: bool,
    rrule: Option<String>,
    rdates: Vec<ResolvedTime>,
    exdates: Vec<i64>,
    recurrence_id: Option<i64>,
    cancelled: bool,
}

#[derive(Debug, Clone, Copy)]
struct ExpandedOccurrence {
    start_ms: i64,
    end_ms: i64,
}

/// How long one occurrence lasts.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Span {
    Timed(i64),
    Days(i64),
}

/// Windows timezone names found in Outlook.com published ICS feeds mapped to
/// IANA names understood by `chrono-tz`. Names are matched case-insensitively.
const WINDOWS_TZ_IDS: &[(&str, &str)] = &[
    ("Dateline Standard Time", "Etc/GMT+12"),
    ("UTC-11", "Etc/GMT+11"),
    ("Aleutian Standard Time", "America/Adak"),
    ("Hawaiian Standard Time", "Pacific/Honolulu"),
    ("Marquesas Standard Time", "Pacific/Marquesas"),
    ("Alaskan Standard Time", "America/Anchorage"),
    ("UTC-09", "Etc/GMT+9"),
    ("Pacific Standard Time (Mexico)", "America/Tijuana"),
    ("UTC-08", "Etc/GMT+8"),
    ("Pacific Standard Time", "America/Los_Angeles"),
    ("US Mountain Standard Time", "America/Phoenix"),
    ("Mountain Standard Time (Mexico)", "America/Mazatlan"),
    ("Mountain Standard Time", "America/Denver"),
    ("Yukon Standard Time", "America/Whitehorse"),
    ("Central America Standard Time", "America/Guatemala"),
    ("Central Standard Time", "America/Chicago"),
    ("Easter Island Standard Time", "Pacific/Easter"),
    ("Central Standard Time (Mexico)", "America/Mexico_City"),
    ("Canada Central Standard Time", "America/Regina"),
    ("SA Pacific Standard Time", "America/Bogota"),
    ("Eastern Standard Time (Mexico)", "America/Cancun"),
    ("Eastern Standard Time", "America/New_York"),
    ("Haiti Standard Time", "America/Port-au-Prince"),
    ("Cuba Standard Time", "America/Havana"),
    ("US Eastern Standard Time", "America/Indiana/Indianapolis"),
    ("Turks And Caicos Standard Time", "America/Grand_Turk"),
    ("Paraguay Standard Time", "America/Asuncion"),
    ("Atlantic Standard Time", "America/Halifax"),
    ("Venezuela Standard Time", "America/Caracas"),
    ("Central Brazilian Standard Time", "America/Cuiaba"),
    ("SA Western Standard Time", "America/La_Paz"),
    ("Pacific SA Standard Time", "America/Santiago"),
    ("Newfoundland Standard Time", "America/St_Johns"),
    ("Tocantins Standard Time", "America/Araguaina"),
    ("E. South America Standard Time", "America/Sao_Paulo"),
    ("SA Eastern Standard Time", "America/Cayenne"),
    ("Argentina Standard Time", "America/Buenos_Aires"),
    ("Greenland Standard Time", "America/Nuuk"),
    ("Montevideo Standard Time", "America/Montevideo"),
    ("Magallanes Standard Time", "America/Punta_Arenas"),
    ("Saint Pierre Standard Time", "America/Miquelon"),
    ("Bahia Standard Time", "America/Bahia"),
    ("UTC-02", "Etc/GMT+2"),
    ("Azores Standard Time", "Atlantic/Azores"),
    ("Cape Verde Standard Time", "Atlantic/Cape_Verde"),
    ("UTC", "Etc/UTC"),
    ("GMT Standard Time", "Europe/London"),
    ("Greenwich Standard Time", "Atlantic/Reykjavik"),
    ("W. Europe Standard Time", "Europe/Berlin"),
    ("Central Europe Standard Time", "Europe/Budapest"),
    ("Romance Standard Time", "Europe/Paris"),
    ("Central European Standard Time", "Europe/Warsaw"),
    ("W. Central Africa Standard Time", "Africa/Lagos"),
    ("Jordan Standard Time", "Asia/Amman"),
    ("GTB Standard Time", "Europe/Bucharest"),
    ("Middle East Standard Time", "Asia/Beirut"),
    ("Egypt Standard Time", "Africa/Cairo"),
    ("E. Europe Standard Time", "Europe/Chisinau"),
    ("Syria Standard Time", "Asia/Damascus"),
    ("West Bank Standard Time", "Asia/Hebron"),
    ("South Africa Standard Time", "Africa/Johannesburg"),
    ("FLE Standard Time", "Europe/Kiev"),
    ("Israel Standard Time", "Asia/Jerusalem"),
    ("South Sudan Standard Time", "Africa/Juba"),
    ("Kaliningrad Standard Time", "Europe/Kaliningrad"),
    ("Sudan Standard Time", "Africa/Khartoum"),
    ("Libya Standard Time", "Africa/Tripoli"),
    ("Namibia Standard Time", "Africa/Windhoek"),
    ("Arabic Standard Time", "Asia/Baghdad"),
    ("Turkey Standard Time", "Europe/Istanbul"),
    ("Arab Standard Time", "Asia/Riyadh"),
    ("Belarus Standard Time", "Europe/Minsk"),
    ("Russian Standard Time", "Europe/Moscow"),
    ("E. Africa Standard Time", "Africa/Nairobi"),
    ("Iran Standard Time", "Asia/Tehran"),
    ("Arabian Standard Time", "Asia/Dubai"),
    ("Astrakhan Standard Time", "Europe/Astrakhan"),
    ("Azerbaijan Standard Time", "Asia/Baku"),
    ("Russia Time Zone 3", "Europe/Samara"),
    ("Mauritius Standard Time", "Indian/Mauritius"),
    ("Saratov Standard Time", "Europe/Saratov"),
    ("Georgian Standard Time", "Asia/Tbilisi"),
    ("Volgograd Standard Time", "Europe/Volgograd"),
    ("Caucasus Standard Time", "Asia/Yerevan"),
    ("Afghanistan Standard Time", "Asia/Kabul"),
    ("West Asia Standard Time", "Asia/Tashkent"),
    ("Ekaterinburg Standard Time", "Asia/Yekaterinburg"),
    ("Pakistan Standard Time", "Asia/Karachi"),
    ("Qyzylorda Standard Time", "Asia/Qyzylorda"),
    ("India Standard Time", "Asia/Kolkata"),
    ("Sri Lanka Standard Time", "Asia/Colombo"),
    ("Nepal Standard Time", "Asia/Kathmandu"),
    ("Central Asia Standard Time", "Asia/Bishkek"),
    ("Bangladesh Standard Time", "Asia/Dhaka"),
    ("Omsk Standard Time", "Asia/Omsk"),
    ("Myanmar Standard Time", "Asia/Yangon"),
    ("SE Asia Standard Time", "Asia/Bangkok"),
    ("Altai Standard Time", "Asia/Barnaul"),
    ("W. Mongolia Standard Time", "Asia/Hovd"),
    ("North Asia Standard Time", "Asia/Krasnoyarsk"),
    ("N. Central Asia Standard Time", "Asia/Novosibirsk"),
    ("Tomsk Standard Time", "Asia/Tomsk"),
    ("China Standard Time", "Asia/Shanghai"),
    ("North Asia East Standard Time", "Asia/Irkutsk"),
    ("Singapore Standard Time", "Asia/Singapore"),
    ("W. Australia Standard Time", "Australia/Perth"),
    ("Taipei Standard Time", "Asia/Taipei"),
    ("Ulaanbaatar Standard Time", "Asia/Ulaanbaatar"),
    ("Aus Central W. Standard Time", "Australia/Eucla"),
    ("Transbaikal Standard Time", "Asia/Chita"),
    ("Tokyo Standard Time", "Asia/Tokyo"),
    ("North Korea Standard Time", "Asia/Pyongyang"),
    ("Korea Standard Time", "Asia/Seoul"),
    ("Yakutsk Standard Time", "Asia/Yakutsk"),
    ("Cen. Australia Standard Time", "Australia/Adelaide"),
    ("AUS Central Standard Time", "Australia/Darwin"),
    ("E. Australia Standard Time", "Australia/Brisbane"),
    ("AUS Eastern Standard Time", "Australia/Sydney"),
    ("West Pacific Standard Time", "Pacific/Port_Moresby"),
    ("Tasmania Standard Time", "Australia/Hobart"),
    ("Vladivostok Standard Time", "Asia/Vladivostok"),
    ("Lord Howe Standard Time", "Australia/Lord_Howe"),
    ("Bougainville Standard Time", "Pacific/Bougainville"),
    ("Russia Time Zone 10", "Asia/Srednekolymsk"),
    ("Magadan Standard Time", "Asia/Magadan"),
    ("Norfolk Standard Time", "Pacific/Norfolk"),
    ("Sakhalin Standard Time", "Asia/Sakhalin"),
    ("Central Pacific Standard Time", "Pacific/Guadalcanal"),
    ("Russia Time Zone 11", "Asia/Kamchatka"),
    ("New Zealand Standard Time", "Pacific/Auckland"),
    ("UTC+12", "Etc/GMT-12"),
    ("Fiji Standard Time", "Pacific/Fiji"),
    ("Chatham Islands Standard Time", "Pacific/Chatham"),
    ("UTC+13", "Etc/GMT-13"),
    ("Tonga Standard Time", "Pacific/Tongatapu"),
    ("Samoa Standard Time", "Pacific/Apia"),
    ("Line Islands Standard Time", "Pacific/Kiritimati"),
];

fn windows_tz_to_iana(tzid: &str) -> Option<&'static str> {
    WINDOWS_TZ_IDS
        .iter()
        .find(|(windows, _)| windows.eq_ignore_ascii_case(tzid))
        .map(|(_, iana)| *iana)
}

/// Maps an ICS TZID (IANA name, Windows display name, or a prefixed name like
/// `/mozilla.org/.../Europe/Berlin`) to an `rrule` timezone. Unknown IDs fall
/// back to local time, which keeps floating wall-clock times usable.
fn resolve_tzid(raw: &str) -> Tz {
    let tzid = raw.trim().trim_matches('"').trim();
    if tzid.is_empty() {
        return Tz::LOCAL;
    }
    if let Ok(tz) = tzid.parse::<IanaTz>() {
        return Tz::from(tz);
    }
    if let Some(iana) = windows_tz_to_iana(tzid) {
        if let Ok(tz) = iana.parse::<IanaTz>() {
            return Tz::from(tz);
        }
    }
    let parts: Vec<&str> = tzid.trim_matches('/').split('/').collect();
    for take in (2..=3).rev() {
        if parts.len() >= take {
            let candidate = parts[parts.len() - take..].join("/");
            if let Ok(tz) = candidate.parse::<IanaTz>() {
                return Tz::from(tz);
            }
        }
    }
    Tz::LOCAL
}

/// Converts a wall-clock time in `tz` to an instant. Times landing in a DST
/// spring-forward gap are shifted an hour forward; ambiguous fall-back times
/// take the earliest (pre-transition) offset.
fn local_to_rrule(tz: Tz, naive: NaiveDateTime) -> Option<DateTime<Tz>> {
    tz.from_local_datetime(&naive).earliest().or_else(|| {
        tz.from_local_datetime(&(naive + ChronoDuration::hours(1)))
            .earliest()
    })
}

/// Parses one DATE or DATE-TIME value (also the start of a PERIOD value).
fn parse_value(raw: &str, tzid: Option<&str>) -> Option<ResolvedTime> {
    let value = raw.trim();
    let value = value.split('/').next().unwrap_or("").trim();
    if value.is_empty() {
        return None;
    }
    if value.len() == 8 && value.bytes().all(|b| b.is_ascii_digit()) {
        let date = NaiveDate::parse_from_str(value, "%Y%m%d").ok()?;
        let naive = date.and_hms_opt(0, 0, 0)?;
        let dt = local_to_rrule(Tz::LOCAL, naive)?;
        return Some(ResolvedTime { dt, all_day: true });
    }
    if let Some(stripped) = value.strip_suffix('Z').or_else(|| value.strip_suffix('z')) {
        let naive = NaiveDateTime::parse_from_str(stripped, "%Y%m%dT%H%M%S").ok()?;
        let dt = Tz::UTC.from_utc_datetime(&naive);
        return Some(ResolvedTime { dt, all_day: false });
    }
    let naive = NaiveDateTime::parse_from_str(value, "%Y%m%dT%H%M%S").ok()?;
    let tz = tzid.map(resolve_tzid).unwrap_or(Tz::LOCAL);
    let dt = local_to_rrule(tz, naive)?;
    Some(ResolvedTime { dt, all_day: false })
}

fn param_value<'a>(prop: &'a Property, key: &str) -> Option<&'a str> {
    prop.params()
        .iter()
        .find(|(name, _)| name.eq_ignore_ascii_case(key))
        .map(|(_, param)| param.value())
}

fn parse_date_prop(prop: Option<&Property>) -> Option<ResolvedTime> {
    let prop = prop?;
    parse_value(prop.value(), param_value(prop, "TZID"))
}

/// Parses an RFC 5545 DURATION value (`P1D`, `PT1H30M`, `P1W`, ...). Months
/// and years are nominal and not used for event durations, so they fail.
fn parse_duration_ms(raw: &str) -> Option<i64> {
    let trimmed = raw.trim();
    let positive = trimmed
        .strip_prefix('+')
        .or_else(|| trimmed.strip_prefix('-'))
        .unwrap_or(trimmed);
    let body = positive.strip_prefix('P')?;
    let mut total_ms: i64 = 0;
    let mut digits = String::new();
    let mut any = false;
    let mut in_time = false;
    for ch in body.chars() {
        if ch == 'T' {
            in_time = true;
            continue;
        }
        if ch.is_ascii_digit() {
            digits.push(ch);
            continue;
        }
        let value: i64 = digits.parse().ok()?;
        digits.clear();
        let factor: i64 = match ch {
            'W' => 7 * 86_400_000,
            'D' => 86_400_000,
            'H' if in_time => 3_600_000,
            'M' if in_time => 60_000,
            'S' if in_time => 1_000,
            _ => return None,
        };
        total_ms = total_ms.checked_add(value.checked_mul(factor)?)?;
        any = true;
    }
    any.then_some(total_ms)
}

fn collect_date_list(ev: &icalendar::Event, key: &str) -> Vec<ResolvedTime> {
    let mut out = Vec::new();
    let mut push_prop = |prop: &Property| {
        let tzid = param_value(prop, "TZID");
        for item in prop.value().split(',') {
            if out.len() >= MAX_RDATE_EXDATE {
                break;
            }
            if let Some(parsed) = parse_value(item, tzid) {
                out.push(parsed);
            }
        }
    };
    if let Some(props) = ev.multi_properties().get(key) {
        for prop in props {
            push_prop(prop);
        }
    }
    if let Some(prop) = ev.properties().get(key) {
        push_prop(prop);
    }
    out
}

fn read_event(ev: &icalendar::Event) -> Option<RawEvent> {
    let start_prop = ev.properties().get("DTSTART")?;
    let start = parse_date_prop(Some(start_prop))?;
    let end = parse_date_prop(ev.properties().get("DTEND"));
    let duration_ms = ev
        .properties()
        .get("DURATION")
        .and_then(|prop| parse_duration_ms(prop.value()));
    let all_day = start.all_day;
    let uid = ev.get_uid().unwrap_or("").trim().to_string();
    let cancelled = ev
        .property_value("STATUS")
        .map(|status| status.trim().eq_ignore_ascii_case("CANCELLED"))
        .unwrap_or(false);
    let rdates = collect_date_list(ev, "RDATE");
    let exdates = collect_date_list(ev, "EXDATE")
        .into_iter()
        .map(|value| value.dt.timestamp_millis())
        .collect();
    let recurrence_id = ev
        .properties()
        .get("RECURRENCE-ID")
        .and_then(|prop| parse_date_prop(Some(prop)))
        .map(|value| value.dt.timestamp_millis());
    Some(RawEvent {
        uid,
        title: ev.get_summary().unwrap_or("").trim().to_string(),
        location: ev.get_location().unwrap_or("").trim().to_string(),
        body: ev.get_description().unwrap_or("").trim().to_string(),
        start,
        end,
        duration_ms,
        all_day,
        rrule: ev
            .property_value("RRULE")
            .map(|rule| rule.trim().to_string())
            .filter(|rule| !rule.is_empty()),
        rdates,
        exdates,
        recurrence_id,
        cancelled,
    })
}

/// Duration of one occurrence: DTEND wins, then DURATION, then the RFC
/// defaults (one day for DATE-only events, zero for timed events).
fn span_for(event: &RawEvent) -> Span {
    if let Some(end) = event.end {
        if event.all_day {
            let days = (end.dt.date_naive() - event.start.dt.date_naive()).num_days();
            return Span::Days(days.max(1));
        }
        let ms = end.dt.timestamp_millis() - event.start.dt.timestamp_millis();
        if ms > 0 {
            return Span::Timed(ms);
        }
        if let Some(duration) = event.duration_ms.filter(|ms| *ms > 0) {
            return Span::Timed(duration);
        }
        return Span::Timed(0);
    }
    if event.all_day {
        if let Some(duration) = event.duration_ms.filter(|ms| *ms > 0) {
            return Span::Days((duration / 86_400_000).max(1));
        }
        return Span::Days(1);
    }
    Span::Timed(event.duration_ms.filter(|ms| *ms > 0).unwrap_or(0))
}

/// End instant for an occurrence starting at `start`. All-day spans end at
/// local midnight after their last day, so DST changes never spill a day.
fn end_ms_for(start: DateTime<Tz>, span: Span) -> i64 {
    match span {
        Span::Timed(ms) => start.timestamp_millis().saturating_add(ms),
        Span::Days(days) => {
            let end_date = start.date_naive() + ChronoDuration::days(days);
            let naive = end_date.and_hms_opt(0, 0, 0).unwrap_or_default();
            local_to_rrule(start.timezone(), naive)
                .map(|dt| dt.timestamp_millis())
                .unwrap_or_else(|| start.timestamp_millis().saturating_add(days.saturating_mul(86_400_000)))
        }
    }
}

/// Expands one non-override event into occurrences overlapping the range.
/// `skip_starts` holds RECURRENCE-ID instants replaced by override VEVENTs.
fn expand_master(
    event: &RawEvent,
    range_start_ms: i64,
    range_end_ms: i64,
    skip_starts: &BTreeSet<i64>,
) -> Vec<ExpandedOccurrence> {
    let span = span_for(event);
    let dt_start = event.start.dt;
    let tz = dt_start.timezone();
    let exdates: BTreeSet<i64> = event.exdates.iter().copied().collect();
    let mut out: Vec<ExpandedOccurrence> = Vec::new();
    let mut seen: BTreeSet<i64> = BTreeSet::new();

    let emit = |dt: DateTime<Tz>, out: &mut Vec<ExpandedOccurrence>, seen: &mut BTreeSet<i64>| {
        let start_ms = dt.timestamp_millis();
        if start_ms > range_end_ms {
            return;
        }
        if !seen.insert(start_ms) {
            return;
        }
        if exdates.contains(&start_ms) || skip_starts.contains(&start_ms) {
            return;
        }
        let end_ms = end_ms_for(dt, span);
        if end_ms < range_start_ms {
            return;
        }
        out.push(ExpandedOccurrence { start_ms, end_ms });
    };

    if let Some(rule_text) = &event.rrule {
        let valid_rule = rule_text
            .parse::<RRule<Unvalidated>>()
            .ok()
            .and_then(|rule| rule.validate(dt_start).ok());
        if let Some(rule) = valid_rule {
            // RFC 5545: DTSTART is always the first instance, even when it
            // does not satisfy the rule pattern; adding it as an RDATE keeps
            // the rrule crate from dropping it.
            let mut set = RRuleSet::new(dt_start).rrule(rule).rdate(dt_start);
            for rdate in &event.rdates {
                set = set.rdate(rdate.dt.with_timezone(&tz));
            }
            for exdate in &event.exdates {
                if let Some(utc) = DateTime::<Utc>::from_timestamp_millis(*exdate) {
                    set = set.exdate(utc.with_timezone(&Tz::UTC));
                }
            }
            for dt in set.limit().into_iter().take(MAX_STEPS_PER_EVENT) {
                // Occurrences arrive in ascending order; once past the range
                // end nothing later can overlap it.
                if dt.timestamp_millis() > range_end_ms {
                    break;
                }
                emit(dt, &mut out, &mut seen);
            }
            return out;
        }
        // An RRULE the parser rejects degrades to a single occurrence instead
        // of dropping the meeting entirely.
    }

    emit(dt_start, &mut out, &mut seen);
    for rdate in &event.rdates {
        emit(rdate.dt.with_timezone(&tz), &mut out, &mut seen);
    }
    out
}

fn build_event(event: &RawEvent, id: String, start_ms: i64, end_ms: i64) -> OutlookCalendarEvent {
    OutlookCalendarEvent {
        id,
        title: event.title.clone(),
        start_ms,
        end_ms,
        all_day: event.all_day,
        location: event.location.clone(),
        body: event.body.clone(),
    }
}

fn occurrence_base(event: &RawEvent, anonymous_index: &mut usize) -> String {
    if event.uid.is_empty() {
        *anonymous_index += 1;
        format!("ics-{}", *anonymous_index)
    } else {
        truncate_chars(&event.uid, MAX_UID_CHARS)
    }
}

/// Expands every parsed VEVENT into concrete occurrences within the range,
/// applying RECURRENCE-ID overrides and dropping cancelled entries.
fn expand_events(
    parsed: Vec<RawEvent>,
    range_start_ms: i64,
    range_end_ms: i64,
) -> Vec<OutlookCalendarEvent> {
    // RECURRENCE-ID instants per UID: the master must not emit these, because
    // the matching override VEVENT replaces them (possibly at a new time).
    let mut overridden: BTreeMap<String, BTreeSet<i64>> = BTreeMap::new();
    for event in &parsed {
        if let Some(rid) = event.recurrence_id {
            if !event.uid.is_empty() {
                overridden.entry(event.uid.clone()).or_default().insert(rid);
            }
        }
    }

    let mut out: Vec<OutlookCalendarEvent> = Vec::new();
    let mut anonymous_index = 0usize;

    for event in &parsed {
        if event.cancelled {
            continue;
        }
        let span = span_for(event);
        if event.recurrence_id.is_some() {
            // Moved or edited single occurrence: its own DTSTART/DTEND win.
            let start_ms = event.start.dt.timestamp_millis();
            let end_ms = end_ms_for(event.start.dt, span);
            if end_ms < range_start_ms || start_ms > range_end_ms {
                continue;
            }
            let base = occurrence_base(event, &mut anonymous_index);
            out.push(build_event(event, format!("{base}@{start_ms}"), start_ms, end_ms));
            continue;
        }
        let base = occurrence_base(event, &mut anonymous_index);
        if event.rrule.is_some() || !event.rdates.is_empty() {
            let skip = if event.uid.is_empty() {
                BTreeSet::new()
            } else {
                overridden.get(&event.uid).cloned().unwrap_or_default()
            };
            for occurrence in expand_master(event, range_start_ms, range_end_ms, &skip) {
                out.push(build_event(
                    event,
                    format!("{base}@{}", occurrence.start_ms),
                    occurrence.start_ms,
                    occurrence.end_ms,
                ));
            }
            continue;
        }
        let start_ms = event.start.dt.timestamp_millis();
        if event.exdates.contains(&start_ms) {
            continue;
        }
        let end_ms = end_ms_for(event.start.dt, span);
        if end_ms < range_start_ms || start_ms > range_end_ms {
            continue;
        }
        out.push(build_event(event, format!("{base}@{start_ms}"), start_ms, end_ms));
    }
    out
}

fn snapshot_from_ics(body: &str, range_start_ms: i64, range_end_ms: i64) -> OutlookCalendarSnapshot {
    let text = body.trim_start_matches('\u{feff}').trim_start();
    if !text.contains("BEGIN:VCALENDAR") && !text.contains("BEGIN:VEVENT") {
        return OutlookCalendarSnapshot::from_status(
            "failed",
            "That link did not return an iCalendar feed. Paste the calendar's secret ICS address, not its web page.",
        );
    }
    let calendar = match text.parse::<Calendar>() {
        Ok(calendar) => calendar,
        Err(_) => {
            return OutlookCalendarSnapshot::from_status(
                "failed",
                "The calendar feed could not be read. Check the link and try again.",
            )
        }
    };
    let parsed: Vec<RawEvent> = calendar.events().filter_map(read_event).collect();
    let events = expand_events(parsed, range_start_ms, range_end_ms);
    OutlookCalendarSnapshot {
        status: "ok".to_string(),
        events: sanitize_events(events, range_start_ms, range_end_ms),
        message: String::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::Local;

    fn utc_ms(year: i32, month: u32, day: u32, hour: u32, minute: u32, second: u32) -> i64 {
        Utc.with_ymd_and_hms(year, month, day, hour, minute, second)
            .unwrap()
            .timestamp_millis()
    }

    fn local_ms(year: i32, month: u32, day: u32, hour: u32, minute: u32, second: u32) -> i64 {
        Local
            .with_ymd_and_hms(year, month, day, hour, minute, second)
            .unwrap()
            .timestamp_millis()
    }

    fn ics(body: &str) -> String {
        format!("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Bloop test//EN\r\n{body}END:VCALENDAR\r\n")
    }

    fn event(id: &str, title: &str, start: i64, end: i64) -> OutlookCalendarEvent {
        OutlookCalendarEvent {
            id: id.to_string(),
            title: title.to_string(),
            start_ms: start,
            end_ms: end,
            all_day: false,
            location: "Room 4".to_string(),
            body: "Join here".to_string(),
        }
    }

    #[test]
    fn simple_utc_event_parses() {
        let feed = ics(concat!(
            "BEGIN:VEVENT\r\n",
            "UID:meeting-1@example.com\r\n",
            "DTSTART:20260615T090000Z\r\n",
            "DTEND:20260615T100000Z\r\n",
            "SUMMARY:Design review\r\n",
            "LOCATION:Room 4\r\n",
            "DESCRIPTION:Join: https://meet.google.com/abc-defg-hij\r\n",
            "END:VEVENT\r\n",
        ));
        let snap = snapshot_from_ics(&feed, utc_ms(2026, 6, 1, 0, 0, 0), utc_ms(2026, 7, 1, 0, 0, 0));
        assert_eq!(snap.status, "ok");
        assert!(snap.message.is_empty());
        assert_eq!(snap.events.len(), 1);
        let ev = &snap.events[0];
        assert_eq!(ev.title, "Design review");
        assert_eq!(ev.location, "Room 4");
        assert_eq!(ev.body, "Join: https://meet.google.com/abc-defg-hij");
        assert_eq!(ev.start_ms, utc_ms(2026, 6, 15, 9, 0, 0));
        assert_eq!(ev.end_ms, utc_ms(2026, 6, 15, 10, 0, 0));
        assert!(!ev.all_day);
        assert_eq!(ev.id, format!("meeting-1@example.com@{}", utc_ms(2026, 6, 15, 9, 0, 0)));
    }

    #[test]
    fn all_day_event_uses_local_midnight_and_exclusive_end() {
        let feed = ics(concat!(
            "BEGIN:VEVENT\r\n",
            "UID:holiday-1\r\n",
            "DTSTART;VALUE=DATE:20260615\r\n",
            "DTEND;VALUE=DATE:20260616\r\n",
            "SUMMARY:Offsite\r\n",
            "END:VEVENT\r\n",
        ));
        let snap = snapshot_from_ics(&feed, local_ms(2026, 6, 1, 0, 0, 0), local_ms(2026, 7, 1, 0, 0, 0));
        assert_eq!(snap.status, "ok");
        assert_eq!(snap.events.len(), 1);
        let ev = &snap.events[0];
        assert!(ev.all_day);
        assert_eq!(ev.start_ms, local_ms(2026, 6, 15, 0, 0, 0));
        assert_eq!(ev.end_ms, local_ms(2026, 6, 16, 0, 0, 0));
    }

    #[test]
    fn timezone_ids_and_windows_names_resolve() {
        let feed = ics(concat!(
            "BEGIN:VEVENT\r\n",
            "UID:ny-1\r\n",
            "DTSTART;TZID=America/New_York:20260115T090000\r\n",
            "DTEND;TZID=America/New_York:20260115T100000\r\n",
            "SUMMARY:New York morning\r\n",
            "END:VEVENT\r\n",
            "BEGIN:VEVENT\r\n",
            "UID:ist-1\r\n",
            "DTSTART;TZID=India Standard Time:20260115T090000\r\n",
            "DTEND;TZID=India Standard Time:20260115T100000\r\n",
            "SUMMARY:India morning\r\n",
            "END:VEVENT\r\n",
            "BEGIN:VEVENT\r\n",
            "UID:kolkata-1\r\n",
            "DTSTART;TZID=Asia/Kolkata:20260115T090000\r\n",
            "DTEND;TZID=Asia/Kolkata:20260115T100000\r\n",
            "SUMMARY:Kolkata morning\r\n",
            "END:VEVENT\r\n",
        ));
        let snap = snapshot_from_ics(&feed, utc_ms(2026, 1, 1, 0, 0, 0), utc_ms(2026, 2, 1, 0, 0, 0));
        assert_eq!(snap.status, "ok");
        assert_eq!(snap.events.len(), 3);
        let ny = snap.events.iter().find(|e| e.id.starts_with("ny-1")).unwrap();
        assert_eq!(ny.start_ms, utc_ms(2026, 1, 15, 14, 0, 0));
        assert_eq!(ny.end_ms, utc_ms(2026, 1, 15, 15, 0, 0));
        let ist = snap.events.iter().find(|e| e.id.starts_with("ist-1")).unwrap();
        assert_eq!(ist.start_ms, utc_ms(2026, 1, 15, 3, 30, 0));
        let kolkata = snap.events.iter().find(|e| e.id.starts_with("kolkata-1")).unwrap();
        assert_eq!(kolkata.start_ms, utc_ms(2026, 1, 15, 3, 30, 0));
    }

    #[test]
    fn floating_times_use_local_timezone() {
        let feed = ics(concat!(
            "BEGIN:VEVENT\r\n",
            "UID:float-1\r\n",
            "DTSTART:20260615T090000\r\n",
            "DTEND:20260615T100000\r\n",
            "SUMMARY:Floating\r\n",
            "END:VEVENT\r\n",
        ));
        let snap = snapshot_from_ics(&feed, local_ms(2026, 6, 1, 0, 0, 0), local_ms(2026, 7, 1, 0, 0, 0));
        assert_eq!(snap.status, "ok");
        assert_eq!(snap.events.len(), 1);
        assert_eq!(snap.events[0].start_ms, local_ms(2026, 6, 15, 9, 0, 0));
        assert_eq!(snap.events[0].end_ms, local_ms(2026, 6, 15, 10, 0, 0));
    }

    #[test]
    fn rrule_daily_with_count_expands() {
        let feed = ics(concat!(
            "BEGIN:VEVENT\r\n",
            "UID:daily-1\r\n",
            "DTSTART:20260601T090000Z\r\n",
            "DTEND:20260601T093000Z\r\n",
            "RRULE:FREQ=DAILY;COUNT=3\r\n",
            "SUMMARY:Standup\r\n",
            "END:VEVENT\r\n",
        ));
        let snap = snapshot_from_ics(&feed, utc_ms(2026, 6, 1, 0, 0, 0), utc_ms(2026, 6, 7, 0, 0, 0));
        assert_eq!(snap.status, "ok");
        let starts: Vec<i64> = snap.events.iter().map(|e| e.start_ms).collect();
        assert_eq!(
            starts,
            vec![
                utc_ms(2026, 6, 1, 9, 0, 0),
                utc_ms(2026, 6, 2, 9, 0, 0),
                utc_ms(2026, 6, 3, 9, 0, 0),
            ]
        );
        assert!(snap.events.iter().all(|e| e.title == "Standup" && e.end_ms == e.start_ms + 30 * 60_000));
        let ids: BTreeSet<&str> = snap.events.iter().map(|e| e.id.as_str()).collect();
        assert_eq!(ids.len(), 3, "occurrence ids must be unique per start");
    }

    #[test]
    fn rrule_weekly_byday_until_and_interval() {
        let feed = ics(concat!(
            "BEGIN:VEVENT\r\n",
            "UID:weekly-1\r\n",
            "DTSTART:20260601T100000Z\r\n",
            "DTEND:20260601T110000Z\r\n",
            "RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=4\r\n",
            "SUMMARY:Seminar\r\n",
            "END:VEVENT\r\n",
            "BEGIN:VEVENT\r\n",
            "UID:until-1\r\n",
            "DTSTART:20260602T080000Z\r\n",
            "DTEND:20260602T083000Z\r\n",
            "RRULE:FREQ=DAILY;UNTIL=20260604T080000Z\r\n",
            "SUMMARY:Until series\r\n",
            "END:VEVENT\r\n",
        ));
        let snap = snapshot_from_ics(&feed, utc_ms(2026, 6, 1, 0, 0, 0), utc_ms(2026, 7, 1, 0, 0, 0));
        assert_eq!(snap.status, "ok");
        let seminar: Vec<i64> = snap
            .events
            .iter()
            .filter(|e| e.title == "Seminar")
            .map(|e| e.start_ms)
            .collect();
        assert_eq!(
            seminar,
            vec![
                utc_ms(2026, 6, 1, 10, 0, 0),
                utc_ms(2026, 6, 3, 10, 0, 0),
                utc_ms(2026, 6, 8, 10, 0, 0),
                utc_ms(2026, 6, 10, 10, 0, 0),
            ]
        );
        let until: Vec<i64> = snap
            .events
            .iter()
            .filter(|e| e.title == "Until series")
            .map(|e| e.start_ms)
            .collect();
        assert_eq!(
            until,
            vec![
                utc_ms(2026, 6, 2, 8, 0, 0),
                utc_ms(2026, 6, 3, 8, 0, 0),
                utc_ms(2026, 6, 4, 8, 0, 0),
            ]
        );
    }

    #[test]
    fn exdate_removes_and_rdate_adds_occurrences() {
        let feed = ics(concat!(
            "BEGIN:VEVENT\r\n",
            "UID:ex-1\r\n",
            "DTSTART:20260601T090000Z\r\n",
            "DTEND:20260601T093000Z\r\n",
            "RRULE:FREQ=DAILY;COUNT=4\r\n",
            "EXDATE:20260602T090000Z\r\n",
            "SUMMARY:Daily with skip\r\n",
            "END:VEVENT\r\n",
            "BEGIN:VEVENT\r\n",
            "UID:one-1\r\n",
            "DTSTART:20260601T090000Z\r\n",
            "DTEND:20260601T093000Z\r\n",
            "RDATE:20260605T090000Z,20260606T090000Z\r\n",
            "SUMMARY:Single with extras\r\n",
            "END:VEVENT\r\n",
        ));
        let snap = snapshot_from_ics(&feed, utc_ms(2026, 6, 1, 0, 0, 0), utc_ms(2026, 7, 1, 0, 0, 0));
        assert_eq!(snap.status, "ok");
        let daily: Vec<i64> = snap
            .events
            .iter()
            .filter(|e| e.title == "Daily with skip")
            .map(|e| e.start_ms)
            .collect();
        assert_eq!(
            daily,
            vec![
                utc_ms(2026, 6, 1, 9, 0, 0),
                utc_ms(2026, 6, 3, 9, 0, 0),
                utc_ms(2026, 6, 4, 9, 0, 0),
            ]
        );
        let single: Vec<i64> = snap
            .events
            .iter()
            .filter(|e| e.title == "Single with extras")
            .map(|e| e.start_ms)
            .collect();
        assert_eq!(
            single,
            vec![
                utc_ms(2026, 6, 1, 9, 0, 0),
                utc_ms(2026, 6, 5, 9, 0, 0),
                utc_ms(2026, 6, 6, 9, 0, 0),
            ]
        );
    }

    #[test]
    fn recurrence_id_override_replaces_occurrence() {
        let feed = ics(concat!(
            "BEGIN:VEVENT\r\n",
            "UID:series-1\r\n",
            "DTSTART:20260601T090000Z\r\n",
            "DTEND:20260601T093000Z\r\n",
            "RRULE:FREQ=DAILY;COUNT=3\r\n",
            "SUMMARY:Standup\r\n",
            "END:VEVENT\r\n",
            "BEGIN:VEVENT\r\n",
            "UID:series-1\r\n",
            "RECURRENCE-ID:20260602T090000Z\r\n",
            "DTSTART:20260602T110000Z\r\n",
            "DTEND:20260602T113000Z\r\n",
            "SUMMARY:Moved standup\r\n",
            "END:VEVENT\r\n",
        ));
        let snap = snapshot_from_ics(&feed, utc_ms(2026, 6, 1, 0, 0, 0), utc_ms(2026, 7, 1, 0, 0, 0));
        assert_eq!(snap.status, "ok");
        assert_eq!(snap.events.len(), 3);
        let titles: Vec<&str> = snap.events.iter().map(|e| e.title.as_str()).collect();
        assert_eq!(titles, vec!["Standup", "Moved standup", "Standup"]);
        let starts: Vec<i64> = snap.events.iter().map(|e| e.start_ms).collect();
        assert_eq!(
            starts,
            vec![
                utc_ms(2026, 6, 1, 9, 0, 0),
                utc_ms(2026, 6, 2, 11, 0, 0),
                utc_ms(2026, 6, 3, 9, 0, 0),
            ]
        );
    }

    #[test]
    fn cancelled_events_and_overrides_are_skipped() {
        let feed = ics(concat!(
            "BEGIN:VEVENT\r\n",
            "UID:cancelled-series\r\n",
            "DTSTART:20260601T090000Z\r\n",
            "DTEND:20260601T093000Z\r\n",
            "RRULE:FREQ=DAILY;COUNT=3\r\n",
            "STATUS:CANCELLED\r\n",
            "SUMMARY:Cancelled series\r\n",
            "END:VEVENT\r\n",
            "BEGIN:VEVENT\r\n",
            "UID:active-series\r\n",
            "DTSTART:20260601T120000Z\r\n",
            "DTEND:20260601T130000Z\r\n",
            "RRULE:FREQ=DAILY;COUNT=3\r\n",
            "SUMMARY:Lunch\r\n",
            "END:VEVENT\r\n",
            "BEGIN:VEVENT\r\n",
            "UID:active-series\r\n",
            "RECURRENCE-ID:20260602T120000Z\r\n",
            "DTSTART:20260602T120000Z\r\n",
            "DTEND:20260602T130000Z\r\n",
            "STATUS:CANCELLED\r\n",
            "SUMMARY:Lunch\r\n",
            "END:VEVENT\r\n",
        ));
        let snap = snapshot_from_ics(&feed, utc_ms(2026, 6, 1, 0, 0, 0), utc_ms(2026, 7, 1, 0, 0, 0));
        assert_eq!(snap.status, "ok");
        assert_eq!(snap.events.len(), 2);
        let starts: Vec<i64> = snap.events.iter().map(|e| e.start_ms).collect();
        assert_eq!(starts, vec![utc_ms(2026, 6, 1, 12, 0, 0), utc_ms(2026, 6, 3, 12, 0, 0)]);
    }

    #[test]
    fn duration_property_and_missing_dtend_defaults() {
        let feed = ics(concat!(
            "BEGIN:VEVENT\r\n",
            "UID:dur-1\r\n",
            "DTSTART:20260610T090000Z\r\n",
            "DURATION:PT45M\r\n",
            "SUMMARY:Short sync\r\n",
            "END:VEVENT\r\n",
            "BEGIN:VEVENT\r\n",
            "UID:allday-1\r\n",
            "DTSTART;VALUE=DATE:20260611\r\n",
            "SUMMARY:One day\r\n",
            "END:VEVENT\r\n",
            "BEGIN:VEVENT\r\n",
            "UID:zero-1\r\n",
            "DTSTART:20260612T090000Z\r\n",
            "SUMMARY:No end given\r\n",
            "END:VEVENT\r\n",
        ));
        let snap = snapshot_from_ics(&feed, utc_ms(2026, 6, 1, 0, 0, 0), utc_ms(2026, 7, 1, 0, 0, 0));
        assert_eq!(snap.status, "ok");
        let short = snap.events.iter().find(|e| e.title == "Short sync").unwrap();
        assert_eq!(short.end_ms - short.start_ms, 45 * 60_000);
        let all_day = snap.events.iter().find(|e| e.title == "One day").unwrap();
        assert!(all_day.all_day);
        assert_eq!(all_day.start_ms, local_ms(2026, 6, 11, 0, 0, 0));
        assert_eq!(all_day.end_ms, local_ms(2026, 6, 12, 0, 0, 0));
        let zero = snap.events.iter().find(|e| e.title == "No end given").unwrap();
        assert_eq!(zero.start_ms, zero.end_ms);
    }

    #[test]
    fn recurring_timed_event_keeps_wall_clock_across_dst() {
        // 09:00 in New York is 13:00 UTC before the spring change and 14:00 UTC after.
        let feed = ics(concat!(
            "BEGIN:VEVENT\r\n",
            "UID:dst-1\r\n",
            "DTSTART;TZID=America/New_York:20260306T090000\r\n",
            "DTEND;TZID=America/New_York:20260306T100000\r\n",
            "RRULE:FREQ=DAILY;COUNT=5\r\n",
            "SUMMARY:DST standup\r\n",
            "END:VEVENT\r\n",
        ));
        let snap = snapshot_from_ics(&feed, utc_ms(2026, 3, 1, 0, 0, 0), utc_ms(2026, 3, 20, 0, 0, 0));
        assert_eq!(snap.status, "ok");
        let starts: Vec<i64> = snap.events.iter().map(|e| e.start_ms).collect();
        assert_eq!(
            starts,
            vec![
                utc_ms(2026, 3, 6, 14, 0, 0),
                utc_ms(2026, 3, 7, 14, 0, 0),
                utc_ms(2026, 3, 8, 13, 0, 0), // 2026-03-08 02:00 DST starts
                utc_ms(2026, 3, 9, 13, 0, 0),
                utc_ms(2026, 3, 10, 13, 0, 0),
            ]
        );
    }

    #[test]
    fn recurring_all_day_event_expands_yearly() {
        let feed = ics(concat!(
            "BEGIN:VEVENT\r\n",
            "UID:birthday-1\r\n",
            "DTSTART;VALUE=DATE:20000305\r\n",
            "RRULE:FREQ=YEARLY;COUNT=30\r\n",
            "SUMMARY:Birthday\r\n",
            "END:VEVENT\r\n",
        ));
        let snap = snapshot_from_ics(&feed, local_ms(2026, 1, 1, 0, 0, 0), local_ms(2027, 1, 1, 0, 0, 0));
        assert_eq!(snap.status, "ok");
        assert_eq!(snap.events.len(), 1);
        let ev = &snap.events[0];
        assert!(ev.all_day);
        assert_eq!(ev.start_ms, local_ms(2026, 3, 5, 0, 0, 0));
        assert_eq!(ev.end_ms, local_ms(2026, 3, 6, 0, 0, 0));
    }

    #[test]
    fn folded_lines_and_escaped_text_are_unfolded() {
        let feed = ics(concat!(
            "BEGIN:VEVENT\r\n",
            "UID:fold-1\r\n",
            "DTSTART:20260615T090000Z\r\n",
            "DTEND:20260615T100000Z\r\n",
            "SUMMARY:Quarterly planning\r\n",
            "  with the whole team\r\n",
            "DESCRIPTION:Line one\\nLine two\\, with comma\\; and semicolon\r\n",
            "END:VEVENT\r\n",
        ));
        let snap = snapshot_from_ics(&feed, utc_ms(2026, 6, 1, 0, 0, 0), utc_ms(2026, 7, 1, 0, 0, 0));
        assert_eq!(snap.status, "ok");
        assert_eq!(snap.events.len(), 1);
        assert_eq!(snap.events[0].title, "Quarterly planning with the whole team");
        assert_eq!(snap.events[0].body, "Line one\nLine two, with comma; and semicolon");
    }

    #[test]
    fn html_page_and_malformed_feeds_fail_cleanly() {
        for body in ["<html><body>Sign in</body></html>", "", "   "] {
            let snap = snapshot_from_ics(body, 0, 10_000);
            assert_eq!(snap.status, "failed");
            assert!(snap.events.is_empty());
            assert!(!snap.message.is_empty());
        }
        let broken = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nDTSTART:not-a-date\r\n";
        let snap = snapshot_from_ics(broken, 0, 10_000);
        assert!(snap.status == "failed" || snap.status == "ok", "must not panic on malformed feeds");
        let empty = ics("");
        let snap = snapshot_from_ics(&empty, 0, 10_000);
        assert_eq!(snap.status, "ok");
        assert!(snap.events.is_empty());
    }

    #[test]
    fn events_outside_range_are_dropped_and_overlaps_kept() {
        let feed = ics(concat!(
            "BEGIN:VEVENT\r\n",
            "UID:before-1\r\n",
            "DTSTART:20260601T080000Z\r\n",
            "DTEND:20260601T100000Z\r\n",
            "SUMMARY:Long running\r\n",
            "END:VEVENT\r\n",
            "BEGIN:VEVENT\r\n",
            "UID:after-1\r\n",
            "DTSTART:20260620T080000Z\r\n",
            "DTEND:20260620T090000Z\r\n",
            "SUMMARY:Too late\r\n",
            "END:VEVENT\r\n",
            "BEGIN:VEVENT\r\n",
            "UID:in-1\r\n",
            "DTSTART:20260610T080000Z\r\n",
            "DTEND:20260610T090000Z\r\n",
            "SUMMARY:Inside\r\n",
            "END:VEVENT\r\n",
        ));
        let snap = snapshot_from_ics(&feed, utc_ms(2026, 6, 1, 9, 0, 0), utc_ms(2026, 6, 15, 0, 0, 0));
        assert_eq!(snap.status, "ok");
        let titles: Vec<&str> = snap.events.iter().map(|e| e.title.as_str()).collect();
        assert_eq!(titles, vec!["Long running", "Inside"]);
    }

    #[test]
    fn runaway_recurrence_is_bounded() {
        // Minutely series from years ago: capped at MAX_STEPS_PER_EVENT and
        // still completes fast, with no event inside a 2026 window.
        let feed = ics(concat!(
            "BEGIN:VEVENT\r\n",
            "UID:minutely-1\r\n",
            "DTSTART:20200101T000000Z\r\n",
            "DTEND:20200101T000100Z\r\n",
            "RRULE:FREQ=MINUTELY\r\n",
            "SUMMARY:Never ending\r\n",
            "END:VEVENT\r\n",
        ));
        let snap = snapshot_from_ics(&feed, utc_ms(2026, 6, 1, 0, 0, 0), utc_ms(2026, 7, 1, 0, 0, 0));
        assert_eq!(snap.status, "ok");
        assert!(snap.events.len() <= MAX_EVENTS);

        // A long-running daily series still lands in the current window.
        let daily = ics(concat!(
            "BEGIN:VEVENT\r\n",
            "UID:daily-old-1\r\n",
            "DTSTART:20200101T090000Z\r\n",
            "DTEND:20200101T093000Z\r\n",
            "RRULE:FREQ=DAILY\r\n",
            "SUMMARY:Old daily\r\n",
            "END:VEVENT\r\n",
        ));
        let snap = snapshot_from_ics(&daily, utc_ms(2026, 6, 1, 0, 0, 0), utc_ms(2026, 6, 3, 0, 0, 0));
        assert_eq!(snap.status, "ok");
        assert_eq!(snap.events.len(), 2);
        assert_eq!(snap.events[0].start_ms, utc_ms(2026, 6, 1, 9, 0, 0));
    }

    #[test]
    fn unparseable_rrule_keeps_single_occurrence() {
        let feed = ics(concat!(
            "BEGIN:VEVENT\r\n",
            "UID:bad-rule-1\r\n",
            "DTSTART:20260610T090000Z\r\n",
            "DTEND:20260610T093000Z\r\n",
            "RRULE:FREQ=NONSENSE\r\n",
            "SUMMARY:Still here\r\n",
            "END:VEVENT\r\n",
        ));
        let snap = snapshot_from_ics(&feed, utc_ms(2026, 6, 1, 0, 0, 0), utc_ms(2026, 7, 1, 0, 0, 0));
        assert_eq!(snap.status, "ok");
        assert_eq!(snap.events.len(), 1);
        assert_eq!(snap.events[0].title, "Still here");
    }

    #[test]
    fn missing_uid_gets_deterministic_fallback_id() {
        let feed = ics(concat!(
            "BEGIN:VEVENT\r\n",
            "DTSTART:20260610T090000Z\r\n",
            "DTEND:20260610T093000Z\r\n",
            "SUMMARY:No uid\r\n",
            "END:VEVENT\r\n",
        ));
        let snap = snapshot_from_ics(&feed, utc_ms(2026, 6, 1, 0, 0, 0), utc_ms(2026, 7, 1, 0, 0, 0));
        assert_eq!(snap.status, "ok");
        assert_eq!(snap.events.len(), 1);
        assert_eq!(snap.events[0].id, format!("ics-1@{}", utc_ms(2026, 6, 10, 9, 0, 0)));
    }

    #[test]
    fn windows_timezone_table_is_fully_resolvable() {
        for (windows, iana) in WINDOWS_TZ_IDS {
            assert!(
                iana.parse::<IanaTz>().is_ok(),
                "{windows} maps to unknown IANA zone {iana}"
            );
        }
        assert_eq!(resolve_tzid("India Standard Time").name(), "Asia/Kolkata");
        assert_eq!(resolve_tzid("\"Eastern Standard Time\"").name(), "America/New_York");
        assert_eq!(resolve_tzid("/mozilla.org/20050126_1/Europe/Berlin").name(), "Europe/Berlin");
        assert!(resolve_tzid("Not A Real Zone").is_local());
    }

    #[test]
    fn duration_parser_handles_common_forms() {
        assert_eq!(parse_duration_ms("PT1H"), Some(3_600_000));
        assert_eq!(parse_duration_ms("PT45M"), Some(45 * 60_000));
        assert_eq!(parse_duration_ms("P1DT2H30M"), Some(86_400_000 + 3_600_000 + 1_800_000));
        assert_eq!(parse_duration_ms("P2W"), Some(14 * 86_400_000));
        assert_eq!(parse_duration_ms("PT30S"), Some(30_000));
        assert_eq!(parse_duration_ms("P1M"), None);
        assert_eq!(parse_duration_ms("nonsense"), None);
        assert_eq!(parse_duration_ms(""), None);
    }

    #[test]
    fn body_decoder_handles_bom_and_utf16() {
        assert_eq!(decode_body(b"\xEF\xBB\xBFhello"), "hello");
        assert_eq!(decode_body(b"plain"), "plain");
        let le: Vec<u8> = [0xFF, 0xFE]
            .into_iter()
            .chain("hi".encode_utf16().flat_map(|u| u.to_le_bytes()))
            .collect();
        assert_eq!(decode_body(&le), "hi");
        let be: Vec<u8> = [0xFE, 0xFF]
            .into_iter()
            .chain("hi".encode_utf16().flat_map(|u| u.to_be_bytes()))
            .collect();
        assert_eq!(decode_body(&be), "hi");
    }

    #[test]
    fn sanitize_filters_range_sorts_and_caps() {
        let events = vec![
            event("b", "Later", 2_000, 3_000),
            event("a", "  Earlier  ", 1_000, 1_500),
            event("before", "Too old", 100, 200),
            event("after", "Too late", 9_000, 9_500),
            event("bad", "Reversed", 3_000, 2_000),
        ];
        let kept = sanitize_events(events, 500, 5_000);
        let ids: Vec<&str> = kept.iter().map(|e| e.id.as_str()).collect();
        assert_eq!(ids, vec!["a", "b"]);
        assert_eq!(kept[0].title, "Earlier");

        let mut many: Vec<OutlookCalendarEvent> = (0..MAX_EVENTS + 25)
            .map(|i| event(&format!("id-{i}"), "Sync", 1_000 + i as i64 * 10, 1_005 + i as i64 * 10))
            .collect();
        many.push(event("  ", "No id", 1_000, 1_500));
        let capped = sanitize_events(many, 0, 1_000_000);
        assert_eq!(capped.len(), MAX_EVENTS);
        assert_eq!(capped[0].start_ms, 1_000);
        assert!(capped.windows(2).all(|pair| pair[0].start_ms <= pair[1].start_ms));
    }

    #[test]
    fn sanitize_normalises_text() {
        let mut blank = event("e1", "   ", 1_000, 1_500);
        blank.location = format!("  {}  ", "L".repeat(400));
        blank.body = "B".repeat(5_000);
        let kept = sanitize_events(vec![blank], 0, 10_000);
        assert_eq!(kept[0].title, "(No title)");
        assert_eq!(kept[0].location.chars().count(), 300);
        assert_eq!(kept[0].body.chars().count(), 4000);
        assert!(kept[0].body.chars().all(|c| c == 'B'));
    }

    #[test]
    fn range_is_clamped_and_validated() {
        assert!(clamp_range(5_000, 5_000).is_none());
        assert!(clamp_range(5_000, 4_000).is_none());
        let (start, end) = clamp_range(1_000, 1_000 + MAX_RANGE_MS * 3).unwrap();
        assert_eq!(start, 1_000);
        assert_eq!(end, 1_000 + MAX_RANGE_MS);
        assert_eq!(clamp_range(1_000, 2_000), Some((1_000, 2_000)));
    }
}
