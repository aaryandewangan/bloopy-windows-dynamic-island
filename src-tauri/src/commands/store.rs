//! Store commands: a local file stash on this PC.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Manager};

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct StoredFile {
    pub id: String,
    pub name: String,
    pub path: String,
    pub size: u64,
    pub kind: String,
    pub stored_at_ms: u64,
}

pub(crate) fn store_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("could not find app data folder: {e}"))?
        .join("store");
    fs::create_dir_all(&dir).map_err(|e| format!("could not create Store folder: {e}"))?;
    Ok(dir)
}
fn sanitize_name(name: &str) -> String {
    let mut out: String = name
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            c if c.is_control() => '_',
            c => c,
        })
        .collect();
    while out.ends_with(' ') || out.ends_with('.') {
        out.pop();
    }
    if out.is_empty() {
        out.push_str("file");
    }
    out
}

/// Stored names are `{13-digit millis}-{3-digit seq}-{sanitized original}`.
pub(crate) fn split_stored_name(id: &str) -> Option<(u64, String)> {
    let mut parts = id.splitn(3, '-');
    let stamp = parts.next()?;
    let seq = parts.next()?;
    let original = parts.next()?;
    if stamp.len() != 13 || seq.len() != 3 || !stamp.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    Some((stamp.parse().ok()?, original.to_string()))
}

pub(crate) fn entry_for(id: &str, path: &Path, size: u64) -> Option<StoredFile> {
    let (stored_at_ms, name) = split_stored_name(id)?;
    let kind = Path::new(&name)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    Some(StoredFile {
        id: id.to_string(),
        name,
        path: path.to_string_lossy().into_owned(),
        size,
        kind,
        stored_at_ms,
    })
}
fn list_in(dir: &Path) -> Vec<StoredFile> {
    let mut files: Vec<StoredFile> = fs::read_dir(dir)
        .map(|entries| {
            entries
                .flatten()
                .filter_map(|entry| {
                    let path = entry.path();
                    let meta = entry.metadata().ok()?;
                    if !meta.is_file() {
                        return None;
                    }
                    let id = entry.file_name().to_string_lossy().into_owned();
                    entry_for(&id, &path, meta.len())
                })
                .collect()
        })
        .unwrap_or_default();
    files.sort_by(|a, b| b.stored_at_ms.cmp(&a.stored_at_ms).then_with(|| b.id.cmp(&a.id)));
    files
}

pub(crate) fn unique_dest(dir: &Path, original: &str, stamp: u128) -> PathBuf {
    let safe = sanitize_name(original);
    for seq in 0..1000u32 {
        let id = format!("{stamp:013}-{seq:03}-{safe}");
        let dest = dir.join(&id);
        if !dest.exists() {
            return dest;
        }
    }
    let id = format!("{stamp:013}-999-{safe}");
    dir.join(id)
}

pub(crate) fn add_paths_in(dir: &Path, paths: &[String]) -> Result<Vec<StoredFile>, String> {
    if paths.is_empty() {
        return Ok(Vec::new());
    }
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let mut added = Vec::new();
    let mut errors = Vec::new();
    for raw in paths {
        let source = Path::new(raw);
        let Some(original) = source.file_name().and_then(|n| n.to_str()) else {
            errors.push(format!("Skipped an unnamed item"));
            continue;
        };
        if !source.is_file() {
            errors.push(format!("Skipped {original} (only files can be stored)"));
            continue;
        }
        let dest = unique_dest(dir, original, stamp);
        match fs::copy(source, &dest) {
            Ok(size) => {
                if let Some(entry) = dest
                    .file_name()
                    .and_then(|n| n.to_str())
                    .and_then(|id| entry_for(id, &dest, size))
                {
                    added.push(entry);
                }
            }
            Err(error) => errors.push(format!("Could not store {original}: {error}")),
        }
    }
    if added.is_empty() && !errors.is_empty() {
        return Err(errors.join(" · "));
    }
    Ok(added)
}

pub(crate) fn safe_id(id: &str) -> Result<&str, String> {
    if id.is_empty() || id.contains('/') || id.contains('\\') || id.contains("..") || id.contains(':') {
        return Err("That store entry is not valid.".into());
    }
    Ok(id)
}

fn remove_in(dir: &Path, id: &str) -> Result<Vec<StoredFile>, String> {
    let id = safe_id(id)?;
    let path = dir.join(id);
    if path.exists() {
        fs::remove_file(&path).map_err(|e| format!("Could not remove file: {e}"))?;
    }
    Ok(list_in(dir))
}
#[tauri::command]
pub fn store_list(app: AppHandle) -> Result<Vec<StoredFile>, String> {
    Ok(list_in(&store_dir(&app)?))
}

#[tauri::command]
pub fn store_add_files(app: AppHandle, paths: Vec<String>) -> Result<Vec<StoredFile>, String> {
    add_paths_in(&store_dir(&app)?, &paths)
}

#[tauri::command]
pub fn store_remove(app: AppHandle, id: String) -> Result<Vec<StoredFile>, String> {
    remove_in(&store_dir(&app)?, &id)
}

