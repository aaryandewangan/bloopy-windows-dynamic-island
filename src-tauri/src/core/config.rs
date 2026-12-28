//! Island layout constants and persistent user settings.
//!
//! All layout values are logical (DPI-independent) pixels. The frontend mirrors
//! these numbers as CSS custom properties in `src/styles/global.css`; both sides
//! are driven by this module so the window and the pill it draws stay aligned.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;
use tauri::Manager;

use super::ics_url::normalize_ics_url;

/// Labels of the island window declared in `tauri.conf.json`.
pub const ISLAND_LABEL: &str = "island";

/// Default (hovered/expanded-content) compact pill width.
pub const COMPACT_PILL_WIDTH: f64 = 330.0;
/// The "mini" compact pill for Top Notch is the eyes-only strip. Mirrored in
/// `src/bloop/BloopIsland.tsx` as `MINI_WIDTH/HEIGHT`.
pub const COMPACT_MINI_WIDTH: f64 = 128.0;
pub const COMPACT_MINI_HEIGHT: f64 = 32.0;
/// The Rounded look rests as a low eyes-only strip. Mirrored in
/// `src/bloop/BloopIsland.tsx` as `ROUNDED_MINI_WIDTH/HEIGHT`.
pub const COMPACT_ROUNDED_MINI_WIDTH: f64 = 128.0;
pub const COMPACT_ROUNDED_MINI_HEIGHT: f64 = 22.0;
/// The compact pill stretches with its content; these are its logical bounds.
/// The floor is the smaller (Rounded) mini so the window can shrink to it.
pub const COMPACT_MIN_PILL_WIDTH: f64 = COMPACT_ROUNDED_MINI_WIDTH;
pub const COMPACT_MAX_PILL_WIDTH: f64 = 620.0;
pub const COMPACT_PILL_HEIGHT: f64 = 46.0;

/// Clamps a requested compact pill width (NaN falls back to the minimum).
pub fn clamp_compact_pill_width(width: f64) -> f64 {
    if !width.is_finite() {
        return COMPACT_MIN_PILL_WIDTH;
    }
    width.clamp(COMPACT_MIN_PILL_WIDTH, COMPACT_MAX_PILL_WIDTH)
}

/// Clamps a requested compact pill height (NaN falls back to the full pill).
pub fn clamp_compact_pill_height(height: f64) -> f64 {
    if !height.is_finite() {
        return COMPACT_PILL_HEIGHT;
    }
    height.clamp(COMPACT_ROUNDED_MINI_HEIGHT, COMPACT_PILL_HEIGHT)
}

/// Visible logical size of the compact pill (width, height). The frontend
/// measures it from the current compact content (mini Bloop, hovered pill or
/// game HUD) and the window tweens to match.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CompactSize {
    pub width: f64,
    pub height: f64,
}

impl CompactSize {
    /// Just Bloop: the resting minimized state for the Top Notch look.
    pub const MINI: Self = Self {
        width: COMPACT_MINI_WIDTH,
        height: COMPACT_MINI_HEIGHT,
    };
    /// Rounded look resting state: a tiny eyes-only pill.
    pub const ROUNDED_MINI: Self = Self {
        width: COMPACT_ROUNDED_MINI_WIDTH,
        height: COMPACT_ROUNDED_MINI_HEIGHT,
    };
    /// The standard full-width compact pill.
    pub const DEFAULT: Self = Self {
        width: COMPACT_PILL_WIDTH,
        height: COMPACT_PILL_HEIGHT,
    };

    pub fn clamped(self) -> Self {
        Self {
            width: clamp_compact_pill_width(self.width),
            height: clamp_compact_pill_height(self.height),
        }
    }

    /// Logical size of the OS window that wraps this pill: transparent margin
    /// on the left, right and bottom (the top edge is flush with the screen).
    pub const fn window_size(self) -> (f64, f64) {
        (
            self.width + WINDOW_PADDING * 2.0,
            self.height + WINDOW_PADDING,
        )
    }
}
pub const EXPANDED_PILL_WIDTH: f64 = 760.0;
pub const EXPANDED_PILL_HEIGHT: f64 = 420.0;

/// Transparent margin on the left, right and bottom of the pill so shadows have
/// room to render. The top edge has no padding: the island hangs flush from
/// the top of the screen.
pub const WINDOW_PADDING: f64 = 10.0;
/// Gap between the top of the monitor work area and the island; zero keeps it
/// flush with the top edge of the screen.
pub const TOP_MARGIN: f64 = 0.0;

/// Which shape the island currently has.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IslandMode {
    Compact,
    Expanded,
}

impl IslandMode {
    /// The mode matching the island's `expanded` flag.
    pub const fn from_expanded(expanded: bool) -> Self {
        if expanded {
            IslandMode::Expanded
        } else {
            IslandMode::Compact
        }
    }

    /// Logical size of the visible pill for this mode.
    pub const fn pill_size(self) -> (f64, f64) {
        match self {
            IslandMode::Compact => (COMPACT_PILL_WIDTH, COMPACT_PILL_HEIGHT),
            IslandMode::Expanded => (EXPANDED_PILL_WIDTH, EXPANDED_PILL_HEIGHT),
        }
    }

    /// Total logical size of the OS window (pill plus side/bottom padding).
    pub const fn window_size(self) -> (f64, f64) {
        let (w, h) = self.pill_size();
        (w + WINDOW_PADDING * 2.0, h + WINDOW_PADDING)
    }
}

