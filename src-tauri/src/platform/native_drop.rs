//! File-drop fallback for WebView2 windows Wry did not register.
//!
//! Wry registers its `IDropTarget` on the WebView2 child windows that exist
//! when the controller is created. WebView2 creates `Chrome_RenderWidgetHostHWND`
//! later (especially for a window built hidden and shown afterwards), so a
//! drag over the page lands on a child with no drop target and OLE rejects it.
//! This scanner registers a target on each descendant that is still free;
//! Wry's existing targets are left alone, and the frontend listens to both
//! event streams.

use std::collections::HashSet;
use std::ffi::OsString;
use std::os::windows::ffi::OsStringExt;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager};
use windows::core::{implement, Ref, BOOL};
use windows::Win32::Foundation::{
    DRAGDROP_E_ALREADYREGISTERED, HWND, LPARAM, POINTL,
};
use windows::Win32::System::Com::{
    CoTaskMemFree, DVASPECT_CONTENT, FORMATETC, IDataObject, TYMED_HGLOBAL,
};
use windows::Win32::System::Ole::{
    IDropTarget, IDropTarget_Impl, RegisterDragDrop, ReleaseStgMedium, RevokeDragDrop,
    CF_HDROP, DROPEFFECT, DROPEFFECT_COPY, DROPEFFECT_NONE,
};
use windows::Win32::System::SystemServices::MODIFIERKEYS_FLAGS;
use windows::Win32::UI::Shell::{
    DragQueryFileW, SHCreateShellItemArrayFromDataObject, HDROP, IShellItemArray,
    SIGDN_FILESYSPATH,
};
use windows::Win32::UI::WindowsAndMessaging::{EnumChildWindows, IsWindow};

use crate::core::config::ISLAND_LABEL;

/// Mirrors `EVENT_NATIVE_FILE_DROP` in `src/services/bridge.ts`.
pub const NATIVE_FILE_DROP_EVENT: &str = "bloop://native-file-drop";
const SCAN_INTERVAL: Duration = Duration::from_millis(350);

static TRACKED: OnceLock<Mutex<Tracked>> = OnceLock::new();
static RUNNING: AtomicBool = AtomicBool::new(false);

#[derive(Default)]
struct Tracked {
    /// Child windows that accepted our target.
    ours: Vec<isize>,
    /// Child windows already owned by Wry; skip retrying them every tick.
    foreign: Vec<isize>,
}

fn tracked() -> &'static Mutex<Tracked> {
    TRACKED.get_or_init(|| Mutex::new(Tracked::default()))
}

/// Starts the main-thread scanner; the island window may still be hidden so
/// WebView2 can create its renderer child after this call.
pub fn spawn(app: &AppHandle) {
    RUNNING.store(true, Ordering::SeqCst);
    let handle = app.clone();
    let _ = std::thread::Builder::new()
        .name("bloop-native-drop".into())
        .spawn(move || loop {
            if !RUNNING.load(Ordering::SeqCst) {
                break;
            }
            let Some(window) = handle.get_webview_window(ISLAND_LABEL) else {
                break;
            };
            let Ok(hwnd) = window.hwnd() else {
                std::thread::sleep(SCAN_INTERVAL);
                continue;
            };
            let raw = hwnd.0 as isize;
            let scan_handle = handle.clone();
            if handle
                .run_on_main_thread(move || scan(HWND(raw as *mut _), &scan_handle))
                .is_err()
            {
                break;
            }
            std::thread::sleep(SCAN_INTERVAL);
        });
}

/// Revokes every target this module installed. Called when the event loop is
/// exiting; targets Wry owns are left for Tauri/Wry to release.
pub fn revoke_all() {
    RUNNING.store(false, Ordering::SeqCst);
    if let Ok(mut state) = tracked().lock() {
        for raw in state.ours.drain(..) {
            let hwnd = HWND(raw as *mut _);
            // SAFETY: only handles that accepted RegisterDragDrop are stored.
            unsafe {
                if IsWindow(Some(hwnd)).as_bool() {
                    let _ = RevokeDragDrop(hwnd);
                }
            }
        }
        state.foreign.clear();
    }
}

