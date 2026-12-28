//! Native Liquid Glass for the island.
//!
//! The webview stays the UI; the glass body is rendered natively so the real
//! desktop behind the island is refracted through a liquid-rust glass lens
//! (Snell bevel, dispersion, frost, rim light, tinted face) instead of a CSS
//! approximation. Each worker frame:
//!
//! 1. Capture the desktop under the island with the Windows Magnification API.
//!    The island window is passed to `MagSetWindowFilterList` as the single
//!    excluded window, so the snapshot sees what is behind the island without
//!    ever touching the window's display affinity. External screen shares,
//!    recordings and screenshots therefore always include Bloop.
//! 2. Upload the capture as the `content` texture and render the glass shape
//!    with `liquid_rust::Renderer` into an offscreen target.
//! 3. Encode the result as JPEG and emit it to the webview, where it fills the
//!    rounded island behind the UI.
//!
//! The Glass translucency slider maps onto liquid-rust's appearance
//! `transparency` knob (0 = ultra clear, 1 = fully tinted) plus frost, so 0 is
//! a clear lens and 100 is Apple's dark neutral smoked glass (`#1C1C1E`). The
//! material is untinted: hue in the panel is picked up from the desktop behind.

use std::sync::{Arc, Condvar, Mutex};

use liquid_rust::{Material, Rect, Shape, Shadow};
use serde::Deserialize;
use tauri::AppHandle;

/// Event carrying a `data:image/jpeg;base64,...` frame to the webview.
pub const FRAME_EVENT: &str = "bloop://glass-frame";
const TARGET_FPS: u64 = 24;
const JPEG_QUALITY: u8 = 88;
/// Matches `core::config::WINDOW_PADDING`: the stage pads the left, right and
/// bottom of the window by 10 CSS px; the island sits flush at the top.
const PADDING_CSS: f32 = 10.0;

#[derive(Clone, Copy, Debug, Default, PartialEq, Deserialize)]
pub struct LiquidGlassConfig {
    pub enabled: bool,
    /// Corner radius of the island in CSS px.
    pub radius: f32,
    /// Top Notch looks hang from the top edge: extend the lens above the
    /// window so only the bottom corners are rounded.
    pub top_flush: bool,
    /// `glass_translucency` from settings, 0 = Transparent, 1 = Translucent.
    pub translucency: f32,
}

impl LiquidGlassConfig {
    fn sanitized(self) -> Self {
        Self {
            enabled: self.enabled,
            radius: if self.radius.is_finite() { self.radius.clamp(0.0, 128.0) } else { 0.0 },
            top_flush: self.top_flush,
            translucency: if self.translucency.is_finite() { self.translucency.clamp(0.0, 1.0) } else { 1.0 },
        }
    }

    fn look(self) -> (f32, bool, f32) {
        (self.radius, self.top_flush, self.translucency)
    }
}

#[derive(Default)]
struct Shared {
    config: Mutex<LiquidGlassConfig>,
    wake: Condvar,
}

/// Handle managed by Tauri; the worker owns the GPU and capture resources.
pub struct LiquidGlass {
    shared: Arc<Shared>,
}

impl LiquidGlass {
    /// Stores the latest look and wakes the worker when it changes.
    pub fn apply(&self, config: LiquidGlassConfig) {
        let config = config.sanitized();
        let mut current = self.shared.config.lock().unwrap();
        if *current == config {
            return;
        }
        *current = config;
        self.shared.wake.notify_all();
    }
}

/// Starts the glass worker for the island window.
pub fn spawn(app: &AppHandle) -> tauri::Result<LiquidGlass> {
    let shared = Arc::new(Shared::default());
    let handle = app.clone();
    let worker_shared = shared.clone();

    #[cfg(windows)]
    {
        use tauri::Manager;
        let hwnd = app
            .get_webview_window(crate::core::config::ISLAND_LABEL)
            .map(|window| window.hwnd())
            .transpose()?
            .map(|hwnd| hwnd.0 as isize);
        if let Some(hwnd) = hwnd {
            let _ = std::thread::Builder::new()
                .name("bloop-liquid-glass".into())
                .spawn(move || worker(handle, hwnd, worker_shared));
        }
    }
    #[cfg(not(windows))]
    let _ = (handle, worker_shared);

    Ok(LiquidGlass { shared })
}

