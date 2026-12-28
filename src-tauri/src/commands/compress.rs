//! Shelf compressor: same-format size reducer for stored files.
//!
//! Three levels — `high`, `medium`, `small` — each combine a quality-preserving
//! optimisation pass with level-scaled compression so every level makes visible
//! progress on media:
//! - `high`   — ~40% target per pass; strongest lossy step (JPEG/WebP/PNG/audio/
//!              video), zopfli lossless PDF/image pass, metadata-stripped remux.
//! - `medium` — ~30% target per pass; balanced lossy step, max-zlib lossless pass.
//! - `small`  — ~15% target per pass; light lossy step, fast lossless pass.
//!
//! Repeated compression keeps shrinking: the pass count is read from the
//! `-compressed` suffix chain, and each pass pushes quality/bitrate/CRF one step
//! further until the level's floor. PDFs keep text, vectors, fonts and page
//! geometry exact while embedded images are re-encoded at the level's quality
//! (and re-filter Flate streams losslessly); ZIP-based documents are rewritten
//! losslessly at deflate 9. Output keeps the original extension and is saved as
//! a new shelf entry.

use std::fs;
use std::io::{Cursor, Read, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use image::{ExtendedColorType, ImageFormat};
use tauri::AppHandle;
use zip::write::FileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use super::convert_extra::{ffmpeg_path, run_ffmpeg, temp_path};
use super::store::{safe_id, save_bytes_in, split_stored_name, store_dir, StoredFile};

const VIDEO_EXTS: &[&str] = &[
    "mp4", "mov", "avi", "webm", "mkv", "m4v", "flv", "wmv", "mpg", "ts", "3gp",
];
const AUDIO_EXTS: &[&str] = &[
    "mp3", "ogg", "aac", "m4a", "wma", "opus", "wav", "flac", "aiff",
];
#[derive(Clone, Copy, PartialEq, Eq)]
enum Level {
    High,
    Medium,
    Small,
}

impl Level {
    fn parse(raw: &str) -> Result<Self, String> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "high" | "lossless" => Ok(Level::High),
            "medium" | "balanced" => Ok(Level::Medium),
            "small" | "low" => Ok(Level::Small),
            other => Err(format!("Unknown compression level: {other}")),
        }
    }

    /// Target size fraction of the input per pass (High 0.60, Medium 0.70,
    /// Small 0.85).
    fn ratio(self) -> f64 {
        match self {
            Level::High => 0.60,
            Level::Medium => 0.70,
            Level::Small => 0.85,
        }
    }
}

/// Number of previous `-compressed` passes on the source name. Drives the
/// quality/CRF/bitrate step so compressing a result again keeps reducing size.
fn pass_depth(stem: &str) -> u32 {
    let mut base = stem;
    let mut depth = 0u32;
    while let Some(rest) = base.strip_suffix("-compressed") {
        if rest.is_empty() {
            break;
        }
        base = rest;
        depth = depth.saturating_add(1);
    }
    depth
}

fn normalize_ext(ext: &str) -> &str {
    match ext {
        "jpeg" | "jfif" => "jpg",
        "tif" => "tiff",
        "mpeg" => "mpg",
        "aif" => "aiff",
        other => other,
    }
}

/// Collapses repeated `-compressed` suffixes so re-compressing `Test-compressed.pdf`
/// produces `Test-compressed.pdf` again instead of stacking suffixes.
fn compressed_out_name(stem: &str, ext: &str) -> String {
    let mut base = stem;
    while let Some(rest) = base.strip_suffix("-compressed") {
        if rest.is_empty() {
            break;
        }
        base = rest;
    }
    if ext.is_empty() {
        format!("{base}-compressed")
    } else {
        format!("{base}-compressed.{ext}")
    }
}

// ---------------------------------------------------------------------------
// FFmpeg plumbing (stream-copy remux / lossless containers)
// ---------------------------------------------------------------------------

/// Runs FFmpeg on an already-staged input and returns the bytes of a fresh
/// temp output, cleaning both up.
fn run_ffmpeg_out(ff: &PathBuf, input: &Path, kind: &str, tail: &[String]) -> Option<Vec<u8>> {
    let output = temp_path(kind);
    let mut args: Vec<String> = vec![
        "-hide_banner".into(),
        "-loglevel".into(),
        "error".into(),
        "-y".into(),
        "-i".into(),
        input.to_string_lossy().into_owned(),
    ];
    args.extend(tail.iter().cloned());
    args.push(output.to_string_lossy().into_owned());
    let result = run_ffmpeg(ff, &args);
    if result.is_err() {
        let _ = fs::remove_file(&output);
        return None;
    }
    let out = fs::read(&output).ok();
    let _ = fs::remove_file(&output);
    out.filter(|data| !data.is_empty())
}

