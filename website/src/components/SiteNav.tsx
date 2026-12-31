"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Download } from "lucide-react";
import { STORE_URL, asset } from "../lib/site";

const LINKS = [
  { href: "/features", label: "Features" },
  { href: "/looks", label: "Looks" },
  { href: "/privacy", label: "Privacy" },
  { href: "/faq", label: "FAQ" },
];

export function SiteNav() {
  const pathname = usePathname();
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
    setOpen(false);
  }, [pathname]);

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

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <header ref={navRef} className={`nav${solid || open ? " solid" : ""}${open ? " open" : ""}`}>
      <div className="nav__pill">
        <Link className="logo" href="/" aria-label="Bloop, home">
          <span className="logo__mark" aria-hidden="true">
            <img src={asset("/assets/bloop-logo-300.png")} width={32} height={32} alt="" />
          </span>
          <span className="logo__word">Bloop</span>
        </Link>
        <nav className="links" aria-label="Main">
          {LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className={isActive(l.href) ? "on" : undefined}
              aria-current={isActive(l.href) ? "page" : undefined}
            >
              {l.label}
            </Link>
          ))}
        </nav>
        <span className="nav__sep" aria-hidden="true" />
        <div className="nav__right">
          <a className="btn-dl-sm" href={STORE_URL} target="_blank" rel="noopener noreferrer">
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
          <Link
            key={l.href}
            href={l.href}
            className={isActive(l.href) ? "on" : undefined}
            aria-current={isActive(l.href) ? "page" : undefined}
            onClick={() => setOpen(false)}
          >
            {l.label}
          </Link>
        ))}
        <Link
          href="/download"
          className={isActive("/download") ? "on" : undefined}
          aria-current={isActive("/download") ? "page" : undefined}
          onClick={() => setOpen(false)}
        >
          Download
        </Link>
      </nav>
    </header>
  );
}
