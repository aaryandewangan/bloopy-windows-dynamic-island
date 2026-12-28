//! Shelf converters: documents, images, and text/data.
//!
//! Every converter is local and synchronous. Output is written back into the
//! shelf directory as a new entry so the original is never overwritten.

use std::fs;
use std::io::{Cursor, Read, Write};
use std::path::Path;

use image::{DynamicImage, ImageFormat};
use serde_json::{Map, Value};
use tauri::AppHandle;
use zip::write::FileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use super::store::{safe_id, save_bytes_in, split_stored_name, store_dir, StoredFile};

const MAX_CONVERT_BYTES: usize = 64 * 1024 * 1024;

/// Decodes a text file, honouring a UTF-8 or UTF-16 BOM (Notepad, Word
/// exports, PowerShell) and dropping the marker so it never leaks into
/// headings, JSON keys, or HTML.
fn decode_text(bytes: &[u8]) -> String {
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        return String::from_utf8_lossy(&bytes[3..]).into_owned();
    }
    if bytes.starts_with(&[0xFF, 0xFE]) {
        let units: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
            .collect();
        return String::from_utf16_lossy(&units);
    }
    if bytes.starts_with(&[0xFE, 0xFF]) {
        let units: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|pair| u16::from_be_bytes([pair[0], pair[1]]))
            .collect();
        return String::from_utf16_lossy(&units);
    }
    String::from_utf8_lossy(bytes).into_owned()
}

/// First non-empty heading/line, trimmed for use as an EPUB title.
fn title_from_blocks(blocks: &[(String, bool)]) -> String {
    blocks
        .iter()
        .find(|(line, _)| !line.trim().is_empty())
        .map(|(line, _)| line.trim().chars().take(60).collect::<String>())
        .unwrap_or_else(|| "Document".into())
}

fn normalize_ext(ext: &str) -> String {
    match ext.trim().trim_start_matches('.').to_ascii_lowercase().as_str() {
        "jpeg" | "jfif" => "jpg".into(),
        "markdown" => "md".into(),
        "htm" => "html".into(),
        "tif" => "tiff".into(),
        "heif" => "heic".into(),
        "mpeg" => "mpg".into(),
        "aif" => "aiff".into(),
        other => other.into(),
    }
}

pub(crate) fn image_format(ext: &str) -> Option<ImageFormat> {
    match normalize_ext(ext).as_str() {
        "png" => Some(ImageFormat::Png),
        "jpg" => Some(ImageFormat::Jpeg),
        "gif" => Some(ImageFormat::Gif),
        "webp" => Some(ImageFormat::WebP),
        "bmp" => Some(ImageFormat::Bmp),
        "tiff" => Some(ImageFormat::Tiff),
        _ => None,
    }
}

fn convert_image(bytes: &[u8], from: ImageFormat, to: ImageFormat, target: &str) -> Result<Vec<u8>, String> {
    let img = image::load_from_memory_with_format(bytes, from)
        .map_err(|e| format!("Could not decode image: {e}"))?;
    let mut out = Cursor::new(Vec::new());
    if target == "jpg" {
        // JPEG has no alpha channel; flatten onto white instead of failing.
        let rgb = DynamicImage::ImageRgb8(img.to_rgb8());
        rgb.write_to(&mut out, ImageFormat::Jpeg)
            .map_err(|e| format!("Could not encode JPEG: {e}"))?;
    } else {
        img.write_to(&mut out, to)
            .map_err(|e| format!("Could not encode {target}: {e}"))?;
    }
    Ok(out.into_inner())
}

/// Converts raw bytes from one extension to another. Pure function so the
/// converters can be exercised without a Tauri app handle.
pub fn convert_bytes(from: &str, to: &str, bytes: &[u8]) -> Result<Vec<u8>, String> {
    let from = normalize_ext(from);
    let to = normalize_ext(to);
    if from.is_empty() || to.is_empty() {
        return Err("Missing file extension.".into());
    }
    if from == to {
        return Err(format!("File is already .{to}."));
    }
    // Video/audio go through FFmpeg; SVG, HEIC, APNG, raster→SVG/PDF get the
    // extended image path before the plain image crate dispatch.
    if super::convert_extra::is_media(&from) || super::convert_extra::is_media(&to) {
        return super::convert_extra::convert_media(&from, &to, bytes);
    }
    if let Some(result) = super::convert_extra::convert_image_extra(&from, &to, bytes) {
        return result;
    }
    if let (Some(src), Some(dst)) = (image_format(&from), image_format(&to)) {
        return convert_image(bytes, src, dst, &to);
    }
    match (from.as_str(), to.as_str()) {
        ("pdf", "txt") => Ok(pdf_text(bytes)?.into_bytes()),
        ("pdf", "md") => Ok(pdf_text(bytes)?.into_bytes()),
        ("pdf", "docx") => pdf_faithful_docx(bytes),
        ("docx", "txt") => {
            let blocks = docx_blocks(bytes)?;
            Ok(blocks_to_text(&blocks).into_bytes())
        }
        ("docx", "md") => {
            let blocks = docx_blocks(bytes)?;
            Ok(blocks_to_text(&blocks).into_bytes())
        }
        ("docx", "pdf") => {
            let blocks = docx_blocks(bytes)?;
            Ok(build_pdf(&blocks))
        }
        ("docx", "html") => {
            let blocks = docx_blocks(bytes)?;
            Ok(text_to_html(&blocks_to_text(&blocks)).into_bytes())
        }
        ("txt" | "md" | "log", "pdf") => {
            let text = decode_text(bytes);
            Ok(build_pdf(&text_blocks(&text, from == "md")))
        }
        ("txt" | "md" | "log", "docx") => {
            let text = decode_text(bytes);
            docx_bytes(&text_blocks(&text, from == "md"))
        }
        ("txt" | "md" | "log", "html") => {
            let text = decode_text(bytes);
            if from == "md" {
                Ok(md_to_html(&text).into_bytes())
            } else {
                Ok(text_to_html(&text).into_bytes())
            }
        }
        ("txt" | "log", "md") => Ok(bytes.to_vec()),
        ("md", "txt") => {
            let text = decode_text(bytes);
            Ok(text_blocks(&text, true)
                .into_iter()
                .map(|(line, _)| line)
                .collect::<Vec<_>>()
                .join("\n")
                .into_bytes())
        }
        ("html", "txt") | ("html", "md") => {
            let text = decode_text(bytes);
            Ok(html_to_text(&text).into_bytes())
        }
        ("html", "pdf") => {
            let text = decode_text(bytes);
            Ok(build_pdf(&text_blocks(&html_to_text(&text), false)))
        }
        ("html", "docx") => {
            let text = decode_text(bytes);
            docx_bytes(&text_blocks(&html_to_text(&text), false))
        }
        ("csv", "json") => {
            let text = decode_text(bytes);
            csv_to_json(&text).map(String::into_bytes)
        }
        ("csv", "txt") => {
            let text = decode_text(bytes);
            let rows = parse_csv(&text);
            Ok(rows
                .into_iter()
                .map(|row| row.join("\t"))
                .collect::<Vec<_>>()
                .join("\n")
                .into_bytes())
        }
        ("json", "csv") => {
            let text = decode_text(bytes);
            json_to_csv(&text).map(String::into_bytes)
        }
        ("json", "txt") => {
            let text = decode_text(bytes);
            let value: Value = serde_json::from_str(&text).map_err(|e| format!("Invalid JSON: {e}"))?;
            Ok(serde_json::to_string_pretty(&value)
                .map_err(|e| format!("Could not format JSON: {e}"))?
                .into_bytes())
        }
        ("pdf", "jpg") | ("pdf", "png") => super::convert_extra::pdf_render(bytes, &to),
        ("pdf", "epub") => {
            let text = pdf_text(bytes)?;
            let blocks = text_blocks(&text, false);
            super::convert_extra::build_epub(&title_from_blocks(&blocks), &blocks)
        }
        ("docx", "epub") => {
            let blocks = docx_blocks(bytes)?;
            super::convert_extra::build_epub(&title_from_blocks(&blocks), &blocks)
        }
        ("txt" | "md" | "log", "epub") => {
            let text = decode_text(bytes);
            let blocks = text_blocks(&text, from == "md");
            super::convert_extra::build_epub(&title_from_blocks(&blocks), &blocks)
        }
        ("html", "epub") => {
            let text = decode_text(bytes);
            let blocks = text_blocks(&html_to_text(&text), false);
            super::convert_extra::build_epub(&title_from_blocks(&blocks), &blocks)
        }
        ("epub", "txt") | ("epub", "md") => Ok(super::convert_extra::epub_text(bytes)?.into_bytes()),
        ("epub", "pdf") => {
            let text = super::convert_extra::epub_text(bytes)?;
            Ok(build_pdf(&text_blocks(&text, false)))
        }
        ("epub", "docx") => {
            let text = super::convert_extra::epub_text(bytes)?;
            docx_bytes(&text_blocks(&text, false))
        }
        ("epub", "html") => {
            let text = super::convert_extra::epub_text(bytes)?;
            Ok(text_to_html(&text).into_bytes())
        }
        _ => Err(format!("No converter for .{from} → .{to}.")),
    }
}

#[tauri::command]
pub async fn store_convert(app: AppHandle, id: String, target: String) -> Result<StoredFile, String> {
    // Conversions (PDF page rendering, image transcodes) are CPU-bound; keep
    // them off the UI thread so the island stays responsive.
    tauri::async_runtime::spawn_blocking(move || store_convert_sync(app, id, target))
        .await
        .map_err(|e| format!("Conversion stopped unexpectedly: {e}"))?
}

