//! Extended shelf converters: SVG, HEIC (Windows WIC), animated PNG, PDF
//! rasterising (Windows.Data.Pdf), EPUB packaging and FFmpeg-backed media.

use std::io::{Cursor, Read, Write};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::OnceLock;
use std::time::{Duration, Instant};

use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine as _;
use image::{DynamicImage, ImageFormat};
use zip::write::FileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

static TEMP_SEQ: AtomicU64 = AtomicU64::new(0);

pub(crate) fn temp_path(ext: &str) -> PathBuf {
    let seq = TEMP_SEQ.fetch_add(1, Ordering::Relaxed);
    std::env::temp_dir().join(format!("bloop-conv-{}-{}.{}", std::process::id(), seq, ext))
}

// ---------------------------------------------------------------------------
// Media (video & audio) — FFmpeg
// ---------------------------------------------------------------------------

pub const VIDEO_EXTS: &[&str] = &[
    "mp4", "mov", "avi", "webm", "mkv", "m4v", "flv", "wmv", "mpg", "ts", "3gp",
];
pub const AUDIO_EXTS: &[&str] = &["mp3", "wav", "ogg", "flac", "aac", "m4a", "wma", "opus", "aiff"];

pub fn is_media(ext: &str) -> bool {
    VIDEO_EXTS.contains(&ext) || AUDIO_EXTS.contains(&ext)
}

pub(crate) fn ffmpeg_path() -> Option<PathBuf> {
    static CACHE: OnceLock<Option<PathBuf>> = OnceLock::new();
    CACHE
        .get_or_init(|| {
            if let Ok(raw) = std::env::var("BLOOP_FFMPEG") {
                let p = PathBuf::from(raw);
                if p.is_file() {
                    return Some(p);
                }
            }
            let mut candidates: Vec<PathBuf> = Vec::new();
            if let Ok(exe) = std::env::current_exe() {
                if let Some(dir) = exe.parent() {
                    candidates.push(dir.join("ffmpeg.exe"));
                    candidates.push(dir.join("bin").join("ffmpeg.exe"));
                    candidates.push(dir.join("resources").join("ffmpeg.exe"));
                }
            }
            candidates.push(PathBuf::from(r"C:\FFmpeg\bin\ffmpeg.exe"));
            candidates.push(PathBuf::from(r"C:\Program Files\FFmpeg\bin\ffmpeg.exe"));
            candidates.push(PathBuf::from(r"C:\Program Files\ffmpeg\bin\ffmpeg.exe"));
            if let Ok(local) = std::env::var("LOCALAPPDATA") {
                candidates.push(PathBuf::from(&local).join(r"Microsoft\WinGet\Links\ffmpeg.exe"));
            }
            if let Ok(pf) = std::env::var("ProgramData") {
                candidates.push(PathBuf::from(&pf).join(r"chocolatey\bin\ffmpeg.exe"));
            }
            for c in &candidates {
                if c.is_file() {
                    return Some(c.clone());
                }
            }
            // Fall back to whatever is on PATH.
            let mut probe = Command::new("ffmpeg");
            probe.arg("-version");
            hide_console(&mut probe);
            if probe.output().map(|o| o.status.success()).unwrap_or(false) {
                return Some(PathBuf::from("ffmpeg"));
            }
            None
        })
        .clone()
}

#[cfg(windows)]
fn hide_console(cmd: &mut Command) {
    use std::os::windows::process::CommandExt;
    // CREATE_NO_WINDOW keeps ffmpeg from flashing a console over the island.
    cmd.creation_flags(0x0800_0000);
}

#[cfg(not(windows))]
fn hide_console(_cmd: &mut Command) {}

pub(crate) fn run_ffmpeg(ff: &PathBuf, args: &[String]) -> Result<(), String> {
    let mut cmd = Command::new(ff);
    cmd.args(args).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped());
    hide_console(&mut cmd);
    let mut child = cmd.spawn().map_err(|e| format!("Could not start FFmpeg: {e}"))?;
    let deadline = Instant::now() + Duration::from_secs(600);
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) => {
                if Instant::now() > deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err("Media conversion timed out after 10 minutes.".into());
                }
                std::thread::sleep(Duration::from_millis(40));
            }
            Err(e) => return Err(format!("Could not wait for FFmpeg: {e}")),
        }
    }
    let mut stderr = String::new();
    if let Some(mut pipe) = child.stderr.take() {
        let _ = pipe.read_to_string(&mut stderr);
    }
    let status = child.wait().map_err(|e| format!("FFmpeg wait failed: {e}"))?;
    if status.success() {
        Ok(())
    } else {
        let tail: String = stderr.lines().rev().take(3).collect::<Vec<_>>().into_iter().rev().collect::<Vec<_>>().join(" | ");
        Err(format!("FFmpeg could not convert the file: {}", if tail.is_empty() { "unknown error".into() } else { tail }))
    }
}

