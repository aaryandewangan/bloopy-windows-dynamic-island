import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

export type CaptureStatus = "idle" | "requesting" | "live" | "error";

function describeCaptureError(error: unknown, device: "camera" | "microphone"): string {
  const name = error instanceof Error ? error.name : "";
  switch (name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
      return device === "camera"
        ? "Camera access was blocked. Check Windows Settings › Privacy & security › Camera."
        : "Microphone access was blocked. Check Windows Settings › Privacy & security › Microphone.";
    case "NotFoundError":
    case "DevicesNotFoundError":
      return device === "camera" ? "No camera was found on this PC." : "No microphone was found on this PC.";
    case "NotReadableError":
    case "TrackStartError":
      return device === "camera"
        ? "The camera is busy or unavailable — another app may be using it."
        : "The microphone is busy or unavailable — another app may be using it.";
    case "OverconstrainedError":
      return device === "camera"
        ? "This camera doesn't support the requested preview format."
        : "This microphone doesn't support the requested audio format.";
    case "SecurityError":
      return "Device capture isn't allowed in this window.";
    default:
      if (error instanceof Error && error.message) {
        return `Couldn't start the ${device}: ${error.message}`;
      }
      return `Couldn't start the ${device}.`;
  }
}

function releaseStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => {
    try {
      track.stop();
    } catch {
      // Track was already ended.
    }
  });
}

export interface CameraPreview {
  status: CaptureStatus;
  error: string | null;
  videoRef: RefObject<HTMLVideoElement | null>;
  start: () => void;
  stop: () => void;
}

/**
 * Optional live camera preview for the Camera panel. Capture only runs after
 * the user presses Start, and every track is stopped when the panel closes,
 * the island collapses or the user presses Stop. Nothing is recorded.
 */
export function useCameraPreview(): CameraPreview {
  const [status, setStatus] = useState<CaptureStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sessionRef = useRef(0);

  const stop = useCallback(() => {
    sessionRef.current += 1;
    releaseStream(streamRef.current);
    streamRef.current = null;
    const video = videoRef.current;
    if (video) {
      try {
        video.pause();
      } catch {
        // Ignore a video that was never playing.
      }
      video.srcObject = null;
    }
    setStatus("idle");
    setError(null);
  }, []);

  const start = useCallback(() => {
    if (streamRef.current) return;
    const session = sessionRef.current + 1;
    sessionRef.current = session;
    setStatus("requesting");
    setError(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus("error");
      setError("This window doesn't expose camera capture. Update WebView2 and try again.");
      return;
    }

    void navigator.mediaDevices
      .getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: "user",
        },
        audio: false,
      })
      .then(async (stream) => {
        if (sessionRef.current !== session) {
          releaseStream(stream);
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          try {
            await video.play();
          } catch {
            // Autoplay is muted/allowed in the webview; if it still fails the
            // stream is visible on the next frame once the user interacts.
          }
        }
        if (sessionRef.current === session) setStatus("live");
      })
      .catch((captureError: unknown) => {
        if (sessionRef.current !== session) return;
        releaseStream(streamRef.current);
        streamRef.current = null;
        setStatus("error");
        setError(describeCaptureError(captureError, "camera"));
      });
  }, []);

  useEffect(
    () => () => {
      sessionRef.current += 1;
      releaseStream(streamRef.current);
      streamRef.current = null;
      const video = videoRef.current;
      if (video) video.srcObject = null;
    },
    [],
  );

  return { status, error, videoRef, start, stop };
}

export interface MicTesterState {
  status: CaptureStatus;
  error: string | null;
  /** Smoothed input level from 0 (quiet) to 1 (full scale). */
  level: number;
  /** Rough dBFS reading, or null while idle. */
  db: number | null;
  /** Rolling waveform history (0..1) for the level visualiser. */
  history: number[];
  start: () => void;
  stop: () => void;
}

const HISTORY_POINTS = 46;
const UI_INTERVAL_MS = 55;

/**
 * Live microphone level meter using Web Audio. Opens the default input only
 * while the test is running, never records or uploads audio, and stops the
 * stream when the panel closes or the island collapses.
 */
