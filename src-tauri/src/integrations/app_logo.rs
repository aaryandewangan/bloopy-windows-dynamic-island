//! Real app icons for notifications, encoded as PNG data URLs.
//!
//! Three sources, tried in order and cached per app by the notification
//! watcher:
//! 1. WinRT `AppInfo.DisplayInfo().GetLogo(...)` for packaged apps.
//! 2. The shell's `IShellItemImageFactory` for an executable path or an
//!    `shell:AppsFolder\{AppUserModelId}` item.
//! 3. `ExtractIconExW` on the executable, drawn into a 32-bit DIB.

use std::io::Cursor;
use std::path::Path;

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};

/// Square edge of the extracted logo, in pixels. The UI renders it at up to
/// 40 CSS px, so 64 stays crisp at 1.5x Windows display scaling.
const LOGO_EDGE: u32 = 64;
/// Upper bound on a WinRT logo stream; app logos are a few KB, never a video.
const MAX_LOGO_BYTES: u64 = 1_048_576;

/// Extracts a runnable executable path from Win32-style AppUserModelIds such
/// as `{GUID}\C:\Program Files\App\app.exe`, a plain `C:\...\app.exe` path, or
/// `{GUID}\WindowsPowerShell\v1.0\powershell.exe`.
pub fn exe_from_app_id(app_id: &str) -> Option<String> {
    let lower = app_id.to_ascii_lowercase();
    let end = lower.find(".exe")? + 4;
    let head = &app_id[..end];
    let candidate = if let Some(colon) = head.find(":\\") {
        head[colon.saturating_sub(1)..].to_string()
    } else if let Some(brace) = head.rfind('}') {
        let tail = &head[brace + 1..];
        if tail.starts_with('\\') {
            format!(
                "{}{}",
                std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into()),
                tail
            )
        } else {
            tail.to_string()
        }
    } else {
        head.to_string()
    };
    let candidate = candidate.trim_matches('"').to_string();
    Path::new(&candidate).is_file().then_some(candidate)
}

/// True for a stale drive-letter AppUserModelId that the shell cannot resolve
/// as an AppsFolder item either.
pub fn is_drive_path(app_id: &str) -> bool {
    let bytes = app_id.as_bytes();
    bytes.len() >= 3 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' && bytes[2] == b'\\'
}

fn encode_png_data_url(bytes: &[u8]) -> Option<String> {
    Some(format!("data:image/png;base64,{}", BASE64.encode(bytes)))
}

fn png_from_image(img: image::DynamicImage) -> Option<String> {
    let rgba = img.to_rgba8();
    let (width, height) = (rgba.width(), rgba.height());
    if width == 0 || height == 0 {
        return None;
    }

    // Crop transparent margins from the icon, then pad back to a square. Many
    // shell-extracted icons carry 20-30% empty border, which makes the badge
    // read as a tiny glyph; trimming lets the real mark fill the box.
    let mut min_x = width;
    let mut min_y = height;
    let mut max_x = 0u32;
    let mut max_y = 0u32;
    let mut has_visible = false;
    for (x, y, pixel) in rgba.enumerate_pixels() {
        if pixel.0[3] < 12 {
            continue;
        }
        has_visible = true;
        min_x = min_x.min(x);
        min_y = min_y.min(y);
        max_x = max_x.max(x);
        max_y = max_y.max(y);
    }
    let (content, side) = if has_visible {
        let crop_w = max_x - min_x + 1;
        let crop_h = max_y - min_y + 1;
        (
            image::imageops::crop_imm(&rgba, min_x, min_y, crop_w, crop_h).to_image(),
            crop_w.max(crop_h),
        )
    } else {
        (rgba, width.max(height))
    };

    let mut square = image::RgbaImage::from_pixel(side, side, image::Rgba([0, 0, 0, 0]));
    let offset_x = ((side - content.width()) / 2) as i64;
    let offset_y = ((side - content.height()) / 2) as i64;
    image::imageops::overlay(&mut square, &content, offset_x, offset_y);

    // Always resample to the fixed edge, so small source icons are lifted to
    // 64px instead of rendering blurry at badge size.
    let scaled = image::imageops::resize(
        &square,
        LOGO_EDGE,
        LOGO_EDGE,
        image::imageops::FilterType::Lanczos3,
    );
    let mut png = Vec::new();
    image::DynamicImage::ImageRgba8(scaled)
        .write_to(&mut Cursor::new(&mut png), image::ImageFormat::Png)
        .ok()?;
    encode_png_data_url(&png)
}