pub fn convert_media(from: &str, to: &str, bytes: &[u8]) -> Result<Vec<u8>, String> {
    let ff = ffmpeg_path().ok_or_else(|| {
        "Video and audio conversion needs FFmpeg. Install it (winget install Gyan.FFmpeg) or set BLOOP_FFMPEG.".to_string()
    })?;
    let input = temp_path(from);
    let output = temp_path(to);
    std::fs::write(&input, bytes).map_err(|e| format!("Could not stage {from} file: {e}"))?;
    let mut args: Vec<String> = vec![
        "-hide_banner".into(),
        "-loglevel".into(),
        "error".into(),
        "-y".into(),
        "-i".into(),
        input.to_string_lossy().into_owned(),
    ];
    if AUDIO_EXTS.contains(&to) {
        args.push("-vn".into());
        match to {
            "mp3" => args.extend(["-c:a", "libmp3lame", "-q:a", "2"].iter().map(|s| s.to_string())),
            "wav" => args.extend(["-c:a", "pcm_s16le"].iter().map(|s| s.to_string())),
            "ogg" => args.extend(["-c:a", "libvorbis", "-q:a", "5"].iter().map(|s| s.to_string())),
            "flac" => args.extend(["-c:a", "flac"].iter().map(|s| s.to_string())),
            "aac" => args.extend(["-c:a", "aac", "-b:a", "192k"].iter().map(|s| s.to_string())),
            "m4a" => args.extend(["-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart"].iter().map(|s| s.to_string())),
            "opus" => args.extend(["-c:a", "libopus", "-b:a", "160k"].iter().map(|s| s.to_string())),
            "wma" => args.extend(["-c:a", "wmav2", "-b:a", "192k"].iter().map(|s| s.to_string())),
            "aiff" => args.extend(["-c:a", "pcm_s16be"].iter().map(|s| s.to_string())),
            _ => {}
        }
    } else if to == "gif" {
        args.extend(
            [
                "-vf",
                "fps=12,scale='min(480,iw)':-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=128:stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3",
                "-loop",
                "0",
            ]
            .iter()
            .map(|s| s.to_string()),
        );
    } else {
        match to {
            "mp4" | "m4v" | "mov" => args.extend(
                [
                    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
                    "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
                ]
                .iter()
                .map(|s| s.to_string()),
            ),
            "webm" => args.extend(
                [
                    "-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "32", "-deadline", "good", "-cpu-used", "4",
                    "-c:a", "libopus", "-b:a", "128k",
                ]
                .iter()
                .map(|s| s.to_string()),
            ),
            "avi" => args.extend(
                ["-c:v", "mpeg4", "-q:v", "4", "-c:a", "libmp3lame", "-q:a", "4"]
                    .iter()
                    .map(|s| s.to_string()),
            ),
            "mkv" => args.extend(
                ["-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "aac", "-b:a", "192k"]
                    .iter()
                    .map(|s| s.to_string()),
            ),
            "wmv" => args.extend(
                ["-c:v", "wmv2", "-q:v", "4", "-c:a", "wmav2", "-b:a", "192k"]
                    .iter()
                    .map(|s| s.to_string()),
            ),
            "flv" => args.extend(
                ["-c:v", "flv1", "-q:v", "4", "-c:a", "libmp3lame", "-q:a", "4"]
                    .iter()
                    .map(|s| s.to_string()),
            ),
            "mpg" => args.extend(
                ["-c:v", "mpeg2video", "-q:v", "4", "-c:a", "mp2", "-b:a", "192k"]
                    .iter()
                    .map(|s| s.to_string()),
            ),
            "ts" => args.extend(
                ["-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "aac", "-b:a", "192k"]
                    .iter()
                    .map(|s| s.to_string()),
            ),
            "3gp" => args.extend(
                ["-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-c:a", "aac", "-b:a", "128k"]
                    .iter()
                    .map(|s| s.to_string()),
            ),
            _ => {
                let _ = std::fs::remove_file(&input);
                return Err(format!("No media converter for .{from} → .{to}."));
            }
        }
    }
    args.push(output.to_string_lossy().into_owned());
    let result = run_ffmpeg(&ff, &args);
    let _ = std::fs::remove_file(&input);
    match result {
        Ok(()) => {
            let out = std::fs::read(&output).map_err(|e| format!("Could not read converted file: {e}"));
            let _ = std::fs::remove_file(&output);
            out
        }
        Err(e) => {
            let _ = std::fs::remove_file(&output);
            Err(e)
        }
    }
}

// ---------------------------------------------------------------------------
// Images: SVG rasterise/wrap, HEIC via WIC, APNG, JPEG→PDF
// ---------------------------------------------------------------------------

pub fn convert_image_extra(from: &str, to: &str, bytes: &[u8]) -> Option<Result<Vec<u8>, String>> {
    match (from, to) {
        ("svg", "png" | "jpg" | "webp" | "bmp" | "gif" | "tiff" | "pdf") => {
            Some((|| {
                let img = svg_decode(bytes)?;
                encode_image_to(&img, to)
            })())
        }
        ("heic", "jpg" | "png" | "webp" | "bmp" | "gif" | "tiff" | "pdf") => {
            Some((|| {
                let img = wic_decode(bytes, "heic")?;
                encode_image_to(&img, to)
            })())
        }
        ("gif", "apng") => Some(gif_to_apng(bytes)),
        ("apng", "gif") => Some(apng_to_gif(bytes)),
        ("apng", "png" | "jpg" | "webp" | "bmp" | "tiff" | "pdf") => Some((|| {
            let (w, h, frames) = apng_to_frames(bytes)?;
            let first = frames.into_iter().next().ok_or_else(|| "APNG has no frames.".to_string())?;
            let img = image::RgbaImage::from_raw(w, h, first.rgba)
                .map(DynamicImage::ImageRgba8)
                .ok_or_else(|| "Could not build APNG image.".to_string())?;
            encode_image_to(&img, to)
        })()),
        (_, "svg") if super::convert::image_format(from).is_some() => Some(raster_to_svg(from, bytes)),
        (_, "pdf") if super::convert::image_format(from).is_some() => Some(raster_to_pdf(from, bytes)),
        _ => None,
    }
}

fn encode_image_to(img: &DynamicImage, to: &str) -> Result<Vec<u8>, String> {
    if to == "pdf" {
        let mut jpg = Vec::new();
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpg, 90)
            .encode_image(&DynamicImage::ImageRgb8(img.to_rgb8()))
            .map_err(|e| format!("Could not prepare JPEG: {e}"))?;
        return jpeg_bytes_to_pdf(&jpg, img.width(), img.height());
    }
    let format = match to {
        "png" => ImageFormat::Png,
        "jpg" => ImageFormat::Jpeg,
        "webp" => ImageFormat::WebP,
        "bmp" => ImageFormat::Bmp,
        "gif" => ImageFormat::Gif,
        "tiff" => ImageFormat::Tiff,
        _ => return Err(format!("No image encoder for .{to}.")),
    };
    let mut out = Cursor::new(Vec::new());
    if to == "jpg" {
        DynamicImage::ImageRgb8(img.to_rgb8())
            .write_to(&mut out, format)
            .map_err(|e| format!("Could not encode JPEG: {e}"))?;
    } else {
        img.write_to(&mut out, format)
            .map_err(|e| format!("Could not encode {to}: {e}"))?;
    }
    Ok(out.into_inner())
}

fn svg_decode(bytes: &[u8]) -> Result<DynamicImage, String> {
    let text = String::from_utf8_lossy(bytes);
    let opts = resvg::usvg::Options::default();
    let fonts = resvg::usvg::FontdbResolver::system();
    let resolvers = resvg::usvg::Resolvers { font: &fonts, ..resvg::usvg::Resolvers::default() };
    let tree = resvg::usvg::Tree::from_str(&text, &opts, &resolvers)
        .map_err(|e| format!("Could not read SVG: {e}"))?;
    let size = tree.size();
    let w = (size.width().ceil() as u32).max(1);
    let h = (size.height().ceil() as u32).max(1);
    if w > 16384 || h > 16384 {
        return Err("SVG dimensions are too large to rasterise.".into());
    }
    let mut pixmap = resvg::tiny_skia::Pixmap::new(w, h)
        .ok_or_else(|| "Could not allocate SVG canvas.".to_string())?;
    resvg::render(&tree, resvg::tiny_skia::Transform::default(), &mut pixmap.as_mut());
    let rgba = pixmap.take();
    image::RgbaImage::from_raw(w, h, rgba)
        .map(DynamicImage::ImageRgba8)
        .ok_or_else(|| "Could not build SVG image.".to_string())
}

fn raster_to_svg(from: &str, bytes: &[u8]) -> Result<Vec<u8>, String> {
    let format = super::convert::image_format(from)
        .ok_or_else(|| format!("No image converter for .{from} → .svg."))?;
    let img = image::load_from_memory_with_format(bytes, format)
        .map_err(|e| format!("Could not decode image: {e}"))?;
    let (w, h) = (img.width(), img.height());
    let (mime, data) = match from {
        "png" => ("image/png", bytes.to_vec()),
        "jpg" => ("image/jpeg", bytes.to_vec()),
        "gif" => ("image/gif", bytes.to_vec()),
        "webp" => ("image/webp", bytes.to_vec()),
        "bmp" => ("image/bmp", bytes.to_vec()),
        _ => {
            let mut png = Cursor::new(Vec::new());
            img.write_to(&mut png, ImageFormat::Png)
                .map_err(|e| format!("Could not prepare image: {e}"))?;
            ("image/png", png.into_inner())
        }
    };
    let svg = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:xlink=\"http://www.w3.org/1999/xlink\" width=\"{w}\" height=\"{h}\" viewBox=\"0 0 {w} {h}\">\n  <image width=\"{w}\" height=\"{h}\" href=\"data:{mime};base64,{}\"/>\n</svg>\n",
        B64.encode(&data)
    );
    Ok(svg.into_bytes())
}