fn store_convert_sync(app: AppHandle, id: String, target: String) -> Result<StoredFile, String> {
    let dir = store_dir(&app)?;
    let id = safe_id(&id)?;
    let source = dir.join(id);
    if !source.is_file() {
        return Err("That shelf file no longer exists.".into());
    }
    let (_, original) = split_stored_name(id).ok_or_else(|| "That shelf entry is not valid.".to_string())?;
    let from = Path::new(&original)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let target = normalize_ext(&target);
    if target.is_empty() || !target.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err("That target format is not valid.".into());
    }
    let bytes = fs::read(&source).map_err(|e| format!("Could not read {original}: {e}"))?;
    if bytes.len() > MAX_CONVERT_BYTES {
        return Err("File is too large to convert (64 MB limit).".into());
    }
    let out = convert_bytes(&from, &target, &bytes)?;
    // Multi-page PDF → JPG/PNG arrives as a ZIP of page images.
    let out_ext = if from == "pdf" && (target == "jpg" || target == "png") && out.starts_with(b"PK\x03\x04") {
        "zip".to_string()
    } else {
        target
    };
    let stem = Path::new(&original)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("converted");
    let out_name = format!("{stem}.{out_ext}");
    save_bytes_in(&dir, &out_name, &out)
}

// ---------------------------------------------------------------------------
// PDF text extraction and minimal PDF writer
// ---------------------------------------------------------------------------

fn pdf_text(bytes: &[u8]) -> Result<String, String> {
    let text = pdf_extract::extract_text_from_mem(bytes)
        .map_err(|e| format!("Could not read PDF: {e}"))?;
    if text.trim().is_empty() {
        return Err("This PDF has no extractable text (it may be a scan).".into());
    }
    Ok(text)
}

fn pdf_escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len() + 8);
    for ch in text.chars() {
        let code = ch as u32;
        match ch {
            '(' => out.push_str("\\("),
            ')' => out.push_str("\\)"),
            '\\' => out.push_str("\\\\"),
            '\t' => out.push_str("    "),
            c if (0x20..=0x7e).contains(&(c as u32)) => out.push(c),
            _ if code <= 0xff => out.push_str(&format!("\\{:03o}", code)),
            _ => out.push('?'),
        }
    }
    out
}

fn wrap_line(text: &str, size: f32, max_width: f32) -> Vec<String> {
    let max_chars = ((max_width / (size * 0.52)).floor() as usize).max(8);
    if text.chars().count() <= max_chars {
        return vec![text.to_string()];
    }
    let mut lines = Vec::new();
    let mut current = String::new();
    for word in text.split_whitespace() {
        let word_len = word.chars().count();
        let cur_len = current.chars().count();
        if cur_len > 0 && cur_len + 1 + word_len > max_chars {
            lines.push(std::mem::take(&mut current));
        }
        if word_len > max_chars {
            let mut chunk = String::new();
            for ch in word.chars() {
                if chunk.chars().count() >= max_chars {
                    lines.push(std::mem::take(&mut chunk));
                }
                chunk.push(ch);
            }
            current = chunk;
        } else {
            if !current.is_empty() {
                current.push(' ');
            }
            current.push_str(word);
        }
    }
    if !current.is_empty() {
        lines.push(current);
    }
    if lines.is_empty() {
        lines.push(String::new());
    }
    lines
}

fn build_pdf(blocks: &[(String, bool)]) -> Vec<u8> {
    const PAGE_H: f32 = 842.0;
    const MARGIN: f32 = 56.0;
    const MAX_W: f32 = 595.0 - MARGIN * 2.0;
    const BODY: f32 = 11.0;
    const HEAD: f32 = 15.0;

    let mut pages: Vec<Vec<(String, bool, f32, f32)>> = Vec::new();
    let mut page: Vec<(String, bool, f32, f32)> = Vec::new();
    let mut y = PAGE_H - MARGIN;
    let mut new_page = |page: &mut Vec<(String, bool, f32, f32)>, y: &mut f32| {
        if !page.is_empty() {
            pages.push(std::mem::take(page));
        }
        *y = PAGE_H - MARGIN;
    };

    for (text, bold) in blocks {
        let size = if *bold { HEAD } else { BODY };
        let line_h = size * 1.42;
        if text.trim().is_empty() {
            y -= BODY * 0.8;
            if y < MARGIN {
                new_page(&mut page, &mut y);
            }
            continue;
        }
        if *bold {
            y -= 4.0;
        }
        for line in wrap_line(text, size, MAX_W) {
            if y - line_h < MARGIN {
                new_page(&mut page, &mut y);
            }
            page.push((line, *bold, size, y));
            y -= line_h;
        }
        if *bold {
            y -= 3.0;
        }
    }
    if !page.is_empty() || pages.is_empty() {
        pages.push(page);
    }

    let mut objects: Vec<Vec<u8>> = Vec::new();
    objects.push(b"<< /Type /Catalog /Pages 2 0 R >>".to_vec());
    let kids: Vec<String> = (0..pages.len()).map(|i| format!("{} 0 R", 5 + i * 2)).collect();
    objects.push(format!("<< /Type /Pages /Kids [{}] /Count {} >>", kids.join(" "), pages.len()).into_bytes());
    objects.push(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>".to_vec());
    objects.push(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>".to_vec());

    for (i, lines) in pages.iter().enumerate() {
        let content_id = 6 + i * 2;
        objects.push(
            format!(
                "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents {content_id} 0 R >>"
            )
            .into_bytes(),
        );
        let mut stream = String::from("BT\n");
        for (text, bold, size, y) in lines {
            let font = if *bold { "/F2" } else { "/F1" };
            stream.push_str(&format!(
                "{font} {size:.1} Tf 1 0 0 1 {MARGIN:.1} {y:.2} Tm ({}) Tj\n",
                pdf_escape(text)
            ));
        }
        stream.push_str("ET\n");
        let mut obj = format!("<< /Length {} >>\nstream\n", stream.len()).into_bytes();
        obj.extend_from_slice(stream.as_bytes());
        obj.extend_from_slice(b"endstream");
        objects.push(obj);
    }

    let mut out = b"%PDF-1.4\n%\xE2\xE3\xCF\xD3\n".to_vec();
    let mut offsets = Vec::with_capacity(objects.len());
    for (i, obj) in objects.iter().enumerate() {
        offsets.push(out.len());
        out.extend_from_slice(format!("{} 0 obj\n", i + 1).as_bytes());
        out.extend_from_slice(obj);
        out.extend_from_slice(b"\nendobj\n");
    }
    let xref_pos = out.len();
    out.extend_from_slice(format!("xref\n0 {}\n", objects.len() + 1).as_bytes());
    out.extend_from_slice(b"0000000000 65535 f \n");
    for off in &offsets {
        out.extend_from_slice(format!("{off:010} 00000 n \n").as_bytes());
    }
    out.extend_from_slice(
        format!(
            "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n",
            objects.len() + 1
        )
        .as_bytes(),
    );
    out
}

// ---------------------------------------------------------------------------
// DOCX read/write (minimal OOXML package)
// ---------------------------------------------------------------------------

pub(crate) fn xml_escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for ch in text.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            c if (c as u32) < 0x20 && c != '\t' && c != '\n' && c != '\r' => {}
            c => out.push(c),
        }
    }
    out
}

fn unescape_xml(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(pos) = rest.find('&') {
        out.push_str(&rest[..pos]);
        rest = &rest[pos..];
        let Some(end) = rest.find(';') else {
            out.push_str(rest);
            return out;
        };
        let entity = &rest[1..end];
        let decoded = match entity {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            "nbsp" => Some(' '),
            other if other.starts_with("#x") || other.starts_with("#X") => {
                u32::from_str_radix(&other[2..], 16).ok().and_then(char::from_u32)
            }
            other if other.starts_with('#') => other[1..].parse::<u32>().ok().and_then(char::from_u32),
            _ => None,
        };
        if let Some(ch) = decoded {
            out.push(ch);
        } else {
            out.push_str(&rest[..=end]);
        }
        rest = &rest[end + 1..];
    }
    out.push_str(rest);
    out
}

fn docx_bytes(blocks: &[(String, bool)]) -> Result<Vec<u8>, String> {
    let mut body = String::new();
    for (text, bold) in blocks {
        if text.is_empty() {
            body.push_str("<w:p/>");
            continue;
        }
        body.push_str("<w:p>");
        if *bold {
            body.push_str("<w:pPr><w:pStyle w:val=\"Heading1\"/></w:pPr>");
        }
        body.push_str("<w:r>");
        if *bold {
            body.push_str("<w:rPr><w:b/></w:rPr>");
        }
        body.push_str("<w:t xml:space=\"preserve\">");
        body.push_str(&xml_escape(text));
        body.push_str("</w:t></w:r></w:p>");
    }
    let document = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body>{body}<w:sectPr><w:pgSz w:w=\"11906\" w:h=\"16838\"/><w:pgMar w:top=\"1440\" w:right=\"1440\" w:bottom=\"1440\" w:left=\"1440\"/></w:sectPr></w:body></w:document>"
    );
    let content_types = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/></Types>";
    let rels = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"word/document.xml\"/></Relationships>";

    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let options = FileOptions::default().compression_method(CompressionMethod::Deflated);
    let mut write = |name: &str, data: &str| -> Result<(), String> {
        zip.start_file(name, options)
            .map_err(|e| format!("Could not build .docx: {e}"))?;
        zip.write_all(data.as_bytes())
            .map_err(|e| format!("Could not build .docx: {e}"))
    };
    write("[Content_Types].xml", content_types)?;
    write("_rels/.rels", rels)?;
    write("word/document.xml", &document)?;
    let cursor = zip.finish().map_err(|e| format!("Could not finish .docx: {e}"))?;
    Ok(cursor.into_inner())
}

