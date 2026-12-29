import {
  ArrowUpRight,
  Bell,
  Camera,
  CalendarDays,
  ClipboardList,
  Download,
  FileCog,
  Globe,
  Image as ImageIcon,
  LockKeyhole,
  Mic,
  Music2,
  ShieldCheck,
  Speaker,
  Timer,
  UserX,
  Volume2,
} from "lucide-react";
import { HeroIsland } from "../components/HeroIsland";
import { SiteNav } from "../components/SiteNav";
import { SiteFX } from "../components/SiteFX";
import { IslandMock, Eyes, type IslandMode } from "../components/IslandMock";
import { CopyHash } from "../components/CopyHash";
import {
  DOWNLOAD_URL,
  MSI_URL,
  PRIVACY_URL,
  RELEASE_URL,
  REPO_URL,
  SETUP_URL,
  SHA256,
  SHA256_URL,
  SUPPORT_URL,
  VERSION,
  ZIP_SIZE,
} from "../lib/site";
import "../styles/site.css";

type Tone = "indigo" | "pink" | "violet" | "blue" | "mint";

const SCENES: {
  n: string;
  mode: IslandMode;
  side: "left" | "right";
  tone: Tone;
  title: [string, string];
  body: string;
}[] = [
  {
    n: "01",
    mode: "home",
    side: "left",
    tone: "indigo",
    title: ["Everything you glance at,", "in one place."],
    body: "Clock, weather, now playing and today's notes in a single 760 × 420 purple-glass panel. No page scroll, no tabs to hunt for.",
  },
  {
    n: "02",
    mode: "music",
    side: "right",
    tone: "pink",
    title: ["Lyrics that", "sing along."],
    body: "Spotify and every other player Windows knows. The line you're hearing sits right under the island, with a 16-band loopback visualizer and a ±0.25 s fine-tune offset.",
  },
  {
    n: "03",
    mode: "focus",
    side: "left",
    tone: "violet",
    title: ["Focus that ends", "on your note."],
    body: "25 / 5 / 15 phases run in Rust, so the timer keeps ticking when the island collapses. Pick Chime, Bell, Warm or Digital — or import your own finish sound.",
  },
  {
    n: "04",
    mode: "stats",
    side: "right",
    tone: "blue",
    title: ["Frame times,", "on top of your game."],
    body: "FPS, 1% lows and a rolling frame-time graph from PresentMon ETW — no game hooks, one Windows prompt when you opt in. Pin the HUD over any game.",
  },
  {
    n: "05",
    mode: "notify",
    side: "left",
    tone: "mint",
    title: ["Notifications,", "without the clutter."],
    body: "Grouped by app with Snooze, Open and Clear all. Snoozing hides the alert in Bloop — Windows still keeps its own copy.",
  },
];