#[cfg(windows)]
fn wic_decode(bytes: &[u8], ext: &str) -> Result<DynamicImage, String> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::{Interface, PCWSTR};
    use windows::Win32::Foundation::GENERIC_READ;
    use windows::Win32::Graphics::Imaging::{
        IWICBitmapSource, IWICImagingFactory, IWICPalette, WICBitmapDitherTypeNone,
        WICBitmapPaletteTypeMedianCut, WICDecodeMetadataCacheOnLoad, CLSID_WICImagingFactory,
        GUID_WICPixelFormat32bppRGBA,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED,
    };

    let tmp = temp_path(ext);
    std::fs::write(&tmp, bytes).map_err(|e| format!("Could not stage .{ext} file: {e}"))?;
    let result = (|| -> Result<DynamicImage, String> {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let factory: IWICImagingFactory =
                CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER)
                    .map_err(|e| format!("Could not start Windows imaging: {e}"))?;
            let wide: Vec<u16> = tmp.as_os_str().encode_wide().chain(Some(0)).collect();
            let decoder = factory
                .CreateDecoderFromFilename(
                    PCWSTR(wide.as_ptr()),
                    None,
                    GENERIC_READ,
                    WICDecodeMetadataCacheOnLoad,
                )
                .map_err(|e| format!("Could not decode .{ext} image: {e}"))?;
            let frame = decoder
                .GetFrame(0)
                .map_err(|e| format!("Could not read image frame: {e}"))?;
            let converter = factory
                .CreateFormatConverter()
                .map_err(|e| format!("Could not prepare image conversion: {e}"))?;
            converter
                .Initialize(
                    &frame,
                    &GUID_WICPixelFormat32bppRGBA,
                    WICBitmapDitherTypeNone,
                    None::<&IWICPalette>,
                    0.0,
                    WICBitmapPaletteTypeMedianCut,
                )
                .map_err(|e| format!("Could not convert image pixels: {e}"))?;
            let source: IWICBitmapSource = converter
                .cast()
                .map_err(|e| format!("Could not read converted image: {e}"))?;
            let mut w = 0u32;
            let mut h = 0u32;
            source
                .GetSize(&mut w, &mut h)
                .map_err(|e| format!("Could not read image size: {e}"))?;
            if w == 0 || h == 0 || w > 20000 || h > 20000 {
                return Err("Image dimensions are out of range.".into());
            }
            let mut buf = vec![0u8; (w as usize) * (h as usize) * 4];
            source
                .CopyPixels(std::ptr::null(), w * 4, &mut buf)
                .map_err(|e| format!("Could not read image pixels: {e}"))?;
            image::RgbaImage::from_raw(w, h, buf)
                .map(DynamicImage::ImageRgba8)
                .ok_or_else(|| "Could not build image buffer.".to_string())
        }
    })();
    let _ = std::fs::remove_file(&tmp);
    result
}