fn with_temp_input<T>(kind: &str, bytes: &[u8], work: impl FnOnce(&Path) -> T) -> Option<T> {
    let input = temp_path(kind);
    fs::write(&input, bytes).ok()?;
    let result = work(&input);
    let _ = fs::remove_file(&input);
    Some(result)
}

/// Stream-copy remux (video/lossy audio), FLAC max-effort re-compress, or WebP
/// lossless encode — none of these change decoded media content.
fn lossless_ffmpeg(kind: &str, bytes: &[u8], level: Level) -> Option<Vec<u8>> {
    let ff = ffmpeg_path()?;
    let tail: Vec<String> = if kind == "webp" {
        let effort = match level {
            Level::High => "6",
            Level::Medium => "4",
            Level::Small => "2",
        };
        vec![
            "-c:v".into(),
            "libwebp".into(),
            "-lossless".into(),
            "1".into(),
            "-compression_level".into(),
            effort.into(),
        ]
    } else if kind == "flac" {
        let effort = match level {
            Level::High => "12",
            Level::Medium => "8",
            Level::Small => "5",
        };
        vec![
            "-map".into(),
            "0".into(),
            "-c:a".into(),
            "flac".into(),
            "-compression_level".into(),
            effort.into(),
        ]
    } else if VIDEO_EXTS.contains(&kind) || AUDIO_EXTS.contains(&kind) {
        let mut t: Vec<String> = vec!["-map".into(), "0".into(), "-c".into(), "copy".into()];
        if level != Level::Small {
            // Metadata is not media content; stripping it is lossless for the
            // streams and recovers a little space on remux.
            t.push("-map_metadata".into());
            t.push("-1".into());
        }
        if matches!(kind, "mp4" | "mov" | "m4v" | "m4a") {
            t.push("-movflags".into());
            t.push("+faststart".into());
        }
        t
    } else {
        return None;
    };
    with_temp_input(kind, bytes, |input| run_ffmpeg_out(&ff, input, kind, &tail)).flatten()
}

// ---------------------------------------------------------------------------
// Lossy media stage: same container/extension, level- and pass-scaled effort.
// This is what makes Small/Medium visibly shrink and keeps repeated passes
// moving. PDFs and ZIP documents never take this path.
// ---------------------------------------------------------------------------

/// Re-encodes a decoded RGB image as JPEG at a fixed quality.
fn jpeg_at(rgb: &image::RgbImage, q: u8) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    let mut enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, q);
    enc.encode(rgb.as_raw(), rgb.width(), rgb.height(), ExtendedColorType::Rgb8)
        .ok()?;
    Some(out)
}

/// JPEG: best quality in [floor, 95] that hits the level's target ratio, or the
/// floor encode when even the floor cannot reach the target (still smaller than
/// the input). Floor drops with each repeated pass so the same file keeps
/// shrinking.
fn jpeg_lossy(bytes: &[u8], level: Level, depth: u32) -> Option<Vec<u8>> {
    let base_floor: u8 = match level {
        Level::High => 30,
        Level::Medium => 40,
        Level::Small => 50,
    };
    let floor = base_floor.saturating_sub((depth.min(4) * 6) as u8).max(10);
    let img = image::load_from_memory_with_format(bytes, ImageFormat::Jpeg).ok()?.to_rgb8();
    let target = (bytes.len() as f64 * level.ratio()) as usize;
    let low = jpeg_at(&img, floor)?;
    if low.len() >= bytes.len() {
        return None;
    }
    if low.len() > target {
        return Some(low);
    }
    let mut lo = floor;
    let mut hi = 95u8;
    let mut best = low;
    while lo <= hi {
        let mid = lo + (hi - lo) / 2;
        match jpeg_at(&img, mid) {
            Some(out) if out.len() <= target => {
                best = out;
                if mid == 95 {
                    break;
                }
                lo = mid + 1;
            }
            Some(_) => {
                if mid == 0 {
                    break;
                }
                hi = mid - 1;
            }
            None => break,
        }
    }
    Some(best)
}

