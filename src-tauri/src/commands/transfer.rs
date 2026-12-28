//! Transfer commands: serve one Shelf file over the local network so a phone
//! can fetch it after scanning a QR code.
//!
//! One tiny HTTP/1.1 server per active transfer, bound to an ephemeral port on
//! all IPv4 interfaces. The URL carries a random token and only that token's
//! file is reachable; the listener closes as soon as the popup asks it to.

use std::collections::HashMap;
use std::fs::File;
use std::io::{Cursor, ErrorKind, Read, Seek, SeekFrom, Write};
use std::net::{IpAddr, Ipv4Addr, TcpListener, TcpStream, UdpSocket};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use qrcode::{Color as QrColor, EcLevel, QrCode};
use serde::Serialize;
use tauri::AppHandle;

use super::store::{entry_for, safe_id, store_dir};

const MAX_CONNECTIONS: usize = 4;
const MAX_HEADER_BYTES: usize = 16 * 1024;
const STREAM_CHUNK: usize = 64 * 1024;
const ACCEPT_POLL: Duration = Duration::from_millis(40);
const IO_TIMEOUT: Duration = Duration::from_secs(20);
const QR_PIXELS: usize = 640;
const QR_QUIET_ZONE: usize = 4;

#[derive(Serialize, Clone, Debug)]
pub struct TransferInfo {
    pub token: String,
    pub url: String,
    pub host: String,
    pub port: u16,
    pub file_name: String,
    pub size: u64,
    /// QR code as a PNG data URL.
    pub qr: String,
}

#[derive(Serialize, Clone, Debug)]
pub struct TransferStatus {
    pub active: bool,
    pub completed: bool,
    pub served: u64,
    pub total: u64,
    pub requests: u64,
    pub port: u16,
}

struct TransferState {
    token: String,
    path: PathBuf,
    file_name: String,
    mime: &'static str,
    size: u64,
    port: u16,
    stop: AtomicBool,
    active_connections: AtomicUsize,
    completed: AtomicBool,
    /// Bytes from responses that finished successfully.
    delivered: AtomicU64,
    /// Bytes written so far for the response currently in flight.
    progress: AtomicU64,
    requests: AtomicU64,
}

fn registry() -> &'static Mutex<HashMap<String, Arc<TransferState>>> {
    static REGISTRY: OnceLock<Mutex<HashMap<String, Arc<TransferState>>>> = OnceLock::new();
    REGISTRY.get_or_init(|| Mutex::new(HashMap::new()))
}

fn unregister(state: &Arc<TransferState>) {
    let mut map = registry().lock().unwrap();
    if map
        .get(&state.token)
        .is_some_and(|current| Arc::ptr_eq(current, state))
    {
        map.remove(&state.token);
    }
}

/// Stops every live transfer. Called on app exit and before a new transfer.
pub fn stop_all() {
    let states: Vec<Arc<TransferState>> = {
        let mut map = registry().lock().unwrap();
        map.drain().map(|(_, state)| state).collect()
    };
    for state in states {
        state.stop.store(true, Ordering::SeqCst);
    }
}