#[cfg(not(windows))]
fn wic_decode(_bytes: &[u8], _ext: &str) -> Result<DynamicImage, String> {
    Err("HEIC decoding is only available on Windows.".into())
}

fn raster_to_pdf(from: &str, bytes: &[u8]) -> Result<Vec<u8>, String> {
    let format = super::convert::image_format(from)
        .ok_or_else(|| format!("No image converter for .{from} → .pdf."))?;
    let img = image::load_from_memory_with_format(bytes, format)
        .map_err(|e| format!("Could not decode image: {e}"))?;
    let rgb = DynamicImage::ImageRgb8(img.to_rgb8());
    let mut jpg = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpg, 90)
        .encode_image(&rgb)
        .map_err(|e| format!("Could not prepare JPEG: {e}"))?;
    jpeg_bytes_to_pdf(&jpg, rgb.width(), rgb.height())
}

fn jpeg_bytes_to_pdf(jpg: &[u8], width: u32, height: u32) -> Result<Vec<u8>, String> {
    if width == 0 || height == 0 {
        return Err("Image has no pixels.".into());
    }
    const PAGE_W: f32 = 595.0;
    const PAGE_H: f32 = 842.0;
    const MARGIN: f32 = 24.0;
    let scale = ((PAGE_W - MARGIN * 2.0) / width as f32)
        .min((PAGE_H - MARGIN * 2.0) / height as f32)
        .min(1.0);
    let draw_w = width as f32 * scale;
    let draw_h = height as f32 * scale;
    let x = (PAGE_W - draw_w) / 2.0;
    let y = (PAGE_H - draw_h) / 2.0;
    let content = format!("q {draw_w:.2} 0 0 {draw_h:.2} {x:.2} {y:.2} cm /Im0 Do Q\n");

    let mut out = b"%PDF-1.4\n%\xE2\xE3\xCF\xD3\n".to_vec();
    let mut offsets: Vec<usize> = Vec::new();
    let mut push = |out: &mut Vec<u8>, offsets: &mut Vec<usize>, body: &[u8]| {
        offsets.push(out.len());
        out.extend_from_slice(format!("{} 0 obj\n", offsets.len()).as_bytes());
        out.extend_from_slice(body);
        out.extend_from_slice(b"\nendobj\n");
    };
    push(&mut out, &mut offsets, b"<< /Type /Catalog /Pages 2 0 R >>");
    push(
        &mut out,
        &mut offsets,
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    );
    push(
        &mut out,
        &mut offsets,
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>",
    );
    let mut content_obj = format!("<< /Length {} >>\nstream\n", content.len()).into_bytes();
    content_obj.extend_from_slice(content.as_bytes());
    content_obj.extend_from_slice(b"endstream");
    push(&mut out, &mut offsets, &content_obj);
    let mut img_obj = format!(
        "<< /Type /XObject /Subtype /Image /Width {width} /Height {height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length {} >>\nstream\n",
        jpg.len()
    )
    .into_bytes();
    img_obj.extend_from_slice(jpg);
    img_obj.extend_from_slice(b"\nendstream");
    push(&mut out, &mut offsets, &img_obj);

    let xref_pos = out.len();
    out.extend_from_slice(format!("xref\n0 {}\n", offsets.len() + 1).as_bytes());
    out.extend_from_slice(b"0000000000 65535 f \n");
    for off in &offsets {
        out.extend_from_slice(format!("{off:010} 00000 n \n").as_bytes());
    }
    out.extend_from_slice(
        format!(
            "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n",
            offsets.len() + 1
        )
        .as_bytes(),
    );
    Ok(out)
}

// ---------------------------------------------------------------------------
// Animated GIF ↔ APNG
// ---------------------------------------------------------------------------

struct AnimFrame {
    rgba: Vec<u8>,
    delay_ms: u32,
}

