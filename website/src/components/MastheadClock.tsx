"use client";

import { useEffect, useState } from "react";

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function noteFor(hour: number) {
  if (hour >= 5 && hour < 12) return "Bloop is up.";
  if (hour >= 12 && hour < 17) return "Bloop is on.";
  if (hour >= 17 && hour < 22) return "Bloop is winding down.";
  return "Bloop is up late.";
}

export function MastheadClock() {
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 20000);
    return () => window.clearInterval(timer);
  }, []);

  const time = now ? `${pad(now.getHours())}:${pad(now.getMinutes())}` : "07:15";
  const note = now ? noteFor(now.getHours()) : "Bloop is up.";

  return (
    <p className="masthead__meta">
      <span className="masthead__time">{time}</span>
      <span>{note}</span>
    </p>
  );
}
