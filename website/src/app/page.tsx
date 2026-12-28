import {
  ArrowRight,
  ArrowUpRight,
  Bell,
  Camera,
  Download,
  Github,
  Globe,
  Image as ImageIcon,
  LockKeyhole,
  Music2,
  Store,
  Timer,
  UserX,
  Volume2,
} from "lucide-react";
import { IslandNav, REPO_URL, RELEASE_URL, DOWNLOAD_URL } from "../components/IslandNav";
import { MastheadClock } from "../components/MastheadClock";
import { DayStrip } from "../components/DayStrip";
import { CopyHash, SHA256 } from "../components/CopyHash";
import { BloopFigure } from "../components/BloopFigure";
import "../styles/editorial.css";
import "../styles/day.css";
import "../styles/sections.css";

const PAGES = [
  {
    n: "01",
    title: "Home",
    tone: "blue",
    body: "Clock, weather, now playing and today's notes in one 720 × 480 glance. No page scroll.",
  },
  {
    n: "02",
    title: "Now Playing",
    tone: "pink",
    body: "Windows media controls, synced lyrics with a fine-tune offset, and a 16-band loopback visualizer.",
  },
  {
    n: "03",
    title: "Calendar",
    tone: "orange",
    body: "A quiet list of today's notes and reminders, saved in local settings. No account, no cloud sync.",
  },
  {
    n: "04",
    title: "Focus",
    tone: "olive",
    body: "25 / 5 / 15 minute phases that run in Rust, so the timer survives when Bloop collapses.",
  },
  {
    n: "05",
    title: "Performance",
    tone: "orange",
    body: "FPS, 1% low and frame times from PresentMon ETW — opt in with one UAC prompt. No game hooks.",
  },
  {
    n: "06",
    title: "Notifications",
    tone: "lilac",
    body: "Grouped by app with quick actions. Snoozing only hides the alert in Bloop, never in Windows.",
  },
  {
    n: "07",
    title: "Privacy",
    tone: "mint",
    body: "Shows which apps are on your camera or mic from local Windows records, with a one-click mic mute.",
  },
  {
    n: "08",
    title: "Settings",
    tone: "ink",
    body: "Glass, matte, clear, midnight or aurora; six accents or any custom hue; and an editor for Bloop.",
  },
];

const LEAVES = [
  {
    Icon: Globe,
    title: "Weather",
    text: "Your city — or an approximate city from your public IP — goes to Open-Meteo. IP lookup uses geojs.io, falling back to ipinfo.io.",
    tag: "City",
  },
  {
    Icon: Music2,
    title: "Lyrics",
    text: "The playing track's title, artist and album go to LRCLIB. Returned lyrics are cached on this PC for offline repeats.",
    tag: "Track info",
  },
  {
    Icon: ImageIcon,
    title: "Artwork",
    text: "Only when your player gives no cover, the song or show title goes to the iTunes Search API or TVmaze.",
    tag: "Title",
  },
];

const STAYS = [
  {
    Icon: Camera,
    title: "Camera & mic previews",
    text: "The Privacy page's tests run on this PC only — never recorded, saved or uploaded.",
  },
  {
    Icon: Volume2,
    title: "Audio visualizer",
    text: "WASAPI loopback is reduced to 16 volume bands in memory, then discarded.",
  },
  {
    Icon: Bell,
    title: "Notification text",
    text: "Read on-device to group alerts by app. Never sent anywhere.",
  },
  {
    Icon: Timer,
    title: "Snooze & focus state",
    text: "Kept inside Bloop. Windows still holds its own copy of every alert.",
  },
  {
    Icon: UserX,
    title: "Accounts, ads & telemetry",
    text: "There are none. No sign-in, no analytics, no crash uploads.",
  },
];

function SlipBloop() {
  return (
    <svg className="slip__bloop" viewBox="-88 -88 176 176" aria-hidden="true" focusable="false">
      <rect x="-84" y="-84" width="168" height="168" rx="28" fill="#fffdf7" stroke="#181510" strokeWidth="4.5" />
      <rect x="-68" y="-58" width="49.2" height="116" rx="24.6" fill="#181510" />
      <rect x="18.8" y="-58" width="49.2" height="116" rx="24.6" fill="#181510" />
    </svg>
  );
}