fn decode_gif(bytes: &[u8]) -> Result<(u32, u32, Vec<AnimFrame>), String> {
    use image::codecs::gif::GifDecoder;
    use image::AnimationDecoder;
    let dec = GifDecoder::new(Cursor::new(bytes)).map_err(|e| format!("Could not read GIF: {e}"))?;
    let frames = dec.into_frames().collect_frames().map_err(|e| format!("Could not decode GIF frames: {e}"))?;
    if frames.is_empty() {
        return Err("GIF has no frames.".into());
    }
    let mut out = Vec::with_capacity(frames.len());
    let mut dims = (0u32, 0u32);
    for frame in frames {
        let (num, den) = frame.delay().numer_denom_ms();
        let delay = if den == 0 { 100 } else { (num / den).max(20) };
        let buf = frame.into_buffer();
        dims = buf.dimensions();
        out.push(AnimFrame { rgba: buf.into_raw(), delay_ms: delay });
    }
    Ok((dims.0, dims.1, out))
}

fn gif_to_apng(bytes: &[u8]) -> Result<Vec<u8>, String> {
    let (w, h, frames) = decode_gif(bytes)?;
    let mut out = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut out, w, h);
        enc.set_color(png::ColorType::Rgba);
        enc.set_depth(png::BitDepth::Eight);
        enc.set_animated(frames.len() as u32, 0)
            .map_err(|e| format!("Could not start APNG: {e}"))?;
        let mut writer = enc.write_header().map_err(|e| format!("Could not write APNG header: {e}"))?;
        for frame in &frames {
            writer
                .set_frame_delay(frame.delay_ms.min(60000) as u16, 1000)
                .map_err(|e| format!("Could not write APNG frame delay: {e}"))?;
            writer
                .write_image_data(&frame.rgba)
                .map_err(|e| format!("Could not write APNG frame: {e}"))?;
        }
        writer.finish().map_err(|e| format!("Could not finish APNG: {e}"))?;
    }
    Ok(out)
}

fn apng_to_frames(bytes: &[u8]) -> Result<(u32, u32, Vec<AnimFrame>), String> {
    let mut dec = png::Decoder::new(Cursor::new(bytes));
    dec.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut reader = dec.read_info().map_err(|e| format!("Could not read APNG: {e}"))?;
    let info = reader.info().clone();
    let (w, h) = (info.width, info.height);
    if w == 0 || h == 0 || w > 8192 || h > 8192 {
        return Err("APNG dimensions are out of range.".into());
    }
    let total = (w as usize) * (h as usize) * 4;
    let frame_count = info
        .animation_control
        .as_ref()
        .map(|a| a.num_frames.max(1))
        .unwrap_or(1);
    let mut canvas = vec![0u8; total];
    let mut before = vec![0u8; total];
    let mut frames: Vec<AnimFrame> = Vec::new();
    let mut prev_dispose = png::DisposeOp::None;
    let mut prev_rect = (0u32, 0u32, 0u32, 0u32);
    for _ in 0..frame_count {
        let fc = match reader.next_frame_info() {
            Ok(f) => f.clone(),
            Err(e) => return Err(format!("Could not read APNG frame info: {e}")),
        };
        let buf_len = reader.output_buffer_size().unwrap_or((fc.width as usize) * (fc.height as usize) * 4).max(1);
        let mut buf = vec![0u8; buf_len];
        let out_info = reader.next_frame(&mut buf).map_err(|e| format!("Could not decode APNG frame: {e}"))?;
        if !frames.is_empty() {
            match prev_dispose {
                png::DisposeOp::Previous => canvas.copy_from_slice(&before),
                png::DisposeOp::Background => {
                    let (rx, ry, rw, rh) = prev_rect;
                    for y in ry..(ry + rh).min(h) {
                        let start = ((y * w + rx) as usize) * 4;
                        let len = (rw.min(w - rx) as usize) * 4;
                        for b in &mut canvas[start..start + len] {
                            *b = 0;
                        }
                    }
                }
                png::DisposeOp::None => {}
            }
        }
        before.copy_from_slice(&canvas);
        let channels = match out_info.color_type {
            png::ColorType::Rgba => 4,
            png::ColorType::Rgb => 3,
            png::ColorType::GrayscaleAlpha => 2,
            png::ColorType::Grayscale => 1,
            png::ColorType::Indexed => return Err("APNG palette frames are not supported.".into()),
        };
        let fw = fc.width.min(w.saturating_sub(fc.x_offset)) as usize;
        let fh = fc.height.min(h.saturating_sub(fc.y_offset)) as usize;
        let stride = out_info.line_size.max(fc.width as usize * channels);
        for y in 0..fh {
            for x in 0..fw {
                let si = y * stride + x * channels;
                if si + channels > buf.len() {
                    continue;
                }
                let (r, g, b, a): (u8, u8, u8, u8) = match channels {
                    4 => (buf[si], buf[si + 1], buf[si + 2], buf[si + 3]),
                    3 => (buf[si], buf[si + 1], buf[si + 2], 255),
                    2 => (buf[si], buf[si], buf[si], buf[si + 1]),
                    _ => (buf[si], buf[si], buf[si], 255),
                };
                let di = (((y + fc.y_offset as usize) * (w as usize)) + (x + fc.x_offset as usize)) * 4;
                if fc.blend_op == png::BlendOp::Source || a == 255 {
                    canvas[di] = r;
                    canvas[di + 1] = g;
                    canvas[di + 2] = b;
                    canvas[di + 3] = a;
                } else if a > 0 {
                    let sa = a as u32;
                    let da = canvas[di + 3] as u32;
                    let inv = 255 - sa;
                    let blend = |s: u8, d: u8| -> u8 {
                        (((s as u32 * sa) + (d as u32 * inv) + 127) / 255).min(255) as u8
                    };
                    canvas[di] = blend(r, canvas[di]);
                    canvas[di + 1] = blend(g, canvas[di + 1]);
                    canvas[di + 2] = blend(b, canvas[di + 2]);
                    canvas[di + 3] = ((sa * 255 + da * inv + 127) / 255).min(255) as u8;
                }
            }
        }
        let den = if fc.delay_den == 0 { 100 } else { fc.delay_den as u32 };
        let delay = ((fc.delay_num as u32 * 1000) / den).max(20);
        frames.push(AnimFrame { rgba: canvas.clone(), delay_ms: delay });
        prev_dispose = fc.dispose_op;
        prev_rect = (fc.x_offset, fc.y_offset, fc.width, fc.height);
    }
    if frames.is_empty() {
        return Err("APNG has no frames.".into());
    }
    Ok((w, h, frames))
}

