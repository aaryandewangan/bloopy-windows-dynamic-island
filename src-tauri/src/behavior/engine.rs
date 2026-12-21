//! The behavior engine: decides which animation Bloop should play right now.
//!
//! It is pure state + time (milliseconds from an arbitrary epoch) so all rules
//! are unit-testable without Tauri or Windows APIs.

use std::collections::HashMap;

use super::animation::{AnimationCommand, Mood};
use super::personality::{self, Reaction, SpontaneousKind};
use super::priorities;
use super::randomizer::Rng;
use crate::core::config::BloopSettings;
use crate::core::events::ActivityEvent;

/// What Bloop currently knows about the environment.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Context {
    pub media_playing: bool,
    pub battery_low: bool,
    pub charging: bool,
}

#[derive(Debug, Clone)]
struct Active {
    command: AnimationCommand,
    ends_at: u64,
    /// `true` for one-off reactions, `false` for base states and spontaneous
    /// idle animations.
    is_reaction: bool,
}

pub struct BehaviorEngine {
    rng: Rng,
    settings: BloopSettings,
    context: Context,
    current: Option<Active>,
    next_spontaneous_at: u64,
    last_spontaneous: Option<&'static str>,
    cooldown_until: HashMap<&'static str, u64>,
    next_nonce: u64,
}

impl BehaviorEngine {
    pub fn new(settings: BloopSettings, seed: u64) -> Self {
        let mut rng = Rng::new(seed);
        let first = rng.range(
            personality::MIN_SPONTANEOUS_INTERVAL_MS,
            personality::MAX_SPONTANEOUS_INTERVAL_MS,
        );
        // The very first spontaneous animation comes a little sooner than the
        // steady interval so Bloop feels alive shortly after launch.
        let next_spontaneous_at = (first / 2).max(4_000);

        Self {
            rng,
            settings,
            context: Context::default(),
            current: None,
            next_spontaneous_at,
            last_spontaneous: None,
            cooldown_until: HashMap::new(),
            next_nonce: 0,
        }
    }

    /// Applies changed user settings (frequency, spontaneous toggle).
    pub fn apply_settings(&mut self, settings: BloopSettings) {
        self.settings = settings;
    }

    /// Read-only view of what the engine currently knows about the system
    /// (asserted by tests).
    #[allow(dead_code)]
    pub fn context(&self) -> &Context {
        &self.context
    }

    pub fn current_command(&self) -> Option<&AnimationCommand> {
        self.current.as_ref().map(|active| &active.command)
    }

    /// Feeds an event into the engine. Returns a command when the event
    /// changes what Bloop should be doing right now.
    pub fn handle(&mut self, event: &ActivityEvent, now: u64) -> Option<AnimationCommand> {
        match event {
            ActivityEvent::MediaStarted => {
                self.context.media_playing = true;
                self.react(personality::on_media_started(), now)
            }
            ActivityEvent::TrackChanged => {
                self.context.media_playing = true;
                self.react(personality::on_track_changed(), now)
            }
            ActivityEvent::MediaPaused | ActivityEvent::MediaStopped => {
                let was_playing = self.context.media_playing;
                self.context.media_playing = false;
                if was_playing {
                    self.react(personality::on_media_paused(), now)
                } else {
                    None
                }
            }
            ActivityEvent::UserClicked => self.react(personality::on_user_clicked(), now),
            ActivityEvent::UserHovered => self.react(personality::on_user_hovered(), now),
            ActivityEvent::NotificationReceived { .. } => {
                self.react(personality::on_notification(), now)
            }
            ActivityEvent::DownloadCompleted => {
                self.react(personality::on_download_completed(), now)
            }
            ActivityEvent::BatteryLow { .. } => {
                let was_low = self.context.battery_low;
                self.context.battery_low = true;
                if was_low {
                    None
                } else {
                    self.react(personality::on_battery_low(), now)
                }
            }
            ActivityEvent::BatteryChargingStarted => {
                let was_charging = self.context.charging;
                self.context.charging = true;
                if was_charging {
                    None
                } else {
                    self.react(personality::on_charging_started(), now)
                }
            }
            ActivityEvent::BatteryChargingEnded => {
                self.context.charging = false;
                self.refresh_base_if_possible(now)
            }
            ActivityEvent::BatteryFull => {
                self.context.charging = true;
                self.context.battery_low = false;
                self.react(personality::on_battery_full(), now)
            }
            ActivityEvent::BatteryOk => {
                let was_low = self.context.battery_low;
                self.context.battery_low = false;
                if was_low {
                    self.refresh_base_if_possible(now)
                } else {
                    None
                }
            }
        }
    }