// ---------------------------------------------------------------------------
// PDF → editable DOCX
//
// Text glyphs come from pdf-extract's OutputDev (font decoding, ToUnicode
// CMaps, positions and sizes), grouped into visual lines, merged into
// paragraphs and laid out as editable Word runs with indents, sizes and
// spacing. Embedded images are decoded from the PDF and anchored at their
// original page coordinates behind the text. Nothing is rasterised. Only a PDF
// with no extractable text and no extractable images falls back to page
// pictures.
// ---------------------------------------------------------------------------

const EMU_PER_PT: f64 = 12700.0;
const TWIPS_PER_PT: f64 = 20.0;
const LEFT_MARGIN_TWIPS: i64 = 720;
const TOP_MARGIN_PT: f64 = 36.0;

struct EditableWord {
    x0: f64,
    x1: f64,
    y: f64,
    size: f64,
    text: String,
}

struct EditablePage {
    width: f64,
    height: f64,
    llx: f64,
    ury: f64,
    words: Vec<EditableWord>,
}

#[derive(Default)]
struct EditableCollector {
    pages: Vec<EditablePage>,
    current: Option<EditablePage>,
    word: Option<EditableWord>,
}

impl EditableCollector {
    fn finish_word(&mut self) {
        if let Some(mut w) = self.word.take() {
            let trimmed = w.text.trim();
            if trimmed.is_empty() {
                return;
            }
            w.text = trimmed.to_string();
            if let Some(page) = self.current.as_mut() {
                page.words.push(w);
            }
        }
    }
}

impl pdf_extract::OutputDev for EditableCollector {
    fn begin_page(
        &mut self,
        _page_num: u32,
        media_box: &pdf_extract::MediaBox,
        _art_box: Option<(f64, f64, f64, f64)>,
    ) -> Result<(), pdf_extract::OutputError> {
        self.current = Some(EditablePage {
            width: media_box.urx - media_box.llx,
            height: media_box.ury - media_box.lly,
            llx: media_box.llx,
            ury: media_box.ury,
            words: Vec::new(),
        });
        self.word = None;
        Ok(())
    }

    fn end_page(&mut self) -> Result<(), pdf_extract::OutputError> {
        self.finish_word();
        if let Some(page) = self.current.take() {
            self.pages.push(page);
        }
        Ok(())
    }

    fn output_character(
        &mut self,
        trm: &pdf_extract::Transform,
        width: f64,
        _spacing: f64,
        font_size: f64,
        ch: &str,
    ) -> Result<(), pdf_extract::OutputError> {
        if ch.is_empty() {
            return Ok(());
        }
        let Some(page) = self.current.as_mut() else {
            return Ok(());
        };
        let sx = (trm.m11 * trm.m11 + trm.m12 * trm.m12).sqrt();
        let sy = (trm.m21 * trm.m21 + trm.m22 * trm.m22).sqrt();
        let scale = match (sx > 1e-6, sy > 1e-6) {
            (true, true) => (sx * sy).sqrt(),
            (true, false) => sx,
            (false, true) => sy,
            (false, false) => 1.0,
        };
        let size = font_size * scale;
        if !size.is_finite() || size <= 0.5 || size > 400.0 {
            return Ok(());
        }
        let x = trm.m31 - page.llx;
        let y = page.ury - trm.m32;
        // Glyph advance in user space: width/1000 × font size × horizontal
        // scale (already folded into the text matrix's x basis vector).
        let advance = (width * font_size * sx).abs();
        let word = self.word.get_or_insert_with(|| EditableWord {
            x0: x,
            x1: x + advance,
            y,
            size,
            text: String::new(),
        });
        word.text.push_str(ch);
        let end = x + advance;
        if end > word.x1 {
            word.x1 = end;
        }
        Ok(())
    }

    fn begin_word(&mut self) -> Result<(), pdf_extract::OutputError> {
        self.finish_word();
        Ok(())
    }

    fn end_word(&mut self) -> Result<(), pdf_extract::OutputError> {
        self.finish_word();
        Ok(())
    }

    fn end_line(&mut self) -> Result<(), pdf_extract::OutputError> {
        Ok(())
    }
}

fn obj_f64(o: &lopdf::Object) -> Option<f64> {
    match o {
        lopdf::Object::Integer(i) => Some(*i as f64),
        lopdf::Object::Real(f) => Some(*f as f64),
        _ => None,
    }
}

fn resolve_obj<'a>(doc: &'a lopdf::Document, mut obj: &'a lopdf::Object) -> &'a lopdf::Object {
    for _ in 0..8 {
        match obj {
            lopdf::Object::Reference(id) => match doc.get_object(*id) {
                Ok(next) => obj = next,
                Err(_) => break,
            },
            _ => break,
        }
    }
    obj
}

fn page_box(doc: &lopdf::Document, page_id: lopdf::ObjectId) -> (f64, f64, f64, f64) {
    let mut id = page_id;
    for _ in 0..8 {
        let Ok(dict) = doc.get_dictionary(id) else { break };
        // MediaBox first so image coordinates share the same origin and page
        // size as the text collector (which uses MediaBox).
        for key in [b"MediaBox".as_slice(), b"CropBox".as_slice()] {
            if let Ok(obj) = dict.get(key) {
                if let Ok(arr) = resolve_obj(doc, obj).as_array() {
                    let nums: Vec<f64> = arr.iter().filter_map(obj_f64).collect();
                    if nums.len() == 4 {
                        return (nums[0], nums[1], nums[2], nums[3]);
                    }
                }
            }
        }
        match dict.get(b"Parent").and_then(|o| o.as_reference()) {
            Ok(parent) => id = parent,
            Err(_) => break,
        }
    }
    (0.0, 0.0, 612.0, 792.0)
}

fn page_resources(doc: &lopdf::Document, page_id: lopdf::ObjectId) -> Option<&lopdf::Dictionary> {
    let mut id = page_id;
    for _ in 0..8 {
        let dict = doc.get_dictionary(id).ok()?;
        if let Ok(res) = dict.get(b"Resources") {
            return match resolve_obj(doc, res) {
                lopdf::Object::Dictionary(d) => Some(d),
                _ => None,
            };
        }
        id = dict.get(b"Parent").ok()?.as_reference().ok()?;
    }
    None
}

fn page_font_family(doc: &lopdf::Document, page_id: lopdf::ObjectId) -> &'static str {
    let mut names = String::new();
    if let Ok(fonts) = doc.get_page_fonts(page_id) {
        for (_, dict) in fonts {
            if let Ok(base) = dict.get(b"BaseFont").and_then(|o| o.as_name()) {
                names.push_str(&String::from_utf8_lossy(base).to_ascii_lowercase());
                names.push(' ');
            }
        }
    }
    if names.contains("courier") || names.contains("mono") {
        "Courier New"
    } else if names.contains("sans")
        || names.contains("arial")
        || names.contains("helvetica")
        || names.contains("calibri")
        || names.contains("verdana")
        || names.contains("segoe")
    {
        "Arial"
    } else if names.contains("times")
        || names.contains("serif")
        || names.contains("georgia")
        || names.contains("minion")
        || names.contains("garamond")
        || names.contains("cambria")
        || names.contains("palatino")
        || names.contains("book")
        || names.contains("roman")
    {
        "Times New Roman"
    } else {
        "Arial"
    }
}