// ---------------------------------------------------------------------------
// User settings
// ---------------------------------------------------------------------------

pub const DEFAULT_ACCENT: &str = "#B9F5D8";
pub const DEFAULT_WEATHER_UNIT: &str = "celsius";
pub const DEFAULT_SURFACE_STYLE: &str = "glass";
/// Interface shell: `veylit` (default) or `bloop`.
pub const DEFAULT_UI_STYLE: &str = "veylit";
pub const UI_STYLES: &[&str] = &["veylit", "bloop"];
/// Surface materials users can choose for the island.
pub const SURFACE_STYLES: &[&str] = &["glass", "matte", "clear", "midnight", "aurora"];
/// Stat ids shown in the compact game HUD.
pub const HUD_STATS: &[&str] = &["cpu", "gpu", "fps", "fps_low", "temp", "ram", "vram", "clock"];
pub const DEFAULT_HUD_STATS: &[&str] = &["fps", "temp", "ram", "vram", "clock"];
pub const MAX_HUD_STATS: usize = HUD_STATS.len();
/// Per-game HUD profiles saved by executable stem (`pathofexile2` -> stats).
pub const MAX_GAME_HUD_PROFILES: usize = 48;
pub const MAX_PROFILE_KEY_CHARS: usize = 64;
/// Lyrics timing offset bounds in milliseconds (positive delays lyrics).
pub const MAX_LYRICS_OFFSET_MS: i32 = 10_000;
pub const MAX_CALENDAR_NOTES: usize = 300;
pub const MAX_NOTE_CHARS: usize = 160;
/// Focus-finish sounds: synthesized choices plus an imported custom file.
pub const FOCUS_SOUND_CHOICES: &[&str] = &["chime", "bell", "warm", "digital", "custom"];
pub const DEFAULT_FOCUS_SOUND_CHOICE: &str = "chime";
/// File extensions accepted for a custom focus sound, mirrored on the frontend.
pub const FOCUS_SOUND_EXTENSIONS: &[&str] = &["mp3", "wav", "m4a", "ogg", "flac"];
/// Imported custom sound cap; the frontend rejects larger picks before upload.
pub const FOCUS_SOUND_MAX_BYTES: usize = 8 * 1024 * 1024;
pub const FOCUS_SOUND_NAME_MAX_CHARS: usize = 80;

/// Lowercase extension of a picked sound path when it is one of
/// [`FOCUS_SOUND_EXTENSIONS`]; `None` for anything else.
pub fn focus_sound_extension(file_name: &str) -> Option<String> {
    let base = file_name.rsplit(['/', '\\']).next().unwrap_or(file_name);
    let (_, ext) = base.rsplit_once('.')?;
    let ext = ext.trim().to_ascii_lowercase();
    if ext == "mpeg" {
        return Some("mp3".to_string());
    }
    FOCUS_SOUND_EXTENSIONS.contains(&ext.as_str()).then_some(ext)
}

/// Only names produced by the importer (`custom.<ext>`) are ever read back
/// from the focus-sounds directory, so a settings value can never point
/// outside it.
pub fn is_valid_focus_sound_file(file: &str) -> bool {
    let Some(ext) = file.strip_prefix("custom.") else {
        return false;
    };
    !ext.contains('.') && FOCUS_SOUND_EXTENSIONS.contains(&ext)
}

pub fn focus_sound_mime(file: &str) -> &'static str {
    match file.rsplit_once('.').map(|(_, ext)| ext) {
        Some("wav") => "audio/wav",
        Some("m4a") => "audio/mp4",
        Some("ogg") => "audio/ogg",
        Some("flac") => "audio/flac",
        _ => "audio/mpeg",
    }
}

/// A small locally stored calendar note (`YYYY-MM-DD` + text).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct CalendarNote {
    #[serde(default)]
    pub date: String,
    #[serde(default)]
    pub text: String,
}

// ---------------------------------------------------------------------------
// visi character settings
// ---------------------------------------------------------------------------

/// Heads shipped by visi-react 0.2.0.
pub const VISI_HEADS: &[&str] = &[
    "small", "capsule", "big", "block", "pebble", "drop", "dome", "loaf",
];
/// Bodies shipped by visi-react 0.2.0. Every head can sit on every body.
pub const VISI_BODIES: &[&str] = &[
    "mountain", "column", "square", "longneck", "slight", "shrug", "taper",
];
/// Feelings shipped by visi-react 0.2.0.
pub const VISI_FEELINGS: &[&str] = &[
    "calm",
    "warm",
    "curious",
    "unsure",
    "delighted",
    "startled",
    "angry",
    "deflated",
    "docile",
    "disdainful",
    "neutral",
];

pub const DEFAULT_VISI_HEAD: &str = "big";
pub const DEFAULT_VISI_BODY: &str = "slight";
pub const DEFAULT_VISI_RESTING_MOOD: &str = "calm";
pub const DEFAULT_VISI_SPIKINESS: f32 = 0.34;
pub const MAX_VISI_FEELING_COLOURS: usize = 6;