    /// Advances time. Handles expiry of the current command, quiet extension
    /// of unchanged base loops, and spontaneous idle animations.
    pub fn tick(&mut self, now: u64) -> Option<AnimationCommand> {
        let expired = match &self.current {
            Some(active) => now >= active.ends_at,
            None => true,
        };

        if expired {
            let base = personality::base_state(&self.context);
            if let Some(active) = &self.current {
                // Extend an unchanged base loop quietly so continuous
                // animations (breathing, grooving, sleeping) never restart.
                if !active.is_reaction
                    && active.command.animation == base.animation
                    && active.command.state == base.mood
                {
                    if let Some(active) = &mut self.current {
                        active.ends_at = now + base.duration_ms;
                    }
                } else {
                    return Some(self.enter_base(now));
                }
            } else {
                return Some(self.enter_base(now));
            }
        }

        if self.in_idle_base() {
            return self.maybe_spontaneous(now);
        }

        None
    }

    /// Milliseconds until the engine next needs a `tick`.
    pub fn next_wake(&self, now: u64) -> u64 {
        let Some(active) = &self.current else {
            return 80;
        };

        let mut wake_at = active.ends_at;
        if self.in_idle_base() && self.spontaneous_possible() {
            wake_at = wake_at.min(self.next_spontaneous_at);
        }

        wake_at.saturating_sub(now).clamp(50, 5_000)
    }

    // --- internals ---------------------------------------------------------

    fn react(&mut self, reaction: Reaction, now: u64) -> Option<AnimationCommand> {
        if let Some(active) = &self.current {
            if now < active.ends_at
                && !priorities::can_interrupt(active.command.priority, reaction.priority)
            {
                return None;
            }
        }
        Some(self.emit(
            reaction.mood,
            reaction.animation,
            reaction.priority,
            reaction.duration_ms,
            now,
            true,
        ))
    }

    fn emit(
        &mut self,
        mood: Mood,
        animation: &str,
        priority: u8,
        duration_ms: u64,
        now: u64,
        is_reaction: bool,
    ) -> AnimationCommand {
        self.next_nonce += 1;
        let command = AnimationCommand {
            state: mood,
            animation: animation.to_string(),
            priority,
            duration_ms,
            nonce: self.next_nonce,
        };
        self.current = Some(Active {
            command: command.clone(),
            ends_at: now + duration_ms,
            is_reaction,
        });
        command
    }

    fn enter_base(&mut self, now: u64) -> AnimationCommand {
        let base = personality::base_state(&self.context);
        self.emit(
            base.mood,
            base.animation,
            base.priority,
            base.duration_ms,
            now,
            false,
        )
    }

    /// Re-evaluates the resting state after a context change, but never cuts
    /// into a higher-priority reaction that is still playing.
    fn refresh_base_if_possible(&mut self, now: u64) -> Option<AnimationCommand> {
        match &self.current {
            None => Some(self.enter_base(now)),
            Some(active) if !active.is_reaction || now >= active.ends_at => {
                Some(self.enter_base(now))
            }
            Some(_) => None,
        }
    }

    fn in_idle_base(&self) -> bool {
        match &self.current {
            Some(active) => {
                !active.is_reaction
                    && active.command.animation == personality::BASE_IDLE_ANIMATION
                    && active.command.state == Mood::Idle
            }
            None => false,
        }
    }