export default function Page() {
  return (
    <>
      <a className="skip-link" href="#top">
        Skip to content
      </a>
      <IslandNav />

      <main id="top">
        <section className="hero" aria-labelledby="hero-title">
          <div className="wrap">
            <header className="masthead">
              <a className="masthead__brand" href="#top">
                <span className="masthead__dot" aria-hidden="true" />
                Bloop, mostly.
              </a>
              <MastheadClock />
            </header>

            <div className="hero__lead">
              <h1 id="hero-title">
                <span className="hero__line">Your day, with</span>
                <span className="hero__line">
                  <em>Bloop</em> on top.
                </span>
              </h1>
              <div className="hero__side">
                <p className="hero__intro">
                  A small, local-first companion for the top of your Windows 11 screen. Bloop
                  keeps the time, plays your music, runs your focus timer, watches your frame
                  rate — and never asks for an account.
                </p>
                <div className="hero__actions">
                  <a
                    className="btn-print btn-print--orange"
                    href={DOWNLOAD_URL}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Download size={15} aria-hidden="true" />
                    Download for Windows
                    <ArrowUpRight size={14} aria-hidden="true" />
                  </a>
                  <a className="scroll-cue" href="#rituals">
                    Scroll to move time
                    <ArrowRight size={14} aria-hidden="true" />
                  </a>
                </div>
                <p className="hero__fine">Free · v3.0.0 · Windows 10 &amp; 11 · x64</p>
              </div>
            </div>
          </div>
        </section>

        <section className="rituals" id="rituals" aria-labelledby="rituals-title">
          <h2 id="rituals-title" className="sr-only">
            A day with Bloop — six small rituals
          </h2>
          <DayStrip />
        </section>

        <section className="pages" id="pages" aria-labelledby="pages-title">
          <div className="wrap">
            <header className="section-head">
              <div>
                <h2 id="pages-title">
                  Eight little <em>pages.</em>
                  <br />
                  One small island.
                </h2>
              </div>
              <p>
                Everything opens inside a single 720 × 480 panel and closes just as quickly.
                Pick a page, glance, get back to your day — no page scroll unless a list runs
                long.
              </p>
            </header>

            <ol className="ledger">
              {PAGES.map((page) => (
                <li key={page.n} className="ledger__row">
                  <span className="ledger__num">{page.n}</span>
                  <div className="ledger__body">
                    <h3>{page.title}</h3>
                    <p>{page.body}</p>
                  </div>
                  <span className="ledger__chip" data-tone={page.tone} aria-hidden="true" />
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="privacy" id="privacy" aria-labelledby="privacy-title">
          <div className="wrap">
            <header className="section-head section-head--privacy">
              <div>
                <h2 id="privacy-title">
                  What leaves your PC?
                  <br />
                  <span className="mark">Almost nothing.</span>
                </h2>
              </div>
              <p>
                No account, no ads, no analytics, no telemetry. Bloop reaches the internet only
                for the three lookups on the left, only when you use those features. Everything
                else stays on your machine.
              </p>
            </header>

            <div className="privacy__grid">
              <div className="privacy__col">
                <h3 className="privacy__colhead">
                  <span className="privacy__icon" aria-hidden="true">
                    <Globe size={17} />
                  </span>
                  Leaves your PC
                  <span className="privacy__count">3 lookups</span>
                </h3>
                <ul className="privacy__list">
                  {LEAVES.map(({ Icon, title, text, tag }) => (
                    <li key={title} className="privacy__row">
                      <span className="privacy__rowicon" aria-hidden="true">
                        <Icon size={15} />
                      </span>
                      <div>
                        <b>{title}</b>
                        <p>{text}</p>
                      </div>
                      <span className="privacy__tag">{tag}</span>
                    </li>
                  ))}
                </ul>
                                <div className="privacy__stamp" aria-hidden="true">
                  <svg viewBox="-90 -90 180 180" focusable="false">
                    <circle cx="0" cy="0" r="84" fill="#f2ecdf" stroke="#181510" strokeWidth="4.5" />
                    <g transform="scale(0.88)">
                      <BloopFigure mood="happy" />
                    </g>
                  </svg>
                  <div>
                    <b>Nothing to sell.</b>
                    <span>No account, no profile, no analytics. Bloop wouldn&apos;t know what to do with them.</span>
                  </div>
                </div>
              </div>

              <div className="privacy__col">
                <h3 className="privacy__colhead">
                  <span className="privacy__icon" aria-hidden="true">
                    <LockKeyhole size={17} />
                  </span>
                  Stays on your PC
                  <span className="privacy__count">always</span>
                </h3>
                <ul className="privacy__list">
                  {STAYS.map(({ Icon, title, text }) => (
                    <li key={title} className="privacy__row privacy__row--stay">
                      <span className="privacy__rowicon" aria-hidden="true">
                        <Icon size={15} />
                      </span>
                      <div>
                        <b>{title}</b>
                        <p>{text}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="privacy__foot">
              <p>
                The full picture lives in the policy: what is stored, where it goes, and how to
                remove it.
              </p>
              <a
                className="text-link text-link--ink"
                href={`${REPO_URL}/blob/main/PRIVACY.md`}
                target="_blank"
                rel="noreferrer"
              >
                Read PRIVACY.md
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>
            </div>
          </div>
        </section>

        <section className="download" id="download" aria-labelledby="download-title">
          <div className="wrap download__grid">
            <div className="download__copy">
              <h2 id="download-title">
                Free, portable,
                <br />
                <em>yours.</em>
              </h2>
              <p>
                One small ZIP. Unzip it, run Bloop.exe, and the island settles in at the top of
                your screen. No installer, no account, no admin rights at runtime.
              </p>
              <div className="download__actions">
                <a
                  className="btn-print btn-print--orange"
                  href={DOWNLOAD_URL}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Download size={15} aria-hidden="true" />
                  Download Bloop 3.0.0
                  <ArrowUpRight size={14} aria-hidden="true" />
                </a>
                <a className="text-link" href={REPO_URL} target="_blank" rel="noreferrer">
                  <Github size={15} aria-hidden="true" />
                  View on GitHub
                </a>
              </div>
              <p className="download__fine">
                Portable x64 · Windows 10 2004+ / 11 · WebView2 · settings stay in local AppData
              </p>
            </div>

            <aside className="slip" aria-label="Bloop 3.0.0 release slip">
              <div className="slip__top">
                <span>Release slip</span>
                <span>Nº 002</span>
              </div>
              <div className="slip__brand">
                <SlipBloop />
                <div>
                  <b>Bloop</b>
                  <span>a little life on your desktop</span>
                  <span className="slip__edition">3.0.0 · portable x64</span>
                </div>
              </div>
              <dl className="slip__facts">
                <div>
                  <dt>Build</dt>
                  <dd>Portable ZIP · x64</dd>
                </div>
                <div>
                  <dt>Size</dt>
                  <dd>17.42 MB</dd>
                </div>
                <div>
                  <dt>Runs on</dt>
                  <dd>Windows 10 2004+ / 11</dd>
                </div>
              </dl>
              <div className="dl-hash">
                <div className="dl-hash__top">
                  <span className="mono">SHA-256 · portable ZIP</span>
                  <CopyHash />
                </div>
                <code>{SHA256}</code>
              </div>
              <div className="slip__foot">
                <a href={RELEASE_URL} target="_blank" rel="noreferrer">
                  Release notes &amp; checksums
                  <ArrowUpRight size={12} aria-hidden="true" />
                </a>
                <p>
                  <Store size={14} aria-hidden="true" />
                  Microsoft Store listing isn&apos;t live yet — the portable ZIP is the current
                  download.
                </p>
              </div>
            </aside>
          </div>
        </section>
      </main>

      <footer className="colophon">
        <div className="wrap colophon__grid">
          <p>Rust + Tauri 2 · 720 × 480 panel · v3.0.0 · Windows 10/11 x64</p>
          <nav className="colophon__nav" aria-label="Footer">
            <a href="#privacy">Privacy</a>
            <a href={REPO_URL} target="_blank" rel="noreferrer">
              GitHub
            </a>
            <a href={`${REPO_URL}/blob/main/SUPPORT.md`} target="_blank" rel="noreferrer">
              Support
            </a>
            <a href={RELEASE_URL} target="_blank" rel="noreferrer">
              Release notes
            </a>
          </nav>
          <p className="colophon__right">Made for the top of your screen, mostly in the morning.</p>
        </div>
      </footer>
    </>
  );
}