fn apng_to_gif(bytes: &[u8]) -> Result<Vec<u8>, String> {
    use image::codecs::gif::{GifEncoder, Repeat};
    let (w, h, frames) = apng_to_frames(bytes)?;
    let mut out = Vec::new();
    {
        let mut enc = GifEncoder::new_with_speed(&mut out, 10);
        enc.set_repeat(Repeat::Infinite).map_err(|e| format!("Could not start GIF: {e}"))?;
        for frame in frames {
            let rgba = image::RgbaImage::from_raw(w, h, frame.rgba)
                .ok_or_else(|| "Could not build GIF frame.".to_string())?;
            let img_frame = image::Frame::from_parts(
                rgba,
                0,
                0,
                image::Delay::from_numer_denom_ms(frame.delay_ms, 1),
            );
            enc.encode_frame(img_frame).map_err(|e| format!("Could not encode GIF frame: {e}"))?;
        }
    }
    Ok(out)
}

// ---------------------------------------------------------------------------
// PDF rasterising — Windows.Data.Pdf (built into Windows 10/11)
// ---------------------------------------------------------------------------

pub fn pdf_render(bytes: &[u8], format: &str) -> Result<Vec<u8>, String> {
    let pages = pdf_render_pages(bytes, format, 1.5, 100)?;
    if pages.len() == 1 {
        Ok(pages.into_iter().next().unwrap())
    } else {
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        let options = FileOptions::default().compression_method(CompressionMethod::Deflated);
        for (i, page) in pages.iter().enumerate() {
            let name = format!("page-{:02}.{}", i + 1, format);
            zip.start_file(name.as_str(), options).map_err(|e| format!("Could not build page archive: {e}"))?;
            zip.write_all(page).map_err(|e| format!("Could not build page archive: {e}"))?;
        }
        let cursor = zip.finish().map_err(|e| format!("Could not finish page archive: {e}"))?;
        Ok(cursor.into_inner())
    }
}

/// One rendered PDF page: the encoded image plus the page's native size in
/// twips (1/1440 inch) from the PDF page box, so callers can lay it out at
/// true size.
pub(crate) struct PdfPageImage {
    pub bytes: Vec<u8>,
    pub width_twips: u32,
    pub height_twips: u32,
}

/// Renders every PDF page to a separate image buffer plus its native page
/// dimensions, at `scale` × the page's native 96-DPI width.
pub(crate) fn pdf_render_pages_sized(
    bytes: &[u8],
    format: &str,
    scale: f32,
    max_pages: u32,
) -> Result<Vec<PdfPageImage>, String> {
    #[cfg(windows)]
    {
        use windows::core::HSTRING;
        use windows::Data::Pdf::{PdfDocument, PdfPageRenderOptions};
        use windows::Graphics::Imaging::BitmapEncoder;
        use windows::Storage::StorageFile;
        use windows::Storage::Streams::{DataReader, InMemoryRandomAccessStream};
        use windows::Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED};

        let tmp = temp_path("pdf");
        std::fs::write(&tmp, bytes).map_err(|e| format!("Could not stage PDF: {e}"))?;
        let init = unsafe { RoInitialize(RO_INIT_MULTITHREADED) };
        let result = (|| -> Result<Vec<PdfPageImage>, String> {
            let path = HSTRING::from(tmp.to_string_lossy().as_ref());
            let file = StorageFile::GetFileFromPathAsync(&path)
                .map_err(|e| format!("Could not open PDF: {e}"))?
                .join()
                .map_err(|e| format!("Could not open PDF: {e}"))?;
            let doc = PdfDocument::LoadFromFileAsync(&file)
                .map_err(|e| format!("Could not read PDF: {e}"))?
                .join()
                .map_err(|e| format!("Could not read PDF: {e}"))?;
            let count = doc.PageCount().map_err(|e| format!("Could not count PDF pages: {e}"))?;
            if count == 0 {
                return Err("PDF has no pages.".into());
            }
            if count > max_pages {
                return Err(format!(
                    "PDF has more than {max_pages} pages; split it before converting."
                ));
            }
            let encoder_id = if format == "png" {
                BitmapEncoder::PngEncoderId().map_err(|e| format!("PNG encoder unavailable: {e}"))?
            } else {
                BitmapEncoder::JpegEncoderId().map_err(|e| format!("JPEG encoder unavailable: {e}"))?
            };
            let mut pages: Vec<PdfPageImage> = Vec::with_capacity(count as usize);
            for i in 0..count {
                let page = doc.GetPage(i).map_err(|e| format!("Could not read PDF page {}: {e}", i + 1))?;
                let size = page.Size().map_err(|e| format!("Could not size PDF page {}: {e}", i + 1))?;
                let target_w = (size.Width * scale).round().clamp(1.0, 3000.0) as u32;
                let opts = PdfPageRenderOptions::new().map_err(|e| format!("Could not prepare PDF render: {e}"))?;
                opts.SetDestinationWidth(target_w).map_err(|e| format!("Could not size PDF render: {e}"))?;
                opts.SetBitmapEncoderId(encoder_id).map_err(|e| format!("Could not pick image format: {e}"))?;
                let stream = InMemoryRandomAccessStream::new().map_err(|e| format!("Could not open render buffer: {e}"))?;
                page.RenderWithOptionsToStreamAsync(&stream, &opts)
                    .map_err(|e| format!("Could not render PDF page {}: {e}", i + 1))?
                    .join()
                    .map_err(|e| format!("Could not render PDF page {}: {e}", i + 1))?;
                let len = stream.Size().map_err(|e| format!("Could not size rendered page: {e}"))? as u32;
                if len == 0 {
                    return Err(format!("PDF page {} rendered empty.", i + 1));
                }
                stream.Seek(0).map_err(|e| format!("Could not rewind rendered page: {e}"))?;
                let reader = DataReader::CreateDataReader(&stream).map_err(|e| format!("Could not read rendered page: {e}"))?;
                reader.LoadAsync(len).map_err(|e| format!("Could not load rendered page: {e}"))?.join().map_err(|e| format!("Could not load rendered page: {e}"))?;
                let mut buf = vec![0u8; len as usize];
                reader.ReadBytes(&mut buf).map_err(|e| format!("Could not copy rendered page: {e}"))?;
                // PdfPage.Size() is in DIPs (96 per inch); 1 DIP = 15 twips.
                pages.push(PdfPageImage {
                    bytes: buf,
                    width_twips: (size.Width * 15.0).round().max(1.0) as u32,
                    height_twips: (size.Height * 15.0).round().max(1.0) as u32,
                });
            }
            Ok(pages)
        })();
        let _ = std::fs::remove_file(&tmp);
        if init.is_ok() {
            unsafe { RoUninitialize() };
        }
        result
    }
    #[cfg(not(windows))]
    {
        let _ = (bytes, format, scale, max_pages);
        Err("PDF page rendering is only available on Windows.".into())
    }
}

