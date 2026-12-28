"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import {
  AlertsArt,
  FocusArt,
  GameArt,
  MorningArt,
  MusicArt,
  PrivacyArt,
} from "./MomentArt";

const MOMENTS = [
  {
    id: "home",
    time: "07:15",
    title: "Bloop wakes up",
    blurb: "Clock, weather and today's notes — the whole morning in one calm glance.",
    tag: "Home",
    tone: "blue",
    Art: MorningArt,
  },
  {
    id: "music",
    time: "08:40",
    title: "Press play",
    blurb: "Windows media controls, synced lyrics and a 16-band visualizer that stays in memory.",
    tag: "Music",
    tone: "pink",
    Art: MusicArt,
  },
  {
    id: "focus",
    time: "10:05",
    title: "Lock in",
    blurb: "A 25-minute Focus timer that keeps counting in Rust, even when Bloop tucks itself away.",
    tag: "Focus",
    tone: "olive",
    Art: FocusArt,
  },
  {
    id: "play",
    time: "13:30",
    title: "Game on",
    blurb: "Frame rate, 1% lows and frame times from PresentMon — no game hooks, no injection.",
    tag: "Play",
    tone: "orange",
    Art: GameArt,
  },
  {
    id: "alerts",
    time: "16:45",
    title: "A gentle tap",
    blurb: "Alerts grouped by app. Snoozing hides them in Bloop and leaves Windows' own copy alone.",
    tag: "Alerts",
    tone: "lilac",
    Art: AlertsArt,
  },
  {
    id: "private",
    time: "21:30",
    title: "Curtains down",
    blurb: "Camera and mic previews stay on your PC; notification text is never sent. No accounts, ads or telemetry.",
    tag: "Private",
    tone: "ink",
    Art: PrivacyArt,
  },
];

const LAST = MOMENTS.length - 1;
const MAX_EYE = 4.4;

