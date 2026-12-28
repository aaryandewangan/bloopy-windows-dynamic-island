//! Clipboard history: captures everything copied on Windows (text, images and
//! files), keeps a bounded local cache, restores items back to the system
//! clipboard and drags them out anywhere as native OLE drops.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

/// Mirrors `EVENT_CLIPBOARD` in `src/services/bridge.ts`.
pub const CLIPBOARD_EVENT: &str = "bloop://clipboard";
const MAX_ITEMS: usize = 40;
const POLL_INTERVAL: Duration = Duration::from_millis(280);

static RUNNING: AtomicBool = AtomicBool::new(false);
static CLIP_LOCK: Mutex<()> = Mutex::new(());

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct ClipItem {
    pub id: String,
    /// "text" | "image" | "files"
    pub kind: String,
    pub created_at_ms: u64,
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub paths: Vec<String>,
    #[serde(default)]
    pub names: Vec<String>,
    #[serde(default)]
    pub count: usize,
    #[serde(default)]
    pub size: u64,
    /// Cached file name inside the clipboard folder (image PNG / text TXT).
    #[serde(default)]
    pub file: String,
    /// Data URL thumbnail for image items.
    #[serde(default)]
    pub preview: String,
    /// Content signature used to dedupe and bump repeat copies.
    #[serde(default)]
    pub sig: String,
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn clip_dir(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("could not find app data folder: {e}"))?
        .join("clipboard");
    std::fs::create_dir_all(&dir).map_err(|e| format!("could not create Clipboard folder: {e}"))?;
    Ok(dir)
}

fn index_path(dir: &std::path::Path) -> std::path::PathBuf {
    dir.join("index.json")
}

fn safe_clip_id(id: &str) -> Result<&str, String> {
    if id.is_empty()
        || id.len() > 64
        || !id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err("That clipboard entry is not valid.".into());
    }
    Ok(id)
}

fn cached_file_name(file: &str) -> Option<&str> {
    if file.is_empty() || file.contains('/') || file.contains('\\') || file.contains("..") {
        None
    } else {
        Some(file)
    }
}

fn load_index(dir: &std::path::Path) -> Vec<ClipItem> {
    let raw = match std::fs::read_to_string(index_path(dir)) {
        Ok(raw) => raw,
        Err(_) => return Vec::new(),
    };
    serde_json::from_str::<Vec<ClipItem>>(&raw).unwrap_or_default()
}

fn save_index(dir: &std::path::Path, items: &[ClipItem]) -> Result<(), String> {
    let raw = serde_json::to_string(items).map_err(|e| format!("could not encode clipboard history: {e}"))?;
    let tmp = dir.join("index.json.tmp");
    std::fs::write(&tmp, raw).map_err(|e| format!("could not write clipboard history: {e}"))?;
    let target = index_path(dir);
    if target.exists() {
        let _ = std::fs::remove_file(&target);
    }
    std::fs::rename(&tmp, &target).map_err(|e| format!("could not save clipboard history: {e}"))
}

fn remove_cached(dir: &std::path::Path, item: &ClipItem) {
    if let Some(name) = cached_file_name(&item.file) {
        let _ = std::fs::remove_file(dir.join(name));
    }
}

fn signature(parts: &[&[u8]]) -> String {
    use std::hash::{Hash, Hasher};
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    for part in parts {
        part.hash(&mut hasher);
    }
    format!("{:016x}", hasher.finish())
}

fn display_name(path: &str) -> String {
    std::path::Path::new(path)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(path)
        .to_string()
}

/// Drops cached files and stale entries left behind since the last run.
fn prune(dir: &std::path::Path, items: &mut Vec<ClipItem>) {
    items.retain_mut(|item| match item.kind.as_str() {
        "image" => cached_file_name(&item.file).map(|f| dir.join(f).is_file()).unwrap_or(false),
        "text" => {
            let cached_ok = cached_file_name(&item.file).map(|f| dir.join(f).is_file()).unwrap_or(false);
            cached_ok && !item.text.is_empty()
        }
        "files" => {
            item.paths.retain(|p| std::path::Path::new(p).exists());
            item.names = item.paths.iter().map(|p| display_name(p)).collect();
            item.count = item.paths.len();
            !item.paths.is_empty()
        }
        _ => false,
    });
}

fn record_and_emit(app: &AppHandle, item: ClipItem) -> Result<Vec<ClipItem>, String> {
    let dir = clip_dir(app)?;
    let _guard = CLIP_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut items = load_index(&dir);
    prune(&dir, &mut items);
    if let Some(existing) = items.iter().position(|entry| !entry.sig.is_empty() && entry.sig == item.sig) {
        // Same content copied again: bubble the existing entry to the top and
        // drop the freshly captured duplicate cache file.
        let existing_item = items.remove(existing);
        if item.file != existing_item.file {
            if let Some(name) = cached_file_name(&item.file) {
                let _ = std::fs::remove_file(dir.join(name));
            }
        }
        let mut bumped = existing_item;
        bumped.created_at_ms = item.created_at_ms;
        items.insert(0, bumped);
    } else {
        items.insert(0, item);
    }
    while items.len() > MAX_ITEMS {
        if let Some(old) = items.pop() {
            remove_cached(&dir, &old);
        }
    }
    save_index(&dir, &items)?;
    let _ = app.emit(CLIPBOARD_EVENT, &items);
    Ok(items)
}

// ---------------------------------------------------------------------------
// Watcher
// ---------------------------------------------------------------------------