/// Renders every PDF page to separate image byte buffers at `scale` × the
/// page's native 96-DPI width. Used by both conversion and compression.
pub(crate) fn pdf_render_pages(
    bytes: &[u8],
    format: &str,
    scale: f32,
    max_pages: u32,
) -> Result<Vec<Vec<u8>>, String> {
    Ok(pdf_render_pages_sized(bytes, format, scale, max_pages)?
        .into_iter()
        .map(|page| page.bytes)
        .collect())
}

// ---------------------------------------------------------------------------
// EPUB: minimal reader + writer
// ---------------------------------------------------------------------------

fn attr(tag: &str, name: &str) -> Option<String> {
    let mut from = 0usize;
    while let Some(rel) = tag[from..].find(name) {
        let pos = from + rel;
        let before_ok = pos == 0 || matches!(tag.as_bytes()[pos - 1], b' ' | b'\t' | b'\n' | b'\r' | b'<');
        let rest = &tag[pos + name.len()..];
        let trimmed = rest.trim_start();
        if before_ok && trimmed.starts_with('=') {
            let after_eq = trimmed[1..].trim_start();
            let quote = after_eq.chars().next()?;
            if quote == '"' || quote == '\'' {
                let value = &after_eq[1..];
                let end = value.find(quote)?;
                return Some(value[..end].to_string());
            }
        }
        from = pos + name.len();
        if from >= tag.len() {
            break;
        }
    }
    None
}

fn tags(xml: &str, name: &str) -> Vec<String> {
    let mut out = Vec::new();
    let needle = format!("<{name}");
    let mut cursor = 0usize;
    while let Some(rel) = xml[cursor..].find(&needle) {
        let start = cursor + rel;
        let after = xml.as_bytes().get(start + needle.len()).copied();
        if !matches!(after, Some(b' ') | Some(b'\t') | Some(b'\r') | Some(b'\n') | Some(b'>') | Some(b'/')) {
            cursor = start + needle.len();
            continue;
        }
        if let Some(end_rel) = xml[start..].find('>') {
            out.push(xml[start..=start + end_rel].to_string());
            cursor = start + end_rel + 1;
        } else {
            break;
        }
    }
    out
}

fn resolve_href(base_dir: &str, href: &str) -> String {
    let href = href.split('#').next().unwrap_or(href);
    let href = href.trim_start_matches('/');
    let mut parts: Vec<String> = base_dir.split('/').filter(|s| !s.is_empty()).map(|s| s.to_string()).collect();
    for seg in href.split('/') {
        match seg {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            other => parts.push(other.to_string()),
        }
    }
    parts.join("/")
}