/// Resolves the logo for a toast. `app_info` is the WinRT AppInfo of the
/// notification when Windows provided one; returns an empty string when no
/// icon can be obtained so the UI can fall back to its initial/bell badge.
#[cfg(windows)]
pub fn resolve_logo(
    app_info: Option<&windows::ApplicationModel::AppInfo>,
    app_id: &str,
    _app_name: &str,
) -> String {
    if let Some(info) = app_info {
        if let Ok(display) = info.DisplayInfo() {
            if let Ok(reference) = display.GetLogo(windows::Foundation::Size {
                Width: LOGO_EDGE as f32,
                Height: LOGO_EDGE as f32,
            }) {
                if let Some(url) = logo_from_reference(&reference) {
                    return url;
                }
            }
        }
    }

    let app_id = app_id.trim().trim_matches('"');
    if app_id.is_empty() {
        return String::new();
    }
    if let Some(exe) = exe_from_app_id(app_id) {
        if let Some(url) = shell_item_png(&exe).or_else(|| exe_icon_png(&exe)) {
            return url;
        }
        return String::new();
    }
    if is_drive_path(app_id) {
        return String::new();
    }
    shell_item_png(&format!("shell:AppsFolder\\{app_id}")).unwrap_or_default()
}

#[cfg(not(windows))]
pub fn resolve_logo(_app_info: Option<&()>, _app_id: &str, _app_name: &str) -> String {
    String::new()
}

#[cfg(windows)]
fn logo_from_reference(
    reference: &windows::Storage::Streams::RandomAccessStreamReference,
) -> Option<String> {
    use windows::Storage::Streams::DataReader;

    let stream = reference.OpenReadAsync().ok()?.join().ok()?;
    let size = stream.Size().ok()?;
    if size == 0 || size > MAX_LOGO_BYTES {
        return None;
    }
    let input = stream.GetInputStreamAt(0).ok()?;
    let reader = DataReader::CreateDataReader(&input).ok()?;
    let loaded = reader.LoadAsync(size as u32).ok()?.join().ok()? as usize;
    if loaded == 0 {
        return None;
    }
    let mut bytes = vec![0u8; loaded];
    reader.ReadBytes(&mut bytes).ok()?;
    let img = image::load_from_memory(&bytes).ok()?;
    png_from_image(img)
}

#[cfg(windows)]
fn shell_item_png(path: &str) -> Option<String> {
    use windows::core::HSTRING;
    use windows::Win32::Foundation::SIZE;
    use windows::Win32::UI::Shell::{
        IShellItemImageFactory, SHCreateItemFromParsingName, SIIGBF_BIGGERSIZEOK, SIIGBF_ICONONLY,
        SIIGBF_RESIZETOFIT,
    };

    let factory: IShellItemImageFactory =
        unsafe { SHCreateItemFromParsingName(&HSTRING::from(path), None) }.ok()?;
    let bitmap = unsafe {
        factory.GetImage(
            SIZE {
                cx: LOGO_EDGE as i32,
                cy: LOGO_EDGE as i32,
            },
            SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK | SIIGBF_RESIZETOFIT,
        )
    }
    .ok()?;
    let png = hbitmap_to_png(bitmap);
    delete_hbitmap(bitmap);
    png
}

#[cfg(windows)]
fn delete_hbitmap(bitmap: windows::Win32::Graphics::Gdi::HBITMAP) {
    use windows::Win32::Graphics::Gdi::{DeleteObject, HGDIOBJ};
    unsafe {
        let _ = DeleteObject(HGDIOBJ(bitmap.0));
    }
}

#[cfg(windows)]
fn hbitmap_to_png(bitmap: windows::Win32::Graphics::Gdi::HBITMAP) -> Option<String> {
    use windows::Win32::Graphics::Gdi::{
        CreateCompatibleDC, DeleteDC, GetDIBits, GetObjectW, BITMAP, BITMAPINFO, BI_RGB,
        DIB_RGB_COLORS, HGDIOBJ,
    };

    let mut info = BITMAP::default();
    let got = unsafe {
        GetObjectW(
            HGDIOBJ(bitmap.0),
            std::mem::size_of::<BITMAP>() as i32,
            Some(&mut info as *mut _ as *mut core::ffi::c_void),
        )
    };
    if got == 0 || info.bmWidth <= 0 || info.bmHeight <= 0 {
        return None;
    }
    let width = info.bmWidth as u32;
    let height = info.bmHeight as u32;
    if width > 512 || height > 512 {
        return None;
    }

    let mut bmi = BITMAPINFO::default();
    bmi.bmiHeader.biSize = std::mem::size_of_val(&bmi.bmiHeader) as u32;
    bmi.bmiHeader.biWidth = width as i32;
    // Negative height asks for a top-down DIB so rows arrive in display order.
    bmi.bmiHeader.biHeight = -(height as i32);
    bmi.bmiHeader.biPlanes = 1;
    bmi.bmiHeader.biBitCount = 32;
    bmi.bmiHeader.biCompression = BI_RGB.0;

    let mut bgra = vec![0u8; (width * height * 4) as usize];
    let dc = unsafe { CreateCompatibleDC(None) };
    if dc.is_invalid() {
        return None;
    }
    let lines = unsafe {
        GetDIBits(
            dc,
            bitmap,
            0,
            height,
            Some(bgra.as_mut_ptr() as *mut core::ffi::c_void),
            &mut bmi,
            DIB_RGB_COLORS,
        )
    };
    unsafe {
        let _ = DeleteDC(dc);
    }
    if lines == 0 {
        return None;
    }

    let mut rgba = image::RgbaImage::new(width, height);
    let mut any_alpha = false;
    for (index, pixel) in bgra.chunks_exact(4).enumerate() {
        let alpha = pixel[3];
        if alpha != 0 {
            any_alpha = true;
        }
        let x = (index as u32) % width;
        let y = (index as u32) / width;
        rgba.put_pixel(x, y, image::Rgba([pixel[2], pixel[1], pixel[0], alpha]));
    }
    if !any_alpha {
        for pixel in rgba.pixels_mut() {
            pixel.0[3] = 255;
        }
    }
    png_from_image(image::DynamicImage::ImageRgba8(rgba))
}

