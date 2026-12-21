import { useEffect, useRef, useState } from "react";
import type { AccentName, FeelingName } from "visi-react";

import { pulseMascot, setMascotMode, type MascotMode } from "../services/mascot";
import { chirp, startIdleFidget, startListeningFidget, startSinging } from "../services/mascotAnim";
import type {
  AnimationCommand,
  BatteryInfo,
  DeviceInfo,
  GameInfo,
  HardwareInfo,
  MediaInfo,
  NotificationInfo,
  VisiSettings,
} from "../services/bridge";
import { getBloopVisi, syncBloopVisi } from "../services/visi";

const ANIMATION_ACCENT: Record<string, AccentName> = {
  bounce: "up-nod", celebrate: "up-nod", perk: "up-nod", hop: "up-nod",
  wiggle: "small-beat", dance: "small-beat", groove: "small-beat", nod: "soft-nod",
  peek: "glance", look_around: "look-away", tilt: "tilt", notice: "tilt",
  stretch: "tilt", startle: "shake",
};

const LISTEN_ACCENT: Record<string, AccentName> = {
  bounce: "soft-nod", celebrate: "soft-nod", perk: "soft-nod", hop: "soft-nod",
  wiggle: "tilt", dance: "tilt", groove: "tilt", nod: "soft-nod",
  peek: "glance", look_around: "glance", tilt: "tilt", notice: "tilt",
  stretch: "tilt", startle: "shake",
};

type Scene = "capture" | "game" | "music" | "low" | "charging" | "charged" | "idle";

/** Idle-time stages (seconds without any event or interaction). */
const IDLE_STAGES: [number, FeelingName][] = [
  [45, "curious"],
  [120, "docile"],
  [210, "unsure"],
  [300, "deflated"],
  [420, "angry"],
];

function idleFeeling(quietSeconds: number): FeelingName | null {
  let feeling: FeelingName | null = null;
  for (const [at, name] of IDLE_STAGES) if (quietSeconds >= at) feeling = name;
  return feeling;
}
interface BloopVisiInput {
  command: AnimationCommand;
  media: MediaInfo;
  notification: NotificationInfo;
  battery: BatteryInfo;
  hardware: HardwareInfo;
  game: GameInfo;
  devices: DeviceInfo;
  expanded: boolean;
  visi: VisiSettings;
}