/// Writes a new file into the shelf directory under a unique stored name.
pub(crate) fn save_bytes_in(dir: &Path, name: &str, bytes: &[u8]) -> Result<StoredFile, String> {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let dest = unique_dest(dir, name, stamp);
    fs::write(&dest, bytes).map_err(|e| format!("Could not save {name}: {e}"))?;
    let id = dest
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "Could not name the saved file.".to_string())?;
    entry_for(id, &dest, bytes.len() as u64).ok_or_else(|| "Could not index the saved file.".to_string())
}

/// Saves plain text (clipboard notes, converted text) as a shelf file.
#[tauri::command]
pub fn store_save_text(app: AppHandle, name: String, text: String) -> Result<StoredFile, String> {
    let dir = store_dir(&app)?;
    let trimmed = name.trim();
    let base = if trimmed.is_empty() { "note.txt" } else { trimmed };
    let file_name = if Path::new(base).extension().is_some() {
        base.to_string()
    } else {
        format!("{base}.txt")
    };
    save_bytes_in(&dir, &file_name, text.as_bytes())
}

/// True while this process owns the active store drag-out. The drop target
/// in `native_drop` refuses files during that window so dragging a stored
/// file out over Bloop's own surface never re-imports it as a duplicate.
pub(crate) static DRAG_OUT_ACTIVE: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);

struct DragOutGuard;

impl Drop for DragOutGuard {
    fn drop(&mut self) {
        DRAG_OUT_ACTIVE.store(false, std::sync::atomic::Ordering::SeqCst);
    }
}