/// Everything the visi editor exposes, persisted with the other settings.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct VisiSettings {
    /// Head name from [`VISI_HEADS`] (default `big`, the sprout head).
    pub head: String,
    /// Body name from [`VISI_BODIES`] (default `slight`, the sprout body).
    pub body: String,
    /// Feeling the character returns to when a held feeling ends.
    pub resting_mood: String,
    /// How tall the spikes stand, 0 to 1.
    pub spikiness: f32,
    /// Whether working gathers the figure into the ball.
    pub ball_while_working: bool,
    /// Whether the head and eyes follow the pointer when no gaze target is set.
    pub follow_pointer: bool,
    /// Degrees every feeling's colours are turned round the colour wheel.
    pub colour_turn: f32,
    /// Hex tint blended into every colour; empty means no tint.
    pub colour_tint: String,
    /// Optional custom palettes per feeling (2 to 6 hex colours, crown to base).
    pub feeling_colours: BTreeMap<String, Vec<String>>,
}

impl Default for VisiSettings {
    fn default() -> Self {
        Self {
            head: DEFAULT_VISI_HEAD.to_string(),
            body: DEFAULT_VISI_BODY.to_string(),
            resting_mood: DEFAULT_VISI_RESTING_MOOD.to_string(),
            spikiness: DEFAULT_VISI_SPIKINESS,
            ball_while_working: false,
            follow_pointer: false,
            colour_turn: 0.0,
            colour_tint: String::new(),
            feeling_colours: BTreeMap::new(),
        }
    }
}

impl VisiSettings {
    /// Drops unknown heads, bodies, feelings and colours, and clamps numbers
    /// into visi's accepted ranges so the frontend can pass them straight to
    /// `createVisi` without throwing.
    pub fn sanitized(mut self) -> Self {
        let head = self.head.trim().to_ascii_lowercase();
        self.head = if VISI_HEADS.contains(&head.as_str()) {
            head
        } else {
            DEFAULT_VISI_HEAD.to_string()
        };
        let body = self.body.trim().to_ascii_lowercase();
        self.body = if VISI_BODIES.contains(&body.as_str()) {
            body
        } else {
            DEFAULT_VISI_BODY.to_string()
        };
        let mood = self.resting_mood.trim().to_ascii_lowercase();
        self.resting_mood = if VISI_FEELINGS.contains(&mood.as_str()) {
            mood
        } else {
            DEFAULT_VISI_RESTING_MOOD.to_string()
        };
        self.spikiness = if self.spikiness.is_finite() {
            self.spikiness.clamp(0.0, 1.0)
        } else {
            DEFAULT_VISI_SPIKINESS
        };
        self.colour_turn = if self.colour_turn.is_finite() {
            self.colour_turn.clamp(-180.0, 180.0)
        } else {
            0.0
        };
        let tint = self.colour_tint.trim().to_ascii_lowercase();
        self.colour_tint = if is_valid_hex_color(&tint) {
            tint
        } else {
            String::new()
        };
        self.feeling_colours = self
            .feeling_colours
            .into_iter()
            .filter_map(|(name, colours)| {
                let name = name.trim().to_ascii_lowercase();
                if !VISI_FEELINGS.contains(&name.as_str()) {
                    return None;
                }
                let colours: Vec<String> = colours
                    .into_iter()
                    .map(|colour| colour.trim().to_ascii_lowercase())
                    .filter(|colour| is_valid_hex_color(colour))
                    .take(MAX_VISI_FEELING_COLOURS)
                    .collect();
                if colours.len() < 2 {
                    return None;
                }
                Some((name, colours))
            })
            .collect();
        self
    }
}

