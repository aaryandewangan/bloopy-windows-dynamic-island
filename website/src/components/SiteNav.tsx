"use client";

import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { DOWNLOAD_URL } from "../lib/site";

const LINKS = [
  { href: "#features", label: "Features" },
  { href: "#looks", label: "Looks" },
  { href: "#privacy", label: "Privacy" },
  { href: "#faq", label: "FAQ" },
];

export function SiteNav() {
  const [solid, setSolid] = useState(false);
  const [open, setOpen] = useState(false);
  const navRef = useRef<HTMLElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onScroll = () => setSolid(window.scrollY > 24);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && open) {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    const desktop = window.matchMedia("(min-width: 1201px)");
    const onChange = (event: MediaQueryListEvent) => {
      if (event.matches) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    desktop.addEventListener("change", onChange);
    return () => {
      document.removeEventListener("keydown", onKey);
      desktop.removeEventListener("change", onChange);
    };
  }, [open]);

  return (
    <header ref={navRef} className={`nav${solid || open ? " solid" : ""}${open ? " open" : ""}`}>
      <div className="wrap nav__wrap">
        <a className="logo" href="#top" aria-label="Bloop, back to the top">
          <span className="logo__mark" aria-hidden="true">
            <img src="/assets/bloop-logo-300.png" width={26} height={26} alt="" />
          </span>
          Bloop
        </a>
        <nav className="links" aria-label="Main">
          {LINKS.map((l) => (
            <a key={l.href} href={l.href}>
              {l.label}
            </a>
          ))}
        </nav>
        <div className="nav__right">
          <a className="btn-dl-sm" href={DOWNLOAD_URL} target="_blank" rel="noreferrer">
            <Download size={14} aria-hidden="true" />
            Download
          </a>
          <button
            ref={buttonRef}
            className="menu-btn"
            type="button"
            aria-expanded={open}
            aria-controls="sheet"
            aria-label={open ? "Close menu" : "Open menu"}
            onClick={() => setOpen((v) => !v)}
          >
            <span />
            <span />
          </button>
        </div>
      </div>
      <nav className="sheet" id="sheet" aria-label="Menu">
        {LINKS.map((l) => (
          <a key={l.href} href={l.href} onClick={() => setOpen(false)}>
            {l.label}
          </a>
        ))}
        <a href="#download" onClick={() => setOpen(false)}>
          Download
        </a>
      </nav>
    </header>
  );
}
