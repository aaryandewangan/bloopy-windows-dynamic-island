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

fn store_dir(app: &AppHandle) -> Result<PathBuf, String> {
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
fn split_stored_name(id: &str) -> Option<(u64, String)> {
    let mut parts = id.splitn(3, '-');
    let stamp = parts.next()?;
    let seq = parts.next()?;
    let original = parts.next()?;
    if stamp.len() != 13 || seq.len() != 3 || !stamp.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    Some((stamp.parse().ok()?, original.to_string()))
}

fn entry_for(id: &str, path: &Path, size: u64) -> Option<StoredFile> {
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

fn unique_dest(dir: &Path, original: &str, stamp: u128) -> PathBuf {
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

fn add_paths_in(dir: &Path, paths: &[String]) -> Result<Vec<StoredFile>, String> {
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

fn safe_id(id: &str) -> Result<&str, String> {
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

#[tauri::command]
pub fn store_drag_out(app: AppHandle, id: String) -> Result<(), String> {
    let path = store_dir(&app)?.join(safe_id(&id)?);
    if !path.is_file() {
        return Err("That stored file no longer exists.".into());
    }
    drag_file_out(path)
}
#[cfg(windows)]
fn drag_file_out(path: PathBuf) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::PCWSTR;
    use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, IDataObject, COINIT_APARTMENTTHREADED};
    use windows::Win32::System::Ole::{IDropSource, DROPEFFECT_COPY};
    use windows::Win32::UI::Shell::Common::ITEMIDLIST;
    use windows::Win32::UI::Shell::{ILCreateFromPathW, ILFree, SHCreateDataObject, SHDoDragDrop};

    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    std::thread::Builder::new()
        .name("bloop-store-drag".into())
        .spawn(move || unsafe {
            let com = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let uninit = com.is_ok();
            let pidl = ILCreateFromPathW(PCWSTR(wide.as_ptr()));
            if !pidl.is_null() {
                let data: windows::core::Result<IDataObject> = SHCreateDataObject(
                    None,
                    Some(&[pidl as *const ITEMIDLIST]),
                    None::<&IDataObject>,
                );
                if let Ok(data) = data {
                    let _ = SHDoDragDrop(None, &data, None::<&IDropSource>, DROPEFFECT_COPY);
                }
                ILFree(Some(pidl));
            }
            if uninit {
                CoUninitialize();
            }
        })
        .map(|_| ())
        .map_err(|e| format!("Could not start file drag: {e}"))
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