const MORE = [
  {
    Icon: CalendarDays,
    title: "Calendar & reminders",
    text: "Local notes, ICS calendar feeds, Outlook calendar and reminder toasts — saved on this PC, no account.",
  },
  {
    Icon: Camera,
    title: "Camera & mic privacy",
    text: "See which apps are using your camera or microphone from local Windows records, with a one-click mic mute.",
  },
  {
    Icon: FileCog,
    title: "File toolbench",
    text: "PDF → DOCX, compress, convert and transfer — right from the island shelf.",
  },
  {
    Icon: ClipboardList,
    title: "Clipboard helpers",
    text: "Keep what you copied close at hand and drop it back whenever you need it.",
  },
  {
    Icon: Speaker,
    title: "Audio output switcher",
    text: "Jump between active Windows output devices without opening Settings.",
  },
  {
    Icon: Globe,
    title: "Weather & network",
    text: "Your city or an approximate one, seven-day forecasts, live network speed and battery at a glance.",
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
    text: "The privacy tests run on this PC only — never recorded, saved or uploaded.",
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

const FAQS = [
  {
    q: "Is Bloop really free?",
    a: "Yes. Every feature ships in the free download — no account, no subscription, no ads and nothing to unlock. The source is on GitHub under the same release tag.",
  },
  {
    q: "What does Bloop send to the internet?",
    a: "Only three lookups, and only when you use those features: weather (Open-Meteo, with geojs.io or ipinfo.io for an approximate city), lyrics (LRCLIB) and missing artwork (iTunes Search or TVmaze). Everything else stays on your PC.",
  },
  {
    q: "Will it slow my PC or my game down?",
    a: "The island only redraws when something changes, and at rest it barely touches your processor. FPS capture is opt-in and reads PresentMon ETW events — Bloop does not hook or inject into games.",
  },
  {
    q: "Do notifications work in the portable build?",
    a: "Yes, after a one-time setup: turn on Windows Developer Mode, run notifications-setup.cmd from the ZIP, then allow access when Bloop asks. If you only want the island, skip it — Bloop works without notifications.",
  },
  {
    q: "Which music players does it work with?",
    a: "Anything Windows exposes through its media controls — Spotify, desktop players and most browsers. Lyrics come from LRCLIB with a ±0.25 s offset control, and the 16-band visualizer reads WASAPI loopback audio.",
  },
  {
    q: "What is new in 3.0.1?",
    a: "A guided first-run tour you can replay any time from Settings, plus Store-ready fixes for FPS capture, launch on startup and single-instance handoff. It keeps everything from 3.0: Top Notch and Floating styles, focus finish chimes with custom sound import, synced karaoke lyrics, calendar reminders, PDF → DOCX / compress / convert / transfer tools, and the new Bloop mark.",
  },
];

export default function Page() {
  return (
    <>
      <a className="skip" href="#content">
        Skip to content
      </a>
      <SiteNav />
      <SiteFX />

      <main id="content">
        <HeroIsland />

        <section className="s" id="features">
          <div className="wrap">
            <div className="rv intro">
              <p className="kick">Features</p>
              <h2>
                Everything you glance at,
                <br />
                in one small island.
              </h2>
              <p className="lead">
                One island at the top of every screen. It only grows when you need it — and
                folds back into a pill the second you are done.
              </p>
            </div>

            {SCENES.map((scene) => (
              <article
                key={scene.n}
                className={`scene scene--${scene.side} rv`}
                data-tone={scene.tone}
              >
                <div className="scene__screen" aria-hidden="true">
                  <div className="scene__glow" />
                  <div className="scene__shot">
                    <IslandMock mode={scene.mode} />
                  </div>
                </div>
                <div className="scene__copy">
                  <span className="scene__num">{scene.n}</span>
                  <h3>
                    {scene.title[0]}
                    <br />
                    {scene.title[1]}
                  </h3>
                  <p>{scene.body}</p>
                </div>
              </article>
            ))}

            <div className="grid3">
              {MORE.map(({ Icon, title, text }) => (
                <div key={title} className="card rv">
                  <span className="ico">
                    <Icon size={19} aria-hidden="true" />
                  </span>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="s" id="looks">
          <div className="wrap">
            <div className="rv intro">
              <p className="kick">Looks</p>
              <h2>
                Top Notch or Floating.
                <br />
                Always yours.
              </h2>
              <p className="lead">
                Hang Bloop flush against the top edge of your screen, or let a soft pill float
                just below it. Same island, same eyes, your desktop underneath.
              </p>
            </div>

            <div className="duo rv">
              <figure className="lookfig">
                <div className="desk desk--notch" aria-hidden="true">
                  <div className="desk__glow" />
                  <div className="desk__pill desk__pill--notch">
                    <span className="desk__logo">
                      <Eyes size={17} />
                    </span>
                    <b>Bloop</b>
                    <span className="desk__state">
                      <i />
                      Focus · 24:38
                    </span>
                    <em>21:06</em>
                  </div>
                  <div className="desk__dock">
                    <i />
                    <i />
                    <i />
                    <i />
                  </div>
                </div>
                <figcaption>
                  Top Notch
                  <span>Pinned flush to the top edge — the classic notch shape.</span>
                </figcaption>
              </figure>

              <figure className="lookfig">
                <div className="desk desk--float" aria-hidden="true">
                  <div className="desk__glow desk__glow--b" />
                  <div className="desk__pill desk__pill--float">
                    <span className="desk__logo">
                      <Eyes size={17} />
                    </span>
                    <b>Bloop</b>
                    <span className="desk__state">
                      <i />
                      Midnight City · M83
                    </span>
                    <em>21:06</em>
                  </div>
                  <div className="desk__dock">
                    <i />
                    <i />
                    <i />
                    <i />
                  </div>
                </div>
                <figcaption>
                  Floating
                  <span>A complete pill that hovers just below the edge, shadow and all.</span>
                </figcaption>
              </figure>
            </div>

            <div className="chips rv" aria-label="Also on the island">
              <span className="chip">
                <i style={{ background: "var(--mint)" }} /> Eye tracking
              </span>
              <span className="chip">
                <i style={{ background: "var(--violet)" }} /> Force-minimize chevron
              </span>
              <span className="chip">
                <i style={{ background: "var(--accent)" }} /> Mini music pill with lyrics
              </span>
              <span className="chip">
                <i style={{ background: "var(--pink)" }} /> Redesigned logo
              </span>
              <span className="chip">
                <i style={{ background: "#ffd08a" }} /> Warm & cool accents
              </span>
            </div>
          </div>
        </section>

        <section className="s" id="privacy">
          <div className="wrap">
            <div className="rv intro">
              <p className="kick">Privacy</p>
              <h2>
                What leaves your PC?
                <br />
                Almost nothing.
              </h2>
              <p className="lead">
                No account, no ads, no analytics, no telemetry. Bloop reaches the internet only
                for the three lookups below, and only when you use those features. Everything
                else stays on your machine.
              </p>
            </div>

            <div className="priv rv">
              <div className="privcol">
                <h3 className="privcol__head">
                  <span className="privcol__ico">
                    <Globe size={17} aria-hidden="true" />
                  </span>
                  Leaves your PC
                  <span className="privcol__count">3 lookups</span>
                </h3>
                <ul className="privlist">
                  {LEAVES.map(({ Icon, title, text, tag }) => (
                    <li key={title} className="privrow">
                      <span className="privrow__ico">
                        <Icon size={15} aria-hidden="true" />
                      </span>
                      <div>
                        <b>{title}</b>
                        <p>{text}</p>
                      </div>
                      <span className="privrow__tag">{tag}</span>
                    </li>
                  ))}
                </ul>
                <div className="privstamp">
                  <span className="privstamp__face">
                    <Eyes size={26} />
                  </span>
                  <div>
                    <b>Nothing to sell.</b>
                    <span>
                      No account, no profile, no analytics. Bloop would not know what to do with
                      them.
                    </span>
                  </div>
                </div>
              </div>

              <div className="privcol">
                <h3 className="privcol__head">
                  <span className="privcol__ico privcol__ico--lock">
                    <LockKeyhole size={17} aria-hidden="true" />
                  </span>
                  Stays on your PC
                  <span className="privcol__count">always</span>
                </h3>
                <ul className="privlist">
                  {STAYS.map(({ Icon, title, text }) => (
                    <li key={title} className="privrow privrow--stay">
                      <span className="privrow__ico privrow__ico--stay">
                        <Icon size={15} aria-hidden="true" />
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

            <div className="privfoot rv">
              <p>
                The full picture lives in the policy: what is stored, where it goes, and how to
                remove it.
              </p>
              <a className="more" href={PRIVACY_URL} target="_blank" rel="noreferrer">
                Read PRIVACY.md
                <ArrowUpRight size={13} aria-hidden="true" />
              </a>
            </div>
          </div>
        </section>

        <section className="s" id="download">
          <div className="wrap">
            <div className="dl rv">
              <div className="dl__copy">
                <p className="kick">Download</p>
                <h2>
                  Free. Portable.
                  <br />
                  Yours to keep.
                </h2>
                <p className="lead">
                  One ZIP, no installer and no account. Unzip it, run <code>release\Bloop.exe</code>
                  , and the island settles in at the top of your screen.
                </p>
                <div className="ctas">
                  <a className="cta" href={DOWNLOAD_URL} target="_blank" rel="noreferrer">
                    <Download size={18} aria-hidden="true" />
                    Download Bloop {VERSION}
                    <ArrowUpRight size={16} aria-hidden="true" />
                  </a>
                </div>
                <div className="dl__alt">
                  <a href={SETUP_URL} target="_blank" rel="noreferrer">
                    Installer .exe
                  </a>
                  <a href={MSI_URL} target="_blank" rel="noreferrer">
                    MSI package
                  </a>
                  <a href={SHA256_URL} target="_blank" rel="noreferrer">
                    SHA256SUMS.txt
                  </a>
                  <a href={REPO_URL} target="_blank" rel="noreferrer">
                    Source on GitHub
                  </a>
                </div>
                <ul className="ticks">
                  <li>
                    <ShieldCheck size={18} aria-hidden="true" />
                    <span>Windows 10 2004+ / Windows 11 · x64 · WebView2 runtime</span>
                  </li>
                  <li>
                    <ShieldCheck size={18} aria-hidden="true" />
                    <span>Settings and notes stay in local AppData — no account, no cloud sync</span>
                  </li>
                  <li>
                    <ShieldCheck size={18} aria-hidden="true" />
                    <span>
                      FPS capture and notifications are opt-in; PresentMon 2.3.1 ships inside the ZIP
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
                    <img src="/assets/bloop-logo-300.png" width={46} height={46} alt="" />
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
                    The build is unsigned, so SmartScreen may show a warning — the Microsoft Store
                    listing is not live yet.
                  </p>
                </div>
              </aside>
            </div>
          </div>
        </section>

        <section className="s" id="faq">
          <div className="wrap narrow">
            <div className="rv">
              <p className="kick">FAQ</p>
              <h2>Good to know</h2>
            </div>
            <div className="faq rv">
              {FAQS.map((item, i) => (
                <details key={item.q} open={i === 0}>
                  <summary>
                    {item.q}
                    <i aria-hidden="true" />
                  </summary>
                  <p>{item.a}</p>
                </details>
              ))}
            </div>
            <div className="faq__more rv">
              <a className="more" href={SUPPORT_URL} target="_blank" rel="noreferrer">
                Support &amp; troubleshooting
                <ArrowUpRight size={13} aria-hidden="true" />
              </a>
              <a className="more" href={PRIVACY_URL} target="_blank" rel="noreferrer">
                Full privacy policy
                <ArrowUpRight size={13} aria-hidden="true" />
              </a>
            </div>
          </div>
        </section>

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
            <p>Free to download. Ready in a minute. No account, ever.</p>
            <div className="ctas">
              <a className="cta cta--hero" href={DOWNLOAD_URL} target="_blank" rel="noreferrer">
                <Download size={18} aria-hidden="true" />
                Download for Windows
                <ArrowUpRight size={17} aria-hidden="true" />
              </a>
            </div>
            <p className="final__fine">v{VERSION} · {ZIP_SIZE} · Windows 10 &amp; 11 · x64</p>
          </div>
        </div>
      </main>

      <footer className="foot">
        <div className="wrap">
          <div className="foot-top">
            <div>
              <a className="logo" href="#top" aria-label="Bloop, back to the top">
                <span className="logo__mark" aria-hidden="true">
                  <img src="/assets/bloop-logo-300.png" width={26} height={26} alt="" />
                </span>
                Bloop
              </a>
              <p>A little life at the top of your screen. Made for Windows 10 and 11.</p>
            </div>
            <nav className="foot-col" aria-label="Product">
              <span>Product</span>
              <a href="#features">Features</a>
              <a href="#looks">Looks</a>
              <a href="#download">Download</a>
              <a href={RELEASE_URL} target="_blank" rel="noreferrer">
                Release notes
              </a>
            </nav>
            <nav className="foot-col" aria-label="Help">
              <span>Help</span>
              <a href="#faq">FAQ</a>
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
              <a href={PRIVACY_URL} target="_blank" rel="noreferrer">
                Privacy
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
    </>
  );
}