/// User preferences persisted to `settings.json` in the app config directory.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct BloopSettings {
    /// Whether Bloop may perform spontaneous idle animations.
    pub spontaneous_enabled: bool,
    /// False until the first-run welcome has been finished or skipped.
    pub onboarding_completed: bool,
    /// Liveliness from 1 (calm, rare) to 5 (lively, frequent).
    pub frequency: u8,
    /// Blob body colour as `#RRGGBB`.
    pub accent: String,
    /// Optional launch-at-login preference (Run key or packaged StartupTask).
    pub launch_on_startup: bool,
    /// Let Bloop's pupils follow the mouse cursor across the screen.
    pub eye_tracking: bool,
    /// Show the live clock/date in the compact pill.
    pub compact_show_clock: bool,
    /// Show the current weather in the compact pill.
    pub compact_show_weather: bool,
    /// Lock the compact pill: clicking it does not expand Bloop, so it cannot
    /// be opened by accident (for example while playing a game). The padlock
    /// button on the pill unlocks it.
    pub compact_locked: bool,
    /// Keep the full compact pill visible instead of shrinking back to the
    /// mini Bloop-only state ("Stay visible" button on the pill).
    pub compact_pinned: bool,
    /// Pin the expanded Music view: losing window focus no longer collapses
    /// the panel while the song view is on screen.
    pub music_pinned: bool,
    /// Empty means "detect my city from my IP"; otherwise a city name.
    pub weather_location: String,
    /// `celsius` or `fahrenheit`.
    pub weather_unit: String,
    /// Local calendar notes, stored on this PC only.
    pub calendar_notes: Vec<CalendarNote>,
    /// Private ICS subscription link (Google Calendar "Secret address in iCal
    /// format", Outlook.com published calendar, ...). Empty means no calendar
    /// is connected. Stored locally and only ever fetched by the backend.
    pub calendar_ics_url: String,
    /// Raise an in-island reminder before calendar events start.
    pub calendar_reminders_enabled: bool,
    /// Minutes before an event starts that the reminder appears (1-120).
    pub calendar_reminder_minutes: u32,
    /// Surface material: `glass`, `matte`, `clear`, `midnight` or `aurora`.
    pub surface_style: String,
    /// Interface shell: `bloop` (default) or `veylit`.
    pub ui_style: String,
    /// Opacity of the island's background surface, 0.35 to 1.0.
    pub island_opacity: f32,
    /// Glass surface fill: 0.0 (transparent) to 1.0 (translucent).
    pub glass_translucency: f32,
    /// Custom hex colour for buttons and controls; empty uses `accent`.
    pub button_color: String,
    /// Custom hex colour for the island surface; empty uses `surface_style`.
    pub island_color: String,
    /// Global summon chord, canonical spelling (e.g. `Ctrl+Alt+Space`).
    /// Validated by `core::hotkey`; invalid values fall back to the default.
    pub hotkey: String,
    /// Physical x coordinate (px) of the point the island stays centered on.
    /// `None` anchors to the horizontal center of the primary monitor.
    pub island_anchor_x: Option<f64>,
    /// Physical y coordinate (px) of the island window's top edge.
    /// `None` anchors flush to the top of the work area.
    pub island_anchor_y: Option<f64>,
    /// Show the game HUD automatically whenever a game is detected.
    pub auto_game_hud: bool,
    /// Hide Bloop completely while a game is running; only the game overlay is
    /// shown. Bloop comes back when the game exits.
    pub game_hide_bloop: bool,
    /// Pin the game overlay in place: it cannot be dragged or expanded until
    /// it is unpinned.
    pub game_overlay_pinned: bool,
    /// Stat ids shown in the compact game HUD, in display order.
    pub game_hud_stats: Vec<String>,
    /// Per-game stat overrides keyed by executable stem (lowercase, no .exe).
    pub game_hud_profiles: BTreeMap<String, Vec<String>>,
    /// When a game is running, show the compact game HUD on that game's
    /// monitor instead of the island's normal position.
    pub game_overlay_follow_game: bool,
    /// Lyrics timing offset in milliseconds; positive values delay lyrics.
    pub lyrics_offset_ms: i32,
    /// visi character, resting mood, spikes, colours and follow settings.
    pub visi: VisiSettings,
    /// Pomodoro focus length in minutes (1-180).
    pub focus_minutes: u32,
    /// Short break length in minutes.
    pub short_break_minutes: u32,
    /// Long break length in minutes.
    pub long_break_minutes: u32,
    /// Play a sound when a timer phase finishes.
    pub focus_sound: bool,
    /// Which finish sound to play: a synthesized id or `custom`.
    pub focus_sound_choice: String,
    /// Imported file name under `<app data>/focus-sounds`, empty when none.
    pub focus_sound_custom_file: String,
    /// Original display name of the imported custom sound.
    pub focus_sound_custom_name: String,
}

impl Default for BloopSettings {
    fn default() -> Self {
        Self {
            spontaneous_enabled: true,
            onboarding_completed: false,
            frequency: 3,
            accent: DEFAULT_ACCENT.to_string(),
            launch_on_startup: false,
            eye_tracking: true,
            compact_show_clock: true,
            compact_show_weather: true,
            compact_locked: false,
            compact_pinned: false,
            music_pinned: false,
            weather_location: String::new(),
            weather_unit: DEFAULT_WEATHER_UNIT.to_string(),
            calendar_notes: Vec::new(),
            calendar_ics_url: String::new(),
            calendar_reminders_enabled: true,
            calendar_reminder_minutes: 10,
            surface_style: DEFAULT_SURFACE_STYLE.to_string(),
            ui_style: DEFAULT_UI_STYLE.to_string(),
            island_opacity: 1.0,
            glass_translucency: 1.0,
            button_color: String::new(),
            island_color: String::new(),
            hotkey: super::hotkey::DEFAULT_HOTKEY.to_string(),
            island_anchor_x: None,
            island_anchor_y: None,
            auto_game_hud: true,
            game_hide_bloop: false,
            game_overlay_pinned: false,
            game_hud_stats: DEFAULT_HUD_STATS.iter().map(|stat| stat.to_string()).collect(),
            game_hud_profiles: BTreeMap::new(),
            game_overlay_follow_game: true,
            lyrics_offset_ms: 0,
            visi: VisiSettings::default(),
            focus_minutes: 25,
            short_break_minutes: 5,
            long_break_minutes: 15,
            focus_sound: true,
            focus_sound_choice: DEFAULT_FOCUS_SOUND_CHOICE.to_string(),
            focus_sound_custom_file: String::new(),
            focus_sound_custom_name: String::new(),
        }
    }
}