#[tauri::command]
pub fn store_transfer_start(app: AppHandle, id: String) -> Result<TransferInfo, String> {
    let dir = store_dir(&app)?;
    let id = safe_id(&id)?;
    let path = dir.join(id);
    let meta = std::fs::metadata(&path)
        .map_err(|_| "That stored file no longer exists.".to_string())?;
    if !meta.is_file() {
        return Err("That stored entry is not a file.".into());
    }
    let entry = entry_for(id, &path, meta.len())
        .ok_or_else(|| "That stored file is not valid.".to_string())?;

    let listener = TcpListener::bind(("0.0.0.0", 0))
        .map_err(|e| format!("Could not open a transfer port: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("Could not read the transfer port: {e}"))?
        .port();
    listener
        .set_nonblocking(true)
        .map_err(|e| format!("Could not start the transfer listener: {e}"))?;

    let host = lan_ip().unwrap_or(IpAddr::from([127, 0, 0, 1]));
    let token = random_token();
    let url = format!("http://{host}:{port}/{token}");
    let qr = qr_data_url(&url)?;

    stop_all();
    let state = Arc::new(TransferState {
        token: token.clone(),
        path,
        file_name: entry.name.clone(),
        mime: content_type_for(&entry.kind),
        size: entry.size,
        port,
        stop: AtomicBool::new(false),
        active_connections: AtomicUsize::new(0),
        completed: AtomicBool::new(false),
        delivered: AtomicU64::new(0),
        progress: AtomicU64::new(0),
        requests: AtomicU64::new(0),
    });
    registry().lock().unwrap().insert(token.clone(), state.clone());

    let worker = state.clone();
    let spawned = thread::Builder::new()
        .name(format!("bloop-transfer-{port}"))
        .spawn(move || serve(listener, worker));
    if let Err(error) = spawned {
        unregister(&state);
        return Err(format!("Could not start the transfer thread: {error}"));
    }

    Ok(TransferInfo {
        token,
        url,
        host: host.to_string(),
        port,
        file_name: entry.name,
        size: entry.size,
        qr,
    })
}

#[tauri::command]
pub fn store_transfer_status(token: String) -> TransferStatus {
    let state = registry().lock().unwrap().get(&token).cloned();
    let Some(state) = state else {
        return TransferStatus {
            active: false,
            completed: false,
            served: 0,
            total: 0,
            requests: 0,
            port: 0,
        };
    };
    let total = state.size;
    let completed = state.completed.load(Ordering::SeqCst);
    let served = if completed {
        total
    } else {
        state
            .delivered
            .load(Ordering::SeqCst)
            .saturating_add(state.progress.load(Ordering::SeqCst))
            .min(total)
    };
    TransferStatus {
        active: !state.stop.load(Ordering::SeqCst),
        completed,
        served,
        total,
        requests: state.requests.load(Ordering::SeqCst),
        port: state.port,
    }
}

#[tauri::command]
pub fn store_transfer_stop(token: String) -> Result<(), String> {
    let state = registry().lock().unwrap().remove(&token);
    if let Some(state) = state {
        state.stop.store(true, Ordering::SeqCst);
    }
    Ok(())
}

/// The LAN address a phone on the same Wi-Fi can reach. The default route is
/// not reliable here: VPN and WARP adapters usually win it, and their address
/// is unreachable from the phone, so enumerate adapters and prefer a real
/// Wi-Fi/Ethernet NIC that has a gateway.
#[cfg(windows)]
fn lan_ip() -> Option<IpAddr> {
    use windows::Win32::Foundation::{ERROR_BUFFER_OVERFLOW, NO_ERROR};
    use windows::Win32::NetworkManagement::IpHelper::{
        GetAdaptersAddresses, GAA_FLAG_INCLUDE_GATEWAYS, GAA_FLAG_SKIP_ANYCAST,
        GAA_FLAG_SKIP_DNS_SERVER, GAA_FLAG_SKIP_MULTICAST, IP_ADAPTER_ADDRESSES_LH,
    };
    use windows::Win32::NetworkManagement::Ndis::{IfOperStatusUp, TUNNEL_TYPE_NONE};
    use windows::Win32::Networking::WinSock::{AF_INET, SOCKADDR_IN};

    let flags = GAA_FLAG_SKIP_ANYCAST
        | GAA_FLAG_SKIP_MULTICAST
        | GAA_FLAG_SKIP_DNS_SERVER
        | GAA_FLAG_INCLUDE_GATEWAYS;
    let mut size: u32 = 16 * 1024;
    let mut words: Vec<u64> = vec![0u64; (size as usize).div_ceil(8)];
    let mut status = ERROR_BUFFER_OVERFLOW.0;
    for _ in 0..3 {
        let needed = (size as usize).div_ceil(8);
        if words.len() < needed {
            words.resize(needed + 64, 0);
        }
        status = unsafe {
            GetAdaptersAddresses(
                AF_INET.0 as u32,
                flags,
                None,
                Some(words.as_mut_ptr() as *mut IP_ADAPTER_ADDRESSES_LH),
                &mut size,
            )
        };
        if status == NO_ERROR.0 || status != ERROR_BUFFER_OVERFLOW.0 {
            break;
        }
    }
    if status != NO_ERROR.0 {
        return route_probe_ip();
    }

    let mut best: Option<(i32, Ipv4Addr)> = None;
    let mut adapter = words.as_ptr() as *const IP_ADAPTER_ADDRESSES_LH;
    while !adapter.is_null() {
        // SAFETY: GetAdaptersAddresses returned a valid linked list in `words`.
        let a = unsafe { &*adapter };
        adapter = a.Next;
        if a.OperStatus != IfOperStatusUp || a.TunnelType != TUNNEL_TYPE_NONE {
            continue;
        }
        if matches!(a.IfType, 23 | 24 | 53 | 131) {
            // PPP, loopback, virtual, tunnel adapters never reach the phone.
            continue;
        }
        let friendly = if a.FriendlyName.is_null() {
            String::new()
        } else {
            unsafe { a.FriendlyName.to_string().unwrap_or_default() }
        };
        let description = if a.Description.is_null() {
            String::new()
        } else {
            unsafe { a.Description.to_string().unwrap_or_default() }
        };
        let label = format!("{friendly} {description}").to_ascii_lowercase();
        if [
            "warp", "tailscale", "zerotier", "hyper-v", "vethernet", "vmware",
            "virtualbox", "vbox", "tap-windows", "openvpn", "wireguard", "loopback",
            "bluetooth", "teredo", "isatap", "docker", "wsl",
        ]
        .iter()
        .any(|needle| label.contains(needle))
        {
            continue;
        }
        let physical = matches!(a.IfType, 6 | 71 | 243);
        let has_gateway = !a.FirstGatewayAddress.is_null();
        let mut unicast = a.FirstUnicastAddress;
        while !unicast.is_null() {
            let u = unsafe { &*unicast };
            unicast = u.Next;
            let sa = u.Address.lpSockaddr;
            if sa.is_null() {
                continue;
            }
            if unsafe { (*sa).sa_family } != AF_INET {
                continue;
            }
            let sin = unsafe { &*(sa as *const SOCKADDR_IN) };
            let ip = Ipv4Addr::from(u32::from_be(unsafe { sin.sin_addr.S_un.S_addr }));
            if ip.is_loopback()
                || ip.is_unspecified()
                || ip.is_link_local()
                || ip.is_multicast()
                || ip.is_broadcast()
            {
                continue;
            }
            let mut score = if physical { 100 } else { 10 };
            if has_gateway {
                score += 40;
            }
            if ip.is_private() {
                score += 20;
            }
            if best.is_none_or(|(best_score, _)| score > best_score) {
                best = Some((score, ip));
            }
        }
    }
    best.map(|(_, ip)| IpAddr::V4(ip)).or_else(route_probe_ip)
}

#[cfg(not(windows))]
fn lan_ip() -> Option<IpAddr> {
    route_probe_ip()
}

/// Fallback: ask the routing table which local address it would use.
fn route_probe_ip() -> Option<IpAddr> {
    for target in ["8.8.8.8:80", "192.168.0.1:80", "10.0.0.1:80"] {
        let Ok(socket) = UdpSocket::bind("0.0.0.0:0") else {
            continue;
        };
        // UDP connect sends nothing; it only asks the routing table which
        // local address would be used for that destination.
        if socket.connect(target).is_err() {
            continue;
        }
        let Ok(addr) = socket.local_addr() else {
            continue;
        };
        let ip = addr.ip();
        if !ip.is_loopback() && !ip.is_unspecified() && ip.is_ipv4() {
            return Some(ip);
        }
    }
    None
}

fn random_token() -> String {
    use std::collections::hash_map::RandomState;
    use std::hash::{BuildHasher, Hasher};
    static COUNTER: AtomicU64 = AtomicU64::new(0);

    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let count = COUNTER.fetch_add(1, Ordering::Relaxed);
    let pid = std::process::id() as u64;
    // RandomState is seeded from OS entropy, so two independent hashers give
    // 96 bits that do not depend on the clock alone.
    let mut hex = String::with_capacity(24);
    for salt in 1u64..=2 {
        let mut hasher = RandomState::new().build_hasher();
        hasher.write_u64(salt);
        hasher.write_u128(nanos);
        hasher.write_u64(count);
        hasher.write_u64(pid);
        hex.push_str(&format!("{:016x}", hasher.finish()));
    }
    hex.truncate(24);
    hex
}

fn qr_data_url(url: &str) -> Result<String, String> {
    let code = QrCode::with_error_correction_level(url.as_bytes(), EcLevel::M)
        .map_err(|e| format!("Could not build the QR code: {e}"))?;
    let width = code.width();
    let colors = code.to_colors();
    let total = width + QR_QUIET_ZONE * 2;
    let scale = (QR_PIXELS / total).max(4);
    let dim = (total * scale) as u32;
    let mut image = image::ImageBuffer::from_pixel(dim, dim, image::Luma([255u8]));
    for (index, color) in colors.iter().enumerate() {
        if *color != QrColor::Dark {
            continue;
        }
        let x0 = ((index % width) + QR_QUIET_ZONE) * scale;
        let y0 = ((index / width) + QR_QUIET_ZONE) * scale;
        for y in y0..y0 + scale {
            for x in x0..x0 + scale {
                image.put_pixel(x as u32, y as u32, image::Luma([0u8]));
            }
        }
    }
    let mut png = Vec::new();
    image::DynamicImage::ImageLuma8(image)
        .write_to(&mut Cursor::new(&mut png), image::ImageFormat::Png)
        .map_err(|e| format!("Could not encode the QR image: {e}"))?;
    Ok(format!("data:image/png;base64,{}", BASE64.encode(&png)))
}

fn serve(listener: TcpListener, state: Arc<TransferState>) {
    loop {
        if state.stop.load(Ordering::SeqCst) {
            break;
        }
        match listener.accept() {
            Ok((stream, _peer)) => {
                if state.stop.load(Ordering::SeqCst) {
                    break;
                }
                let current = state.active_connections.fetch_add(1, Ordering::SeqCst);
                if current >= MAX_CONNECTIONS {
                    state.active_connections.fetch_sub(1, Ordering::SeqCst);
                    let _ = reject_busy(stream);
                    continue;
                }
                let worker = state.clone();
                let spawned = thread::Builder::new()
                    .name("bloop-transfer-conn".into())
                    .spawn(move || {
                        handle_connection(stream, worker.clone());
                        worker.active_connections.fetch_sub(1, Ordering::SeqCst);
                    });
                if spawned.is_err() {
                    state.active_connections.fetch_sub(1, Ordering::SeqCst);
                }
            }
            Err(error) if error.kind() == ErrorKind::WouldBlock => thread::sleep(ACCEPT_POLL),
            Err(_) => break,
        }
    }
    unregister(&state);
}

fn reject_busy(mut stream: TcpStream) -> std::io::Result<()> {
    stream.set_write_timeout(Some(Duration::from_secs(2)))?;
    write_simple(
        &mut stream,
        "503 Service Unavailable",
        "text/plain; charset=utf-8",
        b"Too many connections, try again.\n",
        false,
    )
}

struct Request {
    method: String,
    path: String,
    range: Option<String>,
}

fn read_request(stream: &mut TcpStream) -> Option<Request> {
    stream.set_read_timeout(Some(IO_TIMEOUT)).ok()?;
    stream.set_write_timeout(Some(IO_TIMEOUT)).ok()?;
    let mut buf = Vec::with_capacity(1024);
    let mut chunk = [0u8; 1024];
    loop {
        match stream.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => {
                buf.extend_from_slice(&chunk[..n]);
                if buf.windows(4).any(|window| window == b"\r\n\r\n") {
                    break;
                }
                if buf.len() > MAX_HEADER_BYTES {
                    return None;
                }
            }
            Err(error) if error.kind() == ErrorKind::Interrupted => continue,
            Err(_) => return None,
        }
    }
    if buf.is_empty() {
        return None;
    }
    let text = String::from_utf8_lossy(&buf);
    let mut lines = text.split("\r\n");
    let first = lines.next()?;
    let mut parts = first.split_whitespace();
    let method = parts.next()?.to_ascii_uppercase();
    let target = parts.next()?;
    let path = target
        .split(['?', '#'])
        .next()
        .unwrap_or("/")
        .to_string();
    let mut range = None;
    for line in lines {
        if line.is_empty() {
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            if name.trim().eq_ignore_ascii_case("range") {
                range = Some(value.trim().to_string());
                break;
            }
        }
    }
    Some(Request {
        method,
        path,
        range,
    })
}

fn matches_token(path: &str, token: &str) -> bool {
    let rest = path.strip_prefix('/').unwrap_or(path);
    let first = rest.split('/').next().unwrap_or("");
    !first.is_empty() && first.eq_ignore_ascii_case(token)
}

enum RangeOutcome {
    Full,
    Partial(u64, u64),
    Unsatisfiable,
}

fn parse_range(header: Option<&str>, size: u64) -> RangeOutcome {
    let Some(raw) = header else {
        return RangeOutcome::Full;
    };
    let Some(spec) = raw.trim().strip_prefix("bytes=") else {
        return RangeOutcome::Full;
    };
    // Single ranges only; a multipart request gets its first range.
    let spec = spec.split(',').next().unwrap_or("").trim();
    let Some((start_text, end_text)) = spec.split_once('-') else {
        return RangeOutcome::Unsatisfiable;
    };
    if size == 0 {
        return RangeOutcome::Unsatisfiable;
    }
    let start_text = start_text.trim();
    let end_text = end_text.trim();
    let (start, end) = if start_text.is_empty() {
        let Ok(suffix) = end_text.parse::<u64>() else {
            return RangeOutcome::Unsatisfiable;
        };
        if suffix == 0 {
            return RangeOutcome::Unsatisfiable;
        }
        (size.saturating_sub(suffix), size - 1)
    } else {
        let Ok(start) = start_text.parse::<u64>() else {
            return RangeOutcome::Unsatisfiable;
        };
        if start >= size {
            return RangeOutcome::Unsatisfiable;
        }
        let end = if end_text.is_empty() {
            size - 1
        } else {
            match end_text.parse::<u64>() {
                Ok(end) if end >= start => end.min(size - 1),
                _ => return RangeOutcome::Unsatisfiable,
            }
        };
        (start, end)
    };
    RangeOutcome::Partial(start, end)
}

fn content_type_for(kind: &str) -> &'static str {
    match kind {
        "pdf" => "application/pdf",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        "tif" | "tiff" => "image/tiff",
        "heic" => "image/heic",
        "txt" | "log" => "text/plain; charset=utf-8",
        "md" | "markdown" => "text/markdown; charset=utf-8",
        "csv" => "text/csv; charset=utf-8",
        "json" => "application/json",
        "html" | "htm" => "text/html; charset=utf-8",
        "zip" => "application/zip",
        "rar" => "application/vnd.rar",
        "7z" => "application/x-7z-compressed",
        "gz" => "application/gzip",
        "tar" => "application/x-tar",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        "flac" => "audio/flac",
        "aac" => "audio/aac",
        "m4a" => "audio/mp4",
        "mp4" | "m4v" => "video/mp4",
        "mov" => "video/quicktime",
        "webm" => "video/webm",
        "avi" => "video/x-msvideo",
        "mkv" => "video/x-matroska",
        "doc" => "application/msword",
        "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "xls" => "application/vnd.ms-excel",
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "ppt" => "application/vnd.ms-powerpoint",
        "pptx" => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "epub" => "application/epub+zip",
        "apk" => "application/vnd.android.package-archive",
        "exe" => "application/vnd.microsoft.portable-executable",
        "ics" => "text/calendar; charset=utf-8",
        _ => "application/octet-stream",
    }
}

