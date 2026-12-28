//! Global summon hotkey (default Ctrl+Alt+Space).
//!
//! `RegisterHotKey` delivers `WM_HOTKEY` to the thread that registered it and
//! needs that thread to pump messages, so registration lives on its own thread
//! for the lifetime of the process. On press the island is shown and focused,
//! then `bloop://hotkey` tells the frontend to toggle the panel.
//!
//! Settings changes arrive through [`apply_label`]: the caller blocks on a
//! reply channel while the hotkey thread unregisters the old chord and
//! registers the new one, restoring the old chord if the new one is taken.

use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc::{self, SyncSender};
use std::sync::Mutex;
use std::thread::{self, JoinHandle};
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager};
use windows::Win32::Foundation::{LPARAM, WPARAM};
use windows::Win32::System::Threading::GetCurrentThreadId;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    RegisterHotKey, UnregisterHotKey, HOT_KEY_MODIFIERS, MOD_ALT, MOD_CONTROL, MOD_NOREPEAT,
    MOD_SHIFT, MOD_WIN,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GetMessageW, PostThreadMessageW, MSG, WM_HOTKEY, WM_QUIT,
};

use crate::core::config::ISLAND_LABEL;
use crate::core::hotkey::{self, HotkeyChord};

/// Mirrors `EVENT_HOTKEY` in `src/services/bridge.ts`.
pub const HOTKEY_EVENT: &str = "bloop://hotkey";

/// Application hotkey id (valid range 0x0000..=0xBFFF).
const HOTKEY_ID: i32 = 0x424C;

/// Private thread message: pick up the chord stored in `PENDING` and switch.
const WM_APPLY: u32 = 0x8000 + 0x42;

/// How long `apply_label` waits for the hotkey thread before giving up.
const APPLY_TIMEOUT: Duration = Duration::from_secs(2);

static THREAD_ID: AtomicU32 = AtomicU32::new(0);
static STOP: AtomicBool = AtomicBool::new(false);
static WORKER: Mutex<Option<JoinHandle<()>>> = Mutex::new(None);
/// Next chord for the hotkey thread to register (initial chord at startup,
/// then each requested change).
static PENDING: Mutex<Option<HotkeyChord>> = Mutex::new(None);
/// Reply channel for the in-flight [`apply_label`] call, if any.
static REPLY: Mutex<Option<SyncSender<Result<(), String>>>> = Mutex::new(None);
/// Serialises concurrent apply requests so replies cannot cross.
static APPLY_LOCK: Mutex<()> = Mutex::new(());