impl BloopSettings {
    /// Clamps values into their valid ranges so corrupted or hand-edited
    /// settings can never break the behavior engine or the UI.
    pub fn sanitized(mut self) -> Self {
        self.focus_minutes = self.focus_minutes.clamp(1, 180);
        self.short_break_minutes = self.short_break_minutes.clamp(1, 180);
        self.long_break_minutes = self.long_break_minutes.clamp(1, 180);
        let sound = self.focus_sound_choice.trim().to_ascii_lowercase();
        self.focus_sound_choice = if FOCUS_SOUND_CHOICES.contains(&sound.as_str()) {
            sound
        } else {
            DEFAULT_FOCUS_SOUND_CHOICE.to_string()
        };
        let sound_file = self.focus_sound_custom_file.trim().to_ascii_lowercase();
        self.focus_sound_custom_file = if is_valid_focus_sound_file(&sound_file) {
            sound_file
        } else {
            String::new()
        };
        if self.focus_sound_custom_file.is_empty() {
            self.focus_sound_custom_name.clear();
            if self.focus_sound_choice == "custom" {
                self.focus_sound_choice = DEFAULT_FOCUS_SOUND_CHOICE.to_string();
            }
        } else {
            let raw = self.focus_sound_custom_name.trim();
            let base = raw.rsplit(['/', '\\']).next().unwrap_or(raw);
            let cleaned: String = base
                .chars()
                .filter(|c| !c.is_control())
                .take(FOCUS_SOUND_NAME_MAX_CHARS)
                .collect();
            let cleaned = cleaned.trim();
            self.focus_sound_custom_name = if cleaned.is_empty() {
                self.focus_sound_custom_file.clone()
            } else {
                cleaned.to_string()
            };
        }
        self.frequency = self.frequency.clamp(1, 5);
        if !is_valid_hex_color(&self.accent) {
            self.accent = DEFAULT_ACCENT.to_string();
        }
        self.weather_location = truncate_chars(self.weather_location.trim(), 80);
        self.weather_unit = if self.weather_unit.trim().eq_ignore_ascii_case("fahrenheit") {
            "fahrenheit".to_string()
        } else {
            DEFAULT_WEATHER_UNIT.to_string()
        };
        self.calendar_reminder_minutes = self.calendar_reminder_minutes.clamp(1, 120);
        self.calendar_ics_url = normalize_ics_url(&self.calendar_ics_url).unwrap_or_default();
        self.calendar_notes = self
            .calendar_notes
            .into_iter()
            .filter_map(|note| {
                let date = note.date.trim().to_string();
                if !is_valid_date_key(&date) {
                    return None;
                }
                let text = truncate_chars(note.text.trim(), MAX_NOTE_CHARS);
                if text.is_empty() {
                    return None;
                }
                Some(CalendarNote { date, text })
            })
            .take(MAX_CALENDAR_NOTES)
            .collect();
        let style = self.surface_style.trim().to_ascii_lowercase();
        self.surface_style = if SURFACE_STYLES.contains(&style.as_str()) {
            style
        } else {
            DEFAULT_SURFACE_STYLE.to_string()
        };
        let ui = self.ui_style.trim().to_ascii_lowercase();
        self.ui_style = if UI_STYLES.contains(&ui.as_str()) {
            ui
        } else {
            DEFAULT_UI_STYLE.to_string()
        };
        self.island_opacity = if self.island_opacity.is_finite() {
            self.island_opacity.clamp(0.35, 1.0)
        } else {
            1.0
        };
        self.glass_translucency = if self.glass_translucency.is_finite() {
            self.glass_translucency.clamp(0.0, 1.0)
        } else {
            1.0
        };
        let button = self.button_color.trim().to_ascii_lowercase();
        self.button_color = if is_valid_hex_color(&button) { button } else { String::new() };
        let island = self.island_color.trim().to_ascii_lowercase();
        self.island_color = if is_valid_hex_color(&island) { island } else { String::new() };
        self.hotkey = super::hotkey::normalize(&self.hotkey)
            .unwrap_or_else(|| super::hotkey::DEFAULT_HOTKEY.to_string());
        // A custom position needs both coordinates; a half-set or non-finite
        // anchor falls back to the default top-center placement.
        match (self.island_anchor_x, self.island_anchor_y) {
            (Some(x), Some(y)) if x.is_finite() && y.is_finite() => {
                self.island_anchor_x = Some(x.round());
                self.island_anchor_y = Some(y.round());
            }
            _ => {
                self.island_anchor_x = None;
                self.island_anchor_y = None;
            }
        }
        self.game_hud_stats = sanitize_hud_stats(self.game_hud_stats);
        self.game_hud_profiles = self
            .game_hud_profiles
            .into_iter()
            .filter_map(|(key, stats)| {
                let key = sanitize_profile_key(&key)?;
                Some((key, sanitize_hud_stats(stats)))
            })
            .take(MAX_GAME_HUD_PROFILES)
            .collect();
        let offset = self
            .lyrics_offset_ms
            .clamp(-MAX_LYRICS_OFFSET_MS, MAX_LYRICS_OFFSET_MS);
        // 50 ms steps keep the offset easy to nudge without noisy digits.
        self.lyrics_offset_ms = (offset as f64 / 50.0).round() as i32 * 50;
        self.visi = self.visi.sanitized();
        self
    }
}

/// Valid, unique HUD stat ids in the order given.
fn sanitize_hud_stats(stats: Vec<String>) -> Vec<String> {
    let mut seen: Vec<String> = Vec::new();
    for stat in stats {
        let stat = stat.trim().to_ascii_lowercase();
        if HUD_STATS.contains(&stat.as_str())
            && !seen.iter().any(|existing| existing == &stat)
            && seen.len() < MAX_HUD_STATS
        {
            seen.push(stat);
        }
    }
    seen
}

/// Normalizes an executable stem used as a per-game profile key.
fn sanitize_profile_key(raw: &str) -> Option<String> {
    let lowered = raw.trim().to_ascii_lowercase();
    let key = lowered.strip_suffix(".exe").unwrap_or(&lowered);
    if key.is_empty() || key.len() > MAX_PROFILE_KEY_CHARS {
        return None;
    }
    key.chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'))
        .then(|| key.to_string())
}

fn truncate_chars(value: &str, max: usize) -> String {
    value.chars().take(max).collect()
}