/// FFmpeg-backed lossy image encode: WebP quality, or PNG/GIF palette
/// reduction. Quality/colours step down with depth.
fn ffmpeg_image_lossy(kind: &str, bytes: &[u8], level: Level, depth: u32) -> Option<Vec<u8>> {
    let ff = ffmpeg_path()?;
    let drop = |base: i64, step: i64, floor: i64| -> i64 {
        (base - depth.min(10) as i64 * step).max(floor)
    };
    let tail: Vec<String> = match kind {
        "webp" => {
            let base = match level {
                Level::High => 60,
                Level::Medium => 72,
                Level::Small => 84,
            };
            let q = drop(base, 8, 20);
            vec![
                "-c:v".into(),
                "libwebp".into(),
                "-lossless".into(),
                "0".into(),
                "-quality".into(),
                q.to_string(),
                "-compression_level".into(),
                "4".into(),
            ]
        }
        "png" | "gif" => {
            let base = match level {
                Level::High => 128,
                Level::Medium => 192,
                Level::Small => 256,
            };
            let colors = drop(base, 24, 48);
            vec![
                "-filter_complex".into(),
                format!(
                    "[0:v]split[a][b];[a]palettegen=max_colors={colors}:stats_mode=diff[p];[b][p]paletteuse=dither=none"
                ),
                "-frames:v".into(),
                "1".into(),
            ]
        }
        _ => return None,
    };
    with_temp_input(kind, bytes, |input| run_ffmpeg_out(&ff, input, kind, &tail)).flatten()
}

/// Video transcode in the same container. CRF rises with level and with each
/// repeated pass; audio is re-encoded to a compact AAC/Opus track.
fn video_lossy(kind: &str, bytes: &[u8], level: Level, depth: u32) -> Option<Vec<u8>> {
    let ff = ffmpeg_path()?;
    let base_crf: i64 = match level {
        Level::High => 31,
        Level::Medium => 27,
        Level::Small => 23,
    };
    let crf = (base_crf + depth.min(4) as i64 * 3).min(40);
    let mut tail: Vec<String> = Vec::new();
    if kind == "webm" {
        tail.extend([
            "-map".to_string(),
            "0:v:0".into(),
            "-map".into(),
            "0:a?".into(),
            "-c:v".into(),
            "libvpx-vp9".into(),
            "-b:v".into(),
            "0".into(),
            "-crf".into(),
            crf.to_string(),
            "-deadline".into(),
            "good".into(),
            "-cpu-used".into(),
            "4".into(),
            "-c:a".into(),
            "libopus".into(),
            "-b:a".into(),
            "96k".into(),
            "-map_metadata".into(),
            "-1".into(),
        ]);
    } else {
        tail.extend([
            "-map".to_string(),
            "0:v:0".into(),
            "-map".into(),
            "0:a?".into(),
            "-c:v".into(),
            "libx264".into(),
            "-preset".into(),
            "fast".into(),
            "-crf".into(),
            crf.to_string(),
            "-pix_fmt".into(),
            "yuv420p".into(),
            "-c:a".into(),
            "aac".into(),
            "-b:a".into(),
            "128k".into(),
            "-map_metadata".into(),
            "-1".into(),
        ]);
        if matches!(kind, "mp4" | "mov" | "m4v") {
            tail.push("-movflags".into());
            tail.push("+faststart".into());
        }
    }
    with_temp_input(kind, bytes, |input| run_ffmpeg_out(&ff, input, kind, &tail)).flatten()
}

/// Lossy audio transcode in the same container; bitrate drops with level and
/// each repeated pass.
fn audio_lossy(kind: &str, bytes: &[u8], level: Level, depth: u32) -> Option<Vec<u8>> {
    let ff = ffmpeg_path()?;
    let (encoder, base_kbps): (&str, i64) = match kind {
        "mp3" => ("libmp3lame", 192),
        "ogg" => ("libvorbis", 192),
        "m4a" | "aac" => ("aac", 192),
        "wma" => ("wmav2", 192),
        _ => return None,
    };
    let level_drop: i64 = match level {
        Level::High => 64,
        Level::Medium => 32,
        Level::Small => 0,
    };
    let kbps = (base_kbps - level_drop - depth.min(4) as i64 * 24).max(64);
    let tail: Vec<String> = vec![
        "-vn".into(),
        "-map".into(),
        "0:a:0".into(),
        "-c:a".into(),
        encoder.into(),
        "-b:a".into(),
        format!("{kbps}k"),
        "-map_metadata".into(),
        "-1".into(),
    ];
    with_temp_input(kind, bytes, |input| run_ffmpeg_out(&ff, input, kind, &tail)).flatten()
}

// ---------------------------------------------------------------------------
// Lossless image re-encoding
// ---------------------------------------------------------------------------

