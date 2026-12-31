import { ArrowUpRight, LockKeyhole, ShieldCheck } from "lucide-react";
import { CopyHash } from "../../components/CopyHash";
import { PageHead } from "../../components/PageHead";
import { StoreBadgeAnimated } from "../../components/StoreBadge";
import {
  RELEASE_URL,
  REPO_URL,
  SHA256,
  STORE_URL,
  SUPPORT_URL,
  VERSION,
  ZIP_SIZE,
  asset,
} from "../../lib/site";
import { pageMeta } from "../../lib/seo";

export const metadata = pageMeta(
  "Download · Bloop",
  "Get Bloop free from the Microsoft Store for Windows 10 and 11, or grab the unsigned portable ZIP (18.07 MB) with its SHA-256 checksum.",
  "/download",
);

export default function DownloadPage() {
  return (
    <>
      <PageHead
        kicker="Download"
        title={
          <>
            Free on the Store.
            <br />
            Yours to keep.
          </>
        }
        lead="Get Bloop from the Microsoft Store and the island settles in at the top of your screen. No account, no telemetry, updates handled for you."
      />

      <section className="s s--page" id="download">
        <div className="wrap">
          <div className="dl rv">
            <div className="dl__copy">
              <div className="ctas">
                <StoreBadgeAnimated />
              </div>
              <p className="lead">
                One click installs the signed Store build. Prefer to keep a portable copy? The
                release slip on the right carries the exact ZIP hash.
              </p>
              <div className="dl__alt">
                <a href={STORE_URL} target="_blank" rel="noopener noreferrer">
                  Microsoft Store listing
                </a>
                <a href={RELEASE_URL} target="_blank" rel="noopener noreferrer">
                  Release notes
                </a>
                <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
                  Source on GitHub
                </a>
                <a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer">
                  Support
                </a>
              </div>
              <ul className="ticks">
                <li>
                  <ShieldCheck size={18} aria-hidden="true" />
                  <span>Windows 10 2004+ / Windows 11 · x64 · installs from the Microsoft Store</span>
                </li>
                <li>
                  <ShieldCheck size={18} aria-hidden="true" />
                  <span>Settings and notes stay in local AppData — no account, no cloud sync</span>
                </li>
                <li>
                  <ShieldCheck size={18} aria-hidden="true" />
                  <span>
                    FPS capture and notifications are opt-in; PresentMon 2.3.1 comes bundled with the app
                  </span>
                </li>
              </ul>
            </div>

            <aside className="slip" aria-label={`Bloop ${VERSION} release slip`}>
              <div className="slip__top">
                <span>Release slip</span>
                <span>Nº 003</span>
              </div>
              <div className="slip__brand">
                <span className="slip__mark" aria-hidden="true">
                  <img src={asset("/assets/bloop-logo-300.png")} width={46} height={46} alt="" />
                </span>
                <div>
                  <b>Bloop</b>
                  <span>a little life on your desktop</span>
                  <span className="slip__edition">{VERSION} · portable x64</span>
                </div>
              </div>
              <dl className="slip__facts">
                <div>
                  <dt>Build</dt>
                  <dd>Portable ZIP · x64</dd>
                </div>
                <div>
                  <dt>Size</dt>
                  <dd>{ZIP_SIZE}</dd>
                </div>
                <div>
                  <dt>Runs on</dt>
                  <dd>Windows 10 2004+ / 11</dd>
                </div>
                <div>
                  <dt>Released</dt>
                  <dd>28 December 2026</dd>
                </div>
              </dl>
              <div className="hash">
                <div className="hash__top">
                  <span className="mono">SHA-256 · portable ZIP</span>
                  <CopyHash />
                </div>
                <code>{SHA256}</code>
              </div>
              <div className="slip__foot">
                <a className="more" href={RELEASE_URL} target="_blank" rel="noreferrer">
                  Release notes &amp; checksums
                  <ArrowUpRight size={13} aria-hidden="true" />
                </a>
                <p>
                  <LockKeyhole size={14} aria-hidden="true" />
                  Store installs are signed and update automatically. This portable ZIP is
                  unsigned, so SmartScreen may warn — compare the hash above before running it.
                </p>
              </div>
            </aside>
          </div>
        </div>
      </section>
    </>
  );
}