    fn spontaneous_possible(&self) -> bool {
        self.settings.spontaneous_enabled
            && !self.context.media_playing
            && !(self.context.battery_low && !self.context.charging)
    }

    fn maybe_spontaneous(&mut self, now: u64) -> Option<AnimationCommand> {
        if !self.spontaneous_possible() {
            if self.next_spontaneous_at <= now {
                self.schedule_next(now);
            }
            return None;
        }
        if now < self.next_spontaneous_at {
            return None;
        }

        let Some(kind) = self.pick_spontaneous(now) else {
            self.schedule_next(now);
            return None;
        };

        self.last_spontaneous = Some(kind.animation);
        self.cooldown_until
            .insert(kind.animation, now + kind.cooldown_ms);
        self.schedule_next(now);

        Some(self.emit(
            Mood::Idle,
            kind.animation,
            priorities::SPONTANEOUS,
            kind.duration_ms,
            now,
            false,
        ))
    }

    fn pick_spontaneous(&mut self, now: u64) -> Option<&'static SpontaneousKind> {
        let candidates: Vec<(&'static str, u32)> = personality::SPONTANEOUS
            .iter()
            .filter(|kind| self.last_spontaneous != Some(kind.animation))
            .filter(|kind| {
                self.cooldown_until
                    .get(kind.animation)
                    .is_none_or(|until| now >= *until)
            })
            .map(|kind| (kind.animation, kind.weight))
            .collect();

        let chosen = self.rng.pick_weighted(&candidates)?;
        personality::SPONTANEOUS
            .iter()
            .find(|kind| kind.animation == chosen)
    }