fn scan(root: HWND, app: &AppHandle) {
    let children = child_hwnds(root);
    let alive: HashSet<isize> = children.iter().map(|h| h.0 as isize).collect();
    let Ok(mut state) = tracked().lock() else {
        return;
    };
    state.ours.retain(|&raw| {
        if alive.contains(&raw) {
            return true;
        }
        let hwnd = HWND(raw as *mut _);
        // SAFETY: the handle was accepted by RegisterDragDrop for this process.
        unsafe {
            if IsWindow(Some(hwnd)).as_bool() {
                let _ = RevokeDragDrop(hwnd);
            }
        }
        false
    });
    state.foreign.retain(|raw| alive.contains(raw));
    for hwnd in children {
        let raw = hwnd.0 as isize;
        if state.ours.contains(&raw) || state.foreign.contains(&raw) {
            continue;
        }
        let target: IDropTarget = FileDropTarget::new(app.clone()).into();
        // SAFETY: hwnd is a live child of our own island window.
        match unsafe { RegisterDragDrop(hwnd, &target) } {
            Ok(()) => state.ours.push(raw),
            Err(error) if error.code() == DRAGDROP_E_ALREADYREGISTERED => {
                state.foreign.push(raw);
            }
            Err(_) => {}
        }
    }
}

fn child_hwnds(root: HWND) -> Vec<HWND> {
    let mut list: Vec<HWND> = Vec::new();
    // SAFETY: EnumChildWindows is synchronous and only writes through the
    // LPARAM pointer for the duration of this call.
    unsafe {
        let _ = EnumChildWindows(
            Some(root),
            Some(collect_child),
            LPARAM(&mut list as *mut Vec<HWND> as isize),
        );
    }
    list
}

unsafe extern "system" fn collect_child(hwnd: HWND, lparam: LPARAM) -> BOOL {
    // SAFETY: lparam is the Vec<HWND> pointer passed by child_hwnds.
    let list = unsafe { &mut *(lparam.0 as *mut Vec<HWND>) };
    list.push(hwnd);
    BOOL(1)
}

#[derive(Clone, serde::Serialize)]
struct DropPayload {
    kind: &'static str,
    paths: Vec<String>,
}

#[implement(IDropTarget)]
struct FileDropTarget {
    app: AppHandle,
    valid: AtomicBool,
}

impl FileDropTarget {
    fn new(app: AppHandle) -> Self {
        Self {
            app,
            valid: AtomicBool::new(false),
        }
    }

    fn emit(&self, kind: &'static str, paths: Vec<String>) {
        let _ = self
            .app
            .emit(NATIVE_FILE_DROP_EVENT, DropPayload { kind, paths });
    }
}

impl IDropTarget_Impl for FileDropTarget_Impl {
    fn DragEnter(
        &self,
        pdataobj: Ref<IDataObject>,
        _grfkeystate: MODIFIERKEYS_FLAGS,
        _pt: &POINTL,
        pdweffect: *mut DROPEFFECT,
    ) -> windows::core::Result<()> {
        self.valid.store(false, Ordering::SeqCst);
        if crate::commands::store::DRAG_OUT_ACTIVE.load(Ordering::SeqCst) {
            // SAFETY: OLE supplies a writable effect pointer.
            unsafe {
                *pdweffect = DROPEFFECT_NONE;
            }
            return Ok(());
        }
        // SAFETY: OLE supplies pdataobj for the duration of the call and
        // pdweffect points at its live effect output.
        let paths = unsafe { read_paths(pdataobj) };
        if let Some(paths) = paths.filter(|paths| !paths.is_empty()) {
            self.valid.store(true, Ordering::SeqCst);
            self.emit("enter", paths);
            unsafe {
                *pdweffect = DROPEFFECT_COPY;
            }
        } else {
            unsafe {
                *pdweffect = DROPEFFECT_NONE;
            }
        }
        Ok(())
    }

    fn DragOver(
        &self,
        _grfkeystate: MODIFIERKEYS_FLAGS,
        _pt: &POINTL,
        pdweffect: *mut DROPEFFECT,
    ) -> windows::core::Result<()> {
        let effect = if self.valid.load(Ordering::SeqCst)
            && !crate::commands::store::DRAG_OUT_ACTIVE.load(Ordering::SeqCst)
        {
            DROPEFFECT_COPY
        } else {
            DROPEFFECT_NONE
        };
        // SAFETY: OLE supplies a writable effect pointer.
        unsafe {
            *pdweffect = effect;
        }
        Ok(())
    }