/// Decodes one PDF image XObject to embeddable bytes (original JPEG for RGB/
/// Gray DCT streams, PNG for Flate/raw/CMYK/indexed pixel data).
fn pdf_image_bytes(doc: &lopdf::Document, stream: &lopdf::Stream) -> Option<(Vec<u8>, &'static str)> {
    let filters: Vec<Vec<u8>> = stream.filters().ok()?.into_iter().map(|f| f.to_vec()).collect();
    let is_dct = filters.iter().any(|f| f == b"DCTDecode");
    let cs_obj = stream.dict.get(b"ColorSpace").ok().map(|o| resolve_obj(doc, o));
    let cs_name = cs_obj.and_then(|o| o.as_name().ok());

    if is_dct {
        if stream.content.starts_with(&[0xFF, 0xD8]) && cs_name != Some(b"DeviceCMYK".as_slice()) {
            return Some((stream.content.clone(), "jpg"));
        }
        let img = image::load_from_memory(&stream.content).ok()?;
        let mut out = Cursor::new(Vec::new());
        img.to_rgb8().write_to(&mut out, ImageFormat::Png).ok()?;
        return Some((out.into_inner(), "png"));
    }

    let width = stream.dict.get(b"Width").ok()?.as_i64().ok()? as usize;
    let height = stream.dict.get(b"Height").ok()?.as_i64().ok()? as usize;
    if width == 0 || height == 0 || width > 20000 || height > 20000 {
        return None;
    }
    let bpc = stream
        .dict
        .get(b"BitsPerComponent")
        .and_then(|o| o.as_i64())
        .unwrap_or(8);
    if bpc != 8 {
        return None;
    }
    let raw = stream.decompressed_content().ok()?;
    let pixels = width.checked_mul(height)?;

    // Indexed palette image: [/Indexed base hival lookup]
    if let Some(lopdf::Object::Array(arr)) = cs_obj {
        let first = arr
            .first()
            .map(|o| resolve_obj(doc, o))
            .and_then(|o| o.as_name().ok())
            .unwrap_or(&[]);
        if first == b"Indexed" || first == b"I" {
            if arr.len() < 4 {
                return None;
            }
            let hival = arr.get(2).map(|o| resolve_obj(doc, o)).and_then(obj_f64).unwrap_or(255.0) as usize;
            let base = resolve_obj(doc, &arr[1]).as_name().ok()?.to_vec();
            let comps = match base.as_slice() {
                b"DeviceRGB" => 3usize,
                b"DeviceGray" => 1,
                _ => return None,
            };
            let lookup: Vec<u8> = match resolve_obj(doc, &arr[3]) {
                lopdf::Object::String(s, _) => s.clone(),
                lopdf::Object::Stream(st) => st.decompressed_content().ok()?,
                _ => return None,
            };
            if raw.len() < pixels {
                return None;
            }
            let entries = (lookup.len() / comps).min(hival + 1).max(1);
            let mut rgb = Vec::with_capacity(pixels * 3);
            for &idx in &raw[..pixels] {
                let i = (idx as usize).min(entries - 1);
                let pos = i * comps;
                match comps {
                    3 => rgb.extend_from_slice(&lookup[pos..pos + 3]),
                    _ => {
                        let g = lookup[pos];
                        rgb.extend_from_slice(&[g, g, g]);
                    }
                }
            }
            let img = image::RgbImage::from_raw(width as u32, height as u32, rgb)?;
            let mut out = Cursor::new(Vec::new());
            img.write_to(&mut out, ImageFormat::Png).ok()?;
            return Some((out.into_inner(), "png"));
        }
        return None;
    }

    let channels = match cs_name {
        Some(b"DeviceRGB") => 3usize,
        Some(b"DeviceGray") => 1,
        Some(b"DeviceCMYK") => 4,
        _ => return None,
    };
    let need = pixels.checked_mul(channels)?;
    if raw.len() < need {
        return None;
    }
    let img = match channels {
        3 => image::DynamicImage::ImageRgb8(image::RgbImage::from_raw(
            width as u32,
            height as u32,
            raw[..need].to_vec(),
        )?),
        1 => image::DynamicImage::ImageLuma8(image::GrayImage::from_raw(
            width as u32,
            height as u32,
            raw[..need].to_vec(),
        )?),
        _ => {
            // PDF DeviceCMYK is subtractive: ink 0 = no ink. R = (255-C)(255-K)/255.
            let mut rgb = Vec::with_capacity(pixels * 3);
            for px in raw[..need].chunks_exact(4) {
                let k = 255 - px[3] as u16;
                for &c in &px[..3] {
                    let v = ((255 - c as u16) * k) / 255;
                    rgb.push(v as u8);
                }
            }
            image::DynamicImage::ImageRgb8(image::RgbImage::from_raw(
                width as u32,
                height as u32,
                rgb,
            )?)
        }
    };
    let mut out = Cursor::new(Vec::new());
    img.write_to(&mut out, ImageFormat::Png).ok()?;
    Some((out.into_inner(), "png"))
}

fn mat_mul(m: [f64; 6], n: [f64; 6]) -> [f64; 6] {
    // Apply `m` first, then `n`.
    [
        m[0] * n[0] + m[1] * n[2],
        m[0] * n[1] + m[1] * n[3],
        m[2] * n[0] + m[3] * n[2],
        m[2] * n[1] + m[3] * n[3],
        m[4] * n[0] + m[5] * n[2] + n[4],
        m[4] * n[1] + m[5] * n[3] + n[5],
    ]
}

struct EmbeddedImage {
    bytes: Vec<u8>,
    ext: &'static str,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

/// Walks the page content stream's `q/Q/cm/Do` sequence and returns every
/// placed image with its page-space rectangle (points, origin top-left).
fn page_embedded_images(doc: &lopdf::Document, page_id: lopdf::ObjectId) -> Vec<EmbeddedImage> {
    let mut out = Vec::new();
    let Some(resources) = page_resources(doc, page_id) else {
        return out;
    };
    let Some(xobjects) = resources
        .get(b"XObject")
        .ok()
        .map(|o| resolve_obj(doc, o))
        .and_then(|o| o.as_dict().ok())
    else {
        return out;
    };
    let Ok(content_bytes) = doc.get_page_content(page_id) else {
        return out;
    };
    let Ok(content) = lopdf::content::Content::decode(&content_bytes) else {
        return out;
    };
    let (llx, _lly, _urx, ury) = page_box(doc, page_id);
    let mut ctm: [f64; 6] = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0];
    let mut stack: Vec<[f64; 6]> = Vec::new();
    for op in &content.operations {
        match op.operator.as_str() {
            "q" => stack.push(ctm),
            "Q" => {
                if let Some(prev) = stack.pop() {
                    ctm = prev;
                }
            }
            "cm" => {
                let nums: Vec<f64> = op.operands.iter().filter_map(obj_f64).collect();
                if nums.len() == 6 {
                    ctm = mat_mul([nums[0], nums[1], nums[2], nums[3], nums[4], nums[5]], ctm);
                }
            }
            "Do" => {
                let Some(name) = op.operands.first().and_then(|o| o.as_name().ok()) else {
                    continue;
                };
                let Some(obj) = xobjects.get(name).ok() else {
                    continue;
                };
                let Some(stream) = resolve_obj(doc, obj).as_stream().ok() else {
                    continue;
                };
                let is_image =
                    matches!(stream.dict.get(b"Subtype"), Ok(lopdf::Object::Name(n)) if n.as_slice() == b"Image");
                if !is_image || out.len() >= 64 {
                    continue;
                }
                let Some((bytes, ext)) = pdf_image_bytes(doc, stream) else {
                    continue;
                };
                let corners = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)];
                let mut xs = [0.0f64; 4];
                let mut ys = [0.0f64; 4];
                for (i, (x, y)) in corners.iter().enumerate() {
                    xs[i] = ctm[0] * x + ctm[2] * y + ctm[4];
                    ys[i] = ctm[1] * x + ctm[3] * y + ctm[5];
                }
                let minx = xs.iter().cloned().fold(f64::INFINITY, f64::min);
                let maxx = xs.iter().cloned().fold(f64::NEG_INFINITY, f64::max);
                let miny = ys.iter().cloned().fold(f64::INFINITY, f64::min);
                let maxy = ys.iter().cloned().fold(f64::NEG_INFINITY, f64::max);
                let w = (maxx - minx).abs();
                let h = (maxy - miny).abs();
                if w < 1.0 || h < 1.0 || w > 20000.0 || h > 20000.0 {
                    continue;
                }
                out.push(EmbeddedImage {
                    bytes,
                    ext,
                    x: minx - llx,
                    y: ury - maxy,
                    w,
                    h,
                });
            }
            _ => {}
        }
    }
    out
}

struct LayoutLine {
    text: String,
    x0: f64,
    x1: f64,
    y: f64,
    size: f64,
}

#[derive(Clone)]
struct LayoutPara {
    text: String,
    x0: f64,
    x1: f64,
    y: f64,
    last_y: f64,
    last_x0: f64,
    size: f64,
    centered: bool,
}

/// Groups words into visual line fragments: words on the same baseline, split
/// wherever a wide horizontal gap (a column gutter or table cell gap) occurs.
fn visual_fragments<'a>(words: &[&'a EditableWord]) -> Vec<Vec<&'a EditableWord>> {
    let mut sorted: Vec<&EditableWord> = words.to_vec();
    sorted.sort_by(|a, b| {
        a.y.partial_cmp(&b.y)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then(a.x0.partial_cmp(&b.x0).unwrap_or(std::cmp::Ordering::Equal))
    });
    let mut bands: Vec<Vec<&EditableWord>> = Vec::new();
    let mut band_y: Vec<f64> = Vec::new();
    for w in sorted {
        let joined = band_y
            .last()
            .map(|&y| (w.y - y).abs() <= w.size.max(8.0) * 0.45)
            .unwrap_or(false);
        if joined {
            if let Some(b) = bands.last_mut() {
                b.push(w);
            }
        } else {
            band_y.push(w.y);
            bands.push(vec![w]);
        }
    }
    let mut frags: Vec<Vec<&EditableWord>> = Vec::new();
    for mut band in bands {
        band.sort_by(|a, b| a.x0.partial_cmp(&b.x0).unwrap_or(std::cmp::Ordering::Equal));
        let mut cur: Vec<&EditableWord> = Vec::new();
        let mut cur_x1 = f64::NEG_INFINITY;
        for w in band {
            if let Some(&prev) = cur.last() {
                let limit = (prev.size.max(w.size) * 1.25).max(9.0);
                if w.x0 - cur_x1 > limit {
                    frags.push(std::mem::take(&mut cur));
                    cur_x1 = f64::NEG_INFINITY;
                }
            }
            cur_x1 = cur_x1.max(w.x1);
            cur.push(w);
        }
        if !cur.is_empty() {
            frags.push(cur);
        }
    }
    frags
}