/// Accepts `#RRGGBB` (case-insensitive).
pub fn is_valid_hex_color(value: &str) -> bool {
    value.len() == 7
        && value.starts_with('#')
        && value[1..].chars().all(|c| c.is_ascii_hexdigit())
}

/// Rough structural validation for a `YYYY-MM-DD` local calendar key.
pub fn is_valid_date_key(value: &str) -> bool {
    let bytes = value.as_bytes();
    if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return false;
    }
    if !bytes[..4].iter().all(u8::is_ascii_digit)
        || !bytes[5..7].iter().all(u8::is_ascii_digit)
        || !bytes[8..].iter().all(u8::is_ascii_digit)
    {
        return false;
    }
    let Ok(year) = value[..4].parse::<u32>() else {
        return false;
    };
    let Ok(month) = value[5..7].parse::<u32>() else {
        return false;
    };
    let Ok(day) = value[8..].parse::<u32>() else {
        return false;
    };
    if !(1970..=9999).contains(&year) || !(1..=12).contains(&month) || day == 0 {
        return false;
    }
    day <= days_in_month(year, month)
}

fn days_in_month(year: u32, month: u32) -> u32 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if (year % 4 == 0 && year % 100 != 0) || year % 400 == 0 => 29,
        2 => 28,
        _ => 0,
    }
}

fn settings_path(app: &tauri::AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|dir| dir.join("settings.json"))
}

/// Loads settings from disk, falling back to defaults when the file is missing
/// or unreadable.
pub fn load_settings(app: &tauri::AppHandle) -> BloopSettings {
    let Some(path) = settings_path(app) else {
        return BloopSettings::default();
    };
    let Ok(raw) = fs::read_to_string(&path) else {
        return BloopSettings::default();
    };
    serde_json::from_str::<BloopSettings>(&raw)
        .unwrap_or_default()
        .sanitized()
}

