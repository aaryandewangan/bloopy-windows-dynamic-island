//! Package identity helpers shared by the FPS helper task, startup
//! reconciliation and Store/portable single-instance takeover.
//!
//! A Microsoft Store install lives under `...\WindowsApps\<PackageFullName>\`
//! and has a package family name such as `Bloopy.Bloop-WindowsDynamicIsland_abc123`.
//! Portable builds have neither, so the two install kinds need different
//! startup and FPS launcher registrations.

use std::path::Path;

/// True when `full` names a package family (`Name_PublisherId`) safe to embed
/// in a scheduled task argument.
pub fn is_valid_family_name(full: &str) -> bool {
    !full.is_empty()
        && full.len() <= 128
        && full
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        && full.contains('_')
}

/// Derives `Name_PublisherId` from a `WindowsApps` package directory name
/// (`Name_Version_Arch[_ResourceId]_PublisherId`). Used as a fallback when the
/// Win32 package API is unavailable.
pub fn family_from_package_full_name(full: &str) -> Option<String> {
    let parts: Vec<&str> = full.split('_').collect();
    if parts.len() < 5 {
        return None;
    }
    let name = parts.first().copied()?;
    let publisher = parts.last().copied()?;
    if publisher.is_empty() || !publisher.chars().all(|c| c.is_ascii_alphanumeric()) {
        return None;
    }
    let family = format!("{name}_{publisher}");
    is_valid_family_name(&family).then_some(family)
}

/// True when an executable path sits inside a `WindowsApps` package folder.
pub fn exe_is_store_install(path: &Path) -> bool {
    normalized(path)
        .contains(r"\windowsapps\")
}

fn normalized(path: &Path) -> String {
    let raw = path.to_string_lossy();
    let trimmed = raw.trim().trim_matches('"');
    let stripped = trimmed.strip_prefix(r"\\?\").unwrap_or(trimmed);
    stripped.replace('/', "\\").to_ascii_lowercase()
}

/// Package family name of this process when it runs from a Store/MSIX install.
pub fn current_family_name() -> Option<String> {
    let exe = std::env::current_exe().ok()?;
    if !exe_is_store_install(&exe) {
        return None;
    }
    package_family_name_win32().or_else(|| {
        exe.parent()
            .and_then(|dir| dir.file_name())
            .and_then(|name| name.to_str())
            .and_then(family_from_package_full_name)
    })
}

/// True when this process runs from a Store/MSIX package.
pub fn is_store_install() -> bool {
    current_family_name().is_some()
}

#[cfg(windows)]
fn package_family_name_win32() -> Option<String> {
    use windows::core::PWSTR;
    use windows::Win32::Foundation::{ERROR_INSUFFICIENT_BUFFER, ERROR_SUCCESS};
    use windows::Win32::Storage::Packaging::Appx::GetCurrentPackageFamilyName;

    let mut length: u32 = 0;
    // SAFETY: a null buffer with a length pointer is the documented sizing call.
    let sizing = unsafe { GetCurrentPackageFamilyName(&mut length, None) };
    if sizing != ERROR_INSUFFICIENT_BUFFER || length == 0 || length > 256 {
        return None;
    }
    let mut buffer = vec![0u16; length as usize];
    // SAFETY: `buffer` has `length` UTF-16 slots as requested above.
    let result = unsafe {
        GetCurrentPackageFamilyName(&mut length, Some(PWSTR(buffer.as_mut_ptr())))
    };
    if result != ERROR_SUCCESS {
        return None;
    }
    let end = buffer.iter().position(|&c| c == 0).unwrap_or(buffer.len());
    let family = String::from_utf16_lossy(&buffer[..end]);
    is_valid_family_name(&family).then_some(family)
}

#[cfg(not(windows))]
fn package_family_name_win32() -> Option<String> {
    None
}

/// Terminates `Bloop.exe` processes running from a different install path
/// (for example an old portable copy) so a Store launch can take over the
/// per-session single-instance mutex. Same-path duplicates and elevated
/// processes that cannot be opened are left alone.
#[cfg(windows)]
pub fn terminate_foreign_instances() {
    use windows::core::PWSTR;
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, TerminateProcess, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_TERMINATE,
    };

    let Ok(current) = std::env::current_exe() else {
        return;
    };
    let current = normalized(&current);
    let Ok(snapshot) = (unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) }) else {
        return;
    };
    let mut entry = PROCESSENTRY32W {
        dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
        ..Default::default()
    };
    let mut more = unsafe { Process32FirstW(snapshot, &mut entry) }.is_ok();
    while more {
        let pid = entry.th32ProcessID;
        let end = entry
            .szExeFile
            .iter()
            .position(|&c| c == 0)
            .unwrap_or(entry.szExeFile.len());
        let name = String::from_utf16_lossy(&entry.szExeFile[..end]);
        if pid != 0 && pid != std::process::id() && name.eq_ignore_ascii_case("Bloop.exe") {
            if let Ok(process) = unsafe {
                OpenProcess(
                    PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_TERMINATE,
                    false,
                    pid,
                )
            } {
                let mut buffer = vec![0u16; 4096];
                let mut length = buffer.len() as u32;
                if unsafe {
                    QueryFullProcessImageNameW(
                        process,
                        PROCESS_NAME_WIN32,
                        PWSTR(buffer.as_mut_ptr()),
                        &mut length,
                    )
                }
                .is_ok()
                {
                    let image = String::from_utf16_lossy(&buffer[..length as usize]);
                    if normalized(Path::new(&image)) != current {
                        let _ = unsafe { TerminateProcess(process, 0) };
                    }
                }
                let _ = unsafe { CloseHandle(process) };
            }
        }
        more = unsafe { Process32NextW(snapshot, &mut entry) }.is_ok();
    }
    let _ = unsafe { CloseHandle(snapshot) };
}

#[cfg(not(windows))]
pub fn terminate_foreign_instances() {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn store_paths_are_recognized() {
        assert!(exe_is_store_install(Path::new(
            r"C:\Program Files\WindowsApps\Bloopy.Bloop-WindowsDynamicIsland_3.0.0.0_x64__e5985f277cae\Bloop.exe"
        )));
        assert!(exe_is_store_install(Path::new(
            r"\\?\C:\Program Files\WindowsApps\App_1_x64__abc\Bloop.exe"
        )));
        assert!(!exe_is_store_install(Path::new(
            r"C:\Apps\Bloopy\Bloop.exe"
        )));
    }

    #[test]
    fn family_name_comes_from_package_full_name() {
        assert_eq!(
            family_from_package_full_name(
                "Bloopy.Bloop-WindowsDynamicIsland_3.0.0.0_x64__e5985f277cae"
            )
            .as_deref(),
            Some("Bloopy.Bloop-WindowsDynamicIsland_e5985f277cae")
        );
        // A resource-id segment still leaves Name first and PublisherId last.
        assert_eq!(
            family_from_package_full_name("App_1.0.0.0_x64_en-us_abc123").as_deref(),
            Some("App_abc123")
        );
        assert!(family_from_package_full_name("not-a-full-name").is_none());
        assert!(family_from_package_full_name("App_1.0_x64__").is_none());
    }

    #[test]
    fn family_names_with_shell_metacharacters_are_rejected() {
        assert!(is_valid_family_name("Bloopy.Bloop-WindowsDynamicIsland_abc123"));
        assert!(!is_valid_family_name("Family'; whoami; '"));
        assert!(!is_valid_family_name("NoPublisherSuffix"));
        assert!(!is_valid_family_name(""));
    }
}