pub fn spawn_watcher(app: AppHandle) {
    RUNNING.store(true, Ordering::SeqCst);
    let _ = std::thread::Builder::new()
        .name("bloop-clipboard".into())
        .spawn(move || {
            #[cfg(windows)]
            let mut last_seq = u32::MAX;
            loop {
                if !RUNNING.load(Ordering::SeqCst) {
                    break;
                }
                #[cfg(windows)]
                {
                    // SAFETY: plain query, no pointers.
                    let seq = unsafe { windows::Win32::System::DataExchange::GetClipboardSequenceNumber() };
                    if seq != last_seq {
                        match win::capture_clipboard(&app) {
                            Ok(()) => last_seq = seq,
                            Err(error) => {
                                // Another process may still hold the clipboard; retry next tick.
                                if !error.contains("Could not open clipboard") {
                                    eprintln!("clipboard: {error}");
                                    last_seq = seq;
                                }
                            }
                        }
                    }
                }
                std::thread::sleep(POLL_INTERVAL);
            }
        });
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn clipboard_list(app: AppHandle) -> Result<Vec<ClipItem>, String> {
    let dir = clip_dir(&app)?;
    let _guard = CLIP_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut items = load_index(&dir);
    let before = items.len();
    prune(&dir, &mut items);
    if items.len() != before {
        let _ = save_index(&dir, &items);
    }
    Ok(items)
}

#[tauri::command]
pub fn clipboard_remove(app: AppHandle, id: String) -> Result<Vec<ClipItem>, String> {
    let id = safe_clip_id(&id)?.to_string();
    let dir = clip_dir(&app)?;
    let _guard = CLIP_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut items = load_index(&dir);
    prune(&dir, &mut items);
    if let Some(index) = items.iter().position(|item| item.id == id) {
        let item = items.remove(index);
        remove_cached(&dir, &item);
    }
    save_index(&dir, &items)?;
    let _ = app.emit(CLIPBOARD_EVENT, &items);
    Ok(items)
}

#[tauri::command]
pub fn clipboard_clear(app: AppHandle) -> Result<Vec<ClipItem>, String> {
    let dir = clip_dir(&app)?;
    let _guard = CLIP_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let items = load_index(&dir);
    for item in &items {
        remove_cached(&dir, item);
    }
    save_index(&dir, &[])?;
    let _ = app.emit(CLIPBOARD_EVENT, &Vec::<ClipItem>::new());
    Ok(Vec::new())
}

fn find_item(app: &AppHandle, id: &str) -> Result<(std::path::PathBuf, ClipItem), String> {
    let id = safe_clip_id(id)?;
    let dir = clip_dir(app)?;
    let items = clipboard_list(app.clone())?;
    let item = items
        .into_iter()
        .find(|entry| entry.id == id)
        .ok_or_else(|| "That clipboard item no longer exists.".to_string())?;
    Ok((dir, item))
}

/// Writes a stored item back onto the Windows clipboard in every format it
/// carries (text, image + PNG, or file drop list).
#[tauri::command]
pub fn clipboard_restore(app: AppHandle, id: String) -> Result<(), String> {
    let (dir, item) = find_item(&app, &id)?;
    #[cfg(windows)]
    match item.kind.as_str() {
        "text" => win::write_text(&item.text),
        "files" => {
            if item.paths.is_empty() {
                return Err("None of those files exist anymore.".into());
            }
            win::write_files(&item.paths)
        }
        "image" => {
            let file = cached_file_name(&item.file).ok_or_else(|| "The cached image is missing.".to_string())?;
            let png = std::fs::read(dir.join(file)).map_err(|e| format!("Could not read the cached image: {e}"))?;
            win::write_image(&png)
        }
        _ => Err("Unknown clipboard item.".into()),
    }
    #[cfg(not(windows))]
    {
        let _ = (dir, item);
        Err("Clipboard is only wired on Windows.".into())
    }
}

/// Saves one clipboard item into the Shelf store.
#[tauri::command]
pub fn clipboard_save_to_shelf(app: AppHandle, id: String) -> Result<crate::commands::store::StoredFile, String> {
    let (dir, item) = find_item(&app, &id)?;
    let store = crate::commands::store::store_dir(&app)?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    match item.kind.as_str() {
        "text" => {
            let first_line = item.text.lines().next().unwrap_or("clipboard").trim();
            let stem: String = first_line
                .chars()
                .take(28)
                .map(|c| if "\\/:*?\"<>|".contains(c) || c.is_control() { '_' } else { c })
                .collect();
            let stem = stem.trim();
            let name = if stem.is_empty() {
                format!("clipboard-{stamp}.txt")
            } else {
                format!("{stem}-{stamp}.txt")
            };
            crate::commands::store::save_bytes_in(&store, &name, item.text.as_bytes())
        }
        "image" => {
            let file = cached_file_name(&item.file).ok_or_else(|| "The cached image is missing.".to_string())?;
            let bytes = std::fs::read(dir.join(file)).map_err(|e| format!("Could not read the cached image: {e}"))?;
            crate::commands::store::save_bytes_in(&store, &format!("clipboard-image-{stamp}.png"), &bytes)
        }
        "files" => {
            if item.paths.is_empty() {
                return Err("None of those files exist anymore.".into());
            }
            let added = crate::commands::store::add_paths_in(&store, &item.paths)?;
            added.into_iter().next().ok_or_else(|| "Could not shelf those files.".to_string())
        }
        _ => Err("Unknown clipboard item.".into()),
    }
}

/// Starts a native OLE drag of a stored clipboard item. Text drags as text and
/// a `.txt` file; images drag as a `.png` file plus DIB/PNG data; files drag as
/// their file drop list.
#[tauri::command]
pub async fn clipboard_drag_out(app: AppHandle, id: String) -> Result<(), String> {
    let (dir, item) = find_item(&app, &id)?;
    #[cfg(windows)]
    {
        let payload = win::build_drag_payload(&dir, &item)?;
        let (tx, rx) = std::sync::mpsc::channel();
        app.run_on_main_thread(move || {
            let _ = tx.send(win::drag_payload_out(payload));
        })
        .map_err(|e| format!("Could not start clipboard drag: {e}"))?;
        tauri::async_runtime::spawn_blocking(move || {
            rx.recv().map_err(|_| "The clipboard drag did not report back.".to_string())?
        })
        .await
        .map_err(|e| format!("The clipboard drag stopped unexpectedly: {e}"))?
    }
    #[cfg(not(windows))]
    {
        let _ = (dir, item);
        Err("Dragging clipboard items out is only supported on Windows.".into())
    }
}

#[tauri::command]
pub fn clipboard_get_text() -> Result<String, String> {
    #[cfg(windows)]
    {
        win::read_text()
    }
    #[cfg(not(windows))]
    {
        Ok(String::new())
    }
}

#[tauri::command]
pub fn clipboard_set_text(text: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        win::write_text(&text)
    }
    #[cfg(not(windows))]
    {
        let _ = text;
        Err("Clipboard is only wired on Windows.".into())
    }
}