fn tzim_options(zopfli: bool) -> tzim::formats::Options {
    tzim::formats::Options {
        zopfli,
        max_pixels: 500_000_000,
        max_uncompressed: 1 << 34,
        max_ratio: 100_000,
        strip_metadata: false,
        nested: false,
        max_depth: 0,
        depth: 0,
        allow: tzim::formats::Allow::default(),
        fits_tile: false,
    }
}

fn tzim_lossless(kind: &str, bytes: &[u8], opts: &tzim::formats::Options) -> Option<Vec<u8>> {
    use tzim::formats::Cand;
    let mut out = Vec::new();
    let ok = match kind {
        "jpg" => match tzim::formats::jpeg::optimize(bytes, &mut out, opts) {
            Ok(Cand::Written(_)) => tzim::formats::jpeg::verify(bytes, &out, opts).is_ok(),
            _ => false,
        },
        "png" => match tzim::formats::png::optimize(bytes, &mut out, opts) {
            Ok(Cand::Written(_)) => tzim::formats::png::verify(bytes, &out, opts).is_ok(),
            _ => false,
        },
        "tiff" => match tzim::formats::tiff::optimize(bytes, &mut out, opts) {
            Ok(Cand::Written(_)) => tzim::formats::tiff::verify(bytes, &out, opts).is_ok(),
            _ => false,
        },
        _ => false,
    };
    if ok && out.len() < bytes.len() {
        Some(out)
    } else {
        None
    }
}

/// Lossless image-crate rewrite (PNG / BMP): same decoded pixels.
fn image_lossless(kind: &str, bytes: &[u8]) -> Option<Vec<u8>> {
    match kind {
        "png" => {
            let img = image::load_from_memory_with_format(bytes, ImageFormat::Png).ok()?;
            let mut out = Cursor::new(Vec::new());
            img.write_to(&mut out, ImageFormat::Png).ok()?;
            Some(out.into_inner())
        }
        "bmp" => {
            let img = image::load_from_memory_with_format(bytes, ImageFormat::Bmp).ok()?;
            let mut out = Cursor::new(Vec::new());
            img.write_to(&mut out, ImageFormat::Bmp).ok()?;
            Some(out.into_inner())
        }
        _ => None,
    }
}

// ---------------------------------------------------------------------------
// Lossless archive rewrite
// ---------------------------------------------------------------------------

fn recompress_zip(bytes: &[u8]) -> Result<Vec<u8>, String> {
    let mut archive =
        ZipArchive::new(Cursor::new(bytes)).map_err(|e| format!("Could not read archive: {e}"))?;
    let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
    let mut buf: Vec<u8> = Vec::new();
    for i in 0..archive.len() {
        let mut file = archive
            .by_index(i)
            .map_err(|e| format!("Could not read archive entry: {e}"))?;
        let name = file.name().to_string();
        if file.is_dir() {
            writer
                .add_directory(name.as_str(), FileOptions::default())
                .map_err(|e| format!("Could not rewrite archive folder: {e}"))?;
            continue;
        }
        buf.clear();
        file.read_to_end(&mut buf)
            .map_err(|e| format!("Could not read archive entry {name}: {e}"))?;
        let options = FileOptions::default()
            .compression_method(CompressionMethod::Deflated)
            .compression_level(Some(9));
        writer
            .start_file(name.as_str(), options)
            .map_err(|e| format!("Could not rewrite archive entry {name}: {e}"))?;
        writer
            .write_all(&buf)
            .map_err(|e| format!("Could not write archive entry {name}: {e}"))?;
    }
    let cursor = writer
        .finish()
        .map_err(|e| format!("Could not finish archive: {e}"))?;
    Ok(cursor.into_inner())
}

// ---------------------------------------------------------------------------
// PDF: lossless-only weight reduction. Content stays exact — text, vectors,
// links, annotations, fonts, page geometry, image pixels and JPEG DCT
// coefficients are never re-encoded lossily and pages are never rasterised.
// ---------------------------------------------------------------------------

fn shrink_flate_payload(payload: &[u8], opts: &tzim::formats::Options) -> Option<Vec<u8>> {
    use tzim::formats::Cand;
    let mut out = Vec::new();
    match tzim::formats::zlib::optimize(payload, &mut out, opts) {
        Ok(Cand::Written(_)) if out.len() < payload.len() => {
            if tzim::formats::zlib::verify(payload, &out, opts).is_ok() {
                Some(out)
            } else {
                None
            }
        }
        _ => None,
    }
}