/// Finds a vertical gutter that most visual lines do not cross, splits the
/// page into left/right column blocks (recursing for 3+ columns), and returns
/// them in reading order: full-width lines above the columns, columns
/// left-to-right, full-width lines below. A single-column page has no such
/// gutter and comes back as one block.
fn split_column_blocks<'a>(words: &[&'a EditableWord], page_w: f64) -> Vec<Vec<&'a EditableWord>> {
    if words.len() < 16 {
        return vec![words.to_vec()];
    }
    let bands = visual_fragments(words);
    let n = bands.len();
    if n < 8 {
        return vec![words.to_vec()];
    }
    let minx = words.iter().map(|w| w.x0).fold(f64::INFINITY, f64::min);
    let maxx = words.iter().map(|w| w.x1).fold(f64::NEG_INFINITY, f64::max);
    let span = (maxx - minx).max(1.0);
    let mut best: Option<(f64, usize, usize, usize)> = None;
    let mut g = minx + span * 0.15;
    let limit = minx + span * 0.85;
    while g <= limit {
        let (mut left, mut right, mut cross) = (0usize, 0usize, 0usize);
        for band in &bands {
            let bx0 = band.iter().map(|w| w.x0).fold(f64::INFINITY, f64::min);
            let bx1 = band.iter().map(|w| w.x1).fold(f64::NEG_INFINITY, f64::max);
            if bx1 <= g + 3.0 {
                left += 1;
            } else if bx0 >= g - 3.0 {
                right += 1;
            } else {
                cross += 1;
            }
        }
        // At least three lines each side and no more than a quarter of lines
        // crossing (headers, titles, footers, full-width paragraphs).
        if left >= 3 && right >= 3 && cross * 4 <= n {
            let better = match best {
                None => true,
                Some((_, bl, br, bc)) => {
                    cross < bc || (cross == bc && left + right > bl + br)
                }
            };
            if better {
                best = Some((g, left, right, cross));
            }
        }
        g += 3.0;
    }
    let Some((gutter, _, _, _)) = best else {
        return vec![words.to_vec()];
    };
    #[derive(Clone, Copy)]
    enum Side {
        Left,
        Right,
        Cross,
    }
    let mut sides: Vec<Side> = Vec::with_capacity(n);
    let mut col_top = f64::INFINITY;
    for band in &bands {
        let bx0 = band.iter().map(|w| w.x0).fold(f64::INFINITY, f64::min);
        let bx1 = band.iter().map(|w| w.x1).fold(f64::NEG_INFINITY, f64::max);
        let side = if bx1 <= gutter + 3.0 {
            Side::Left
        } else if bx0 >= gutter - 3.0 {
            Side::Right
        } else {
            Side::Cross
        };
        if matches!(side, Side::Left | Side::Right) {
            let y = band.iter().map(|w| w.y).sum::<f64>() / band.len() as f64;
            col_top = col_top.min(y);
        }
        sides.push(side);
    }
    let mut top = Vec::new();
    let mut left = Vec::new();
    let mut right = Vec::new();
    let mut bottom = Vec::new();
    for (band, side) in bands.iter().zip(&sides) {
        match side {
            Side::Left => left.extend(band.iter().copied()),
            Side::Right => right.extend(band.iter().copied()),
            Side::Cross => {
                let y = band.iter().map(|w| w.y).sum::<f64>() / band.len() as f64;
                if y < col_top {
                    top.extend(band.iter().copied());
                } else {
                    bottom.extend(band.iter().copied());
                }
            }
        }
    }
    let mut blocks = Vec::new();
    if !top.is_empty() {
        blocks.push(top);
    }
    blocks.extend(split_column_blocks(&left, page_w));
    blocks.extend(split_column_blocks(&right, page_w));
    if !bottom.is_empty() {
        blocks.push(bottom);
    }
    blocks
}

fn lines_from_words(words: &[&EditableWord]) -> Vec<LayoutLine> {
    let mut sorted: Vec<&EditableWord> = words.to_vec();
    sorted.sort_by(|a, b| {
        a.y.partial_cmp(&b.y)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then(a.x0.partial_cmp(&b.x0).unwrap_or(std::cmp::Ordering::Equal))
    });
    let mut groups: Vec<Vec<&EditableWord>> = Vec::new();
    for w in sorted {
        let joined = groups
            .last()
            .map(|g| (w.y - g[0].y).abs() <= g[0].size.max(w.size) * 0.45)
            .unwrap_or(false);
        if joined {
            if let Some(g) = groups.last_mut() {
                g.push(w);
            }
        } else {
            groups.push(vec![w]);
        }
    }
    let mut lines = Vec::new();
    for mut g in groups {
        g.sort_by(|a, b| a.x0.partial_cmp(&b.x0).unwrap_or(std::cmp::Ordering::Equal));
        let mut text = String::new();
        let mut prev_x1: Option<f64> = None;
        let mut prev_size = g[0].size;
        let mut x0 = g[0].x0;
        let mut x1 = g[0].x1;
        for w in &g {
            let size = if w.size > 0.0 { w.size } else { 10.0 };
            if let Some(px1) = prev_x1 {
                let gap = w.x0 - px1;
                if gap > size.max(prev_size) * 0.22 && !text.ends_with(' ') && !w.text.starts_with(' ') {
                    text.push(' ');
                }
            }
            text.push_str(&w.text);
            prev_x1 = Some(w.x1.max(w.x0));
            prev_size = size;
            x1 = x1.max(w.x1);
            x0 = x0.min(w.x0);
        }
        let size = g.iter().map(|w| w.size).fold(0.0f64, f64::max).max(6.0);
        let y = g.iter().map(|w| w.y).sum::<f64>() / g.len() as f64;
        let t = text.split_whitespace().collect::<Vec<_>>().join(" ");
        if !t.is_empty() {
            lines.push(LayoutLine { text: t, x0, x1, y, size });
        }
    }
    lines.sort_by(|a, b| {
        a.y.partial_cmp(&b.y)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then(a.x0.partial_cmp(&b.x0).unwrap_or(std::cmp::Ordering::Equal))
    });
    lines
}

fn paragraphs_from_page(page: &EditablePage) -> Vec<LayoutPara> {
    let all: Vec<&EditableWord> = page.words.iter().collect();
    let mut paras: Vec<LayoutPara> = Vec::new();
    for block in split_column_blocks(&all, page.width) {
        let lines = lines_from_words(&block);
        let mut block_paras: Vec<LayoutPara> = Vec::new();
        for line in lines {
            let center_off = (line.x0 + line.x1) / 2.0 - page.width / 2.0;
            let is_centered = line.x0 > page.width * 0.10
                && center_off.abs() < 13.0
                && (line.x1 - line.x0) < page.width * 0.72;
            let mut merged = false;
            if let Some(prev) = block_paras.last_mut() {
                let size_close = (line.size - prev.size).abs() <= prev.size * 0.16;
                let shift = line.x0 - prev.last_x0;
                let left_close = shift.abs() <= 14.0;
                // A first-line indent (new paragraph in justified body text)
                // starts a new paragraph even when the line step is unchanged.
                let indented = shift >= line.size * 0.8;
                let step = line.y - prev.last_y;
                let step_ok = step > 0.0 && step <= prev.size * 1.65;
                if size_close && left_close && step_ok && !indented && !prev.centered && !is_centered {
                    if !prev.text.ends_with('-') {
                        prev.text.push(' ');
                    }
                    prev.text.push_str(&line.text);
                    prev.last_y = line.y;
                    prev.last_x0 = line.x0;
                    prev.x1 = prev.x1.max(line.x1);
                    merged = true;
                }
            }
            if !merged {
                block_paras.push(LayoutPara {
                    text: line.text,
                    x0: line.x0,
                    x1: line.x1,
                    y: line.y,
                    last_y: line.y,
                    last_x0: line.x0,
                    size: line.size,
                    centered: is_centered,
                });
            }
        }
        paras.extend(block_paras);
    }
    paras
}

