import Link from "next/link";
import { Mic } from "lucide-react";
import {
  PRIVACY_URL,
  RELEASE_URL,
  REPO_URL,
  SHA256_URL,
  SUPPORT_URL,
  VERSION,
  asset,
} from "../lib/site";

export function SiteFooter() {
  return (
    <footer className="foot">
      <div className="wrap">
        <div className="foot-top">
          <div>
            <Link className="logo" href="/" aria-label="Bloop, home">
              <span className="logo__mark" aria-hidden="true">
                <img src={asset("/assets/bloop-logo-300.png")} width={26} height={26} alt="" />
              </span>
              Bloop
            </Link>
            <p>A little life at the top of your screen. Made for Windows 10 and 11.</p>
          </div>
          <nav className="foot-col" aria-label="Product">
            <span>Product</span>
            <Link href="/features">Features</Link>
            <Link href="/looks">Looks</Link>
            <Link href="/download">Download</Link>
            <a href={RELEASE_URL} target="_blank" rel="noreferrer">
              Release notes
            </a>
          </nav>
          <nav className="foot-col" aria-label="Help">
            <span>Help</span>
            <Link href="/faq">FAQ</Link>
            <a href={SUPPORT_URL} target="_blank" rel="noreferrer">
              Support
            </a>
            <a href={`${REPO_URL}/issues`} target="_blank" rel="noreferrer">
              Issues
            </a>
            <a href={REPO_URL} target="_blank" rel="noreferrer">
              GitHub
            </a>
          </nav>
          <nav className="foot-col" aria-label="Legal">
            <span>Legal</span>
            <Link href="/privacy">Privacy</Link>
            <a href={PRIVACY_URL} target="_blank" rel="noreferrer">
              Privacy policy
            </a>
            <a href={SHA256_URL} target="_blank" rel="noreferrer">
              Checksums
            </a>
            <a href="https://github.com/aaryandewangan" target="_blank" rel="noreferrer">
              Aaryan Dewangan
            </a>
          </nav>
        </div>
        <div className="foot-bottom">
          <span>© 2026 Bloop</span>
          <span>Rust + Tauri 2 · v{VERSION} · Windows x64</span>
          <span className="foot-bottom__right">
            <Mic size={13} aria-hidden="true" /> local-first by design
          </span>
        </div>
      </div>
    </footer>
  );
}