/// `filename="..."` fallback for clients that ignore `filename*`.
fn ascii_file_name(name: &str) -> String {
    let mut out: String = name
        .chars()
        .map(|c| {
            if c.is_ascii_graphic() && c != '"' && c != '\\' || c == ' ' {
                c
            } else {
                '_'
            }
        })
        .collect();
    if out.is_empty() {
        out.push_str("file");
    }
    out
}

/// RFC 5987 `attr-char` percent encoding for `filename*`.
fn percent_encode_name(name: &str) -> String {
    let mut out = String::with_capacity(name.len());
    for &byte in name.as_bytes() {
        if byte.is_ascii_alphanumeric()
            || matches!(
                byte,
                b'!' | b'#' | b'$' | b'&' | b'+' | b'-' | b'.' | b'^' | b'_' | b'`' | b'|' | b'~'
            )
        {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

fn write_simple(
    stream: &mut TcpStream,
    status: &str,
    content_type: &str,
    body: &[u8],
    head_only: bool,
) -> std::io::Result<()> {
    let head = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
        body.len()
    );
    stream.write_all(head.as_bytes())?;
    if !head_only {
        stream.write_all(body)?;
    }
    stream.flush()
}

fn write_file_response(
    stream: &mut TcpStream,
    state: &TransferState,
    range_header: Option<&str>,
    head_only: bool,
) -> std::io::Result<()> {
    let mut file = match File::open(&state.path) {
        Ok(file) => file,
        Err(_) => {
            return write_simple(
                stream,
                "404 Not Found",
                "text/plain; charset=utf-8",
                b"That file is no longer on the Shelf.\n",
                head_only,
            );
        }
    };
    let size = file
        .metadata()
        .map(|meta| meta.len())
        .unwrap_or(state.size);
    let (status, partial, start, end) = match parse_range(range_header, size) {
        RangeOutcome::Full => ("200 OK", false, 0u64, size.saturating_sub(1)),
        RangeOutcome::Partial(start, end) => ("206 Partial Content", true, start, end),
        RangeOutcome::Unsatisfiable => {
            let head = format!(
                "HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */{size}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
            );
            stream.write_all(head.as_bytes())?;
            return stream.flush();
        }
    };
    let length = if size == 0 { 0 } else { end - start + 1 };
    let disposition = format!(
        "attachment; filename=\"{}\"; filename*=UTF-8''{}",
        ascii_file_name(&state.file_name),
        percent_encode_name(&state.file_name)
    );
    let mut head = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {}\r\nContent-Length: {length}\r\nContent-Disposition: {disposition}\r\nAccept-Ranges: bytes\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n",
        state.mime
    );
    if partial {
        head.push_str(&format!("Content-Range: bytes {start}-{end}/{size}\r\n"));
    }
    head.push_str("\r\n");
    stream.write_all(head.as_bytes())?;
    stream.flush()?;
    if head_only {
        return Ok(());
    }

    if size > 0 {
        file.seek(SeekFrom::Start(start))?;
    }
    state.progress.store(0, Ordering::SeqCst);
    let mut remaining = length;
    let mut sent: u64 = 0;
    let mut buffer = vec![0u8; STREAM_CHUNK];
    let mut ok = true;
    while remaining > 0 {
        if state.stop.load(Ordering::SeqCst) {
            ok = false;
            break;
        }
        let want = remaining.min(STREAM_CHUNK as u64) as usize;
        let read = match file.read(&mut buffer[..want]) {
            Ok(0) => {
                ok = false;
                break;
            }
            Ok(n) => n,
            Err(error) if error.kind() == ErrorKind::Interrupted => continue,
            Err(_) => {
                ok = false;
                break;
            }
        };
        if stream.write_all(&buffer[..read]).is_err() {
            ok = false;
            break;
        }
        remaining -= read as u64;
        sent += read as u64;
        state.progress.store(sent, Ordering::SeqCst);
    }
    if ok {
        state.progress.store(0, Ordering::SeqCst);
        state.requests.fetch_add(1, Ordering::SeqCst);
        let before = state.delivered.fetch_add(sent, Ordering::SeqCst);
        if before.saturating_add(sent) >= size {
            state.completed.store(true, Ordering::SeqCst);
        }
        let _ = stream.flush();
    }
    Ok(())
}

fn handle_connection(mut stream: TcpStream, state: Arc<TransferState>) {
    let Some(request) = read_request(&mut stream) else {
        return;
    };
    let _ = stream.set_nodelay(true);
    if request.method != "GET" && request.method != "HEAD" {
        let _ = write_simple(
            &mut stream,
            "405 Method Not Allowed",
            "text/plain; charset=utf-8",
            b"Method not allowed\n",
            request.method == "HEAD",
        );
        return;
    }
    let head_only = request.method == "HEAD";
    if !matches_token(&request.path, &state.token) {
        let _ = write_simple(
            &mut stream,
            "404 Not Found",
            "text/plain; charset=utf-8",
            b"Not found\n",
            head_only,
        );
        return;
    }
    let _ = write_file_response(&mut stream, &state, request.range.as_deref(), head_only);
}