/// Editable PDF → DOCX: decoded text laid out as real Word paragraphs and
/// runs (font size, indent, spacing, centred lines, multi-column split) with
/// embedded PDF images anchored at their original page positions. Falls back
/// to page pictures only when the PDF yields neither text nor images.
fn pdf_faithful_docx(bytes: &[u8]) -> Result<Vec<u8>, String> {
    let doc = lopdf::Document::load_mem(bytes).map_err(|e| format!("Could not read PDF: {e}"))?;
    let mut collector = EditableCollector::default();
    // A malformed glyph on one page should not discard the pages already
    // collected: keep whatever parsed, fall back to page pictures only when
    // nothing at all came out.
    let _ = pdf_extract::output_doc(&doc, &mut collector);
    let pages = std::mem::take(&mut collector.pages);
    if pages.is_empty() {
        return pdf_raster_docx(bytes);
    }
    let page_ids: Vec<lopdf::ObjectId> = doc.get_pages().values().cloned().collect();

    let mut media: Vec<(String, String, Vec<u8>)> = Vec::new();
    let mut rels: Vec<(String, String)> = Vec::new();
    let mut body = String::new();
    let mut next_rel = 1usize;
    let mut next_docpr = 1usize;
    let mut produced_any = false;

    for (i, page) in pages.iter().enumerate() {
        let page_id = page_ids.get(i).copied();
        let font = page_id
            .map(|id| page_font_family(&doc, id))
            .unwrap_or("Arial");
        let images = page_id
            .map(|id| page_embedded_images(&doc, id))
            .unwrap_or_default();
        let paras = paragraphs_from_page(page);
        let mut page_first = true;

        if !images.is_empty() {
            let mut anchors = String::new();
            for img in &images {
                let ext = img.ext;
                let file = format!("image{}.{ext}", media.len() + 1);
                let rid = format!("rId{next_rel}");
                next_rel += 1;
                rels.push((rid.clone(), format!("media/{file}")));
                media.push((file.clone(), ext.to_string(), img.bytes.clone()));
                let cx = (img.w * EMU_PER_PT).round() as i64;
                let cy = (img.h * EMU_PER_PT).round() as i64;
                let px = (img.x * EMU_PER_PT).round() as i64;
                let py = (img.y * EMU_PER_PT).round() as i64;
                let doc_pr = next_docpr;
                next_docpr += 1;
                let rel_height = 251658240u32 + doc_pr as u32;
                anchors.push_str(&format!(
                    "<w:r><w:drawing><wp:anchor distT=\"0\" distB=\"0\" distL=\"0\" distR=\"0\" simplePos=\"0\" relativeHeight=\"{rel_height}\" behindDoc=\"1\" locked=\"0\" layoutInCell=\"1\" allowOverlap=\"1\">\
                     <wp:simplePos x=\"0\" y=\"0\"/>\
                     <wp:positionH relativeFrom=\"page\"><wp:posOffset>{px}</wp:posOffset></wp:positionH>\
                     <wp:positionV relativeFrom=\"page\"><wp:posOffset>{py}</wp:posOffset></wp:positionV>\
                     <wp:extent cx=\"{cx}\" cy=\"{cy}\"/><wp:effectExtent l=\"0\" t=\"0\" r=\"0\" b=\"0\"/>\
                     <wp:wrapNone/><wp:docPr id=\"{doc_pr}\" name=\"Picture {doc_pr}\"/>\
                     <wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect=\"1\"/></wp:cNvGraphicFramePr>\
                     <a:graphic><a:graphicData uri=\"http://schemas.openxmlformats.org/drawingml/2006/picture\">\
                     <pic:pic><pic:nvPicPr><pic:cNvPr id=\"0\" name=\"{file}\"/><pic:cNvPicPr/></pic:nvPicPr>\
                     <pic:blipFill><a:blip r:embed=\"{rid}\"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>\
                     <pic:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"{cx}\" cy=\"{cy}\"/></a:xfrm>\
                     <a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>\
                     </wp:anchor></w:drawing></w:r>"
                ));
            }
            let brk = if i > 0 { "<w:pageBreakBefore/>" } else { "" };
            body.push_str(&format!(
                "<w:p><w:pPr>{brk}<w:spacing w:before=\"0\" w:after=\"0\" w:line=\"20\" w:lineRule=\"exact\"/><w:rPr><w:sz w:val=\"2\"/><w:szCs w:val=\"2\"/></w:rPr></w:pPr>{anchors}</w:p>"
            ));
            page_first = false;
            produced_any = true;
        }

        let mut prev_last_y: Option<(f64, f64)> = None;
        for para in &paras {
            let hp = ((para.size * 2.0).round() as i64).clamp(10, 400);
            let before_pt = match prev_last_y {
                Some((last_y, last_size)) => (para.y - last_y - last_size * 1.12).max(0.0),
                None => (para.y - TOP_MARGIN_PT).max(0.0),
            };
            let before_tw = (before_pt * TWIPS_PER_PT).round() as i64;
            let line_tw = ((para.size * 1.2) * TWIPS_PER_PT).round().max(240.0) as i64;
            let left_tw = if para.centered {
                0
            } else {
                ((para.x0 * TWIPS_PER_PT).round() as i64 - LEFT_MARGIN_TWIPS).max(0)
            };
            let brk = if page_first && i > 0 {
                "<w:pageBreakBefore/>"
            } else {
                ""
            };
            let jc = if para.centered {
                "<w:jc w:val=\"center\"/>"
            } else {
                ""
            };
            body.push_str(&format!(
                "<w:p><w:pPr>{brk}<w:spacing w:before=\"{before_tw}\" w:after=\"0\" w:line=\"{line_tw}\" w:lineRule=\"exact\"/><w:ind w:left=\"{left_tw}\" w:right=\"0\"/>{jc}\
                 <w:rPr><w:rFonts w:ascii=\"{font}\" w:hAnsi=\"{font}\" w:cs=\"{font}\"/><w:sz w:val=\"{hp}\"/><w:szCs w:val=\"{hp}\"/></w:rPr></w:pPr>\
                 <w:r><w:rPr><w:rFonts w:ascii=\"{font}\" w:hAnsi=\"{font}\" w:cs=\"{font}\"/><w:sz w:val=\"{hp}\"/><w:szCs w:val=\"{hp}\"/></w:rPr>\
                 <w:t xml:space=\"preserve\">{}</w:t></w:r></w:p>",
                xml_escape(&para.text)
            ));
            page_first = false;
            prev_last_y = Some((para.last_y, para.size));
            produced_any = true;
        }
    }

    if !produced_any {
        return pdf_raster_docx(bytes);
    }

    let (page_w, page_h) = pages
        .first()
        .map(|p| {
            (
                (p.width * TWIPS_PER_PT).round() as i64,
                (p.height * TWIPS_PER_PT).round() as i64,
            )
        })
        .unwrap_or((12240, 15840));

    let document = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:document \
         xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\" \
         xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\" \
         xmlns:wp=\"http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing\" \
         xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" \
         xmlns:pic=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"><w:body>{body}\
         <w:sectPr><w:pgSz w:w=\"{page_w}\" w:h=\"{page_h}\"/>\
         <w:pgMar w:top=\"720\" w:right=\"720\" w:bottom=\"720\" w:left=\"720\" w:header=\"720\" w:footer=\"720\" w:gutter=\"0\"/>\
         </w:sectPr></w:body></w:document>"
    );

    let content_types = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Default Extension=\"png\" ContentType=\"image/png\"/><Default Extension=\"jpg\" ContentType=\"image/jpeg\"/><Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/></Types>";
    let root_rels = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"word/document.xml\"/></Relationships>";

    let mut doc_rels = String::from(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">",
    );
    for (rid, target) in &rels {
        doc_rels.push_str(&format!(
            "<Relationship Id=\"{rid}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/image\" Target=\"{target}\"/>"
        ));
    }
    doc_rels.push_str("</Relationships>");

    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let options = FileOptions::default().compression_method(CompressionMethod::Deflated);
    let mut write = |name: &str, data: &[u8]| -> Result<(), String> {
        zip.start_file(name, options)
            .map_err(|e| format!("Could not build .docx: {e}"))?;
        zip.write_all(data)
            .map_err(|e| format!("Could not build .docx: {e}"))
    };
    write("[Content_Types].xml", content_types.as_bytes())?;
    write("_rels/.rels", root_rels.as_bytes())?;
    write("word/document.xml", document.as_bytes())?;
    write("word/_rels/document.xml.rels", doc_rels.as_bytes())?;
    for (file, _ext, data) in &media {
        write(&format!("word/media/{file}"), data)?;
    }
    let cursor = zip.finish().map_err(|e| format!("Could not finish .docx: {e}"))?;
    Ok(cursor.into_inner())
}

/// Page-picture DOCX fallback (scanned PDFs with no decodable text/images):
/// every page rendered at 192 DPI and placed full-page at native size.
fn pdf_raster_docx(bytes: &[u8]) -> Result<Vec<u8>, String> {
    use super::convert_extra::pdf_render_pages_sized;

    let pages = pdf_render_pages_sized(bytes, "png", 2.0, 500)?;
    if pages.is_empty() {
        return Err("PDF has no pages.".into());
    }
    let first = &pages[0];
    let (page_w, page_h) = (first.width_twips, first.height_twips);

    let mut body = String::with_capacity(pages.len() * 1400);
    for (i, page) in pages.iter().enumerate() {
        let n = i + 1;
        let cx = page.width_twips as i64 * 635;
        let cy = page.height_twips as i64 * 635;
        let line = page.height_twips;
        body.push_str("<w:p><w:pPr>");
        if i > 0 {
            body.push_str("<w:pageBreakBefore/>");
        }
        body.push_str(&format!(
            "<w:spacing w:before=\"0\" w:after=\"0\" w:line=\"{line}\" w:lineRule=\"exact\"/>\
             <w:rPr><w:sz w:val=\"2\"/><w:szCs w:val=\"2\"/></w:rPr></w:pPr><w:r><w:drawing>\
             <wp:inline distT=\"0\" distB=\"0\" distL=\"0\" distR=\"0\">\
             <wp:extent cx=\"{cx}\" cy=\"{cy}\"/><wp:effectExtent l=\"0\" t=\"0\" r=\"0\" b=\"0\"/>\
             <wp:docPr id=\"{n}\" name=\"Page {n}\"/><wp:cNvGraphicFramePr>\
             <a:graphicFrameLocks noChangeAspect=\"1\"/></wp:cNvGraphicFramePr>\
             <a:graphic><a:graphicData uri=\"http://schemas.openxmlformats.org/drawingml/2006/picture\">\
             <pic:pic><pic:nvPicPr><pic:cNvPr id=\"0\" name=\"page{n}.png\"/><pic:cNvPicPr/></pic:nvPicPr>\
             <pic:blipFill><a:blip r:embed=\"rId{n}\"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>\
             <pic:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"{cx}\" cy=\"{cy}\"/></a:xfrm>\
             <a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>\
             </a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>"
        ));
    }

    let document = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:document \
         xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\" \
         xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\" \
         xmlns:wp=\"http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing\" \
         xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" \
         xmlns:pic=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"><w:body>{body}\
         <w:sectPr><w:pgSz w:w=\"{page_w}\" w:h=\"{page_h}\"/>\
         <w:pgMar w:top=\"0\" w:right=\"0\" w:bottom=\"0\" w:left=\"0\" w:header=\"0\" w:footer=\"0\" w:gutter=\"0\"/>\
         </w:sectPr></w:body></w:document>"
    );

    let content_types = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Default Extension=\"png\" ContentType=\"image/png\"/><Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/></Types>";
    let root_rels = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"word/document.xml\"/></Relationships>";

    let mut doc_rels = String::from(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">",
    );
    for n in 1..=pages.len() {
        doc_rels.push_str(&format!(
            "<Relationship Id=\"rId{n}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/image\" Target=\"media/page{n}.png\"/>"
        ));
    }
    doc_rels.push_str("</Relationships>");

    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let options = FileOptions::default().compression_method(CompressionMethod::Deflated);
    let mut write = |name: &str, data: &[u8]| -> Result<(), String> {
        zip.start_file(name, options)
            .map_err(|e| format!("Could not build .docx: {e}"))?;
        zip.write_all(data)
            .map_err(|e| format!("Could not build .docx: {e}"))
    };
    write("[Content_Types].xml", content_types.as_bytes())?;
    write("_rels/.rels", root_rels.as_bytes())?;
    write("word/document.xml", document.as_bytes())?;
    write("word/_rels/document.xml.rels", doc_rels.as_bytes())?;
    for (i, page) in pages.iter().enumerate() {
        write(&format!("word/media/page{}.png", i + 1), &page.bytes)?;
    }
    let cursor = zip.finish().map_err(|e| format!("Could not finish .docx: {e}"))?;
    Ok(cursor.into_inner())
}