// ---------------------------------------------------------------------------
// Windows clipboard, image conversion and OLE drag payload
// ---------------------------------------------------------------------------

#[cfg(windows)]
mod win {
    use super::*;
    use std::io::Cursor;
    use std::mem::ManuallyDrop;

    use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
    use windows::core::{implement, Error, BOOL, PCWSTR};
    use windows::Win32::Foundation::{
        GlobalFree, HANDLE, HGLOBAL, POINT, DRAGDROP_S_CANCEL, DRAGDROP_S_DROP, DRAGDROP_S_USEDEFAULTCURSORS,
        DV_E_DVASPECT, DV_E_FORMATETC, DV_E_TYMED, E_NOTIMPL, E_OUTOFMEMORY, OLE_E_ADVISENOTSUPPORTED, S_OK,
    };
    use windows::Win32::System::Com::{
        IAdviseSink, IDataObject, IDataObject_Impl, IEnumFORMATETC, IEnumSTATDATA, DATADIR_GET, DVASPECT_CONTENT,
        FORMATETC, STGMEDIUM, STGMEDIUM_0, TYMED_HGLOBAL,
    };
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, GetClipboardData, GetClipboardFormatNameW, OpenClipboard,
        RegisterClipboardFormatW, SetClipboardData,
    };
    use windows::Win32::System::Memory::{
        GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock, GMEM_MOVEABLE, GMEM_ZEROINIT,
    };
    use windows::Win32::System::Ole::{
        DoDragDrop, IDropSource, IDropSource_Impl, OleInitialize, OleUninitialize, CF_DIB, CF_DIBV5, CF_HDROP,
        CF_UNICODETEXT, DROPEFFECT, DROPEFFECT_COPY,
    };
    use windows::Win32::System::SystemServices::MODIFIERKEYS_FLAGS;
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON};
    use windows::Win32::UI::Shell::{DragQueryFileW, DROPFILES, HDROP, SHCreateStdEnumFmtEtc};

    const MAX_TEXT_UNITS: usize = 2 * 1024 * 1024;
    const MAX_FILES: usize = 200;
    const MAX_IMAGE_EDGE: u32 = 12000;
    const MAX_GLOBAL_BYTES: usize = 64 * 1024 * 1024;
    const THUMB_MAX: u32 = 320;

    struct ClipboardGuard;

    impl Drop for ClipboardGuard {
        fn drop(&mut self) {
            // SAFETY: only constructed after OpenClipboard succeeded.
            unsafe {
                let _ = CloseClipboard();
            }
        }
    }

    fn open_clipboard() -> Result<(), String> {
        let mut last = String::new();
        for attempt in 0..8 {
            // SAFETY: plain Win32 call; closed by the caller's guard on success.
            match unsafe { OpenClipboard(None) } {
                Ok(()) => return Ok(()),
                Err(e) => {
                    last = e.to_string();
                    if attempt < 7 {
                        std::thread::sleep(Duration::from_millis(10 * (attempt + 1)));
                    }
                }
            }
        }
        Err(format!("Could not open clipboard: {last}"))
    }

    fn png_format_id() -> u32 {
        let wide: Vec<u16> = "PNG".encode_utf16().chain(std::iter::once(0)).collect();
        // SAFETY: wide is NUL-terminated and outlives the call.
        unsafe { RegisterClipboardFormatW(PCWSTR(wide.as_ptr())) }
    }

    fn read_text_locked() -> Option<String> {
        // SAFETY: clipboard is open on this thread for the caller's guard.
        unsafe {
            let handle = GetClipboardData(CF_UNICODETEXT.0 as u32).ok()?;
            let hglobal = HGLOBAL(handle.0);
            let ptr = GlobalLock(hglobal) as *const u16;
            if ptr.is_null() {
                return None;
            }
            let mut len = 0usize;
            while *ptr.add(len) != 0 && len < MAX_TEXT_UNITS {
                len += 1;
            }
            let slice = std::slice::from_raw_parts(ptr, len);
            let text = String::from_utf16_lossy(slice);
            let _ = GlobalUnlock(hglobal);
            Some(text)
        }
    }

    fn read_global_bytes_locked(format: u32) -> Option<Vec<u8>> {
        // SAFETY: clipboard is open on this thread for the caller's guard.
        unsafe {
            let handle = GetClipboardData(format).ok()?;
            let hglobal = HGLOBAL(handle.0);
            let size = GlobalSize(hglobal);
            if size == 0 || size > MAX_GLOBAL_BYTES {
                return None;
            }
            let ptr = GlobalLock(hglobal) as *const u8;
            if ptr.is_null() {
                return None;
            }
            let bytes = std::slice::from_raw_parts(ptr, size).to_vec();
            let _ = GlobalUnlock(hglobal);
            Some(bytes)
        }
    }

    fn read_files_locked() -> Vec<String> {
        // SAFETY: clipboard is open on this thread for the caller's guard.
        unsafe {
            let Ok(handle) = GetClipboardData(CF_HDROP.0 as u32) else {
                return Vec::new();
            };
            let hdrop = HDROP(handle.0);
            let count = DragQueryFileW(hdrop, 0xFFFF_FFFF, None).min(MAX_FILES as u32);
            let mut paths = Vec::new();
            for index in 0..count {
                let len = DragQueryFileW(hdrop, index, None) as usize;
                if len == 0 || len > 32767 {
                    continue;
                }
                let mut buf = vec![0u16; len + 1];
                let copied = DragQueryFileW(hdrop, index, Some(&mut buf));
                if copied == 0 {
                    continue;
                }
                let path = String::from_utf16_lossy(&buf[..copied as usize]);
                if std::path::Path::new(&path).exists() {
                    paths.push(path);
                }
            }
            paths
        }
    }

    fn read_image_locked() -> Option<(u32, u32, Vec<u8>)> {
        let png_id = png_format_id();
        if let Some(bytes) = read_global_bytes_locked(png_id) {
            if let Ok(img) = image::load_from_memory(&bytes) {
                let rgba = img.to_rgba8();
                let (w, h) = (rgba.width(), rgba.height());
                if w > 0 && h > 0 && w <= MAX_IMAGE_EDGE && h <= MAX_IMAGE_EDGE {
                    return Some((w, h, rgba.into_raw()));
                }
            }
        }
        if let Some(bytes) = read_global_bytes_locked(CF_DIB.0 as u32) {
            if let Some(parsed) = dib_to_rgba(&bytes) {
                return Some(parsed);
            }
        }
        if let Some(bytes) = read_global_bytes_locked(CF_DIBV5.0 as u32) {
            if let Some(parsed) = dib_to_rgba(&bytes) {
                return Some(parsed);
            }
        }
        None
    }

    fn write_cached(dir: &std::path::Path, file: &str, bytes: &[u8]) -> Result<(), String> {
        std::fs::write(dir.join(file), bytes).map_err(|e| format!("could not cache {file}: {e}"))
    }

    /// Reads whatever is on the clipboard right now and stores it in history.
    pub fn capture_clipboard(app: &AppHandle) -> Result<(), String> {
        open_clipboard()?;
        let _guard = ClipboardGuard;
        let files = read_files_locked();
        if !files.is_empty() {
            let stamp = now_ms();
            let sig = signature(&[b"files", files.join("\n").as_bytes()]);
            let id = format!("c{stamp:013}-{}", &sig[..6]);
            let names: Vec<String> = files.iter().map(|p| display_name(p)).collect();
            let mut size = 0u64;
            for path in &files {
                if let Ok(meta) = std::fs::metadata(path) {
                    if meta.is_file() {
                        size = size.saturating_add(meta.len());
                    }
                }
            }
            let item = ClipItem {
                id,
                kind: "files".into(),
                created_at_ms: stamp,
                count: names.len(),
                names,
                paths: files,
                size,
                sig,
                ..Default::default()
            };
            record_and_emit(app, item)?;
            return Ok(());
        }

        let text = read_text_locked().unwrap_or_default();
        if !text.trim().is_empty() {
            let stamp = now_ms();
            let sig = signature(&[b"text", text.as_bytes()]);
            let id = format!("c{stamp:013}-{}", &sig[..6]);
            let file = format!("{id}.txt");
            let dir = clip_dir(app)?;
            write_cached(&dir, &file, text.as_bytes())?;
            let item = ClipItem {
                id,
                kind: "text".into(),
                created_at_ms: stamp,
                size: text.len() as u64,
                count: 1,
                names: vec!["text".into()],
                text,
                file,
                sig,
                ..Default::default()
            };
            record_and_emit(app, item)?;
            return Ok(());
        }

        if let Some((width, height, rgba)) = read_image_locked() {
            let stamp = now_ms();
            let img = image::RgbaImage::from_raw(width, height, rgba)
                .ok_or_else(|| "could not decode copied image".to_string())?;
            let mut png = Vec::new();
            image::DynamicImage::ImageRgba8(img.clone())
                .write_to(&mut Cursor::new(&mut png), image::ImageFormat::Png)
                .map_err(|e| format!("could not encode copied image: {e}"))?;
            let sig = signature(&[b"image", &png]);
            let id = format!("c{stamp:013}-{}", &sig[..6]);
            let file = format!("{id}.png");
            let dir = clip_dir(app)?;
            write_cached(&dir, &file, &png)?;
            let preview = thumbnail_data_url(&img);
            let item = ClipItem {
                id,
                kind: "image".into(),
                created_at_ms: stamp,
                size: png.len() as u64,
                count: 1,
                names: vec![format!("image-{stamp}.png")],
                file,
                preview,
                sig,
                ..Default::default()
            };
            record_and_emit(app, item)?;
            return Ok(());
        }
        Ok(())
    }

    fn thumbnail_data_url(img: &image::RgbaImage) -> String {
        let (w, h) = (img.width(), img.height());
        let scale = if w == 0 || h == 0 {
            1.0
        } else {
            (THUMB_MAX as f32 / w.max(h) as f32).min(1.0)
        };
        let tw = ((w as f32 * scale).round() as u32).max(1);
        let th = ((h as f32 * scale).round() as u32).max(1);
        let thumb_img = image::DynamicImage::ImageRgba8(image::imageops::thumbnail(img, tw, th));
        let thumb = thumb_img.to_rgb8();
        let mut jpeg = Vec::new();
        let mut cursor = Cursor::new(&mut jpeg);
        let mut encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut cursor, 78);
        if encoder
            .encode(&thumb, tw, th, image::ExtendedColorType::Rgb8)
            .is_err()
        {
            return String::new();
        }
        format!("data:image/jpeg;base64,{}", BASE64.encode(&jpeg))
    }

    fn alloc_global(bytes: &[u8]) -> Result<HGLOBAL, String> {
        // SAFETY: allocate moveable memory, copy bytes, unlock before handing off.
        unsafe {
            let handle = GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, bytes.len())
                .map_err(|e| format!("Could not allocate clipboard memory: {e}"))?;
            let ptr = GlobalLock(handle) as *mut u8;
            if ptr.is_null() {
                let _ = GlobalFree(Some(handle));
                return Err("Could not lock clipboard memory.".into());
            }
            std::ptr::copy_nonoverlapping(bytes.as_ptr(), ptr, bytes.len());
            let _ = GlobalUnlock(handle);
            Ok(handle)
        }
    }

    fn set_clipboard_global(format: u32, bytes: &[u8]) -> Result<(), String> {
        let handle = alloc_global(bytes)?;
        // SAFETY: clipboard is open and empty; on success the clipboard owns the handle.
        unsafe {
            if let Err(e) = SetClipboardData(format, Some(HANDLE(handle.0))) {
                let _ = GlobalFree(Some(handle));
                return Err(format!("Could not set clipboard: {e}"));
            }
        }
        Ok(())
    }

    pub fn read_text() -> Result<String, String> {
        open_clipboard()?;
        let _guard = ClipboardGuard;
        Ok(read_text_locked().unwrap_or_default())
    }

    pub fn write_text(text: &str) -> Result<(), String> {
        let wide: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
        let bytes: Vec<u8> = wide.iter().flat_map(|u| u.to_le_bytes()).collect();
        open_clipboard()?;
        let _guard = ClipboardGuard;
        // SAFETY: clipboard is open.
        unsafe { EmptyClipboard() }.map_err(|e| format!("Could not clear clipboard: {e}"))?;
        set_clipboard_global(CF_UNICODETEXT.0 as u32, &bytes)
    }

    fn files_payload(paths: &[String]) -> Vec<u8> {
        let header = std::mem::size_of::<DROPFILES>();
        let mut wide: Vec<u16> = Vec::new();
        for path in paths {
            wide.extend(path.encode_utf16());
            wide.push(0);
        }
        let mut bytes = vec![0u8; header + (wide.len() + 1).max(1) * 2];
        let drop = DROPFILES {
            pFiles: header as u32,
            pt: POINT { x: 0, y: 0 },
            fNC: BOOL::from(false),
            fWide: BOOL::from(true),
        };
        // SAFETY: bytes has room for the header and the double-NUL wide path list.
        unsafe {
            std::ptr::write(bytes.as_mut_ptr() as *mut DROPFILES, drop);
            let dst = bytes.as_mut_ptr().add(header) as *mut u16;
            std::ptr::copy_nonoverlapping(wide.as_ptr(), dst, wide.len());
        }
        bytes
    }

    pub fn write_files(paths: &[String]) -> Result<(), String> {
        let payload = files_payload(paths);
        open_clipboard()?;
        let _guard = ClipboardGuard;
        // SAFETY: clipboard is open.
        unsafe { EmptyClipboard() }.map_err(|e| format!("Could not clear clipboard: {e}"))?;
        set_clipboard_global(CF_HDROP.0 as u32, &payload)
    }

    pub fn write_image(png: &[u8]) -> Result<(), String> {
        let decoded = image::load_from_memory(png).map_err(|e| format!("Could not decode image: {e}"))?;
        let rgba = decoded.to_rgba8();
        let dib = rgba_to_dib(&rgba);
        let png_format = png_format_id();
        open_clipboard()?;
        let _guard = ClipboardGuard;
        // SAFETY: clipboard is open.
        unsafe { EmptyClipboard() }.map_err(|e| format!("Could not clear clipboard: {e}"))?;
        let dib_result = set_clipboard_global(CF_DIB.0 as u32, &dib);
        let png_result = set_clipboard_global(png_format, png);
        dib_result.and(png_result)
    }

    fn mask_width(mask: u32) -> (u32, u32) {
        if mask == 0 {
            return (0, 0);
        }
        let shift = mask.trailing_zeros();
        (shift, mask >> shift)
    }

    fn extract_channel(pixel: u32, mask: u32) -> u8 {
        if mask == 0 {
            return 0;
        }
        let (shift, width) = mask_width(mask);
        let max = if width >= 32 { u32::MAX } else { (1u32 << width) - 1 };
        let value = (pixel >> shift) & max;
        ((value as u64 * 255 + (max as u64 / 2)) / max as u64) as u8
    }

    pub fn rgba_to_dib(img: &image::RgbaImage) -> Vec<u8> {
        let width = img.width();
        let height = img.height();
        let header_size = 40usize;
        let pixel_bytes = width as usize * height as usize * 4;
        let mut out = vec![0u8; header_size + pixel_bytes];
        out[0..4].copy_from_slice(&40u32.to_le_bytes());
        out[4..8].copy_from_slice(&(width as i32).to_le_bytes());
        out[8..12].copy_from_slice(&(height as i32).to_le_bytes());
        out[12..14].copy_from_slice(&1u16.to_le_bytes());
        out[14..16].copy_from_slice(&32u16.to_le_bytes());
        out[16..20].copy_from_slice(&0u32.to_le_bytes());
        out[20..24].copy_from_slice(&(pixel_bytes as u32).to_le_bytes());
        out[24..28].copy_from_slice(&2835i32.to_le_bytes());
        out[28..32].copy_from_slice(&2835i32.to_le_bytes());
        let raw = img.as_raw();
        let stride = width as usize * 4;
        for y in 0..height as usize {
            let src_row = (height as usize - 1 - y) * stride;
            let dst_row = header_size + y * stride;
            for x in 0..width as usize {
                let s = src_row + x * 4;
                let d = dst_row + x * 4;
                out[d] = raw[s + 2];
                out[d + 1] = raw[s + 1];
                out[d + 2] = raw[s];
                out[d + 3] = 255;
            }
        }
        out
    }

    pub fn dib_to_rgba(dib: &[u8]) -> Option<(u32, u32, Vec<u8>)> {
        if dib.len() < 40 {
            return None;
        }
        let read_u32 = |off: usize| -> u32 {
            if off + 4 <= dib.len() {
                u32::from_le_bytes([dib[off], dib[off + 1], dib[off + 2], dib[off + 3]])
            } else {
                0
            }
        };
        let read_u16 = |off: usize| -> u16 {
            if off + 2 <= dib.len() {
                u16::from_le_bytes([dib[off], dib[off + 1]])
            } else {
                0
            }
        };
        let bi_size = read_u32(0) as usize;
        if bi_size < 40 || bi_size > dib.len() {
            return None;
        }
        let width_i = read_u32(4) as i32;
        let height_i = read_u32(8) as i32;
        if width_i <= 0 || height_i == 0 {
            return None;
        }
        let top_down = height_i < 0;
        let width = width_i as u32;
        let height = height_i.unsigned_abs();
        if width > MAX_IMAGE_EDGE || height > MAX_IMAGE_EDGE || width as u64 * height as u64 > 80_000_000 {
            return None;
        }
        let bpp = read_u16(14) as u32;
        let compression = read_u32(16);
        if !matches!(bpp, 1 | 4 | 8 | 16 | 24 | 32) {
            return None;
        }
        // 0 = BI_RGB, 3 = BI_BITFIELDS, 6 = BI_ALPHABITFIELDS.
        if compression != 0 && compression != 3 && compression != 6 {
            return None;
        }
        let mut masks = (0u32, 0u32, 0u32, 0u32);
        let mut palette_off = bi_size;
        if compression == 3 || compression == 6 {
            if bi_size >= 52 {
                masks = (
                    read_u32(40),
                    read_u32(44),
                    read_u32(48),
                    if bi_size >= 56 { read_u32(52) } else { 0 },
                );
            } else {
                if dib.len() < 40 + 12 {
                    return None;
                }
                masks = (
                    read_u32(40),
                    read_u32(44),
                    read_u32(48),
                    if compression == 6 && dib.len() >= 56 { read_u32(52) } else { 0 },
                );
                palette_off = 40 + if compression == 6 { 16 } else { 12 };
            }
        } else if bpp == 16 {
            masks = (0x7C00, 0x03E0, 0x001F, 0);
        } else if bpp == 32 {
            masks = (0x00FF0000, 0x0000FF00, 0x000000FF, 0);
        }
        let mut palette = Vec::new();
        if bpp <= 8 {
            let mut colors = read_u32(32) as usize;
            if colors == 0 || colors > 256 {
                colors = 1usize << bpp;
            }
            if palette_off + colors * 4 > dib.len() {
                return None;
            }
            for i in 0..colors {
                let off = palette_off + i * 4;
                palette.push((dib[off + 2], dib[off + 1], dib[off]));
            }
            palette_off += colors * 4;
        }
        let row_stride = ((width as usize * bpp as usize + 31) / 32) * 4;
        let pixel_off = palette_off;
        if pixel_off + row_stride * height as usize > dib.len() {
            return None;
        }
        let mut out = vec![0u8; width as usize * height as usize * 4];
        for y in 0..height as usize {
            let src_y = if top_down { y } else { height as usize - 1 - y };
            let row = pixel_off + src_y * row_stride;
            let dst_row = y * width as usize * 4;
            for x in 0..width as usize {
                let (r, g, b, a) = match bpp {
                    32 => {
                        let off = row + x * 4;
                        let pixel = u32::from_le_bytes([dib[off], dib[off + 1], dib[off + 2], dib[off + 3]]);
                        if compression == 0 {
                            (dib[off + 2], dib[off + 1], dib[off], 255)
                        } else if compression == 6 && masks.3 == 0 {
                            (
                                extract_channel(pixel, masks.0),
                                extract_channel(pixel, masks.1),
                                extract_channel(pixel, masks.2),
                                255,
                            )
                        } else {
                            (
                                extract_channel(pixel, masks.0),
                                extract_channel(pixel, masks.1),
                                extract_channel(pixel, masks.2),
                                if masks.3 != 0 { extract_channel(pixel, masks.3) } else { 255 },
                            )
                        }
                    }
                    24 => {
                        let off = row + x * 3;
                        (dib[off + 2], dib[off + 1], dib[off], 255)
                    }
                    16 => {
                        let off = row + x * 2;
                        let pixel = u16::from_le_bytes([dib[off], dib[off + 1]]) as u32;
                        (
                            extract_channel(pixel, masks.0),
                            extract_channel(pixel, masks.1),
                            extract_channel(pixel, masks.2),
                            255,
                        )
                    }
                    _ => {
                        let bit_index = x * bpp as usize;
                        let byte = dib[row + bit_index / 8];
                        let shift = 8 - bpp as usize - (bit_index % 8);
                        let index = ((byte as usize >> shift) & ((1usize << bpp) - 1)) as usize;
                        let (r, g, b) = palette.get(index).copied().unwrap_or((0, 0, 0));
                        (r, g, b, 255)
                    }
                };
                let d = dst_row + x * 4;
                out[d] = r;
                out[d + 1] = g;
                out[d + 2] = b;
                out[d + 3] = a;
            }
        }
        Some((width, height, out))
    }

    // Keep the format-name helper available for diagnostics.
    #[allow(dead_code)]
    pub fn format_name(format: u32) -> String {
        let mut buf = [0u16; 128];
        // SAFETY: buffer is valid for the requested length.
        let len = unsafe { GetClipboardFormatNameW(format, &mut buf) };
        if len <= 0 {
            return String::new();
        }
        String::from_utf16_lossy(&buf[..len as usize])
    }

    // -- OLE drag ----------------------------------------------------------

    pub struct DragPayload {
        text: Option<Vec<u16>>,
        files: Vec<String>,
        dib: Option<Vec<u8>>,
        png: Option<Vec<u8>>,
        png_format: u32,
    }

    pub fn build_drag_payload(dir: &std::path::Path, item: &ClipItem) -> Result<DragPayload, String> {
        let png_format = png_format_id();
        match item.kind.as_str() {
            "text" => {
                let txt_path = cached_file_name(&item.file)
                    .map(|f| dir.join(f))
                    .filter(|p| p.is_file());
                let mut text = item.text.encode_utf16().collect::<Vec<u16>>();
                text.push(0);
                Ok(DragPayload {
                    text: Some(text),
                    files: txt_path.map(|p| vec![p.to_string_lossy().into_owned()]).unwrap_or_default(),
                    dib: None,
                    png: None,
                    png_format,
                })
            }
            "image" => {
                let file = cached_file_name(&item.file).ok_or_else(|| "The cached image is missing.".to_string())?;
                let path = dir.join(file);
                let png = std::fs::read(&path).map_err(|e| format!("Could not read the cached image: {e}"))?;
                let decoded = image::load_from_memory(&png).map_err(|e| format!("Could not decode image: {e}"))?;
                let rgba = decoded.to_rgba8();
                let dib = rgba_to_dib(&rgba);
                Ok(DragPayload {
                    text: None,
                    files: vec![path.to_string_lossy().into_owned()],
                    dib: Some(dib),
                    png: Some(png),
                    png_format,
                })
            }
            "files" => {
                let files: Vec<String> = item
                    .paths
                    .iter()
                    .filter(|p| std::path::Path::new(p).exists())
                    .cloned()
                    .collect();
                if files.is_empty() {
                    return Err("None of those files exist anymore.".into());
                }
                Ok(DragPayload {
                    text: None,
                    files,
                    dib: None,
                    png: None,
                    png_format,
                })
            }
            _ => Err("Unknown clipboard item.".into()),
        }
    }

    #[implement(IDropSource)]
    struct ClipDropSource;

    impl IDropSource_Impl for ClipDropSource_Impl {
        fn QueryContinueDrag(&self, fescapepressed: BOOL, _grfkeystate: MODIFIERKEYS_FLAGS) -> windows::core::HRESULT {
            // SAFETY: plain user32 query, no pointers.
            let left_down = unsafe { GetAsyncKeyState(VK_LBUTTON.0 as i32) } < 0;
            if fescapepressed.as_bool() {
                return DRAGDROP_S_CANCEL;
            }
            if left_down {
                S_OK
            } else {
                DRAGDROP_S_DROP
            }
        }

        fn GiveFeedback(&self, _dweffect: DROPEFFECT) -> windows::core::HRESULT {
            DRAGDROP_S_USEDEFAULTCURSORS
        }
    }

    fn global_from_bytes(bytes: &[u8]) -> windows::core::Result<HGLOBAL> {
        // SAFETY: allocate, copy, unlock. The caller hands ownership to OLE on success.
        unsafe {
            let handle = GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, bytes.len().max(1))?;
            let ptr = GlobalLock(handle) as *mut u8;
            if ptr.is_null() {
                let _ = GlobalFree(Some(handle));
                return Err(Error::from(E_OUTOFMEMORY));
            }
            if !bytes.is_empty() {
                std::ptr::copy_nonoverlapping(bytes.as_ptr(), ptr, bytes.len());
            }
            let _ = GlobalUnlock(handle);
            Ok(handle)
        }
    }

    fn format_etc(cf: u16) -> FORMATETC {
        FORMATETC {
            cfFormat: cf,
            ptd: std::ptr::null_mut(),
            dwAspect: DVASPECT_CONTENT.0,
            lindex: -1,
            tymed: TYMED_HGLOBAL.0 as u32,
        }
    }

    fn formats_for(payload: &DragPayload) -> Vec<FORMATETC> {
        let mut out = Vec::new();
        if payload.text.is_some() {
            out.push(format_etc(CF_UNICODETEXT.0));
        }
        if !payload.files.is_empty() {
            out.push(format_etc(CF_HDROP.0));
        }
        if payload.dib.is_some() {
            out.push(format_etc(CF_DIB.0));
        }
        if payload.png.is_some() {
            out.push(format_etc(payload.png_format as u16));
        }
        out
    }

    #[implement(IDataObject)]
    struct ClipData {
        payload: DragPayload,
    }

    impl IDataObject_Impl for ClipData_Impl {
        fn GetData(&self, pformatetc: *const FORMATETC) -> windows::core::Result<STGMEDIUM> {
            if pformatetc.is_null() {
                return Err(DV_E_FORMATETC.into());
            }
            // SAFETY: OLE passes a valid FORMATETC for the duration of the call.
            let format = unsafe { &*pformatetc };
            if format.dwAspect != DVASPECT_CONTENT.0 || format.tymed & TYMED_HGLOBAL.0 as u32 == 0 {
                return Err(DV_E_FORMATETC.into());
            }
            let bytes: Vec<u8> = if format.cfFormat == CF_UNICODETEXT.0 {
                let wide = self.payload.text.as_ref().ok_or_else(|| Error::from(DV_E_FORMATETC))?;
                wide.iter().flat_map(|u| u.to_le_bytes()).collect()
            } else if format.cfFormat == CF_HDROP.0 {
                if self.payload.files.is_empty() {
                    return Err(DV_E_FORMATETC.into());
                }
                files_payload(&self.payload.files)
            } else if format.cfFormat == CF_DIB.0 {
                self.payload.dib.clone().ok_or_else(|| Error::from(DV_E_FORMATETC))?
            } else if format.cfFormat == self.payload.png_format as u16 {
                self.payload.png.clone().ok_or_else(|| Error::from(DV_E_FORMATETC))?
            } else {
                return Err(DV_E_FORMATETC.into());
            };
            let handle = global_from_bytes(&bytes)?;
            Ok(STGMEDIUM {
                tymed: TYMED_HGLOBAL.0 as u32,
                u: STGMEDIUM_0 { hGlobal: handle },
                pUnkForRelease: ManuallyDrop::new(None),
            })
        }

        fn GetDataHere(&self, _pformatetc: *const FORMATETC, _pmedium: *mut STGMEDIUM) -> windows::core::Result<()> {
            Err(E_NOTIMPL.into())
        }

        fn QueryGetData(&self, pformatetc: *const FORMATETC) -> windows::core::HRESULT {
            if pformatetc.is_null() {
                return DV_E_FORMATETC;
            }
            // SAFETY: OLE passes a valid FORMATETC for the duration of the call.
            let format = unsafe { &*pformatetc };
            if !formats_for(&self.payload).iter().any(|f| f.cfFormat == format.cfFormat) {
                return DV_E_FORMATETC;
            }
            if format.dwAspect != DVASPECT_CONTENT.0 {
                return DV_E_DVASPECT;
            }
            if format.tymed & TYMED_HGLOBAL.0 as u32 == 0 {
                return DV_E_TYMED;
            }
            S_OK
        }

        fn GetCanonicalFormatEtc(
            &self,
            _pformatectin: *const FORMATETC,
            _pformatectcout: *mut FORMATETC,
        ) -> windows::core::HRESULT {
            E_NOTIMPL
        }

        fn SetData(
            &self,
            _pformatetc: *const FORMATETC,
            _pmedium: *const STGMEDIUM,
            _frelease: BOOL,
        ) -> windows::core::Result<()> {
            Err(E_NOTIMPL.into())
        }

        fn EnumFormatEtc(&self, dwdirection: u32) -> windows::core::Result<IEnumFORMATETC> {
            if dwdirection != DATADIR_GET.0 as u32 {
                return Err(E_NOTIMPL.into());
            }
            let formats = formats_for(&self.payload);
            // SAFETY: the slice outlives the call; the enumerator copies it.
            unsafe { SHCreateStdEnumFmtEtc(&formats) }
        }

        fn DAdvise(
            &self,
            _pformatetc: *const FORMATETC,
            _advf: u32,
            _padvsink: windows::core::Ref<IAdviseSink>,
        ) -> windows::core::Result<u32> {
            Err(OLE_E_ADVISENOTSUPPORTED.into())
        }

        fn DUnadvise(&self, _dwconnection: u32) -> windows::core::Result<()> {
            Err(OLE_E_ADVISENOTSUPPORTED.into())
        }

        fn EnumDAdvise(&self) -> windows::core::Result<IEnumSTATDATA> {
            Err(OLE_E_ADVISENOTSUPPORTED.into())
        }
    }

    /// Runs DoDragDrop on the main thread; the drag loop pumps its own messages.
    pub fn drag_payload_out(payload: DragPayload) -> Result<(), String> {
        let data: IDataObject = ClipData { payload }.into();
        // SAFETY: called on the UI thread with a live drag source and data object.
        unsafe {
            let ole = OleInitialize(None);
            if ole.is_err() {
                return Err(format!("Could not start the drag session: {ole:?}"));
            }
            let source: IDropSource = ClipDropSource.into();
            let mut effect = DROPEFFECT_COPY;
            crate::commands::store::DRAG_OUT_ACTIVE.store(true, std::sync::atomic::Ordering::SeqCst);
            struct Guard;
            impl Drop for Guard {
                fn drop(&mut self) {
                    crate::commands::store::DRAG_OUT_ACTIVE.store(false, std::sync::atomic::Ordering::SeqCst);
                }
            }
            let _guard = Guard;
            let hr = DoDragDrop(&data, &source, DROPEFFECT_COPY, &mut effect);
            OleUninitialize();
            if hr.is_err() {
                return Err(format!("Could not drag the item out: {hr:?}"));
            }
            Ok(())
        }
    }
}
