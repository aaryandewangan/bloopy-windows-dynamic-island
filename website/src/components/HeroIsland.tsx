"use client";

import { useEffect, useRef, useState } from "react";
import { IslandPreview, IslandPill, ISLAND_MODES } from "./IslandMock";
import { StoreBadgeStatic } from "./StoreBadge";
import { REPO_URL, VERSION, asset } from "../lib/site";

const CYCLE_MS = 6400;
const CLOSED_PORTION = 0.1;

export function HeroIsland() {
  const [index, setIndex] = useState(0);
  const [cycle, setCycle] = useState(0);
  const [progress, setProgress] = useState(0.16);
  const [reduced, setReduced] = useState(false);
  const [inView, setInView] = useState(true);
  const [tabVisible, setTabVisible] = useState(true);
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setReduced(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([entry]) => setInView(entry.isIntersecting),
      { threshold: 0.05 },
    );
    io.observe(el);
    const onVis = () => setTabVisible(!document.hidden);
    onVis();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  useEffect(() => {
    if (reduced || !inView || !tabVisible) return;
    let raf = 0;
    const start = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / CYCLE_MS);
      setProgress(p);
      if (p >= 1) {
        setIndex((i) => (i + 1) % ISLAND_MODES.length);
        return;
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [index, cycle, reduced, inView, tabVisible]);

  const mode = ISLAND_MODES[index];
  const open = reduced || progress > CLOSED_PORTION;

  const select = (i: number) => {
    setIndex(i);
    setProgress(reduced ? 1 : 0.16);
    setCycle((c) => c + 1);
  };

  return (
    <section ref={sectionRef} className="hero" id="top" aria-labelledby="hero-title">
      <div className="sky" aria-hidden="true">
        <div className="sky__stars" />
        <div className="sky__glow sky__glow--a" />
        <div className="sky__glow sky__glow--b" />
        <div className="sky__glow sky__glow--c" />
        <div className="sky__ridge sky__ridge--back" />
        <div className="sky__ridge sky__ridge--front" />
      </div>

      <div
        className={`hero-isl${open ? " is-open" : ""}`}
        role="img"
        aria-label={`The Bloop island at the top of the page: ${mode.label} — ${mode.blurb}`}
      >
        <div className="hero-isl__scale">
          {open ? (
            <IslandPreview mode={mode.id} />
          ) : (
            <IslandPill />
          )}
        </div>
      </div>

      <div className="hero-tabs">
        <div className="tabs" id="steps" role="group" aria-label="See what the island does">
          {ISLAND_MODES.map((m, i) => (
            <button
              key={m.id}
              type="button"
              className={`step${i === index ? " on" : ""}`}
              aria-pressed={i === index}
              onClick={() => select(i)}
            >
              <i
                aria-hidden="true"
                style={{ width: i === index && !reduced ? `${Math.round(progress * 100)}%` : 0 }}
              />
              {m.label}
            </button>
          ))}
        </div>
        <p className="hero-blurb" aria-live="polite">
          {mode.blurb}
        </p>
      </div>

      <div className="hero-copy">
        <p className="eyebrow">Bloop {VERSION} · Windows 10 &amp; 11 · x64</p>
        <h1 id="hero-title">
          A little life,
          <span>at the top of your screen.</span>
        </h1>
        <p className="lede">
          Music with synced lyrics, a focus timer that ends on your chime, live PC stats, quiet
          notifications, shelf files, clipboard history and your calendar — one small island,
          and Bloop watching back.
        </p>
        <div className="ctas">
          <StoreBadgeStatic />
          <a className="cta-ghost" href={REPO_URL} target="_blank" rel="noreferrer">
            View on GitHub
          </a>
        </div>
        <p className="hero-fine">
          Free on the Microsoft Store · No account, no telemetry
        </p>
        <figure className="hero-video">
          <div className="hero-video__frame">
            <video
              autoPlay={!reduced}
              muted
              loop
              playsInline
              controls
              preload="metadata"
              poster={asset("/assets/video/bloop-poster.jpg")}
              aria-label="Bloop in motion: a 60 second tour of the desktop island, music, game HUD, shelf tools and phone transfer"
            >
              <source src={asset("/assets/video/bloop-in-motion.mp4")} type="video/mp4" />
            </video>
          </div>
          <figcaption className="hero-video__cap">Bloop in motion · 60 seconds</figcaption>
        </figure>
      </div>
    </section>
  );
}
