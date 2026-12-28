//! Focus / Pomodoro timer that keeps running while the island is collapsed.
//! Lives in Rust so unmounting React pages never stops the countdown.

use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::core::state::AppState;

pub const FOCUS_EVENT: &str = "bloop://focus";
pub const KINDS: [&str; 3] = ["focus", "short", "long"];
const TICK: Duration = Duration::from_millis(200);

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct FocusInfo {
    /// `focus`, `short` or `long`.
    pub kind: String,
    pub running: bool,
    /// Stopped by the user mid-phase; `resume` restarts from `remaining_secs`.
    pub paused: bool,
    pub total_secs: u32,
    pub remaining_secs: u32,
    /// Focus phases finished since Bloop started.
    pub completed: u32,
    /// The phase counted down to zero and awaits acknowledgement.
    pub finished: bool,
}

struct Inner {
    info: FocusInfo,
    deadline: Option<Instant>,
}

/// Shared timer state stored on [`AppState`].
pub struct FocusTimer {
    inner: Mutex<Inner>,
}

impl Default for FocusTimer {
    fn default() -> Self {
        Self::new()
    }
}

impl FocusTimer {
    pub fn new() -> Self {
        let total = 25 * 60;
        Self {
            inner: Mutex::new(Inner {
                info: FocusInfo {
                    kind: "focus".into(),
                    running: false,
                    paused: false,
                    total_secs: total,
                    remaining_secs: total,
                    completed: 0,
                    finished: false,
                },
                deadline: None,
            }),
        }
    }

    pub fn info(&self) -> FocusInfo {
        self.inner.lock().unwrap().info.clone()
    }

    pub fn start(&self, kind: &str, minutes: u32) -> Result<FocusInfo, String> {
        if !KINDS.contains(&kind) {
            return Err(format!("unknown timer kind: {kind}"));
        }
        let minutes = minutes.clamp(1, 180);
        let total = minutes * 60;
        let mut inner = self.inner.lock().unwrap();
        inner.info = FocusInfo {
            kind: kind.to_string(),
            running: true,
            paused: false,
            total_secs: total,
            remaining_secs: total,
            completed: inner.info.completed,
            finished: false,
        };
        inner.deadline = Some(Instant::now() + Duration::from_secs(total as u64));
        Ok(inner.info.clone())
    }

    pub fn pause(&self) -> FocusInfo {
        let mut inner = self.inner.lock().unwrap();
        if let Some(deadline) = inner.deadline.take() {
            inner.info.remaining_secs = remaining_secs(deadline, Instant::now()).max(1);
            inner.info.running = false;
            inner.info.paused = true;
        }
        inner.info.clone()
    }

    pub fn resume(&self) -> FocusInfo {
        let mut inner = self.inner.lock().unwrap();
        if inner.info.paused
            && !inner.info.running
            && !inner.info.finished
            && inner.info.remaining_secs > 0
        {
            inner.info.running = true;
            inner.info.paused = false;
            inner.deadline =
                Some(Instant::now() + Duration::from_secs(inner.info.remaining_secs as u64));
        }
        inner.info.clone()
    }

    pub fn reset(&self) -> FocusInfo {
        let mut inner = self.inner.lock().unwrap();
        inner.deadline = None;
        inner.info.running = false;
        inner.info.paused = false;
        inner.info.finished = false;
        inner.info.remaining_secs = inner.info.total_secs;
        inner.info.clone()
    }

    /// Advances the countdown; returns fresh info and whether it changed.
    pub fn tick(&self) -> (FocusInfo, bool) {
        let mut inner = self.inner.lock().unwrap();
        let previous = inner.info.clone();
        if let Some(deadline) = inner.deadline {
            let now = Instant::now();
            if now >= deadline {
                inner.deadline = None;
                inner.info.running = false;
                inner.info.paused = false;
                inner.info.remaining_secs = 0;
                inner.info.finished = true;
                if inner.info.kind == "focus" {
                    inner.info.completed += 1;
                }
            } else {
                inner.info.remaining_secs = remaining_secs(deadline, now);
            }
        }
        let changed = inner.info != previous;
        (inner.info.clone(), changed)
    }
}

fn remaining_secs(deadline: Instant, now: Instant) -> u32 {
    let left = deadline.saturating_duration_since(now);
    ((left.as_millis() + 999) / 1000) as u32
}

/// Emits a fresh [`FocusInfo`] when the timer state or visible second changes.
pub fn spawn_watcher(app: AppHandle, state: Arc<AppState>) {
    let result = thread::Builder::new()
        .name("bloop-focus".into())
        .spawn(move || loop {
            thread::sleep(TICK);
            let (info, changed) = state.focus.tick();
            if changed {
                let _ = app.emit(FOCUS_EVENT, &info);
            }
        });
    if let Err(error) = result {
        eprintln!("failed to start focus watcher: {error}");
    }
}