/** Drives the shared store from events: every feeling has a reason. */
export function useBloopVisi(input: BloopVisiInput) {
  const { command, media, notification, battery, hardware, game, devices, expanded } = input;
  syncBloopVisi(input.visi);
  const capturing = devices.microphone || devices.camera;
  const scene: Scene = capturing
    ? "capture"
    : game.active
      ? "game"
      : media.playing
        ? "music"
        : battery.low && !battery.charging
          ? "low"
          : battery.charging
            ? battery.percent !== null && battery.percent >= 99
              ? "charged"
              : "charging"
            : "idle";
  const muted = devices.mic_muted === true;
  const noteKey = notification.title || notification.body
    ? `${notification.app}|${notification.title}|${notification.body}`
    : "";
  const userTick = command.priority <= 5 ? command.nonce : 0;
  const [quietSecs, setQuietSecs] = useState(0);
  const idle = idleFeeling(quietSecs);
  let baseFeeling: FeelingName | null;
  let baseActivity: "idle" | "listen" | "speak";
  if (scene === "capture") {
    baseFeeling = muted ? "disdainful" : "curious";
    baseActivity = "listen";
  } else if (scene === "game") {
    baseFeeling = hardware.fps != null && hardware.fps < 30 ? "unsure" : "curious";
    baseActivity = "listen";
  } else if (scene === "music") {
    baseFeeling = "delighted";
    baseActivity = "speak";
  } else if (scene === "low") {
    baseFeeling = "deflated";
    baseActivity = "idle";
  } else if (scene === "charging") {
    baseFeeling = "warm";
    baseActivity = "idle";
  } else if (scene === "charged") {
    baseFeeling = "delighted";
    baseActivity = "idle";
  } else {
    baseFeeling = muted ? "disdainful" : idle;
    baseActivity = "idle";
  }
  const applyBase = () => {
    const v = getBloopVisi();
    if (baseActivity === "listen") v.listen();
    else if (baseActivity === "speak") v.speak();
    else v.idle();
    v.feel(baseFeeling, { over: 0.5 });
  };
  const applyBaseRef = useRef(applyBase);
  applyBaseRef.current = applyBase;
  const sceneRef = useRef(scene);
  sceneRef.current = scene;
  const transientUntil = useRef(0);
  const lastActivity = useRef(Date.now());

  // Any event, panel interaction or non-spontaneous command resets the idle clock.
  useEffect(() => {
    lastActivity.current = Date.now();
    setQuietSecs(0);
  }, [scene, expanded, userTick, noteKey, muted]);

  useEffect(() => {
    if (scene !== "idle") return;
    const tick = () => setQuietSecs(Math.floor((Date.now() - lastActivity.current) / 1000));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [scene, userTick, noteKey, expanded, muted]);

  useEffect(() => {
    if (Date.now() < transientUntil.current) return;
    applyBase();
  }, [scene, baseFeeling, baseActivity, input.visi]);

  // When music, a game or capture ends, Bloop settles with a neutral face
  // for a moment before returning to its resting mood.
  const previousScene = useRef<Scene>(scene);
  useEffect(() => {
    const previous = previousScene.current;
    previousScene.current = scene;
    if (previous === "idle" || scene !== "idle") return;
    transientUntil.current = Date.now() + 2200;
    getBloopVisi().feel("neutral", { hold: 2.2, over: 0.45 });
    const id = window.setTimeout(() => applyBaseRef.current(), 2200);
    return () => window.clearTimeout(id);
  }, [scene]);
  useEffect(() => {
    const mode: MascotMode = scene === "charged" ? "charging" : scene;
    setMascotMode(mode);
  }, [scene]);

  useEffect(() => {
    if (scene !== "music" || !media.playing) return;
    return startSinging();
  }, [scene, media.playing]);

  useEffect(() => {
    if (scene !== "game" && scene !== "capture") return;
    return startListeningFidget(scene);
  }, [scene]);

  useEffect(() => startIdleFidget(() => sceneRef.current === "idle"), []);
  // A new notification startles Bloop, then the current event feeling returns.
  const lastNote = useRef(noteKey);
  useEffect(() => {
    if (!noteKey || noteKey === lastNote.current) {
      lastNote.current = noteKey;
      return;
    }
    lastNote.current = noteKey;
    transientUntil.current = Date.now() + 1900;
    getBloopVisi().feel("startled", { hold: 1.9, over: 0.25 });
    getBloopVisi().accent("shake", { size: 1.1 });
    pulseMascot("notify", 1900);
    const id = window.setTimeout(() => applyBaseRef.current(), 1900);
    return () => window.clearTimeout(id);
  }, [noteKey]);

  // Opening the panel greets you with a warm nod, then returns to the event.
  const wasExpanded = useRef(expanded);
  useEffect(() => {
    if (expanded && !wasExpanded.current) {
      transientUntil.current = Date.now() + 1800;
      getBloopVisi().feel("warm", { hold: 1.8, over: 0.35 });
      getBloopVisi().accent("tilt", { size: 0.9 });
      pulseMascot("greet", 1600);
      wasExpanded.current = expanded;
      const id = window.setTimeout(() => applyBaseRef.current(), 1800);
      return () => window.clearTimeout(id);
    }
    wasExpanded.current = expanded;
  }, [expanded]);
  const lastNonce = useRef(0);
  useEffect(() => {
    if (command.nonce === lastNonce.current) return;
    const first = lastNonce.current === 0;
    lastNonce.current = command.nonce;
    if (first) return;
    const listening = scene === "game" || scene === "capture";
    const accent = listening ? LISTEN_ACCENT[command.animation] : ANIMATION_ACCENT[command.animation];
    if (listening || scene === "music") {
      if (accent) getBloopVisi().accent(accent, { size: 0.95 });
    } else {
      chirp(accent, undefined, 1400, () => {
        if (sceneRef.current === scene) getBloopVisi().idle();
      });
    }
  }, [command.nonce, command.animation, scene]);
}