fn docx_blocks(bytes: &[u8]) -> Result<Vec<(String, bool)>, String> {
    let mut archive = ZipArchive::new(Cursor::new(bytes)).map_err(|e| format!("Not a valid .docx file: {e}"))?;
    let mut xml = String::new();
    archive
        .by_name("word/document.xml")
        .map_err(|_| "This .docx has no document body.".to_string())?
        .read_to_string(&mut xml)
        .map_err(|e| format!("Could not read .docx: {e}"))?;
    Ok(parse_docx_xml(&xml))
}

fn parse_docx_xml(xml: &str) -> Vec<(String, bool)> {
    let mut blocks = Vec::new();
    let mut cursor = 0usize;
    while let Some(rel) = xml[cursor..].find("<w:p") {
        let start = cursor + rel;
        let after = xml.as_bytes().get(start + 4).copied();
        if !matches!(after, Some(b'>') | Some(b'/') | Some(b' ') | Some(b'\t') | Some(b'\n') | Some(b'\r')) {
            cursor = start + 4;
            continue;
        }
        let Some(open_end_rel) = xml[start..].find('>') else { break };
        let open_end = start + open_end_rel;
        if after == Some(b'/') || xml.as_bytes().get(open_end - 1) == Some(&b'/') {
            blocks.push((String::new(), false));
            cursor = open_end + 1;
            continue;
        }
        let Some(close_rel) = xml[open_end..].find("</w:p>") else { break };
        let close = open_end + close_rel;
        let inner = &xml[open_end + 1..close];
        let heading = inner.contains("w:pStyle") && inner.contains("Heading")
            || inner.contains("w:outlineLvl");
        let mut text = String::new();
        let mut i = 0usize;
        let b = inner.as_bytes();
        while i < b.len() {
            if b[i] == b'<' {
                if inner[i..].starts_with("<w:t")
                    && matches!(b.get(i + 4), Some(b'>') | Some(b' ') | Some(b'\t') | Some(b'\n') | Some(b'\r'))
                {
                    if let Some(gt_rel) = inner[i..].find('>') {
                        let gt = i + gt_rel;
                        if b.get(gt - 1) != Some(&b'/') {
                            let text_start = gt + 1;
                            if let Some(end_rel) = inner[text_start..].find("</w:t>") {
                                text.push_str(&unescape_xml(&inner[text_start..text_start + end_rel]));
                                i = text_start + end_rel + 6;
                                continue;
                            }
                        } else {
                            i = gt + 1;
                            continue;
                        }
                    }
                } else if inner[i..].starts_with("<w:tab") {
                    text.push('\t');
                } else if inner[i..].starts_with("<w:br") {
                    text.push('\n');
                }
            }
            i += 1;
        }
        blocks.push((text, heading));
        cursor = close + 6;
    }
    blocks
}

fn blocks_to_text(blocks: &[(String, bool)]) -> String {
    blocks
        .iter()
        .map(|(line, _)| line.as_str())
        .collect::<Vec<_>>()
        .join("\n")
}

// ---------------------------------------------------------------------------
// Text, Markdown, HTML, CSV, JSON
// ---------------------------------------------------------------------------

fn strip_md_inline(line: &str) -> String {
    let mut out = String::with_capacity(line.len());
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '`' | '*' | '_' => {}
            '!' if chars.peek() == Some(&'[') => {}
            '[' => {
                let mut label = String::new();
                let mut closed = false;
                for n in chars.by_ref() {
                    if n == ']' {
                        closed = true;
                        break;
                    }
                    label.push(n);
                }
                if closed && chars.peek() == Some(&'(') {
                    for n in chars.by_ref() {
                        if n == ')' {
                            break;
                        }
                    }
                }
                out.push_str(&label);
            }
            _ => out.push(c),
        }
    }
    out
}

fn text_blocks(text: &str, markdown: bool) -> Vec<(String, bool)> {
    let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
    normalized
        .lines()
        .map(|line| {
            let raw = line.trim_end();
            if !markdown {
                return (raw.to_string(), false);
            }
            let trimmed = raw.trim_start();
            for (prefix, _) in [("### ", true), ("## ", true), ("# ", true)] {
                if let Some(rest) = trimmed.strip_prefix(prefix) {
                    return (strip_md_inline(rest.trim()), true);
                }
            }
            let mut cleaned = trimmed;
            for prefix in ["> ", "- ", "* ", "+ "] {
                if let Some(rest) = cleaned.strip_prefix(prefix) {
                    cleaned = rest;
                    break;
                }
            }
            (strip_md_inline(cleaned), false)
        })
        .collect()
}

fn text_to_html(text: &str) -> String {
    let mut out = String::from("<!doctype html><html><head><meta charset=\"utf-8\"></head><body>");
    for line in text.replace("\r\n", "\n").replace('\r', "\n").lines() {
        if line.trim().is_empty() {
            continue;
        }
        out.push_str("<p>");
        out.push_str(&xml_escape(line));
        out.push_str("</p>");
    }
    out.push_str("</body></html>");
    out
}

fn md_inline_html(line: &str) -> String {
    let escaped = xml_escape(line);
    let mut out = String::new();
    let mut rest = escaped.as_str();
    while !rest.is_empty() {
        if let Some(start) = rest.find("**") {
            if let Some(end_rel) = rest[start + 2..].find("**") {
                out.push_str(&rest[..start]);
                out.push_str("<strong>");
                out.push_str(&rest[start + 2..start + 2 + end_rel]);
                out.push_str("</strong>");
                rest = &rest[start + 2 + end_rel + 2..];
                continue;
            }
        }
        if let Some(start) = rest.find('`') {
            if let Some(end_rel) = rest[start + 1..].find('`') {
                out.push_str(&rest[..start]);
                out.push_str("<code>");
                out.push_str(&rest[start + 1..start + 1 + end_rel]);
                out.push_str("</code>");
                rest = &rest[start + 1 + end_rel + 1..];
                continue;
            }
        }
        out.push_str(rest);
        break;
    }
    out
}

fn md_to_html(text: &str) -> String {
    let mut out = String::from("<!doctype html><html><head><meta charset=\"utf-8\"></head><body>");
    let mut in_list = false;
    for line in text.replace("\r\n", "\n").replace('\r', "\n").lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            if in_list {
                out.push_str("</ul>");
                in_list = false;
            }
            continue;
        }
        let mut heading = None;
        for (prefix, tag) in [("### ", "h3"), ("## ", "h2"), ("# ", "h1")] {
            if let Some(rest) = trimmed.strip_prefix(prefix) {
                heading = Some((tag, rest));
                break;
            }
        }
        if let Some((tag, rest)) = heading {
            if in_list {
                out.push_str("</ul>");
                in_list = false;
            }
            out.push_str(&format!("<{tag}>{}</{tag}>", md_inline_html(rest)));
        } else if let Some(rest) = trimmed.strip_prefix("- ").or_else(|| trimmed.strip_prefix("* ")) {
            if !in_list {
                out.push_str("<ul>");
                in_list = true;
            }
            out.push_str(&format!("<li>{}</li>", md_inline_html(rest)));
        } else {
            if in_list {
                out.push_str("</ul>");
                in_list = false;
            }
            out.push_str(&format!("<p>{}</p>", md_inline_html(trimmed)));
        }
    }
    if in_list {
        out.push_str("</ul>");
    }
    out.push_str("</body></html>");
    out
}

fn remove_tag_block(html: &str, tag: &str) -> String {
    let lower = html.to_ascii_lowercase();
    let open = format!("<{tag}");
    let close = format!("</{tag}>");
    let mut out = String::with_capacity(html.len());
    let mut cursor = 0usize;
    while let Some(rel) = lower[cursor..].find(&open) {
        let start = cursor + rel;
        out.push_str(&html[cursor..start]);
        let Some(end_rel) = lower[start..].find(&close) else {
            return out;
        };
        cursor = start + end_rel + close.len();
    }
    out.push_str(&html[cursor..]);
    out
}