/// Material for the slider position: a clear refractive lens at 0 easing into
/// Apple's dark smoked regular glass at 1. The glass carries no hue of its
/// own; every colour in the panel comes from the desktop snapped through it.
fn material(translucency: f32) -> Material {
    let t = translucency.clamp(0.0, 1.0);
    let base = Material::regular();
    Material {
        // A slightly thicker bevel than the kit default so the lens bends the
        // desktop visibly inside a 760x420 panel.
        refraction: 0.75,
        depth: 32.0 + 4.0 * t,
        dispersion: 0.30,
        // Frost stays low: the panel is huge, and heavy frost turns the lens
        // into a flat slab instead of glass.
        frost: 2.0 + 7.0 * t,
        splay: 0.26,
        specular: 0.42 + 0.06 * t,
        rim: 0.17,
        rim_shade: 0.06,
        hairline: 0.0,
        edge: 0.24,
        // The webview draws the outer shadow so it follows every look's CSS
        // corner radius; keep the lens shadow out of the texture.
        shadow: Shadow { offset_y: 0.0, blur: 0.0, opacity: 0.0 },
        tint: None,
        ..base
    }
}

/// Slider to liquid-rust's appearance `transparency` knob (0 ultra clear, 0.5
/// Apple default, 1 fully tinted). Stopping at 0.7 keeps the top end tinted
/// and dark but still showing the desktop refracted through the face.
fn appearance_transparency(translucency: f32) -> f32 {
    0.15 + 0.55 * translucency.clamp(0.0, 1.0)
}

fn shape_for(size: (u32, u32), dpr: f32, config: LiquidGlassConfig) -> (Rect, Shape) {
    let w = size.0 as f32 / dpr;
    let h = size.1 as f32 / dpr;
    let r = config.radius.clamp(0.0, w.min(h) * 0.5);
    if config.top_flush && r > 0.0 {
        // Extend the shape above the window's top edge: the top edge is off
        // screen, so only the bottom corners are rounded.
        (Rect::new(0.0, -r, w, h + r), Shape::Circular(r))
    } else {
        (Rect::new(0.0, 0.0, w, h), Shape::Circular(r))
    }
}

#[cfg(windows)]
mod native {
    use std::ffi::c_void;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::mpsc;
    use std::time::{Duration, Instant};