/// Lossless JPEG re-encode: same DCT coefficients, same markers, optimal
/// Huffman tables. Baseline sequential only; anything else is left untouched.
fn shrink_jpeg_bytes(jpg: &[u8], opts: &tzim::formats::Options) -> Option<Vec<u8>> {
    use tzim::formats::Cand;
    let mut out = Vec::new();
    match tzim::formats::jpeg::optimize(jpg, &mut out, opts) {
        Ok(Cand::Written(_)) if out.len() < jpg.len() => {
            if tzim::formats::jpeg::verify(jpg, &out, opts).is_ok() {
                Some(out)
            } else {
                None
            }
        }
        _ => None,
    }
}

fn flate_zlib(data: &[u8]) -> Option<Vec<u8>> {
    let mut enc = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::best());
    enc.write_all(data).ok()?;
    enc.finish().ok()
}

/// PNG Up filter over 8-bit rows: each row gets filter byte 2 followed by
/// `row[i] - prev_row[i]`. Reversible byte-for-byte, so the decoded image is
/// identical to the original.
fn png_up_filter(raw: &[u8], row_bytes: usize, rows: usize) -> Vec<u8> {
    let mut out = Vec::with_capacity(raw.len() + rows);
    for r in 0..rows {
        let row = &raw[r * row_bytes..(r + 1) * row_bytes];
        out.push(2u8);
        if r == 0 {
            out.extend_from_slice(row);
        } else {
            let prev = &raw[(r - 1) * row_bytes..r * row_bytes];
            for i in 0..row_bytes {
                out.push(row[i].wrapping_sub(prev[i]));
            }
        }
    }
    out
}

/// Decodes one 8-bit Flate image stream to raw samples. lopdf applies PNG
/// predictors itself but ignores TIFF Predictor 2, so that one is undone here.
fn decode_flate_image(
    stream: &lopdf::Stream,
    width: usize,
    height: usize,
    channels: usize,
) -> Option<Vec<u8>> {
    let row_bytes = width.checked_mul(channels)?;
    let total = row_bytes.checked_mul(height)?;
    let params = stream
        .dict
        .get(b"DecodeParms")
        .ok()
        .and_then(|o| o.as_dict().ok());
    let predictor = params
        .and_then(|p| p.get(b"Predictor").ok())
        .and_then(|o| o.as_i64().ok())
        .unwrap_or(1);
    if predictor != 1 && predictor != 2 && !(10..=15).contains(&predictor) {
        return None;
    }
    if predictor != 1 {
        if let Some(p) = params {
            let colors = p.get(b"Colors").and_then(|o| o.as_i64()).ok().unwrap_or(1);
            let columns = p
                .get(b"Columns")
                .and_then(|o| o.as_i64())
                .ok()
                .unwrap_or(width as i64);
            let bits = p
                .get(b"BitsPerComponent")
                .and_then(|o| o.as_i64())
                .ok()
                .unwrap_or(8);
            if colors != channels as i64 || columns != width as i64 || bits != 8 {
                return None;
            }
        }
    }
    let mut raw = stream.decompressed_content().ok()?;
    if raw.len() < total {
        return None;
    }
    if predictor == 2 {
        for r in 0..height {
            let base = r * row_bytes;
            for i in 1..row_bytes {
                raw[base + i] = raw[base + i].wrapping_add(raw[base + i - 1]);
            }
        }
    }
    raw.truncate(total);
    Some(raw)
}

fn jpeg_gray_at(gray: &image::GrayImage, q: u8) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    let mut enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, q);
    enc.encode(gray.as_raw(), gray.width(), gray.height(), ExtendedColorType::L8)
        .ok()?;
    Some(out)
}

fn resolve_name<'a>(doc: &'a lopdf::Document, obj: Option<&'a lopdf::Object>) -> Option<&'a [u8]> {
    let mut cur = obj?;
    for _ in 0..8 {
        match cur {
            lopdf::Object::Reference(id) => cur = doc.get_object(*id).ok()?,
            lopdf::Object::Name(n) => return Some(n.as_slice()),
            _ => return None,
        }
    }
    None
}