/// Persists settings to disk, creating the config directory when needed.
pub fn save_settings(app: &tauri::AppHandle, settings: &BloopSettings) -> Result<(), String> {
    let path = settings_path(app).ok_or_else(|| "no app config directory available".to_string())?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("could not create config directory: {e}"))?;
    }
    let json = serde_json::to_string_pretty(settings)
        .map_err(|e| format!("could not serialize settings: {e}"))?;
    fs::write(&path, json).map_err(|e| format!("could not write settings: {e}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compact_window_wraps_pill_with_padding() {
        assert_eq!(IslandMode::Compact.pill_size(), (330.0, 46.0));
        assert_eq!(IslandMode::Compact.window_size(), (350.0, 56.0));
    }

    #[test]
    fn expanded_window_wraps_pill_with_padding() {
        assert_eq!(IslandMode::Expanded.pill_size(), (760.0, 420.0));
        assert_eq!(IslandMode::Expanded.window_size(), (780.0, 430.0));
    }

    #[test]
    fn veylit_is_the_default_look() {
        let settings = BloopSettings::default();
        assert_eq!(settings.ui_style, "veylit");
        assert_eq!(DEFAULT_UI_STYLE, "veylit");
        assert_eq!(UI_STYLES, ["veylit", "bloop"]);
        let unknown = BloopSettings {
            ui_style: "not-a-look".into(),
            ..BloopSettings::default()
        }
        .sanitized();
        assert_eq!(unknown.ui_style, "veylit");
        let rounded = BloopSettings {
            ui_style: " BLOOP ".into(),
            ..BloopSettings::default()
        }
        .sanitized();
        assert_eq!(rounded.ui_style, "bloop");
    }

    #[test]
    fn settings_are_sanitized() {
        let settings = BloopSettings {
            frequency: 99,
            accent: "not-a-color".into(),
            weather_location: "   ".into(),
            weather_unit: "kelvin".into(),
            calendar_notes: vec![
                CalendarNote {
                    date: "2026-12-19".into(),
                    text: "  Buy milk  ".into(),
                },
                CalendarNote {
                    date: "2026-02-30".into(),
                    text: "not a real day".into(),
                },
                CalendarNote {
                    date: "bad".into(),
                    text: "ignored".into(),
                },
                CalendarNote {
                    date: "2026-12-20".into(),
                    text: "   ".into(),
                },
            ],
            ..BloopSettings::default()
        }
        .sanitized();
        assert_eq!(settings.frequency, 5);
        assert_eq!(settings.accent, DEFAULT_ACCENT);
        assert_eq!(settings.weather_location, "");
        assert_eq!(settings.weather_unit, "celsius");
        assert_eq!(
            settings.calendar_notes,
            vec![CalendarNote {
                date: "2026-12-19".into(),
                text: "Buy milk".into(),
            }]
        );
    }

    #[test]
    fn calendar_ics_url_is_sanitized() {
        let webcal = BloopSettings {
            calendar_ics_url: "  webcal://calendar.google.com/cal/private-abc/basic.ics#top  ".into(),
            ..BloopSettings::default()
        }
        .sanitized();
        assert_eq!(webcal.calendar_ics_url, "https://calendar.google.com/cal/private-abc/basic.ics");

        let html = BloopSettings {
            calendar_ics_url: "https://example.com/cal.ics\n<script>".into(),
            ..BloopSettings::default()
        }
        .sanitized();
        assert_eq!(html.calendar_ics_url, "");

        let invalid = BloopSettings {
            calendar_ics_url: "not a link".into(),
            ..BloopSettings::default()
        }
        .sanitized();
        assert_eq!(invalid.calendar_ics_url, "");

        let default = BloopSettings::default();
        assert_eq!(default.calendar_ics_url, "");
    }

    #[test]
    fn calendar_reminder_lead_is_sanitized() {
        let settings = BloopSettings {
            calendar_reminder_minutes: 0,
            ..BloopSettings::default()
        }
        .sanitized();
        assert_eq!(settings.calendar_reminder_minutes, 1);
        assert!(settings.calendar_reminders_enabled);
        let clamped = BloopSettings {
            calendar_reminder_minutes: 500,
            ..BloopSettings::default()
        }
        .sanitized();
        assert_eq!(clamped.calendar_reminder_minutes, 120);
    }

    #[test]
    fn custom_look_settings_are_sanitized() {
        let messy = BloopSettings {
            island_opacity: 9.0,
            button_color: " #FF00AA ".into(),
            island_color: "nope".into(),
            ..BloopSettings::default()
        }
        .sanitized();
        assert_eq!(messy.island_opacity, 1.0);
        assert_eq!(messy.button_color, "#ff00aa");
        assert_eq!(messy.island_color, "");
        let low = BloopSettings { island_opacity: 0.1, ..BloopSettings::default() }.sanitized();
        assert_eq!(low.island_opacity, 0.35);
        let glass = BloopSettings { glass_translucency: 0.4, ..BloopSettings::default() }.sanitized();
        assert_eq!(glass.glass_translucency, 0.4);
        assert_eq!(BloopSettings { glass_translucency: -2.0, ..BloopSettings::default() }.sanitized().glass_translucency, 0.0);
        assert_eq!(BloopSettings { glass_translucency: 5.0, ..BloopSettings::default() }.sanitized().glass_translucency, 1.0);
        assert_eq!(BloopSettings { glass_translucency: f32::NAN, ..BloopSettings::default() }.sanitized().glass_translucency, 1.0);
        let anchored = BloopSettings {
            island_anchor_x: Some(640.4),
            island_anchor_y: Some(120.6),
            ..BloopSettings::default()
        }
        .sanitized();
        assert_eq!(anchored.island_anchor_x, Some(640.0));
        assert_eq!(anchored.island_anchor_y, Some(121.0));
        let half = BloopSettings { island_anchor_x: Some(10.0), ..BloopSettings::default() }.sanitized();
        assert_eq!((half.island_anchor_x, half.island_anchor_y), (None, None));
        let broken = BloopSettings {
            island_anchor_x: Some(f64::NAN),
            island_anchor_y: Some(10.0),
            ..BloopSettings::default()
        }
        .sanitized();
        assert_eq!((broken.island_anchor_x, broken.island_anchor_y), (None, None));
    }

    #[test]
    fn settings_defaults_and_new_fields_round_trip_through_json() {
        let json = serde_json::to_string(&BloopSettings::default()).unwrap();
        let parsed: BloopSettings = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed, BloopSettings::default());
        assert!(parsed.eye_tracking);
        assert!(parsed.compact_show_clock);
        assert!(parsed.compact_show_weather);
    }

    #[test]
    fn old_settings_files_gain_the_new_defaults() {
        let old = r##"{"spontaneous_enabled":true,"frequency":5,"accent":"#B9F5D8","launch_on_startup":false}"##;
        let parsed: BloopSettings = serde_json::from_str(old).unwrap();
        assert_eq!(parsed.frequency, 5);
        assert!(parsed.eye_tracking);
        assert!(parsed.compact_show_clock);
        assert!(parsed.compact_show_weather);
        assert_eq!(parsed.weather_unit, "celsius");
        assert!(parsed.calendar_notes.is_empty());
        assert_eq!(parsed.calendar_ics_url, "");
        assert!(!parsed.compact_locked);
    }

    #[test]
    fn compact_pill_width_is_clamped() {
        assert_eq!(clamp_compact_pill_width(f64::NAN), COMPACT_MIN_PILL_WIDTH);
        assert_eq!(clamp_compact_pill_width(10.0), COMPACT_ROUNDED_MINI_WIDTH);
        assert_eq!(clamp_compact_pill_width(333.3), 333.3);
        assert_eq!(clamp_compact_pill_width(5000.0), COMPACT_MAX_PILL_WIDTH);
    }

    #[test]
    fn compact_sizes_clamp_and_wrap_with_padding() {
        assert_eq!(CompactSize::MINI.window_size(), (148.0, 42.0));
        assert_eq!(CompactSize::ROUNDED_MINI.window_size(), (148.0, 32.0));
        assert_eq!(CompactSize::DEFAULT.window_size(), (350.0, 56.0));
        assert_eq!(
            CompactSize { width: 5.0, height: 10.0 }.clamped(),
            CompactSize { width: COMPACT_ROUNDED_MINI_WIDTH, height: COMPACT_ROUNDED_MINI_HEIGHT }
        );
        assert_eq!(
            CompactSize { width: 330.0, height: 999.0 }.clamped(),
            CompactSize { width: 330.0, height: COMPACT_PILL_HEIGHT }
        );
        assert_eq!(clamp_compact_pill_height(f64::NAN), COMPACT_PILL_HEIGHT);
    }

    #[test]
    fn weather_units_accept_fahrenheit_case_insensitively() {
        let settings = BloopSettings {
            weather_unit: " Farenheit ".into(),
            ..BloopSettings::default()
        }
        .sanitized();
        assert_eq!(settings.weather_unit, "celsius");
        let settings = BloopSettings {
            weather_unit: "Fahrenheit".into(),
            ..BloopSettings::default()
        }
        .sanitized();
        assert_eq!(settings.weather_unit, "fahrenheit");
    }

    #[test]
    fn date_keys_validate_leap_days() {
        assert!(is_valid_date_key("2024-02-29"));
        assert!(!is_valid_date_key("2026-02-29"));
        assert!(!is_valid_date_key("2026-13-01"));
        assert!(!is_valid_date_key("2026-1-01"));
    }

    #[test]
    fn surface_style_and_hud_stats_are_sanitized() {
        let settings = BloopSettings {
            surface_style: "  AURORA ".into(),
            game_hud_stats: vec![
                "GPU".into(),
                "bogus".into(),
                "cpu".into(),
                "gpu".into(),
                " fps ".into(),
                "temp".into(),
                "ram".into(),
                "vram".into(),
                "clock".into(),
            ],
            ..BloopSettings::default()
        }
        .sanitized();
        assert_eq!(settings.surface_style, "aurora");
        assert_eq!(settings.game_hud_stats, ["gpu", "cpu", "fps", "temp", "ram", "vram", "clock"]);

        let fallback = BloopSettings {
            surface_style: "plasma".into(),
            ..BloopSettings::default()
        }
        .sanitized();
        assert_eq!(fallback.surface_style, "glass");

        let legacy: BloopSettings = serde_json::from_str(
            r##"{"spontaneous_enabled":true,"frequency":5,"accent":"#B9F5D8","launch_on_startup":false}"##,
        )
        .unwrap();
        assert_eq!(legacy.surface_style, "glass");
        assert!(legacy.auto_game_hud);
        assert_eq!(legacy.game_hud_stats, ["fps", "temp", "ram", "vram", "clock"]);
        assert!(!legacy.compact_locked);
        assert_eq!(legacy.visi, VisiSettings::default());
    }

    #[test]
    fn visi_settings_round_trip_and_sanitize() {
        let mut settings = BloopSettings::default();
        settings.visi.head = "loaf".into();
        settings.visi.body = "taper".into();
        settings.visi.resting_mood = "curious".into();
        settings.visi.spikiness = 0.75;
        settings.visi.ball_while_working = true;
        settings.visi.follow_pointer = true;
        settings.visi.colour_turn = 45.0;
        settings.visi.colour_tint = "#3B6CFF".into();
        settings.visi.feeling_colours.insert(
            "calm".into(),
            vec!["#9fd8ff".into(), "#3b6cff".into()],
        );
        let json = serde_json::to_string(&settings).unwrap();
        let parsed: BloopSettings = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed, settings);

        let messy = VisiSettings {
            head: " GALAXY ".into(),
            body: "MoUnTaIn".into(),
            resting_mood: "sleepy".into(),
            spikiness: 9.0,
            colour_turn: -900.0,
            colour_tint: "blue".into(),
            feeling_colours: [
                ("calm".to_string(), vec!["#ABCDEF".into(), "nope".into(), "#123456".into()]),
                ("bogus".to_string(), vec!["#ffffff".into(), "#000000".into()]),
                ("warm".to_string(), vec!["#ffffff".into()]),
            ]
            .into_iter()
            .collect(),
            ..VisiSettings::default()
        }
        .sanitized();
        assert_eq!(messy.head, DEFAULT_VISI_HEAD);
        assert_eq!(messy.body, "mountain");
        assert_eq!(messy.resting_mood, DEFAULT_VISI_RESTING_MOOD);
        assert_eq!(messy.spikiness, 1.0);
        assert_eq!(messy.colour_turn, -180.0);
        assert_eq!(messy.colour_tint, "");
        assert_eq!(messy.feeling_colours.len(), 1);
        assert_eq!(messy.feeling_colours["calm"], ["#abcdef", "#123456"]);
        assert_eq!(VisiSettings { spikiness: f32::NAN, ..VisiSettings::default() }.sanitized().spikiness, DEFAULT_VISI_SPIKINESS);
    }

    #[test]
    fn game_profiles_and_lyrics_offset_are_sanitized() {
        let mut profiles = BTreeMap::new();
        profiles.insert("PathOfExile2.EXE".into(), vec!["fps".into(), "fps_low".into(), "bogus".into(), "FPS".into()]);
        profiles.insert("bad key!".into(), vec!["cpu".into()]);
        profiles.insert("empty".into(), vec!["bogus".into()]);
        let settings = BloopSettings {
            game_hud_profiles: profiles,
            lyrics_offset_ms: 999_999,
            ..BloopSettings::default()
        }
        .sanitized();
        assert_eq!(settings.lyrics_offset_ms, 10_000);
        assert_eq!(settings.game_hud_profiles.get("pathofexile2"), Some(&vec!["fps".to_string(), "fps_low".to_string()]));
        assert_eq!(settings.game_hud_profiles.get("empty"), Some(&Vec::new()));
        assert!(!settings.game_hud_profiles.contains_key("bad key!"));
        assert!(settings.game_overlay_follow_game);
        let negative = BloopSettings { lyrics_offset_ms: -321, ..BloopSettings::default() }.sanitized();
        assert_eq!(negative.lyrics_offset_ms, -300);
        assert!(HUD_STATS.contains(&"fps_low"));
    }
}