fn lock<T>(slot: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    slot.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Starts the global hotkey message loop with `hotkey` as the initial chord.
pub fn spawn(app: &AppHandle, hotkey: &str) {
    let chord = hotkey::parse(hotkey)
        .or_else(|| hotkey::parse(hotkey::DEFAULT_HOTKEY))
        .expect("default hotkey parses");
    *lock(&PENDING) = Some(chord);
    STOP.store(false, Ordering::SeqCst);
    let app = app.clone();
    let spawned = thread::Builder::new()
        .name("bloop-hotkey".into())
        .spawn(move || run(app));
    match spawned {
        Ok(join) => {
            if let Some(previous) = lock(&WORKER).replace(join) {
                let _ = previous.join();
            }
        }
        Err(error) => eprintln!("hotkey thread failed to start: {error}"),
    }
}

/// Ends the message loop, unregisters the chord and joins the thread.
pub fn shutdown() {
    STOP.store(true, Ordering::SeqCst);
    let thread_id = THREAD_ID.load(Ordering::SeqCst);
    if thread_id != 0 {
        // SAFETY: `thread_id` is the live hotkey thread; WM_QUIT ends its loop.
        unsafe {
            let _ = PostThreadMessageW(thread_id, WM_QUIT, WPARAM(0), LPARAM(0));
        }
    }
    if let Some(join) = lock(&WORKER).take() {
        let _ = join.join();
    }
}

/// Registers `label` on the live hotkey thread, replacing the current chord.
/// Returns an error (and keeps the old chord active) when the chord is invalid
/// or already claimed by another application.
pub fn apply_label(label: &str) -> Result<(), String> {
    let chord = hotkey::parse(label)
        .ok_or_else(|| "That shortcut isn't supported. Use Ctrl, Alt or Win with a letter, number, F-key, arrow or Space.".to_string())?;
    let _serial = lock(&APPLY_LOCK);
    let thread_id = THREAD_ID.load(Ordering::SeqCst);
    if thread_id == 0 {
        return Err("The global hotkey listener isn't running.".to_string());
    }

    let (tx, rx) = mpsc::sync_channel(1);
    *lock(&PENDING) = Some(chord);
    *lock(&REPLY) = Some(tx);
    // SAFETY: `thread_id` is the hotkey thread's id; WM_APPLY wakes its loop.
    if let Err(error) = unsafe { PostThreadMessageW(thread_id, WM_APPLY, WPARAM(0), LPARAM(0)) } {
        *lock(&PENDING) = None;
        *lock(&REPLY) = None;
        return Err(format!("Could not reach the hotkey listener: {error}"));
    }
    match rx.recv_timeout(APPLY_TIMEOUT) {
        Ok(result) => result,
        Err(_) => {
            *lock(&REPLY) = None;
            Err("The hotkey listener didn't answer in time.".to_string())
        }
    }
}

fn run(app: AppHandle) {
    // SAFETY: GetCurrentThreadId has no preconditions.
    let thread_id = unsafe { GetCurrentThreadId() };
    THREAD_ID.store(thread_id, Ordering::SeqCst);
    // A shutdown that raced the spawn sets STOP before the id was visible.
    if STOP.load(Ordering::SeqCst) {
        THREAD_ID.store(0, Ordering::SeqCst);
        return;
    }

    let mut current: Option<HotkeyChord> = None;
    if let Some(chord) = lock(&PENDING).take() {
        match register(&chord) {
            Ok(()) => current = Some(chord),
            Err(error) => eprintln!("could not register global hotkey: {error}"),
        }
    }

    let mut message = MSG::default();
    loop {
        // SAFETY: `message` is a valid MSG for the duration of the call.
        let result = unsafe { GetMessageW(&mut message, None, 0, 0) };
        // 0 is WM_QUIT, -1 is an error; either way the loop is done.
        if result.0 <= 0 {
            break;
        }
        if message.message == WM_HOTKEY && message.wParam.0 == HOTKEY_ID as usize {
            summon(&app);
        } else if message.message == WM_APPLY {
            let next = lock(&PENDING).take();
            let reply = lock(&REPLY).take();
            let outcome = match next {
                Some(chord) => switch(&mut current, chord),
                None => Ok(()),
            };
            if let Some(tx) = reply {
                let _ = tx.try_send(outcome);
            }
        }
    }

    if current.is_some() {
        // SAFETY: matches the RegisterHotKey call on this same thread.
        unsafe {
            let _ = UnregisterHotKey(None, HOTKEY_ID);
        }
    }
    // Answer a request that raced shutdown so the caller does not time out.
    if let Some(tx) = lock(&REPLY).take() {
        let _ = tx.try_send(Err("The hotkey listener is shutting down.".to_string()));
    }
    THREAD_ID.store(0, Ordering::SeqCst);
}

/// Swaps the registered chord. The id stays the same, so the old chord must be
/// unregistered first; if the new one fails, the old chord is registered again.
fn switch(current: &mut Option<HotkeyChord>, next: HotkeyChord) -> Result<(), String> {
    if *current == Some(next) {
        return Ok(());
    }
    let previous = *current;
    if previous.is_some() {
        // SAFETY: runs on the hotkey thread that registered the chord.
        let _ = unsafe { UnregisterHotKey(None, HOTKEY_ID) };
        *current = None;
    }
    match register(&next) {
        Ok(()) => {
            *current = Some(next);
            Ok(())
        }
        Err(error) => {
            if let Some(old) = previous {
                if register(&old).is_ok() {
                    *current = Some(old);
                }
            }
            Err(error)
        }
    }
}

fn register(chord: &HotkeyChord) -> Result<(), String> {
    let mut modifiers: HOT_KEY_MODIFIERS = MOD_NOREPEAT;
    if chord.ctrl {
        modifiers = modifiers | MOD_CONTROL;
    }
    if chord.alt {
        modifiers = modifiers | MOD_ALT;
    }
    if chord.shift {
        modifiers = modifiers | MOD_SHIFT;
    }
    if chord.win {
        modifiers = modifiers | MOD_WIN;
    }
    // SAFETY: called on the hotkey thread that owns the message loop below.
    match unsafe { RegisterHotKey(None, HOTKEY_ID, modifiers, chord.vk) } {
        Ok(()) => Ok(()),
        Err(error) => Err(register_error(chord, &error)),
    }
}

fn register_error(chord: &HotkeyChord, error: &windows::core::Error) -> String {
    // ERROR_HOTKEY_ALREADY_REGISTERED (1409) arrives wrapped in an HRESULT.
    if (error.code().0 as u32 & 0xFFFF) == 1409 {
        return format!("{} is already in use by another app.", chord.label());
    }
    format!("Could not register {}: {error}", chord.label())
}

/// Brings the island forward and asks the frontend to toggle expanded state.
fn summon(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(ISLAND_LABEL) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
    let _ = app.emit(HOTKEY_EVENT, ());
}
