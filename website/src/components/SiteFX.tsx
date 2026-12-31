"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

export function SiteFX() {
  const pathname = usePathname();

  useEffect(() => {
    const els = Array.from(document.querySelectorAll<HTMLElement>(".rv"));
    if (!("IntersectionObserver" in window)) {
      els.forEach((el) => el.classList.add("in"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("in");
            io.unobserve(entry.target);
          }
        });
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [pathname]);

  // Client-side route changes to a hash (e.g. /features#music) need the new
  // DOM committed before the target exists. Use layout offsetTop instead of
  // scrollIntoView: the target may still carry the 26px .rv reveal transform,
  // which would otherwise land the scene 26px too high once it settles.
  useEffect(() => {
    if (!window.location.hash) return;
    const id = decodeURIComponent(window.location.hash.slice(1));
    const raf = requestAnimationFrame(() => {
      const el = document.getElementById(id);
      if (!el) return;
      let top = 0;
      let node: HTMLElement | null = el;
      while (node) {
        top += node.offsetTop;
        node = node.offsetParent as HTMLElement | null;
      }
      const pad = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
      window.scrollTo(0, Math.max(0, top - pad));
    });
    return () => cancelAnimationFrame(raf);
  }, [pathname]);

  return null;
}
