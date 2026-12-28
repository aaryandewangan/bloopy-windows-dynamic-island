"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, ChevronDown, Download, Github } from "lucide-react";
import "../styles/nav.css";

export const REPO_URL =
  "https://github.com/aaryandewangan/bloopy-windows-dynamic-island";
export const RELEASE_URL = `${REPO_URL}/releases/tag/v3.0.0`;
export const DOWNLOAD_URL = `${REPO_URL}/releases/download/v3.0.0/Bloop-3.0.0-portable-x64.zip`;

const LINKS = [
  { id: "top", label: "Today", state: "Bloop is up" },
  { id: "rituals", label: "Rituals", state: "Six small rituals" },
  { id: "pages", label: "Pages", state: "Eight little pages" },
  { id: "privacy", label: "Privacy", state: "Local-first" },
  { id: "download", label: "Download", state: "v3.0.0 · free" },
];

export function IslandNav() {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [active, setActive] = useState("top");
  const rootRef = useRef<HTMLElement>(null);
  const open = hovered || focused || pinned;
  const stateLabel = LINKS.find((link) => link.id === active)?.state ?? "Bloop is up";

  useEffect(() => {
    let frame = 0;
    const pick = () => {
      frame = 0;
      let current = LINKS[0].id;
      for (const link of LINKS) {
        const node = document.getElementById(link.id);
        if (node && node.getBoundingClientRect().top <= 180) current = link.id;
      }
      setActive(current);
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(pick);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    pick();
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setPinned(false);
        setHovered(false);
        setFocused(false);
        (document.activeElement as HTMLElement | null)?.blur();
      }
    };
    const onPointer = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setPinned(false);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer);
    };
  }, []);

  const close = () => {
    setPinned(false);
    setHovered(false);
  };

  return (
    <header
      ref={rootRef}
      className="notch"
      data-open={open ? "true" : "false"}
      data-pinned={pinned ? "true" : "false"}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!rootRef.current?.contains(event.relatedTarget as Node)) {
          setFocused(false);
        }
      }}
    >
      <div className="notch__shell">
        <div className="notch__skin" aria-hidden="true" />
        <button
          type="button"
          className="notch__face"
          aria-expanded={open}
          aria-controls="notch-menu"
          aria-label={open ? "Close navigation" : `Open navigation — ${stateLabel}`}
          onClick={() => setPinned((value) => !value)}
        >
          <span className="notch__mark">
            <img src="/assets/bloop-logo-300.png" alt="" width={24} height={24} />
          </span>
          <span className="notch__word">Bloop</span>
          <span className="notch__sep" aria-hidden="true" />
          <span className="notch__state" aria-live="polite">
            <span className="notch__dot" aria-hidden="true" />
            {stateLabel}
          </span>
          <ChevronDown className="notch__chevron" size={14} strokeWidth={2.4} aria-hidden="true" />
        </button>

        <nav id="notch-menu" className="notch__menu" aria-label="Primary">
          <a className="notch__brand" href="#top" onClick={close}>
            <span className="notch__mark">
              <img src="/assets/bloop-logo-300.png" alt="" width={26} height={26} />
            </span>
            <span>Bloop</span>
          </a>
          <div className="notch__links">
            {LINKS.map((link) => (
              <a
                key={link.id}
                href={`#${link.id}`}
                data-active={active === link.id ? "true" : "false"}
                aria-current={active === link.id ? "location" : undefined}
                onClick={close}
              >
                {link.label}
              </a>
            ))}
          </div>
          <div className="notch__actions">
            <a
              className="notch__icon"
              href={REPO_URL}
              target="_blank"
              rel="noreferrer"
              aria-label="Bloop on GitHub"
            >
              <Github size={16} aria-hidden="true" />
            </a>
            <a
              className="notch__cta"
              href={DOWNLOAD_URL}
              target="_blank"
              rel="noreferrer"
              onClick={close}
            >
              <Download size={14} aria-hidden="true" />
              Download
              <ArrowUpRight size={13} aria-hidden="true" />
            </a>
          </div>
        </nav>
      </div>
    </header>
  );
}