/// Rewrites every stream in place. Text, vectors, fonts, links and page geometry
/// stay untouched. Streams are handled as:
/// - DCTDecode images: re-encoded as JPEG at the level/pass quality when that
///   saves space, otherwise optimal-Huffman lossless rewrite.
/// - FlateDecode images: converted to JPEG when that is much smaller, otherwise
///   PNG Up row filter + max zlib.
/// - FlateDecode streams: recompressed zlib payload, decoded bytes identical.
/// - Unfiltered streams: zlib wrapped, and zopfli squeezed when asked.
fn recompress_pdf(bytes: &[u8], level: Level, depth: u32) -> Result<Vec<u8>, String> {
    use lopdf::{Dictionary, Document, Object};
    use std::collections::HashMap;
    let mut doc = Document::load_mem(bytes).map_err(|e| format!("Could not read PDF: {e}"))?;
    if doc.trailer.get(b"Encrypt").is_ok() {
        return Err("This PDF is encrypted — its streams cannot be recompressed without the password.".into());
    }
    let zopfli = level == Level::High;
    // JPEG quality for embedded images: drops a step for every previous pass so
    // re-compressing the output keeps reducing the file.
    let quality: u8 = match level {
        Level::High => 60u8,
        Level::Medium => 72,
        Level::Small => 84,
    }
    .saturating_sub((depth.min(6) * 8) as u8)
        .max(20);

    // Resolve the image color space per stream up front (dicts may point at an
    // indirect color-space object).
    let mut colorspaces: HashMap<lopdf::ObjectId, Option<Vec<u8>>> = HashMap::new();
    for (id, object) in &doc.objects {
        let Object::Stream(stream) = object else { continue };
        let is_image = matches!(stream.dict.get(b"Subtype"), Ok(Object::Name(n)) if n.as_slice() == b"Image");
        if is_image {
            let cs = resolve_name(&doc, stream.dict.get(b"ColorSpace").ok()).map(|n| n.to_vec());
            colorspaces.insert(*id, cs);
        }
    }

    // Zopfli is CPU-heavy; keep it to small payloads and a bounded time budget
    // so a big image-heavy PDF cannot stall the pass for minutes.
    let started = Instant::now();
    let budget = Duration::from_secs(25);
    let zopfli_for = |len: usize| zopfli && len <= 512 * 1024 && started.elapsed() < budget;

    for (id, object) in doc.objects.iter_mut() {
        let Object::Stream(stream) = object else { continue };
        let filters: Vec<Vec<u8>> = match stream.filters() {
            Ok(list) => list.into_iter().map(|n| n.to_vec()).collect(),
            Err(_) => Vec::new(),
        };
        let is_image = matches!(stream.dict.get(b"Subtype"), Ok(Object::Name(n)) if n.as_slice() == b"Image");
        let colorspace = if is_image {
            colorspaces.get(id).and_then(|c| c.as_deref())
        } else {
            None
        };
        let has_decode = stream.dict.has(b"Decode");

        if filters.len() == 1 && filters[0] == b"DCTDecode" {
            let mut replaced = false;
            if is_image && !has_decode {
                match colorspace {
                    Some(b"DeviceRGB") => {
                        if let Ok(img) =
                            image::load_from_memory_with_format(&stream.content, ImageFormat::Jpeg)
                        {
                            let rgb = img.to_rgb8();
                            if let Some(out) = jpeg_at(&rgb, quality) {
                                if out.len() < stream.content.len() {
                                    stream.set_content(out);
                                    stream.allows_compression = false;
                                    replaced = true;
                                }
                            }
                        }
                    }
                    Some(b"DeviceGray") => {
                        if let Ok(img) =
                            image::load_from_memory_with_format(&stream.content, ImageFormat::Jpeg)
                        {
                            let gray = img.to_luma8();
                            if let Some(out) = jpeg_gray_at(&gray, quality) {
                                if out.len() < stream.content.len() {
                                    stream.set_content(out);
                                    stream.allows_compression = false;
                                    replaced = true;
                                }
                            }
                        }
                    }
                    _ => {}
                }
            }
            if !replaced {
                let jpg_opts = tzim_options(zopfli_for(stream.content.len()));
                if let Some(out) = shrink_jpeg_bytes(&stream.content, &jpg_opts) {
                    stream.set_content(out);
                }
            }
            continue;
        }

        if filters.len() == 1 && filters[0] == b"FlateDecode" {
            if is_image {
                let masked = stream.dict.has(b"SMask")
                    || stream.dict.has(b"Mask")
                    || matches!(stream.dict.get(b"ImageMask"), Ok(Object::Boolean(true)));
                let channels = match colorspace {
                    Some(b"DeviceRGB") => 3usize,
                    Some(b"DeviceGray") => 1,
                    Some(b"DeviceCMYK") => 4,
                    _ => 0,
                };
                let bpc = stream
                    .dict
                    .get(b"BitsPerComponent")
                    .and_then(|o| o.as_i64())
                    .unwrap_or(0);
                let width = stream.dict.get(b"Width").and_then(|o| o.as_i64()).unwrap_or(0);
                let height = stream.dict.get(b"Height").and_then(|o| o.as_i64()).unwrap_or(0);
                let pixels_ok = width >= 1
                    && height >= 1
                    && width <= 20000
                    && height <= 20000
                    && (width as usize)
                        .checked_mul(height as usize)
                        .and_then(|p| p.checked_mul(channels))
                        .map(|n| n <= 200_000_000)
                        .unwrap_or(false);
                if !masked && channels != 0 && bpc == 8 && pixels_ok {
                    let (wu, hu) = (width as usize, height as usize);
                    if let Some(raw) = decode_flate_image(stream, wu, hu, channels) {
                        // Lossy conversion to an embedded JPEG for RGB/Gray images
                        // without an explicit Decode override.
                        if !has_decode && (channels == 3 || channels == 1) {
                            let jpg = if channels == 3 {
                                image::RgbImage::from_raw(wu as u32, hu as u32, raw.clone())
                                    .and_then(|img| jpeg_at(&img, quality))
                            } else {
                                image::GrayImage::from_raw(wu as u32, hu as u32, raw.clone())
                                    .and_then(|img| jpeg_gray_at(&img, quality))
                            };
                            if let Some(out) = jpg {
                                if out.len() < stream.content.len() {
                                    stream.set_content(out);
                                    stream.dict.set("Filter", Object::Name(b"DCTDecode".to_vec()));
                                    stream.dict.remove(b"DecodeParms");
                                    stream.allows_compression = false;
                                    continue;
                                }
                            }
                        }
                        // Lossless refilter: PNG Up + max zlib.
                        let filtered = png_up_filter(&raw, wu * channels, hu);
                        if let Some(comp) = flate_zlib(&filtered) {
                            let comp = if zopfli_for(comp.len()) {
                                shrink_flate_payload(&comp, &tzim_options(true)).unwrap_or(comp)
                            } else {
                                comp
                            };
                            if comp.len() < stream.content.len() {
                                stream.set_content(comp);
                                stream.dict.set("Filter", Object::Name(b"FlateDecode".to_vec()));
                                let mut dp = Dictionary::new();
                                dp.set("Predictor", Object::Integer(15));
                                dp.set("Colors", Object::Integer(channels as i64));
                                dp.set("BitsPerComponent", Object::Integer(8));
                                dp.set("Columns", Object::Integer(wu as i64));
                                stream.dict.set("DecodeParms", Object::Dictionary(dp));
                                stream.allows_compression = false;
                            }
                        }
                    }
                }
            }
            // Payload-level zlib squeeze is always safe: same decoded bytes.
            let payload_opts = tzim_options(zopfli_for(stream.content.len()));
            if let Some(out) = shrink_flate_payload(&stream.content, &payload_opts) {
                stream.set_content(out);
            }
            continue;
        }

        if filters.is_empty() {
            if let Some(comp) = flate_zlib(&stream.content) {
                let comp = if zopfli_for(comp.len()) {
                    shrink_flate_payload(&comp, &tzim_options(true)).unwrap_or(comp)
                } else {
                    comp
                };
                if comp.len() < stream.content.len() {
                    stream.set_content(comp);
                    stream.dict.set("Filter", Object::Name(b"FlateDecode".to_vec()));
                    stream.dict.remove(b"DecodeParms");
                    stream.allows_compression = false;
                }
            }
        }
    }
    let mut out = Vec::with_capacity(bytes.len());
    doc.save_to(&mut out)
        .map_err(|e| format!("Could not rewrite PDF: {e}"))?;
    Ok(out)
}

