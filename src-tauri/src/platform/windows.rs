//! Windows-specific window styling that Tauri's cross-platform API does not expose.

use tauri::WebviewWindow;
use windows::Win32::Foundation::HWND;
use windows::Win32::Graphics::Dwm::{
    DwmSetWindowAttribute, DWM_WINDOW_CORNER_PREFERENCE, DWMWA_WINDOW_CORNER_PREFERENCE,
    DWMWCP_DONOTROUND,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, ShowWindow, GWL_EXSTYLE,
    SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER,
    SW_SHOWNOACTIVATE, WS_EX_LAYERED, WS_EX_TRANSPARENT,
};

/// Opts the island window out of Windows 11's automatic corner rounding.
///
/// The pill draws its own rounded shape, so DWM rounding would clip the
/// transparent margin around it. The attribute is unsupported on Windows 10,
/// where the call fails harmlessly and windows are square by default.
pub fn apply_island_style(window: &WebviewWindow) -> tauri::Result<()> {
    let hwnd: HWND = window.hwnd()?;
    let preference: DWM_WINDOW_CORNER_PREFERENCE = DWMWCP_DONOTROUND;

    // SAFETY: `hwnd` is a live top-level window owned by this process, and
    // `preference` outlives the call.
    unsafe {
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_WINDOW_CORNER_PREFERENCE,
            &preference as *const DWM_WINDOW_CORNER_PREFERENCE as *const core::ffi::c_void,
            std::mem::size_of::<DWM_WINDOW_CORNER_PREFERENCE>() as u32,
        );
    }

    Ok(())
}

/// Turns off WebView2's built-in browser context menu so a right-click has no
/// visible effect anywhere in the window. The frontend also cancels the DOM
/// `contextmenu` event; this covers the host-drawn menu as well.
pub fn disable_default_context_menus(window: &WebviewWindow) -> tauri::Result<()> {
    window.with_webview(|webview| {
        // SAFETY: `with_webview` runs on the UI thread with a live controller.
        unsafe {
            let Ok(core) = webview.controller().CoreWebView2() else {
                return;
            };
            let Ok(settings) = core.Settings() else {
                return;
            };
            if let Err(error) = settings.SetAreDefaultContextMenusEnabled(false) {
                eprintln!("failed to disable WebView2 context menus: {error}");
            }
        }
    })
}

/// Reveals the island without giving it keyboard focus, so launching Bloop
/// never takes the foreground away from whatever the user was doing.
///
/// Tauri's `show()` activates the window, so the raw `SW_SHOWNOACTIVATE` call
/// is used instead.
pub fn show_without_activating(window: &WebviewWindow) -> tauri::Result<()> {
    let hwnd: HWND = window.hwnd()?;

    // SAFETY: `hwnd` is a live top-level window owned by this process.
    unsafe {
        let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
    }

    Ok(())
}

/// Toggles mouse click-through by editing `WS_EX_TRANSPARENT` directly.
///
/// Tauri/tao's `set_ignore_cursor_events` also re-applies its cached window
/// flags, and because the island is revealed with raw `SW_SHOWNOACTIVATE`
/// while tauri.conf starts it hidden, tao believes it should be hidden and
/// calls `ShowWindow(SW_HIDE)` - making the pill vanish as soon as it is
/// locked. Editing the extended style here leaves visibility, z-order and
/// tao's bookkeeping untouched.
pub fn set_click_through(window: &WebviewWindow, ignore: bool) -> tauri::Result<()> {
    let hwnd: HWND = window.hwnd()?;

    // SAFETY: `hwnd` is a live top-level window owned by this process.
    unsafe {
        let current = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32;
        // Both bits are needed for real click-through: WS_EX_TRANSPARENT alone
        // still lets Windows route clicks to the window.
        let click_through = (WS_EX_LAYERED | WS_EX_TRANSPARENT).0;
        let next = if ignore {
            current | click_through
        } else {
            current & !click_through
        };
        if next != current {
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, next as isize);
            let _ = SetWindowPos(
                hwnd,
                None,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            );
        }
    }

    Ok(())
}