pub fn epub_text(bytes: &[u8]) -> Result<String, String> {
    let mut archive = ZipArchive::new(Cursor::new(bytes)).map_err(|e| format!("Not a valid EPUB file: {e}"))?;
    let mut read_entry = |name: &str| -> Option<String> {
        let mut file = archive.by_name(name).ok()?;
        let mut text = String::new();
        file.read_to_string(&mut text).ok()?;
        Some(text)
    };
    let container = read_entry("META-INF/container.xml").ok_or_else(|| "This EPUB has no container.xml.".to_string())?;
    let rootfile = tags(&container, "rootfile")
        .into_iter()
        .find_map(|t| attr(&t, "full-path"))
        .ok_or_else(|| "This EPUB has no package document.".to_string())?;
    let opf = read_entry(&rootfile).ok_or_else(|| "This EPUB is missing its package document.".to_string())?;
    let opf_dir = rootfile.rsplit_once('/').map(|(d, _)| d.to_string()).unwrap_or_default();
    let mut manifest: Vec<(String, String)> = Vec::new();
    for tag in tags(&opf, "item") {
        if let (Some(id), Some(href)) = (attr(&tag, "id"), attr(&tag, "href")) {
            manifest.push((id, resolve_href(&opf_dir, &href)));
        }
    }
    let mut order: Vec<String> = Vec::new();
    for tag in tags(&opf, "itemref") {
        if let Some(idref) = attr(&tag, "idref") {
            if let Some((_, path)) = manifest.iter().find(|(id, _)| *id == idref) {
                order.push(path.clone());
            }
        }
    }
    if order.is_empty() {
        order = manifest
            .iter()
            .filter(|(_, path)| path.ends_with(".xhtml") || path.ends_with(".html") || path.ends_with(".htm"))
            .map(|(_, path)| path.clone())
            .collect();
    }
    let mut chapters: Vec<String> = Vec::new();
    for path in order {
        if let Some(markup) = read_entry(&path) {
            let text = super::convert::html_to_text(&markup);
            if !text.trim().is_empty() {
                chapters.push(text);
            }
        }
    }
    if chapters.is_empty() {
        return Err("This EPUB has no readable text.".into());
    }
    Ok(chapters.join("\n\n"))
}

pub fn build_epub(title: &str, blocks: &[(String, bool)]) -> Result<Vec<u8>, String> {
    let title = if title.trim().is_empty() { "Document" } else { title.trim() };
    let mut body = String::new();
    for (text, bold) in blocks {
        if text.trim().is_empty() {
            body.push_str("<p>&#160;</p>\n");
        } else if *bold {
            body.push_str(&format!("<h2>{}</h2>\n", super::convert::xml_escape(text)));
        } else {
            body.push_str(&format!("<p>{}</p>\n", super::convert::xml_escape(text)));
        }
    }
    if body.trim().is_empty() {
        body.push_str("<p></p>\n");
    }
    let chapter = format!(
        "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<!DOCTYPE html PUBLIC \"-//W3C//DTD XHTML 1.1//EN\" \"http://www.w3.org/TR/xhtml11/DTD/xhtml11.dtd\">\n<html xmlns=\"http://www.w3.org/1999/xhtml\"><head><title>{t}</title><meta http-equiv=\"Content-Type\" content=\"application/xhtml+xml; charset=utf-8\"/></head><body><h1>{t}</h1>\n{body}</body></html>",
        t = super::convert::xml_escape(title),
        body = body
    );
    let container = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<container version=\"1.0\" xmlns=\"urn:oasis:names:tc:opendocument:xmlns:container\"><rootfiles><rootfile full-path=\"OEBPS/content.opf\" media-type=\"application/oebps-package+xml\"/></rootfiles></container>";
    let opf = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<package xmlns=\"http://www.idpf.org/2007/opf\" unique-identifier=\"BookId\" version=\"2.0\"><metadata xmlns:dc=\"http://purl.org/dc/elements/1.1/\"><dc:title>{t}</dc:title><dc:language>en</dc:language><dc:identifier id=\"BookId\" opf:scheme=\"UUID\">urn:uuid:6f2b0d63-5a1e-4a0f-9c3e-b10b00c00001</dc:identifier></metadata><manifest><item id=\"ncx\" href=\"toc.ncx\" media-type=\"application/x-dtbncx+xml\"/><item id=\"chapter1\" href=\"chapter1.xhtml\" media-type=\"application/xhtml+xml\"/></manifest><spine toc=\"ncx\"><itemref idref=\"chapter1\"/></spine></package>",
        t = super::convert::xml_escape(title)
    );
    let ncx = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<ncx xmlns=\"http://www.daisy.org/z3986/2005/ncx/\" version=\"2005-1\"><head><meta name=\"dtb:uid\" content=\"urn:uuid:6f2b0d63-5a1e-4a0f-9c3e-b10b00c00001\"/><meta name=\"dtb:depth\" content=\"1\"/></head><docTitle><text>{t}</text></docTitle><navMap><navPoint id=\"navPoint-1\" playOrder=\"1\"><navLabel><text>{t}</text></navLabel><content src=\"chapter1.xhtml\"/></navPoint></navMap></ncx>",
        t = super::convert::xml_escape(title)
    );

    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let stored = FileOptions::default().compression_method(CompressionMethod::Stored);
    let deflated = FileOptions::default().compression_method(CompressionMethod::Deflated);
    let mut add = |name: &str, data: &[u8], opts: FileOptions| -> Result<(), String> {
        zip.start_file(name, opts).map_err(|e| format!("Could not build EPUB: {e}"))?;
        zip.write_all(data).map_err(|e| format!("Could not build EPUB: {e}"))
    };
    add("mimetype", b"application/epub+zip", stored)?;
    add("META-INF/container.xml", container.as_bytes(), deflated)?;
    add("OEBPS/content.opf", opf.as_bytes(), deflated)?;
    add("OEBPS/toc.ncx", ncx.as_bytes(), deflated)?;
    add("OEBPS/chapter1.xhtml", chapter.as_bytes(), deflated)?;
    let cursor = zip.finish().map_err(|e| format!("Could not finish EPUB: {e}"))?;
    Ok(cursor.into_inner())
}