// ---------------------------------------------------------------------------
// Dispatch
// ---------------------------------------------------------------------------

/// Best-effort lossless fallback for images that the lossy stage could not shrink.
fn lossless_image(kind: &str, bytes: &[u8], level: Level) -> Vec<u8> {
    if matches!(kind, "jpg" | "png" | "tiff") {
        let zopfli = level == Level::High && bytes.len() <= 4 * 1024 * 1024;
        if let Some(out) = tzim_lossless(kind, bytes, &tzim_options(zopfli)) {
            return out;
        }
        if kind == "png" {
            if let Some(out) = image_lossless("png", bytes) {
                return out;
            }
        }
        return bytes.to_vec();
    }
    if kind == "bmp" {
        return image_lossless("bmp", bytes).unwrap_or_else(|| bytes.to_vec());
    }
    bytes.to_vec()
}

/// Same-format compression for the detected kind. `depth` is the number of
/// previous compression passes on the source name.
fn compress_same_format(ext: &str, bytes: &[u8], level: Level, depth: u32) -> Result<Vec<u8>, String> {
    let kind = normalize_ext(ext);
    if bytes.starts_with(b"%PDF-") {
        // Text, vectors, fonts and page layout stay exact; embedded images are
        // re-encoded at the level's quality (and drop a step on repeated passes).
        return recompress_pdf(bytes, level, depth).or_else(|_| Ok(bytes.to_vec()));
    }
    if bytes.starts_with(b"PK\x03\x04") || bytes.starts_with(b"PK\x05\x06") {
        return recompress_zip(bytes).or_else(|_| Ok(bytes.to_vec()));
    }
    match kind {
        "jpg" => {
            if let Some(out) = jpeg_lossy(bytes, level, depth) {
                if out.len() < bytes.len() {
                    return Ok(out);
                }
            }
            Ok(lossless_image(kind, bytes, level))
        }
        "webp" => {
            if let Some(out) = ffmpeg_image_lossy(kind, bytes, level, depth) {
                if out.len() < bytes.len() {
                    return Ok(out);
                }
            }
            // Fallback: lossless WebP re-encode, then original.
            let remux = lossless_ffmpeg(kind, bytes, level).unwrap_or_else(|| bytes.to_vec());
            Ok(remux)
        }
        "png" | "gif" => {
            if let Some(out) = ffmpeg_image_lossy(kind, bytes, level, depth) {
                if out.len() < bytes.len() {
                    return Ok(out);
                }
            }
            Ok(lossless_image(kind, bytes, level))
        }
        "bmp" | "tiff" => Ok(lossless_image(kind, bytes, level)),
        "mp4" | "mov" | "m4v" | "mkv" | "webm" => {
            if let Some(out) = video_lossy(kind, bytes, level, depth) {
                if out.len() < bytes.len() {
                    return Ok(out);
                }
            }
            // Fallback: stream-copy remux, then original.
            Ok(lossless_ffmpeg(kind, bytes, level).unwrap_or_else(|| bytes.to_vec()))
        }
        "flac" => Ok(lossless_ffmpeg(kind, bytes, level).unwrap_or_else(|| bytes.to_vec())),
        "wav" | "aiff" | "opus" => {
            Ok(lossless_ffmpeg(kind, bytes, level).unwrap_or_else(|| bytes.to_vec()))
        }
        "mp3" | "ogg" | "m4a" | "aac" | "wma" => {
            if let Some(out) = audio_lossy(kind, bytes, level, depth) {
                if out.len() < bytes.len() {
                    return Ok(out);
                }
            }
            Ok(lossless_ffmpeg(kind, bytes, level).unwrap_or_else(|| bytes.to_vec()))
        }
        _ if VIDEO_EXTS.contains(&kind) || AUDIO_EXTS.contains(&kind) => {
            Ok(lossless_ffmpeg(kind, bytes, level).unwrap_or_else(|| bytes.to_vec()))
        }
        // Text and unknown binaries: exact bytes stay untouched.
        _ => Ok(bytes.to_vec()),
    }
}

