import type {
  AnimationCommand,
  BatteryInfo,
  DeviceInfo,
  GameInfo,
  MediaInfo,
} from "./bridge";

/**
 * Bloop's own feeling/activity model, inspired by the way visi separates
 * emotions from what a character is doing. Feelings shape the face and tint;
 * activities shape posture and motion. Nothing here is shown as a debug label.
 */
export type Feeling =
  | "calm"
  | "warm"
  | "curious"
  | "delighted"
  | "startled"
  | "focused"
  | "sleepy"
  | "uneasy"
  | "proud"
  | "neutral";

export type Activity = "idle" | "listening" | "dancing" | "gaming" | "working" | "resting";

export interface Emotion {
  feeling: Feeling;
  activity: Activity;
  /** 0..1, used for tint strength and motion amplitude. */
  intensity: number;
}

export interface EmotionInput {
  command: AnimationCommand;
  media: MediaInfo;
  battery: BatteryInfo;
  devices: Pick<DeviceInfo, "microphone" | "camera">;
  game: GameInfo;
  /** True while Bloop's own camera preview or mic test is reading a device. */
  capturing?: boolean;
}

/** Transient reactions the behavior engine asks for, keyed by animation. */
const REACTIONS: Record<string, Emotion> = {
  startle: { feeling: "startled", activity: "idle", intensity: 1 },
  stretch: { feeling: "sleepy", activity: "idle", intensity: 0.55 },
  yawn: { feeling: "sleepy", activity: "resting", intensity: 0.7 },
  doze: { feeling: "sleepy", activity: "resting", intensity: 0.8 },
  sleepy: { feeling: "sleepy", activity: "resting", intensity: 0.8 },
  bounce: { feeling: "delighted", activity: "idle", intensity: 0.85 },
  celebrate: { feeling: "proud", activity: "idle", intensity: 0.95 },
  perk: { feeling: "warm", activity: "idle", intensity: 0.65 },
  hop: { feeling: "delighted", activity: "idle", intensity: 0.6 },
  wiggle: { feeling: "delighted", activity: "dancing", intensity: 0.55 },
  peek: { feeling: "curious", activity: "listening", intensity: 0.6 },
  look_around: { feeling: "curious", activity: "listening", intensity: 0.45 },
  tilt: { feeling: "curious", activity: "listening", intensity: 0.5 },
  notice: { feeling: "curious", activity: "listening", intensity: 0.7 },
  dance: { feeling: "delighted", activity: "dancing", intensity: 0.9 },
  groove: { feeling: "delighted", activity: "dancing", intensity: 0.7 },
  nod: { feeling: "delighted", activity: "dancing", intensity: 0.6 },
  settle: { feeling: "calm", activity: "idle", intensity: 0.35 },
};

/** Derives how Bloop feels and what it is doing from live system context. */
export function deriveEmotion(input: EmotionInput): Emotion {
  const { command, media, battery, devices, game, capturing = false } = input;

  // A sudden ping or startle wins for the brief reaction the engine scheduled.
  if (command.animation === "startle") return REACTIONS.startle;
  if (command.animation === "notice") return REACTIONS.notice;

  // Playing a game: locked in, watching the session. A yawn/stretch break
  // from the idle engine should not make Bloop look bored mid-match.
  if (game.active) {
    return { feeling: "focused", activity: "gaming", intensity: 0.9 };
  }

  // Music makes Bloop happy and dancy; the transient reactions (track change
  // nod, beat bounce) still shade the expression.
  if (media.playing) {
    if (REACTIONS[command.animation] && command.animation !== "settle") {
      const reaction = REACTIONS[command.animation];
      if (reaction.feeling === "delighted") return reaction;
    }
    return { feeling: "delighted", activity: "dancing", intensity: 0.8 };
  }

  // A live mic tester or camera preview: Bloop listens/looks curiously.
  if (capturing || devices.microphone || devices.camera) {
    return { feeling: "curious", activity: "listening", intensity: 0.7 };
  }

  // Low battery makes Bloop drowsy; charging perks it up.
  if (battery.low && !battery.charging) {
    return { feeling: "sleepy", activity: "resting", intensity: 0.75 };
  }

  const reaction = REACTIONS[command.animation];
  if (reaction) return reaction;

  if (battery.charging) {
    return { feeling: "warm", activity: "idle", intensity: 0.55 };
  }
  return { feeling: "calm", activity: "idle", intensity: 0.35 };
}

/** Tint colour blended into the body for each feeling. */
export const FEELING_TINTS: Record<Feeling, string> = {
  calm: "#B9F5D8",
  warm: "#FFC98B",
  curious: "#8FD3FF",
  delighted: "#FFE08A",
  startled: "#FFB3A7",
  focused: "#B8A6FF",
  sleepy: "#9DB6FF",
  uneasy: "#C5D0D6",
  proud: "#FFD166",
  neutral: "#D9E2DE",
};

export function feelingLabel(feeling: Feeling): string {
  return feeling.charAt(0).toUpperCase() + feeling.slice(1);
}