    fn DragLeave(&self) -> windows::core::Result<()> {
        if self.valid.swap(false, Ordering::SeqCst) {
            self.emit("leave", Vec::new());
        }
        Ok(())
    }

    fn Drop(
        &self,
        pdataobj: Ref<IDataObject>,
        _grfkeystate: MODIFIERKEYS_FLAGS,
        _pt: &POINTL,
        _pdweffect: *mut DROPEFFECT,
    ) -> windows::core::Result<()> {
        let valid = self.valid.swap(false, Ordering::SeqCst);
        // SAFETY: OLE supplies pdataobj for the duration of the call.
        let paths = unsafe { read_paths(pdataobj) };
        if valid {
            if let Some(paths) = paths.filter(|paths| !paths.is_empty()) {
                self.emit("leave", Vec::new());
                self.emit("drop", paths);
            }
        }
        Ok(())
    }
}

/// Reads dropped file-system paths from an OLE data object. Returns `None`
/// when the object carries no files, so callers can fail closed.
unsafe fn read_paths(data: Ref<'_, IDataObject>) -> Option<Vec<String>> {
    let data_obj = data.as_ref()?;
    let format = FORMATETC {
        cfFormat: CF_HDROP.0,
        ptd: std::ptr::null_mut(),
        dwAspect: DVASPECT_CONTENT.0,
        lindex: -1,
        tymed: TYMED_HGLOBAL.0 as u32,
    };
    // SAFETY: format is a valid FORMATETC for the live data object.
    match unsafe { data_obj.GetData(&format) } {
        Ok(mut medium) => {
            let hdrop = HDROP(medium.u.hGlobal.0 as _);
            let paths = unsafe { hdrop_paths(hdrop) };
            // ReleaseStgMedium frees the HGLOBAL returned for CF_HDROP.
            unsafe { ReleaseStgMedium(&mut medium) };
            Some(paths)
        }
        Err(_) => unsafe { shell_item_paths(data_obj) },
    }
}

unsafe fn hdrop_paths(hdrop: HDROP) -> Vec<String> {
    // SAFETY: hdrop was just returned by GetData for CF_HDROP.
    let count = unsafe { DragQueryFileW(hdrop, u32::MAX, None) };
    let mut paths = Vec::with_capacity(count.min(1024) as usize);
    for index in 0..count.min(4096) {
        // SAFETY: index is below the count reported by the shell.
        let length = unsafe { DragQueryFileW(hdrop, index, None) } as usize;
        if length == 0 {
            continue;
        }
        let mut buffer = vec![0u16; length + 1];
        // SAFETY: buffer has room for the path and a terminating NUL.
        let copied = unsafe { DragQueryFileW(hdrop, index, Some(&mut buffer)) } as usize;
        if copied == 0 {
            continue;
        }
        let wide = OsString::from_wide(&buffer[..copied]);
        paths.push(wide.to_string_lossy().into_owned());
    }
    paths
}

unsafe fn shell_item_paths(data_obj: &IDataObject) -> Option<Vec<String>> {
    // Explorer falls back to a shell item array when CF_HDROP cannot represent
    // long paths; walk the same fallback so those drops still arrive.
    let items: IShellItemArray =
        unsafe { SHCreateShellItemArrayFromDataObject(data_obj) }.ok()?;
    let count = items.GetCount().unwrap_or(0).min(4096);
    let mut paths = Vec::new();
    for index in 0..count {
        let Ok(item) = items.GetItemAt(index) else {
            continue;
        };
        let Ok(name) = item.GetDisplayName(SIGDN_FILESYSPATH) else {
            continue;
        };
        let wide = OsString::from_wide(unsafe { name.as_wide() });
        paths.push(wide.to_string_lossy().into_owned());
        // SAFETY: GetDisplayName hands back a CoTaskMem-allocated string.
        unsafe { CoTaskMemFree(Some(name.0 as _)) };
    }
    if paths.is_empty() {
        None
    } else {
        Some(paths)
    }
}
