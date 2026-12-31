import Link from "next/link";
import { StoreBadgeStatic } from "./StoreBadge";
import { VERSION } from "../lib/site";

const LINKS = [
  { href: "/features", label: "Features" },
  { href: "/looks", label: "Looks" },
  { href: "/privacy", label: "Privacy" },
  { href: "/faq", label: "FAQ" },
  { href: "/download", label: "Download" },
];

/** Closing Store band, shared across every route by the root layout. */
export function FinalBand() {
  return (
    <div className="wrap">
      <div className="final rv">
        <div className="final__bg" aria-hidden="true">
          <div className="sky__stars" />
          <div className="sky__glow sky__glow--a" />
          <div className="sky__glow sky__glow--c" />
        </div>
        <h2>
          Give your Windows
          <br />
          a little life.
        </h2>
        <p>Free on the Microsoft Store. Ready in a minute. No account, ever.</p>
        <div className="ctas">
          <StoreBadgeStatic />
        </div>
        <p className="final__fine">v{VERSION} · Windows 10 &amp; 11 · x64 · Free on the Microsoft Store</p>
        <nav className="final__more" aria-label="Explore Bloop">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href}>
              {l.label}
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
}