    use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
    use liquid_rust::{Frame, Glass, GlassId, Renderer, Scene};
    use tauri::{AppHandle, Emitter};
    use windows::core::{w, BOOL, PCWSTR};
    use windows::Win32::Foundation::{HINSTANCE, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
    use windows::Win32::Graphics::Gdi::{ClientToScreen, HBRUSH, HRGN};
    use windows::Win32::Graphics::Imaging::GUID_WICPixelFormat32bppRGBA;
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::UI::HiDpi::GetDpiForWindow;
    use windows::Win32::UI::Magnification::{
        MagInitialize, MagSetImageScalingCallback, MagSetWindowFilterList, MagSetWindowSource,
        MagSetWindowTransform, MagUninitialize, MAGIMAGEHEADER, MAGTRANSFORM,
        MW_FILTERMODE_EXCLUDE, WC_MAGNIFIER,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DestroyWindow, GetClientRect, GetSystemMetrics,
        RegisterClassExW, ShowWindow, HCURSOR, HICON, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN,
        SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN, SW_HIDE, WINDOW_EX_STYLE, WINDOW_STYLE, WNDCLASSEXW,
        WNDCLASS_STYLES, WS_CHILD, WS_EX_LAYERED, WS_VISIBLE,
    };

    use super::*;

    const TARGET_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8UnormSrgb;
    /// The Magnification API hands back 32bpp RGBA pixels, so the content
    /// texture matches that channel order instead of the old GDI BGRA DIB.
    const CONTENT_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8UnormSrgb;
    const ATTACHMENT: wgpu::TextureUsages = wgpu::TextureUsages::RENDER_ATTACHMENT;
    const COPY_SRC: wgpu::TextureUsages = wgpu::TextureUsages::COPY_SRC;
    const SAMPLED: wgpu::TextureUsages = wgpu::TextureUsages::TEXTURE_BINDING;
    const COPY_DST: wgpu::TextureUsages = wgpu::TextureUsages::COPY_DST;

    #[derive(Clone, Copy)]
    struct Geometry {
        x: i32,
        y: i32,
        width: u32,
        height: u32,
        dpr: f32,
    }

    fn geometry(hwnd: HWND) -> Option<Geometry> {
        let mut rect = RECT::default();
        unsafe { GetClientRect(hwnd, &mut rect).ok()? };
        let mut origin = POINT { x: 0, y: 0 };
        let _ = unsafe { ClientToScreen(hwnd, &mut origin) };
        let dpi = unsafe { GetDpiForWindow(hwnd) };
        if dpi == 0 {
            return None;
        }
        let dpr = dpi as f32 / 96.0;
        let pad_x = (PADDING_CSS * dpr).round() as i32;
        let pad_bottom = (PADDING_CSS * dpr).round() as i32;
        let width = rect.right - rect.left - pad_x * 2;
        let height = rect.bottom - rect.top - pad_bottom;
        if width <= 8 || height <= 8 {
            return None;
        }
        Some(Geometry { x: origin.x + pad_x, y: origin.y, width: width as u32, height: height as u32, dpr })
    }

    /// Destination filled by the magnification callback. The callback is a
    /// plain C function pointer, so the frame buffer address travels through
    /// this global for the duration of one synchronous `MagSetWindowSource`.
    struct Sink {
        dst: usize,
        dst_len: usize,
        width: u32,
        height: u32,
        got: bool,
    }

    static SINK: Mutex<Sink> = Mutex::new(Sink { dst: 0, dst_len: 0, width: 0, height: 0, got: false });

    /// `MagInitialize` / `MagUninitialize` are process-wide and must balance
    /// globally, not per capture: a temporary overlap between two captures must
    /// not tear the API down while one of them is still alive.
    static MAG_USERS: AtomicUsize = AtomicUsize::new(0);

    fn mag_acquire() -> bool {
        if MAG_USERS.fetch_add(1, Ordering::SeqCst) == 0
            && !unsafe { MagInitialize() }.as_bool()
        {
            MAG_USERS.fetch_sub(1, Ordering::SeqCst);
            return false;
        }
        true
    }

    fn mag_release() {
        if MAG_USERS.fetch_sub(1, Ordering::SeqCst) == 1 {
            let _ = unsafe { MagUninitialize() };
        }
    }

    /// `WNDPROC` requires the `system` ABI; the generated `DefWindowProcW`
    /// binding uses Rust ABI, so it is forwarded through this shim.
    unsafe extern "system" fn host_wndproc(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
        unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) }
    }

    unsafe extern "system" fn on_image_scaling(
        _hwnd: HWND,
        srcdata: *mut c_void,
        srcheader: MAGIMAGEHEADER,
        _destdata: *mut c_void,
        _destheader: MAGIMAGEHEADER,
        _unclipped: RECT,
        _clipped: RECT,
        _dirty: HRGN,
    ) -> BOOL {
        let mut sink = match SINK.lock() {
            Ok(guard) => guard,
            Err(_) => return BOOL(1),
        };
        let (width, height) = (srcheader.width, srcheader.height);
        let row_bytes = width as usize * 4;
        let total = row_bytes * height as usize;
        if srcdata.is_null()
            || srcheader.format != GUID_WICPixelFormat32bppRGBA
            || width == 0
            || height == 0
            || width != sink.width
            || height != sink.height
            || srcheader.stride != width * 4
            || srcheader.cbSize < total
            || sink.dst == 0
            || sink.dst_len < total
        {
            // Magnification invokes the callback for its own scratch surfaces
            // as well as the final image. Skipping a frame must still report
            // success; returning FALSE leaves the magnifier in a broken state.
            return BOOL(1);
        }
        let src = srcdata.cast::<u8>();
        let dst = sink.dst as *mut u8;
        for y in 0..height as usize {
            std::ptr::copy_nonoverlapping(
                src.add(y * srcheader.stride as usize),
                dst.add(y * row_bytes),
                row_bytes,
            );
        }
        sink.got = true;
        BOOL(1)
    }

    fn virtual_screen() -> (i32, i32, i32, i32) {
        unsafe {
            (
                GetSystemMetrics(SM_XVIRTUALSCREEN),
                GetSystemMetrics(SM_YVIRTUALSCREEN),
                GetSystemMetrics(SM_CXVIRTUALSCREEN),
                GetSystemMetrics(SM_CYVIRTUALSCREEN),
            )
        }
    }

    /// The magnifier window is created once at a fixed size large enough for
    /// the fully expanded island. Resizing the magnifier window while the
    /// island animates crashes inside the Magnification API, so the capture
    /// rect is always this fixed size and the island region is cropped out.
    fn capture_dimensions(dpr: f32, min_width: u32, min_height: u32) -> (u32, u32) {
        let (_, _, screen_w, screen_h) = virtual_screen();
        let want_w = ((760.0 * dpr).ceil() as u32 + 64).max(min_width);
        let want_h = ((420.0 * dpr).ceil() as u32 + 64).max(min_height);
        (want_w.min(screen_w.max(1) as u32), want_h.min(screen_h.max(1) as u32))
    }

    /// Desktop capture through a hidden magnifier host window. The island
    /// window is excluded from magnification, so the pixels handed to the
    /// callback show the desktop behind the island without hiding the island
    /// from screen shares or screenshots.
    struct Capture {
        host: HWND,
        magnifier: HWND,
        width: u32,
        height: u32,
        buffer: Vec<u8>,
        crop_x: i32,
        crop_y: i32,
    }

    impl Capture {
        fn new(width: u32, height: u32, island: HWND) -> Option<Self> {
            if width == 0 || height == 0 {
                return None;
            }
            if !mag_acquire() {
                return None;
            }
            unsafe {
                let instance = match GetModuleHandleW(None) {
                    Ok(module) => HINSTANCE(module.0),
                    Err(_) => {
                        mag_release();
                        return None;
                    }
                };
                let host_class: PCWSTR = w!("BloopMagnifierHost");
                let wc = WNDCLASSEXW {
                    cbSize: std::mem::size_of::<WNDCLASSEXW>() as u32,
                    style: WNDCLASS_STYLES(0),
                    lpfnWndProc: Some(host_wndproc),
                    cbClsExtra: 0,
                    cbWndExtra: 0,
                    hInstance: instance,
                    hIcon: HICON(std::ptr::null_mut()),
                    hCursor: HCURSOR(std::ptr::null_mut()),
                    hbrBackground: HBRUSH(std::ptr::null_mut()),
                    lpszMenuName: PCWSTR::null(),
                    lpszClassName: host_class,
                    hIconSm: HICON(std::ptr::null_mut()),
                };
                // A second Capture (after a resize) finds the class already
                // registered; CreateWindowEx below is the real availability check.
                let _ = RegisterClassExW(&wc);

                let host = match CreateWindowExW(
                    WS_EX_LAYERED,
                    host_class,
                    w!("BloopMagnifierHost"),
                    WINDOW_STYLE(0),
                    0,
                    0,
                    0,
                    0,
                    None,
                    None,
                    Some(instance),
                    None,
                ) {
                    Ok(handle) if !handle.is_invalid() => handle,
                    _ => {
                        mag_release();
                        return None;
                    }
                };
                let magnifier = match CreateWindowExW(
                    WINDOW_EX_STYLE(0),
                    WC_MAGNIFIER,
                    w!("BloopMagnifier"),
                    WS_CHILD | WS_VISIBLE,
                    0,
                    0,
                    width as i32,
                    height as i32,
                    Some(host),
                    None,
                    Some(instance),
                    None,
                ) {
                    Ok(handle) if !handle.is_invalid() => handle,
                    _ => {
                        let _ = DestroyWindow(host);
                        mag_release();
                        return None;
                    }
                };
                // The host only exists to parent the magnifier control; it
                // must stay hidden so nothing is drawn over the desktop.
                let _ = ShowWindow(host, SW_HIDE);

                let mut transform = MAGTRANSFORM { v: [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0] };
                let mut excluded = [island];
                let ready = MagSetImageScalingCallback(magnifier, Some(on_image_scaling)).as_bool()
                    && MagSetWindowTransform(magnifier, &mut transform).as_bool()
                    && MagSetWindowFilterList(magnifier, MW_FILTERMODE_EXCLUDE, 1, excluded.as_mut_ptr()).as_bool();
                if !ready {
                    let _ = DestroyWindow(host);
                    mag_release();
                    return None;
                }

                Some(Self {
                    host,
                    magnifier,
                    width,
                    height,
                    buffer: vec![0u8; width as usize * height as usize * 4],
                    crop_x: 0,
                    crop_y: 0,
                })
            }
        }

        fn covers(&self, width: u32, height: u32) -> bool {
            width <= self.width && height <= self.height
        }

        /// Captures a fixed-size desktop rectangle that contains the island
        /// region at (`x`, `y`, `width`, `height`). The magnifier window is
        /// never moved or resized; only the source rect changes.
        fn grab(&mut self, x: i32, y: i32, width: u32, height: u32) -> bool {
            if !self.covers(width, height) {
                return false;
            }
            let (vx, vy, vw, vh) = virtual_screen();
            let max_left = vx + (vw - self.width as i32).max(0);
            let max_top = vy + (vh - self.height as i32).max(0);
            let center_x = x + width as i32 / 2;
            let center_y = y + height as i32 / 2;
            let left = (center_x - self.width as i32 / 2).clamp(vx, max_left);
            let top = (center_y - self.height as i32 / 2).clamp(vy, max_top);
            self.crop_x = x - left;
            self.crop_y = y - top;
            if self.crop_x < 0
                || self.crop_y < 0
                || self.crop_x as u32 + width > self.width
                || self.crop_y as u32 + height > self.height
            {
                return false;
            }
            unsafe {
                {
                    let mut sink = SINK.lock().unwrap_or_else(|error| error.into_inner());
                    sink.dst = self.buffer.as_mut_ptr() as usize;
                    sink.dst_len = self.buffer.len();
                    sink.width = self.width;
                    sink.height = self.height;
                    sink.got = false;
                }
                let rect = RECT {
                    left,
                    top,
                    right: left + self.width as i32,
                    bottom: top + self.height as i32,
                };
                // The scaling callback runs synchronously inside this call and
                // fills `buffer` before it returns.
                let source_ok = MagSetWindowSource(self.magnifier, rect).as_bool();
                let mut sink = SINK.lock().unwrap_or_else(|error| error.into_inner());
                sink.dst = 0;
                sink.dst_len = 0;
                let got = sink.got;
                sink.got = false;
                source_ok && got
            }
        }

        fn bytes(&self) -> &[u8] {
            &self.buffer
        }
    }

    impl Drop for Capture {
        fn drop(&mut self) {
            unsafe {
                {
                    let mut sink = SINK.lock().unwrap_or_else(|error| error.into_inner());
                    sink.dst = 0;
                    sink.dst_len = 0;
                    sink.got = false;
                }
                let _ = MagSetImageScalingCallback(self.magnifier, None);
                // Destroying the host also destroys the child magnifier control;
                // MagUninitialize runs once the last capture is gone.
                let _ = DestroyWindow(self.host);
                mag_release();
            }
        }
    }

    fn make_texture(device: &wgpu::Device, width: u32, height: u32, format: wgpu::TextureFormat, usage: wgpu::TextureUsages) -> wgpu::Texture {
        device.create_texture(&wgpu::TextureDescriptor {
            label: Some("bloop liquid glass"),
            size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format,
            usage,
            view_formats: &[],
        })
    }

    struct Gpu {
        device: wgpu::Device,
        queue: wgpu::Queue,
        renderer: Renderer,
        scene: Scene,
        lens: GlassId,
        content: wgpu::Texture,
        content_view: wgpu::TextureView,
        target: wgpu::Texture,
        target_view: wgpu::TextureView,
        readback: wgpu::Buffer,
        row_pitch: u32,
        capture: Capture,
        geometry: Geometry,
        look: (f32, bool, f32),
        crop: Vec<u8>,
        rgb: Vec<u8>,
        jpeg: Vec<u8>,
        base64: String,
    }

    impl Gpu {
        fn new(geometry: Geometry, config: LiquidGlassConfig, hwnd: HWND) -> Result<Self, String> {
            let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
            let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
                power_preference: wgpu::PowerPreference::LowPower,
                force_fallback_adapter: false,
                compatible_surface: None,
                apply_limit_buckets: false,
            }))
            .map_err(|error| format!("no GPU adapter: {error}"))?;
            let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor::default()))
                .map_err(|error| format!("no GPU device: {error}"))?;

            let (width, height) = (geometry.width, geometry.height);
            let content = make_texture(&device, width, height, CONTENT_FORMAT, SAMPLED | COPY_DST);
            let content_view = content.create_view(&Default::default());
            let target = make_texture(&device, width, height, TARGET_FORMAT, ATTACHMENT | COPY_SRC);
            let target_view = target.create_view(&Default::default());
            let row_pitch = (width * 4).next_multiple_of(wgpu::COPY_BYTES_PER_ROW_ALIGNMENT);
            let readback = device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("bloop liquid glass readback"),
                size: u64::from(row_pitch) * u64::from(height),
                usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
                mapped_at_creation: false,
            });

            let mut scene = Scene::new();
            scene.physics = false;
            scene.appearance.dark = true;
            scene.appearance.adapt_to_content = false;
            scene.appearance.reduce_motion = true;
            scene.appearance.transparency = appearance_transparency(config.translucency);
            let (frame, shape) = shape_for((width, height), geometry.dpr, config);
            let lens = scene.add(Glass::new(frame).shape(shape).material(material(config.translucency)));
            scene.update(0.0);

            let (capture_width, capture_height) = capture_dimensions(geometry.dpr, width, height);
            let capture = Capture::new(capture_width, capture_height, hwnd).ok_or_else(|| "desktop capture unavailable".to_string())?;
            let renderer = Renderer::new(&device, TARGET_FORMAT);
            Ok(Self {
                device,
                queue,
                renderer,
                scene,
                lens,
                content,
                content_view,
                target,
                target_view,
                readback,
                row_pitch,
                capture,
                geometry,
                look: config.look(),
                crop: Vec::with_capacity((width * height * 4) as usize),
                rgb: Vec::with_capacity((width * height * 3) as usize),
                jpeg: Vec::with_capacity((width * height / 4) as usize),
                base64: String::new(),
            })
        }

        fn resize(&mut self, geometry: Geometry, config: LiquidGlassConfig, hwnd: HWND) -> Result<(), String> {
            let (width, height) = (geometry.width, geometry.height);
            self.content = make_texture(&self.device, width, height, CONTENT_FORMAT, SAMPLED | COPY_DST);
            self.content_view = self.content.create_view(&Default::default());
            self.target = make_texture(&self.device, width, height, TARGET_FORMAT, ATTACHMENT | COPY_SRC);
            self.target_view = self.target.create_view(&Default::default());
            self.row_pitch = (width * 4).next_multiple_of(wgpu::COPY_BYTES_PER_ROW_ALIGNMENT);
            self.readback = self.device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("bloop liquid glass readback"),
                size: u64::from(self.row_pitch) * u64::from(height),
                usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
                mapped_at_creation: false,
            });
            if !self.capture.covers(width, height) {
                let (capture_width, capture_height) = capture_dimensions(geometry.dpr, width, height);
                self.capture = Capture::new(capture_width, capture_height, hwnd)
                    .ok_or_else(|| "desktop capture unavailable".to_string())?;
            }
            self.geometry = geometry;
            self.look = config.look();
            let (frame, shape) = shape_for((width, height), geometry.dpr, config);
            self.scene.place(self.lens, frame);
            self.scene.set_shape(self.lens, shape);
            self.apply_look(config);
            Ok(())
        }

        fn apply_look(&mut self, config: LiquidGlassConfig) {
            self.scene.appearance.transparency = appearance_transparency(config.translucency);
            self.scene.set_material(self.lens, material(config.translucency));
            self.look = config.look();
        }

        fn render(&mut self, app: &AppHandle, hwnd: HWND, config: LiquidGlassConfig) -> Result<(), String> {
            let geometry = geometry(hwnd).ok_or_else(|| "island window unavailable".to_string())?;
            if geometry.width != self.geometry.width || geometry.height != self.geometry.height || (geometry.dpr - self.geometry.dpr).abs() > 0.001 {
                self.resize(geometry, config, hwnd)?;
            } else {
                self.geometry = geometry;
                if self.look != config.look() {
                    let (frame, shape) = shape_for((geometry.width, geometry.height), geometry.dpr, config);
                    self.scene.place(self.lens, frame);
                    self.scene.set_shape(self.lens, shape);
                    self.apply_look(config);
                }
            }

            if !self.capture.grab(geometry.x, geometry.y, geometry.width, geometry.height) {
                return Err("magnifier capture failed".to_string());
            }
            let (width, height) = (geometry.width, geometry.height);
            let capture_stride = self.capture.width as usize * 4;
            let row_bytes = width as usize * 4;
            let crop_x = self.capture.crop_x as usize * 4;
            let crop_y = self.capture.crop_y as usize;
            self.crop.clear();
            for y in 0..height as usize {
                let start = (crop_y + y) * capture_stride + crop_x;
                self.crop.extend_from_slice(&self.capture.bytes()[start..start + row_bytes]);
            }
            self.queue.write_texture(
                self.content.as_image_copy(),
                &self.crop,
                wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(width * 4), rows_per_image: Some(height) },
                wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
            );

            let mut encoder = self.device.create_command_encoder(&Default::default());
            let frame = Frame {
                content: &self.content_view,
                target: &self.target_view,
                size: (width, height),
                scale: geometry.dpr,
                content_changed: true,
            };
            self.renderer.render(&self.device, &self.queue, &mut encoder, &frame, &self.scene);
            encoder.copy_texture_to_buffer(
                self.target.as_image_copy(),
                wgpu::TexelCopyBufferInfo {
                    buffer: &self.readback,
                    layout: wgpu::TexelCopyBufferLayout {
                        offset: 0,
                        bytes_per_row: Some(self.row_pitch),
                        rows_per_image: Some(height),
                    },
                },
                wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
            );
            self.queue.submit([encoder.finish()]);

            let slice = self.readback.slice(..);
            let (sender, receiver) = mpsc::channel();
            slice.map_async(wgpu::MapMode::Read, move |result| {
                let _ = sender.send(result);
            });
            let _ = self.device.poll(wgpu::PollType::wait_indefinitely());
            match receiver.recv_timeout(Duration::from_millis(750)) {
                Ok(Ok(())) => {}
                _ => {
                    self.readback.unmap();
                    return Err("glass readback timed out".to_string());
                }
            }

            self.rgb.clear();
            {
                let mapped = slice
                    .get_mapped_range()
                    .map_err(|error| format!("glass readback map failed: {error:?}"))?;
                let row_bytes = (width * 4) as usize;
                for y in 0..height as usize {
                    let start = y * self.row_pitch as usize;
                    let line = &mapped[start..start + row_bytes];
                    for pixel in line.chunks_exact(4) {
                        self.rgb.extend_from_slice(&pixel[..3]);
                    }
                }
            }
            self.readback.unmap();

            self.jpeg.clear();
            let mut encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut self.jpeg, JPEG_QUALITY);
            encoder
                .encode(&self.rgb, width, height, image::ExtendedColorType::Rgb8)
                .map_err(|error| format!("jpeg encode failed: {error}"))?;
            self.base64.clear();
            BASE64.encode_string(&self.jpeg, &mut self.base64);
            app.emit(FRAME_EVENT, &self.base64).map_err(|error| format!("glass frame emit failed: {error}"))
        }
    }

    pub(super) fn worker(app: AppHandle, hwnd_value: isize, shared: Arc<Shared>) {
        let hwnd = HWND(hwnd_value as *mut c_void);
        let mut gpu: Option<Gpu> = None;
        let mut failure_logged = false;

        loop {
            let config = { *shared.config.lock().unwrap() };
            if !config.enabled {
                let mut guard = shared.config.lock().unwrap();
                while !guard.enabled {
                    guard = shared.wake.wait(guard).unwrap();
                }
                continue;
            }

            let started = Instant::now();
            if gpu.is_none() {
                match geometry(hwnd).ok_or_else(|| "island geometry unavailable".to_string()).and_then(|geometry| Gpu::new(geometry, config, hwnd)) {
                    Ok(ready) => gpu = Some(ready),
                    Err(error) => {
                        if !failure_logged {
                            failure_logged = true;
                            eprintln!("liquid glass disabled: {error}");
                        }
                        let guard = shared.config.lock().unwrap();
                        let _ = shared.wake.wait_timeout(guard, Duration::from_secs(2));
                        continue;
                    }
                }
            }

            if let Some(renderer) = gpu.as_mut() {
                if let Err(error) = renderer.render(&app, hwnd, config) {
                    if !failure_logged {
                        failure_logged = true;
                        eprintln!("liquid glass frame failed: {error}");
                    }
                }
            }

            let budget = Duration::from_millis(1000 / TARGET_FPS);
            let elapsed = started.elapsed();
            if let Some(remaining) = budget.checked_sub(elapsed) {
                let guard = shared.config.lock().unwrap();
                let _ = shared.wake.wait_timeout(guard, remaining);
            }
        }
    }
}

#[cfg(windows)]
fn worker(app: AppHandle, hwnd: isize, shared: Arc<Shared>) {
    native::worker(app, hwnd, shared);
}

#[cfg(not(windows))]
fn worker(_app: AppHandle, _hwnd: isize, _shared: Arc<Shared>) {}