export function useMicTester(): MicTesterState {
  const [status, setStatus] = useState<CaptureStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const [db, setDb] = useState<number | null>(null);
  const [history, setHistory] = useState<number[]>([]);

  const streamRef = useRef<MediaStream | null>(null);
  const contextRef = useRef<AudioContext | null>(null);
  const rafRef = useRef(0);
  const sessionRef = useRef(0);
  const smoothedRef = useRef(0);
  const historyRef = useRef<number[]>([]);

  const resetRefs = useCallback(() => {
    window.cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
    releaseStream(streamRef.current);
    streamRef.current = null;
    const context = contextRef.current;
    contextRef.current = null;
    if (context) void context.close().catch(() => undefined);
    smoothedRef.current = 0;
    historyRef.current = [];
  }, []);

  const stop = useCallback(() => {
    sessionRef.current += 1;
    resetRefs();
    setStatus("idle");
    setError(null);
    setLevel(0);
    setDb(null);
    setHistory([]);
  }, [resetRefs]);

  const start = useCallback(() => {
    if (streamRef.current) return;
    const session = sessionRef.current + 1;
    sessionRef.current = session;
    setStatus("requesting");
    setError(null);
    setLevel(0);
    setDb(null);
    setHistory([]);
    historyRef.current = [];
    smoothedRef.current = 0;

    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus("error");
      setError("This window doesn't expose microphone capture. Update WebView2 and try again.");
      return;
    }

    void navigator.mediaDevices
      .getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
        video: false,
      })
      .then(async (stream) => {
        if (sessionRef.current !== session) {
          releaseStream(stream);
          return;
        }
        streamRef.current = stream;
        const context = new AudioContext();
        contextRef.current = context;
        if (context.state === "suspended") {
          await context.resume().catch(() => undefined);
        }
        if (sessionRef.current !== session) {
          releaseStream(streamRef.current);
          streamRef.current = null;
          if (contextRef.current === context) {
            contextRef.current = null;
            void context.close().catch(() => undefined);
          }
          return;
        }

        const analyser = context.createAnalyser();
        analyser.fftSize = 2048;
        analyser.smoothingTimeConstant = 0.15;
        const source = context.createMediaStreamSource(stream);
        // Intentionally not connected to context.destination (no feedback).
        source.connect(analyser);

        const samples = new Float32Array(analyser.fftSize);
        let lastUi = 0;
        setStatus("live");

        const tick = (time: number) => {
          if (sessionRef.current !== session) return;
          analyser.getFloatTimeDomainData(samples);
          let sumSquares = 0;
          for (let index = 0; index < samples.length; index += 1) {
            const sample = samples[index];
            sumSquares += sample * sample;
          }
          const rms = Math.sqrt(sumSquares / samples.length);
          const rawDb = rms > 0 ? Math.max(-60, Math.min(0, 20 * Math.log10(rms))) : -60;
          const targetLevel = Math.max(0, Math.min(1, (rawDb + 60) / 60));
          smoothedRef.current += (targetLevel - smoothedRef.current) * 0.35;

          if (time - lastUi >= UI_INTERVAL_MS) {
            lastUi = time;
            const nextHistory = [...historyRef.current, smoothedRef.current];
            if (nextHistory.length > HISTORY_POINTS) {
              nextHistory.splice(0, nextHistory.length - HISTORY_POINTS);
            }
            historyRef.current = nextHistory;
            setLevel(smoothedRef.current);
            setDb(Math.round(rawDb * 10) / 10);
            setHistory(nextHistory);
          }
          rafRef.current = window.requestAnimationFrame(tick);
        };
        rafRef.current = window.requestAnimationFrame(tick);
      })
      .catch((captureError: unknown) => {
        if (sessionRef.current !== session) return;
        resetRefs();
        setStatus("error");
        setError(describeCaptureError(captureError, "microphone"));
      });
  }, [resetRefs]);

  useEffect(
    () => () => {
      sessionRef.current += 1;
      resetRefs();
    },
    [resetRefs],
  );

  return { status, error, level, db, history, start, stop };
}