#[cfg(windows)]
fn exe_icon_png(exe: &str) -> Option<String> {
    use windows::core::HSTRING;
    use windows::Win32::UI::Shell::ExtractIconExW;
    use windows::Win32::UI::WindowsAndMessaging::{DestroyIcon, HICON};

    let mut icon = HICON::default();
    let count = unsafe { ExtractIconExW(&HSTRING::from(exe), 0, Some(&mut icon), None, 1) };
    if count == 0 || icon.is_invalid() {
        return None;
    }
    let png = hicon_to_png(icon);
    unsafe {
        let _ = DestroyIcon(icon);
    }
    png
}

#[cfg(windows)]
fn hicon_to_png(icon: windows::Win32::UI::WindowsAndMessaging::HICON) -> Option<String> {
    use windows::Win32::Graphics::Gdi::{
        CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, SelectObject, BITMAPINFO,
        BI_RGB, DIB_RGB_COLORS, HGDIOBJ,
    };
    use windows::Win32::UI::WindowsAndMessaging::{DrawIconEx, DI_NORMAL};

    let size = LOGO_EDGE as i32;
    let mut bmi = BITMAPINFO::default();
    bmi.bmiHeader.biSize = std::mem::size_of_val(&bmi.bmiHeader) as u32;
    bmi.bmiHeader.biWidth = size;
    bmi.bmiHeader.biHeight = -size;
    bmi.bmiHeader.biPlanes = 1;
    bmi.bmiHeader.biBitCount = 32;
    bmi.bmiHeader.biCompression = BI_RGB.0;

    let mut bits: *mut core::ffi::c_void = std::ptr::null_mut();
    let bitmap = unsafe {
        CreateDIBSection(None, &bmi, DIB_RGB_COLORS, &mut bits, None, 0)
    }
    .ok()?;
    if bits.is_null() {
        unsafe { let _ = DeleteObject(HGDIOBJ(bitmap.0)); }
        return None;
    }
    let dc = unsafe { CreateCompatibleDC(None) };
    if dc.is_invalid() {
        unsafe { let _ = DeleteObject(HGDIOBJ(bitmap.0)); }
        return None;
    }
    let previous = unsafe { SelectObject(dc, HGDIOBJ(bitmap.0)) };
    let drawn = unsafe { DrawIconEx(dc, 0, 0, icon, size, size, 0, None, DI_NORMAL) };
    unsafe {
        let _ = SelectObject(dc, previous);
        let _ = DeleteDC(dc);
    }
    if drawn.is_err() {
        unsafe { let _ = DeleteObject(HGDIOBJ(bitmap.0)); }
        return None;
    }

    let source = unsafe { std::slice::from_raw_parts(bits as *const u8, (size * size * 4) as usize) };
    let mut rgba = image::RgbaImage::new(size as u32, size as u32);
    let mut any_alpha = false;
    for (index, pixel) in source.chunks_exact(4).enumerate() {
        let alpha = pixel[3];
        if alpha != 0 {
            any_alpha = true;
        }
        let x = (index as u32) % (size as u32);
        let y = (index as u32) / (size as u32);
        rgba.put_pixel(x, y, image::Rgba([pixel[2], pixel[1], pixel[0], alpha]));
    }
    unsafe { let _ = DeleteObject(HGDIOBJ(bitmap.0)); }
    if !any_alpha {
        for pixel in rgba.pixels_mut() {
            pixel.0[3] = 255;
        }
    }
    png_from_image(image::DynamicImage::ImageRgba8(rgba))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exe_paths_are_extracted_from_win32_app_ids() {
        let notepad = format!(
            "{}\\System32\\notepad.exe",
            std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into())
        );
        assert_eq!(
            exe_from_app_id(&format!("{{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}}\\{notepad}")),
            Some(notepad.clone())
        );
        assert_eq!(exe_from_app_id(&notepad), Some(notepad));
        assert_eq!(exe_from_app_id("C:\\missing\\app.exe"), None);
    }

    #[test]
    fn plain_aumids_are_not_treated_as_exe_paths() {
        assert_eq!(exe_from_app_id("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"), None);
        assert!(!is_drive_path("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"));
        assert!(is_drive_path("C:\\missing\\app.exe"));
    }
}