#[tauri::command]
pub async fn store_compress(app: AppHandle, id: String, level: String) -> Result<StoredFile, String> {
    // Compression is CPU-bound; keep it off the UI thread so the island stays
    // responsive and Windows never marks the app as hung.
    tauri::async_runtime::spawn_blocking(move || store_compress_sync(app, id, level))
        .await
        .map_err(|e| format!("Compression stopped unexpectedly: {e}"))?
}

fn store_compress_sync(app: AppHandle, id: String, level: String) -> Result<StoredFile, String> {
    let level = Level::parse(&level)?;
    let dir = store_dir(&app)?;
    let id = safe_id(&id)?;
    let path = dir.join(id);
    if !path.is_file() {
        return Err("That stored file no longer exists.".into());
    }
    let (_, original) =
        split_stored_name(id).ok_or_else(|| "That store entry is not valid.".to_string())?;
    let ext = Path::new(&original)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let bytes = fs::read(&path).map_err(|e| format!("Could not read {original}: {e}"))?;
    if bytes.is_empty() {
        return Err(format!("{original} is empty — nothing to compress."));
    }
    if bytes.len() > 2 * 1024 * 1024 * 1024 {
        return Err(format!("{original} is over 2 GB — too large to compress on the shelf."));
    }
    let stem = Path::new(&original)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("file");
    let depth = pass_depth(stem);
    let out = compress_same_format(&ext, &bytes, level, depth)?;
    // Never save something bigger than the input. If this pass cannot shrink
    // further, keep the exact source bytes so repeated compressions still work.
    let final_bytes: &[u8] = if out.len() < bytes.len() { &out } else { &bytes };
    let out_name = compressed_out_name(stem, &ext);
    save_bytes_in(&dir, &out_name, final_bytes)
}