// OLE drag has to start on the window's UI thread: capture belongs to the
// thread, so a worker thread's DoDragDrop never sees the mouse move or the
// button-up that ends the drag. The drag loop pumps messages itself, so the
// main thread runs it while this async command waits on a channel for the
// outcome.
#[tauri::command]
pub async fn store_drag_out(app: AppHandle, id: String) -> Result<(), String> {
    let path = store_dir(&app)?.join(safe_id(&id)?);
    if !path.is_file() {
        return Err("That stored file no longer exists.".into());
    }
    let (tx, rx) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        let _ = tx.send(drag_file_out(path));
    })
    .map_err(|e| format!("Could not start file drag: {e}"))?;
    tauri::async_runtime::spawn_blocking(move || {
        rx.recv()
            .map_err(|_| "The file drag did not report back.".to_string())?
    })
    .await
    .map_err(|e| format!("The file drag stopped unexpectedly: {e}"))?
}
#[cfg(windows)]
fn drag_file_out(path: PathBuf) -> Result<(), String> {
    use std::mem::ManuallyDrop;
    use windows::core::{implement, Error, BOOL};
    use windows::Win32::Foundation::{
        DRAGDROP_S_CANCEL, DRAGDROP_S_DROP, DRAGDROP_S_USEDEFAULTCURSORS, DV_E_DVASPECT,
        DV_E_FORMATETC, DV_E_TYMED, E_NOTIMPL, E_OUTOFMEMORY, GlobalFree, OLE_E_ADVISENOTSUPPORTED,
        POINT, S_OK,
    };
    use windows::Win32::System::Com::{
        IAdviseSink, IDataObject, IDataObject_Impl, IEnumFORMATETC, IEnumSTATDATA, DATADIR_GET,
        DVASPECT_CONTENT, FORMATETC, STGMEDIUM, STGMEDIUM_0, TYMED_HGLOBAL,
    };
    use windows::Win32::System::Memory::{
        GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE, GMEM_ZEROINIT,
    };
    use windows::Win32::System::Ole::{
        DoDragDrop, IDropSource, IDropSource_Impl, OleInitialize, OleUninitialize, CF_HDROP,
        DROPEFFECT, DROPEFFECT_COPY,
    };
    use windows::Win32::System::SystemServices::MODIFIERKEYS_FLAGS;
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON};
    use windows::Win32::UI::Shell::{DROPFILES, SHCreateStdEnumFmtEtc};

    // DoDragDrop ends the drag when the left button goes up or Escape is
    // pressed. Read the physical state rather than relying only on the flags
    // OLE hands us, which can lag behind a fast release.
    #[implement(IDropSource)]
    struct StoreDropSource;

    impl IDropSource_Impl for StoreDropSource_Impl {
        fn QueryContinueDrag(
            &self,
            fescapepressed: BOOL,
            _grfkeystate: MODIFIERKEYS_FLAGS,
        ) -> windows::core::HRESULT {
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

    // A shell data object built from one PIDL only advertises "Shell IDList
    // Array" and has no CF_HDROP, so plain drop targets see no file. This
    // object carries the universal wide DROPFILES payload instead.
    #[implement(IDataObject)]
    struct FileDropData {
        path: String,
    }

    impl IDataObject_Impl for FileDropData_Impl {
        fn GetData(&self, pformatetc: *const FORMATETC) -> windows::core::Result<STGMEDIUM> {
            if pformatetc.is_null() {
                return Err(DV_E_FORMATETC.into());
            }
            // SAFETY: OLE passes a valid FORMATETC for the duration of the call.
            let format = unsafe { &*pformatetc };
            if format.cfFormat != CF_HDROP.0
                || format.dwAspect != DVASPECT_CONTENT.0
                || format.tymed & TYMED_HGLOBAL.0 as u32 == 0
            {
                return Err(DV_E_FORMATETC.into());
            }
            // DROPFILES is followed by the UTF-16 path list, double NUL terminated.
            let mut wide: Vec<u16> = self.path.encode_utf16().collect();
            wide.extend_from_slice(&[0, 0]);
            let header = std::mem::size_of::<DROPFILES>();
            let bytes = header + wide.len() * std::mem::size_of::<u16>();
            unsafe {
                let handle = GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, bytes)?;
                let ptr = GlobalLock(handle);
                if ptr.is_null() {
                    let _ = GlobalFree(Some(handle));
                    return Err(Error::from(E_OUTOFMEMORY));
                }
                let drop = DROPFILES {
                    pFiles: header as u32,
                    pt: POINT { x: 0, y: 0 },
                    fNC: BOOL::from(false),
                    fWide: BOOL::from(true),
                };
                std::ptr::write(ptr as *mut DROPFILES, drop);
                std::ptr::copy_nonoverlapping(
                    wide.as_ptr(),
                    (ptr as *mut u8).add(header) as *mut u16,
                    wide.len(),
                );
                let _ = GlobalUnlock(handle);
                Ok(STGMEDIUM {
                    tymed: TYMED_HGLOBAL.0 as u32,
                    u: STGMEDIUM_0 { hGlobal: handle },
                    pUnkForRelease: ManuallyDrop::new(None),
                })
            }
        }

        fn GetDataHere(
            &self,
            _pformatetc: *const FORMATETC,
            _pmedium: *mut STGMEDIUM,
        ) -> windows::core::Result<()> {
            Err(E_NOTIMPL.into())
        }

        fn QueryGetData(&self, pformatetc: *const FORMATETC) -> windows::core::HRESULT {
            if pformatetc.is_null() {
                return DV_E_FORMATETC;
            }
            // SAFETY: OLE passes a valid FORMATETC for the duration of the call.
            let format = unsafe { &*pformatetc };
            if format.cfFormat != CF_HDROP.0 {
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
            _pformatetcout: *mut FORMATETC,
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
            let format = FORMATETC {
                cfFormat: CF_HDROP.0,
                ptd: std::ptr::null_mut(),
                dwAspect: DVASPECT_CONTENT.0,
                lindex: -1,
                tymed: TYMED_HGLOBAL.0 as u32,
            };
            // SAFETY: the slice outlives the call; the enumerator copies it.
            unsafe { SHCreateStdEnumFmtEtc(&[format]) }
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

    let data: IDataObject = FileDropData {
        path: path.to_string_lossy().into_owned(),
    }
    .into();
    unsafe {
        // The drag loop pumps its own messages, so OLE needs an STA on the
        // UI thread before DoDragDrop starts.
        let ole = OleInitialize(None);
        if ole.is_err() {
            return Err(format!("Could not start the drag session: {ole:?}"));
        }
        let source: IDropSource = StoreDropSource.into();
        let mut effect = DROPEFFECT_COPY;
        DRAG_OUT_ACTIVE.store(true, std::sync::atomic::Ordering::SeqCst);
        let _guard = DragOutGuard;
        let hr = DoDragDrop(&data, &source, DROPEFFECT_COPY, &mut effect);
        OleUninitialize();
        if hr.is_err() {
            return Err(format!("Could not drag the file out: {hr:?}"));
        }
        Ok(())
    }
}
#[cfg(not(windows))]
fn drag_file_out(_path: PathBuf) -> Result<(), String> {
    Err("Dragging stored files out is only supported on Windows.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stores_lists_and_removes_files() {
        let root = std::env::temp_dir().join(format!("bloop-store-test-{}", std::process::id()));
        let source_dir = root.join("src");
        let store = root.join("store");
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&source_dir).unwrap();
        fs::create_dir_all(&store).unwrap();
        let source = source_dir.join("My Report.pdf");
        fs::write(&source, b"hello store").unwrap();

        let added = add_paths_in(&store, &[source.to_string_lossy().into_owned()]).unwrap();
        assert_eq!(added.len(), 1);
        assert_eq!(added[0].name, "My Report.pdf");
        assert_eq!(added[0].kind, "pdf");
        assert_eq!(added[0].size, 11);
        assert_eq!(list_in(&store).len(), 1);

        let second = add_paths_in(&store, &[source.to_string_lossy().into_owned()]).unwrap();
        assert_ne!(second[0].id, added[0].id);
        assert_eq!(list_in(&store).len(), 2);

        let remaining = remove_in(&store, &added[0].id).unwrap();
        assert_eq!(remaining.len(), 1);
        assert!(remove_in(&store, "../escape").is_err());
        assert!(add_paths_in(&store, &[source_dir.to_string_lossy().into_owned()]).is_err());
        let _ = fs::remove_dir_all(&root);
    }
}
