import { useEffect, useState } from "react";

import { bridge, IS_MOCK } from "../services/bridge";

const BARS = 16;

/** Live system-output spectrum (WASAPI loopback in Rust). Bars are real audio
 * levels, not an animation: silence shows flat bars. */
export function AudioVisualizer() {
  const [bands, setBands] = useState<number[]>(() => Array(BARS).fill(0));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (IS_MOCK) {
      // Browser preview: subtle static demo bars so the layout is visible.
      setBands([0.12, 0.3, 0.52, 0.38, 0.66, 0.82, 0.55, 0.42, 0.7, 0.9, 0.6, 0.44, 0.3, 0.2, 0.14, 0.08]);
      return;
    }
    let alive = true;
    const offs: Array<() => void> = [];
    void (async () => {
      try {
        const [offSpectrum, offError] = await Promise.all([
          bridge.onSpectrum((next) => {
            if (alive && Array.isArray(next)) setBands(next.slice(0, BARS));
          }),
          bridge.onSpectrumError((message) => {
            if (alive) setError(message);
          }),
        ]);
        offs.push(offSpectrum, offError);
        if (alive) await bridge.startVisualizer();
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      alive = false;
      offs.forEach((off) => off());
      void bridge.stopVisualizer().catch(() => undefined);
    };
  }, []);

  return (
    <div className="visualizer" role="img" aria-label="Live audio spectrum of system output">
      <div className="visualizer__bars" aria-hidden="true">
        {Array.from({ length: BARS }, (_, index) => {
          const value = bands[index] ?? 0;
          return <span key={index} style={{ height: `${Math.max(6, Math.round(value * 100))}%` }} />;
        })}
      </div>
      <span className="visualizer__caption">
        {error ? `Visualizer unavailable: ${error}` : "System audio · live spectrum (nothing is recorded)"}
      </span>
    </div>
  );
}