    fn schedule_next(&mut self, now: u64) {
        let multiplier = personality::frequency_multiplier(self.settings.frequency);
        let min = (personality::MIN_SPONTANEOUS_INTERVAL_MS as f64 * multiplier) as u64;
        let max = (personality::MAX_SPONTANEOUS_INTERVAL_MS as f64 * multiplier) as u64;
        self.next_spontaneous_at = now + self.rng.range(min, max);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn engine() -> BehaviorEngine {
        BehaviorEngine::new(BloopSettings::default(), 0xC0FFEE)
    }

    fn engine_quiet() -> BehaviorEngine {
        BehaviorEngine::new(
            BloopSettings {
                spontaneous_enabled: false,
                ..BloopSettings::default()
            },
            0xC0FFEE,
        )
    }

    #[test]
    fn first_tick_enters_idle_base() {
        let mut engine = engine_quiet();
        let command = engine.tick(100).expect("base command");
        assert_eq!(command.state, Mood::Idle);
        assert_eq!(command.animation, "breathe");
        assert_eq!(command.priority, priorities::SPONTANEOUS);
    }

    #[test]
    fn unchanged_base_loop_is_extended_without_emitting() {
        let mut engine = engine_quiet();
        let first = engine.tick(100).unwrap();
        assert!(engine.tick(4_200).is_none());
        let current = engine.current_command().unwrap();
        assert_eq!(current.animation, "breathe");
        assert_eq!(current.nonce, first.nonce);
    }

    #[test]
    fn spontaneous_idle_never_interrupts_a_notification_reaction() {
        let mut engine = engine();
        engine.tick(0);
        // Notification: priority 3, 2600 ms.
        let notice = engine
            .handle(
                &ActivityEvent::NotificationReceived {
                    app: "Test".into(),
                    title: "Hello".into(),
                },
                1_000,
            )
            .unwrap();
        assert_eq!(notice.state, Mood::Curious);
        assert_eq!(notice.priority, priorities::NOTIFICATION);

        // While the reaction plays, ticks do not produce spontaneous animations.
        for t in (1_050..3_600).step_by(50) {
            assert!(engine.tick(t).is_none(), "unexpected command at t={t}");
        }
        // Once the reaction ends, the idle base (or a spontaneous animation
        // chosen by the idle base) follows.
        let after = engine.tick(3_600).unwrap();
        assert_eq!(after.state, Mood::Idle);
    }

    #[test]
    fn lower_priority_event_cannot_interrupt_user_reaction() {
        let mut engine = engine_quiet();
        engine.tick(0);
        let bounce = engine.handle(&ActivityEvent::UserClicked, 1_000).unwrap();
        assert_eq!(bounce.animation, "bounce");
        assert_eq!(bounce.priority, priorities::USER);

        let ignored = engine.handle(
            &ActivityEvent::NotificationReceived {
                app: "Test".into(),
                title: "Hi".into(),
            },
            1_200,
        );
        assert!(ignored.is_none());
        assert_eq!(engine.current_command().unwrap().animation, "bounce");
    }

    #[test]
    fn higher_priority_event_interrupts_active_reaction() {
        let mut engine = engine_quiet();
        engine.tick(0);
        engine
            .handle(
                &ActivityEvent::NotificationReceived {
                    app: "Test".into(),
                    title: "Hi".into(),
                },
                1_000,
            )
            .unwrap();
        let click = engine.handle(&ActivityEvent::UserClicked, 1_500).unwrap();
        assert_eq!(click.animation, "bounce");
    }

    #[test]
    fn media_plays_dance_then_groove_and_blocks_spontaneous_idle() {
        let mut engine = engine();
        let dance = engine.handle(&ActivityEvent::MediaStarted, 100).unwrap();
        assert_eq!(dance.state, Mood::Music);
        assert_eq!(dance.animation, "dance");

        // Reaction expires at 2500 -> resting groove.
        let groove = engine.tick(2_500).unwrap();
        assert_eq!(groove.state, Mood::Music);
        assert_eq!(groove.animation, "groove");

        // Even far in the future, no spontaneous idle while music plays.
        for t in (3_000..200_000).step_by(1_000) {
            assert!(engine.tick(t).is_none(), "unexpected command at t={t}");
        }
        assert_eq!(engine.context().media_playing, true);
    }

    #[test]
    fn track_change_nods_and_keeps_media_base() {
        let mut engine = engine_quiet();
        engine.handle(&ActivityEvent::MediaStarted, 100).unwrap();
        engine.tick(2_500).unwrap();
        let nod = engine.handle(&ActivityEvent::TrackChanged, 3_000).unwrap();
        assert_eq!(nod.animation, "nod");
        assert_eq!(nod.state, Mood::Music);
        let groove = engine.tick(4_800).unwrap();
        assert_eq!(groove.animation, "groove");
    }

    #[test]
    fn pausing_media_settles_back_to_idle() {
        let mut engine = engine();
        engine.handle(&ActivityEvent::MediaStarted, 100).unwrap();
        engine.tick(2_500).unwrap();

        let settle = engine.handle(&ActivityEvent::MediaPaused, 3_000).unwrap();
        assert_eq!(settle.state, Mood::Idle);
        assert_eq!(settle.animation, "settle");

        let idle = engine.tick(4_200).unwrap();
        assert_eq!(idle.state, Mood::Idle);
        assert_eq!(idle.animation, "breathe");
    }

    #[test]
    fn low_battery_startles_then_sleeps_until_charging() {
        let mut engine = engine();
        engine.tick(0);

        let startle = engine
            .handle(&ActivityEvent::BatteryLow { percent: 15 }, 500)
            .unwrap();
        assert_eq!(startle.state, Mood::Surprised);
        assert_eq!(startle.animation, "startle");

        let sleepy = engine.tick(2_000).unwrap();
        assert_eq!(sleepy.state, Mood::Sleepy);
        assert_eq!(sleepy.animation, "sleepy");
        assert_eq!(sleepy.priority, priorities::SYSTEM);

        // No spontaneous idle while the battery is low.
        for t in (6_000..120_000).step_by(1_000) {
            assert!(engine.tick(t).is_none(), "unexpected command at t={t}");
        }

        // Plugging in perks Bloop up; the resting state becomes idle again.
        let perk = engine
            .handle(&ActivityEvent::BatteryChargingStarted, 121_000)
            .unwrap();
        assert_eq!(perk.state, Mood::Happy);
        assert_eq!(perk.animation, "perk");
        let idle = engine.tick(123_000).unwrap();
        assert_eq!(idle.state, Mood::Idle);
        assert_eq!(idle.animation, "breathe");
    }

    #[test]
    fn battery_recovering_ends_sleepy_base() {
        let mut engine = engine_quiet();
        engine.tick(0);
        engine
            .handle(&ActivityEvent::BatteryLow { percent: 10 }, 100)
            .unwrap();
        engine.tick(1_700).unwrap(); // sleepy base
        let idle = engine.handle(&ActivityEvent::BatteryOk, 2_000).unwrap();
        assert_eq!(idle.state, Mood::Idle);
        assert_eq!(idle.animation, "breathe");
    }

    #[test]
    fn spontaneous_animations_respect_interval_cooldown_and_no_repeat() {
        let settings = BloopSettings {
            spontaneous_enabled: true,
            frequency: 5,
            ..BloopSettings::default()
        };
        let mut engine = BehaviorEngine::new(settings, 0xABCD_1234);

        let mut spontaneous: Vec<(u64, String)> = Vec::new();
        // 15 minutes of simulation, ticking every 100 ms.
        for t in (100..900_000).step_by(100) {
            if let Some(command) = engine.tick(t) {
                if command.priority == priorities::SPONTANEOUS
                    && command.animation != personality::BASE_IDLE_ANIMATION
                {
                    spontaneous.push((t, command.animation));
                }
            }
        }

        assert!(spontaneous.len() >= 10, "too few spontaneous: {}", spontaneous.len());
        assert!(spontaneous.len() <= 150, "too many spontaneous: {}", spontaneous.len());

        let min_gap = (personality::MIN_SPONTANEOUS_INTERVAL_MS as f64
            * personality::frequency_multiplier(5)) as u64;
        for pair in spontaneous.windows(2) {
            let (t0, a0) = &pair[0];
            let (t1, a1) = &pair[1];
            assert_ne!(a0, a1, "same animation repeated back-to-back at {t0} and {t1}");
            assert!(
                t1 - t0 >= min_gap - 100,
                "spontaneous animations too close: {t0} -> {t1}"
            );
        }

        // Every animation respects its own cooldown.
        for (index, (time, name)) in spontaneous.iter().enumerate() {
            let Some(kind) = personality::SPONTANEOUS.iter().find(|k| k.animation == name) else {
                panic!("unknown spontaneous animation {name}");
            };
            if let Some((next_time, _)) = spontaneous[index..]
                .iter()
                .skip(1)
                .find(|(_, later_name)| later_name == name)
            {
                assert!(
                    next_time - time >= kind.cooldown_ms,
                    "{name} reused after {} ms (cooldown {} ms)",
                    next_time - time,
                    kind.cooldown_ms
                );
            }
        }
    }

    #[test]
    fn disabling_spontaneous_animations_silences_idle() {
        let mut engine = engine_quiet();
        for t in (100..300_000).step_by(250) {
            if let Some(command) = engine.tick(t) {
                assert_eq!(command.animation, "breathe");
            }
        }
    }

    #[test]
    fn settings_change_takes_effect_while_running() {
        let mut engine = engine_quiet();
        engine.tick(0);
        engine.apply_settings(BloopSettings {
            spontaneous_enabled: true,
            frequency: 5,
            ..BloopSettings::default()
        });
        // The originally scheduled spontaneous time (12-15 s at freq 3) is
        // still in the future; once passed, Bloop should animate on its own.
        let mut saw_spontaneous = false;
        for t in (100..40_000).step_by(100) {
            if let Some(command) = engine.tick(t) {
                if command.animation != "breathe" {
                    saw_spontaneous = true;
                    break;
                }
            }
        }
        assert!(saw_spontaneous, "expected a spontaneous animation after enabling");
    }
}