export function DayStrip() {
  const railRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef(0);
  const dragRef = useRef({ down: false, startX: 0, startLeft: 0, pointerId: -1 });
  const [progress, setProgress] = useState(0);
  const [dragging, setDragging] = useState(false);
  const active = Math.round(progress * LAST);

  const sync = useCallback(() => {
    const el = railRef.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    const next = max > 0 ? Math.min(1, Math.max(0, el.scrollLeft / max)) : 0;
    setProgress(next);
  }, []);

  useEffect(() => {
    const el = railRef.current;
    if (!el) return;
    const onScroll = () => {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = requestAnimationFrame(sync);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", sync);
    sync();
    return () => {
      cancelAnimationFrame(frameRef.current);
      el.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", sync);
    };
  }, [sync]);

  const reduceMotion = () =>
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const goTo = useCallback((index: number, smooth = true) => {
    const el = railRef.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    if (max <= 0) return;
    const clamped = Math.min(LAST, Math.max(0, index));
    el.scrollTo({
      left: max * (clamped / LAST),
      behavior: smooth && !reduceMotion() ? "smooth" : "auto",
    });
  }, []);

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const el = railRef.current;
    if (!el) return;
    const drag = dragRef.current;
    if (drag.down) {
      el.scrollLeft = drag.startLeft - (event.clientX - drag.startX);
      return;
    }
    if (event.pointerType !== "mouse") return;
    const panels = el.querySelectorAll<HTMLElement>(".moment");
    panels.forEach((panel) => {
      const art = panel.querySelector<HTMLElement>(".moment__art");
      if (!art) return;
      const rect = art.getBoundingClientRect();
      const dx = event.clientX - (rect.left + rect.width / 2);
      const dy = event.clientY - (rect.top + rect.height / 2);
      const dist = Math.hypot(dx, dy) || 1;
      const mag = Math.min(MAX_EYE, dist / 38);
      panel.style.setProperty("--eye-x", ((dx / dist) * mag).toFixed(2));
      panel.style.setProperty("--eye-y", ((dy / dist) * mag).toFixed(2));
    });
  };

  const resetEyes = () => {
    railRef.current?.querySelectorAll<HTMLElement>(".moment").forEach((panel) => {
      panel.style.setProperty("--eye-x", "0");
      panel.style.setProperty("--eye-y", "0");
    });
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "touch" || event.button !== 0) return;
    const el = railRef.current;
    if (!el) return;
    dragRef.current = {
      down: true,
      startX: event.clientX,
      startLeft: el.scrollLeft,
      pointerId: event.pointerId,
    };
    el.setPointerCapture(event.pointerId);
    setDragging(true);
  };

  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const el = railRef.current;
    const drag = dragRef.current;
    if (!drag.down) return;
    if (el?.hasPointerCapture(drag.pointerId)) el.releasePointerCapture(drag.pointerId);
    drag.down = false;
    drag.pointerId = -1;
    setDragging(false);
    if (event.pointerType === "touch") resetEyes();
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== railRef.current) return;
    if (event.key === "ArrowRight") {
      event.preventDefault();
      goTo(active + 1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      goTo(active - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      goTo(0);
    } else if (event.key === "End") {
      event.preventDefault();
      goTo(LAST);
    }
  };

  return (
    <div className="day">
      <div
        ref={railRef}
        className="day-rail"
        role="group"
        tabIndex={0}
        aria-label="A day with Bloop — six small rituals. Drag, scroll, or use the left and right arrow keys to move through the day."
        data-dragging={dragging ? "true" : "false"}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onPointerLeave={() => {
          if (!dragRef.current.down) resetEyes();
        }}
        onKeyDown={onKeyDown}
      >
        {MOMENTS.map((moment, index) => {
          const Art = moment.Art;
          return (
            <article
              key={moment.id}
              className="moment"
              data-tone={moment.tone}
              data-active={index === active ? "true" : "false"}
              aria-labelledby={`moment-${moment.id}`}
            >
              <div className="moment__art">
                <Art />
              </div>
              <div className="moment__meta">
                <div className="moment__head">
                  <span className="moment__time">{moment.time}</span>
                  <h3 id={`moment-${moment.id}`}>{moment.title}</h3>
                </div>
                <p className="moment__blurb">{moment.blurb}</p>
                <span className="moment__tag">{moment.tag}</span>
              </div>
            </article>
          );
        })}
      </div>

      <div className="day-foot wrap">
        <div className="timeline">
          <div className="timeline__track" aria-hidden="true">
            <span className="timeline__base" />
            <span className="timeline__fill" style={{ width: `${progress * 100}%` }} />
            {MOMENTS.map((moment, index) => (
              <span
                key={moment.id}
                className="timeline__tickmark"
                data-on={index <= active ? "true" : "false"}
                style={{ left: `${(index / LAST) * 100}%` }}
              />
            ))}
            <span className="timeline__dot" style={{ left: `${progress * 100}%` }} />
          </div>
          <div className="timeline__ticks">
            {MOMENTS.map((moment, index) => (
              <button
                key={moment.id}
                type="button"
                className="timeline__tick"
                data-pos={index === 0 ? "first" : index === LAST ? "last" : "mid"}
                data-on={index === active ? "true" : "false"}
                style={{ left: `${(index / LAST) * 100}%` }}
                aria-label={`Jump to ${moment.time} — ${moment.title}`}
                aria-current={index === active ? "true" : undefined}
                onClick={() => goTo(index)}
              >
                {moment.time}
              </button>
            ))}
          </div>
        </div>
        <div className="day-arrows" role="group" aria-label="Move through the day">
          <button
            type="button"
            className="day-arrow"
            aria-label="Previous moment"
            disabled={active === 0}
            onClick={() => goTo(active - 1)}
          >
            <ArrowLeft size={17} strokeWidth={2.2} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="day-arrow"
            aria-label="Next moment"
            disabled={active === LAST}
            onClick={() => goTo(active + 1)}
          >
            <ArrowRight size={17} strokeWidth={2.2} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