pub(crate) fn html_to_text(html: &str) -> String {
    let mut cleaned = remove_tag_block(html, "script");
    cleaned = remove_tag_block(&cleaned, "style");
    let lower = cleaned.to_ascii_lowercase();
    let mut with_breaks = String::with_capacity(cleaned.len());
    let mut i = 0usize;
    while i < cleaned.len() {
        if cleaned.as_bytes()[i] == b'<' {
            if let Some(end_rel) = cleaned[i..].find('>') {
                let tag = &lower[i..i + end_rel + 1];
                if tag.starts_with("<br") || tag.starts_with("</p") || tag.starts_with("</div")
                    || tag.starts_with("</li") || tag.starts_with("</tr") || tag.starts_with("</h")
                {
                    with_breaks.push('\n');
                }
                i += end_rel + 1;
                continue;
            }
        }
        let ch = cleaned[i..].chars().next().unwrap();
        with_breaks.push(ch);
        i += ch.len_utf8();
    }
    let decoded = unescape_xml(&with_breaks);
    let mut out = String::new();
    let mut blank = 0;
    for line in decoded.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            blank += 1;
            if blank <= 1 && !out.is_empty() {
                out.push('\n');
            }
        } else {
            blank = 0;
            if !out.is_empty() && !out.ends_with('\n') {
                out.push('\n');
            }
            out.push_str(trimmed);
        }
    }
    out.trim().to_string()
}

fn parse_csv(text: &str) -> Vec<Vec<String>> {
    let mut rows: Vec<Vec<String>> = Vec::new();
    let mut row: Vec<String> = Vec::new();
    let mut field = String::new();
    let mut in_quotes = false;
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if in_quotes {
            if c == '"' {
                if chars.peek() == Some(&'"') {
                    chars.next();
                    field.push('"');
                } else {
                    in_quotes = false;
                }
            } else {
                field.push(c);
            }
        } else {
            match c {
                '"' => in_quotes = true,
                ',' => row.push(std::mem::take(&mut field)),
                '\r' => {
                    if chars.peek() == Some(&'\n') {
                        chars.next();
                    }
                    row.push(std::mem::take(&mut field));
                    rows.push(std::mem::take(&mut row));
                }
                '\n' => {
                    row.push(std::mem::take(&mut field));
                    rows.push(std::mem::take(&mut row));
                }
                _ => field.push(c),
            }
        }
    }
    if !field.is_empty() || !row.is_empty() {
        row.push(field);
        rows.push(row);
    }
    rows.retain(|r| !(r.len() == 1 && r[0].trim().is_empty()));
    rows
}

fn csv_to_json(text: &str) -> Result<String, String> {
    let rows = parse_csv(text);
    if rows.is_empty() {
        return Err("CSV is empty.".into());
    }
    let headers = rows[0].clone();
    let mut items = Vec::new();
    for row in rows.iter().skip(1) {
        let mut map = Map::new();
        for (i, header) in headers.iter().enumerate() {
            map.insert(
                if header.is_empty() { format!("column_{}", i + 1) } else { header.clone() },
                Value::String(row.get(i).cloned().unwrap_or_default()),
            );
        }
        items.push(Value::Object(map));
    }
    serde_json::to_string_pretty(&Value::Array(items)).map_err(|e| format!("Could not encode JSON: {e}"))
}

fn csv_escape(field: &str) -> String {
    if field.contains(',') || field.contains('"') || field.contains('\n') || field.contains('\r') {
        format!("\"{}\"", field.replace('"', "\"\""))
    } else {
        field.to_string()
    }
}

fn json_to_csv(text: &str) -> Result<String, String> {
    let value: Value = serde_json::from_str(text).map_err(|e| format!("Invalid JSON: {e}"))?;
    let Value::Array(items) = value else {
        return Err("JSON must be an array of objects or arrays to convert to CSV.".into());
    };
    if items.is_empty() {
        return Ok(String::new());
    }
    let mut out = String::new();
    if items.iter().all(|item| item.is_object()) {
        let mut headers: Vec<String> = Vec::new();
        for item in &items {
            if let Value::Object(map) = item {
                for key in map.keys() {
                    if !headers.contains(key) {
                        headers.push(key.clone());
                    }
                }
            }
        }
        out.push_str(&headers.iter().map(|h| csv_escape(h)).collect::<Vec<_>>().join(","));
        out.push('\n');
        for item in &items {
            let map = item.as_object().unwrap();
            let row: Vec<String> = headers
                .iter()
                .map(|h| match map.get(h) {
                    Some(Value::String(s)) => csv_escape(s),
                    Some(Value::Null) | None => String::new(),
                    Some(other) => csv_escape(&other.to_string()),
                })
                .collect();
            out.push_str(&row.join(","));
            out.push('\n');
        }
    } else if items.iter().all(|item| item.is_array()) {
        for item in &items {
            let row: Vec<String> = item
                .as_array()
                .unwrap()
                .iter()
                .map(|v| match v {
                    Value::String(s) => csv_escape(s),
                    other => csv_escape(&other.to_string()),
                })
                .collect();
            out.push_str(&row.join(","));
            out.push('\n');
        }
    } else {
        return Err("JSON array must contain objects or arrays to convert to CSV.".into());
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pdf_writer_roundtrips_through_extractor() {
        let blocks = vec![
            ("Quarterly Report".to_string(), true),
            ("Revenue grew by twelve percent this quarter.".to_string(), false),
            (String::new(), false),
            ("Second paragraph with (parentheses) and a backslash \\.".to_string(), false),
        ];
        let pdf = build_pdf(&blocks);
        assert!(pdf.starts_with(b"%PDF-1.4"));
        let text = pdf_extract::extract_text_from_mem(&pdf).expect("extract");
        assert!(text.contains("Quarterly Report"));
        assert!(text.contains("twelve percent"));
    }

    #[test]
    fn docx_roundtrips_through_reader() {
        let blocks = vec![
            ("Title & <stuff>".to_string(), true),
            ("Body line one".to_string(), false),
            (String::new(), false),
            ("Body line two".to_string(), false),
        ];
        let docx = docx_bytes(&blocks).expect("docx");
        let parsed = docx_blocks(&docx).expect("parse");
        assert_eq!(parsed, blocks);
    }

    #[test]
    fn csv_and_json_convert_both_ways() {
        let csv = "name,note\nAda,\"hello, world\"\nGrace,\"line \"\"quoted\"\"\"\n";
        let json = convert_bytes("csv", "json", csv.as_bytes()).expect("csv->json");
        let text = String::from_utf8(json).unwrap();
        assert!(text.contains("\"name\": \"Ada\""));
        assert!(text.contains("hello, world"));
        let back = convert_bytes("json", "csv", text.as_bytes()).expect("json->csv");
        let back_text = String::from_utf8(back).unwrap();
        assert!(back_text.contains("name,note"));
        assert!(back_text.contains("\"hello, world\""));
    }

    #[test]
    fn image_png_converts_to_jpg_and_webp() {
        let img = image::RgbaImage::from_pixel(4, 4, image::Rgba([200, 40, 80, 255]));
        let mut png = Cursor::new(Vec::new());
        DynamicImage::ImageRgba8(img).write_to(&mut png, ImageFormat::Png).unwrap();
        let png = png.into_inner();
        let jpg = convert_bytes("png", "jpg", &png).expect("png->jpg");
        assert_eq!(image::guess_format(&jpg).unwrap(), ImageFormat::Jpeg);
        let webp = convert_bytes("png", "webp", &png).expect("png->webp");
        assert_eq!(image::guess_format(&webp).unwrap(), ImageFormat::WebP);
    }

    #[test]
    fn markdown_and_html_convert() {
        let md = "# Heading\n\nSome **bold** text.\n\n- one\n- two\n";
        let html = String::from_utf8(convert_bytes("md", "html", md.as_bytes()).unwrap()).unwrap();
        assert!(html.contains("<h1>Heading</h1>"));
        assert!(html.contains("<strong>bold</strong>"));
        assert!(html.contains("<li>one</li>"));
        let text = String::from_utf8(convert_bytes("html", "txt", html.as_bytes()).unwrap()).unwrap();
        assert!(text.contains("Heading"));
        assert!(text.contains("Some bold text."));
        assert!(!text.contains('<'));
    }

    #[test]
    fn txt_converts_to_pdf_and_docx() {
        let pdf = convert_bytes("txt", "pdf", b"Hello shelf").unwrap();
        assert!(pdf.starts_with(b"%PDF-1.4"));
        let docx = convert_bytes("txt", "docx", b"Hello shelf").unwrap();
        let parsed = docx_blocks(&docx).unwrap();
        assert_eq!(parsed, vec![("Hello shelf".to_string(), false)]);
    }

    #[test]
    fn bom_text_does_not_leak_into_outputs() {
        let mut md = vec![0xEF, 0xBB, 0xBF];
        md.extend_from_slice(b"# Heading\n\nBody");
        let html = String::from_utf8(convert_bytes("md", "html", &md).unwrap()).unwrap();
        assert!(html.contains("<h1>Heading</h1>"));
        assert!(!html.contains('\u{feff}'));

        let mut csv = vec![0xEF, 0xBB, 0xBF];
        csv.extend_from_slice(b"name,note\nAda,hi\n");
        let json = String::from_utf8(convert_bytes("csv", "json", &csv).unwrap()).unwrap();
        assert!(json.contains("\"name\""));

        let mut utf16 = vec![0xFF, 0xFE];
        for unit in "Hello shelf".encode_utf16() {
            utf16.extend_from_slice(&unit.to_le_bytes());
        }
        let txt = String::from_utf8(convert_bytes("txt", "html", &utf16).unwrap()).unwrap();
        assert!(txt.contains("<p>Hello shelf</p>"));
    }
}
