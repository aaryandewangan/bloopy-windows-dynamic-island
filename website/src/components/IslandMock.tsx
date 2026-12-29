import type { CSSProperties } from "react";
import {
  Bell,
  CloudSun,
  Focus,
  ListTodo,
  Music2,
  Pause,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Upload,
} from "lucide-react";
import "./island.css";

export type IslandMode = "home" | "music" | "focus" | "stats" | "notify";

export const ISLAND_MODES: { id: IslandMode; label: string; blurb: string }[] = [
  { id: "home", label: "Home", blurb: "Clock, weather, music and today's notes" },
  { id: "music", label: "Music", blurb: "Synced lyrics and a 16-band visualizer" },
  { id: "focus", label: "Focus", blurb: "Phases in Rust, with a finish chime you pick" },
  { id: "stats", label: "Stats", blurb: "FPS, 1% lows and frame times from PresentMon" },
  { id: "notify", label: "Notify", blurb: "Grouped alerts with snooze and open" },
];

export function Eyes({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" className="eyes-mark">
      <rect x="20" y="14" width="22" height="72" rx="11" fill="currentColor" />
      <rect x="58" y="14" width="22" height="72" rx="11" fill="currentColor" />
    </svg>
  );
}

function HomeView() {
  return (
    <div className="iu__home">
      <div className="iu__hello">
        <h4>Good evening.</h4>
        <p>Monday, 28 December · Clear, 18°</p>
      </div>
      <div className="iu__cards">
        <div className="iu-card">
          <span className="iu-card__label">
            <Music2 size={12} aria-hidden="true" /> Now playing
          </span>
          <div className="iu-card__row">
            <span className="iu-art iu-art--sm" aria-hidden="true" />
            <div className="iu-card__meta">
              <b>Midnight City</b>
              <span>M83</span>
            </div>
            <span className="iu-eq" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
          </div>
        </div>
        <div className="iu-card">
          <span className="iu-card__label">
            <Focus size={12} aria-hidden="true" /> Focus
          </span>
          <b className="iu-big">24:38</b>
          <span className="iu-sub">Focus · Phase 1 of 3</span>
        </div>
        <div className="iu-card">
          <span className="iu-card__label">
            <CloudSun size={12} aria-hidden="true" /> Weather
          </span>
          <b className="iu-big">18°</b>
          <span className="iu-sub">Clear · H 20° L 12°</span>
        </div>
      </div>
      <div className="iu__strip">
        <span className="iu__striplabel">
          <ListTodo size={13} aria-hidden="true" /> Today
        </span>
        <span className="iu__note">09:00 Standup</span>
        <span className="iu__note">14:30 Review build</span>
        <span className="iu__note iu__note--dim">+1 more</span>
      </div>
    </div>
  );
}

function MusicView() {
  return (
    <div className="iu__music">
      <div className="iu-art iu-art--lg" aria-hidden="true">
        <span className="iu-art__glow" />
        <span className="iu-art__letters">M83</span>
      </div>
      <div className="iu__track">
        <span className="iu-kicker">Now playing</span>
        <h4>Midnight City</h4>
        <p>M83 · Hurry Up, We&apos;re Dreaming</p>
        <div className="iu__seek" aria-hidden="true">
          <span style={{ width: "42%" }} />
          <i style={{ left: "42%" }} />
        </div>
        <div className="iu__times">
          <span>1:43</span>
          <span>4:03</span>
        </div>
        <div className="iu__lyrics">
          <span>Waiting in the car, waiting for a ride</span>
          <span className="on">The city is my church</span>
          <span>It wraps me in its blinding twilight</span>
        </div>
        <div className="iu__controls">
          <div className="iu__buttons">
            <span className="iu-btn" aria-hidden="true">
              <SkipBack size={15} />
            </span>
            <span className="iu-btn iu-btn--play" aria-hidden="true">
              <Pause size={16} />
            </span>
            <span className="iu-btn" aria-hidden="true">
              <SkipForward size={15} />
            </span>
          </div>
          <div className="iu-viz" aria-hidden="true">
            {Array.from({ length: 16 }, (_, i) => (
              <i key={i} style={{ "--i": i } as CSSProperties} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function FocusView() {
  const sounds = ["Chime", "Bell", "Warm", "Digital"];
  return (
    <div className="iu__focus">
      <div className="iu__ring">
        <svg viewBox="0 0 200 200" aria-hidden="true">
          <circle cx="100" cy="100" r="84" className="iu-ring__track" />
          <circle cx="100" cy="100" r="84" className="iu-ring__val" strokeDasharray="527.8" strokeDashoffset="148" />
        </svg>
        <div className="iu__ringtext">
          <b>24:38</b>
          <span>Focus</span>
        </div>
      </div>
      <div className="iu__focuspanel">
        <span className="iu-kicker">Finish sound</span>
        <div className="iu-sounds">
          {sounds.map((s, i) => (
            <span key={s} className={`iu-sound${i === 0 ? " on" : ""}`}>
              {s}
            </span>
          ))}
        </div>
        <div className="iu__custom">
          <Upload size={13} aria-hidden="true" />
          <span>
            Import your own <em>MP3 · WAV · M4A · OGG · FLAC</em>
          </span>
        </div>
        <div className="iu__stat-row">
          <div>
            <b>4</b>
            <span>sessions today</span>
          </div>
          <div>
            <b>25:00</b>
            <span>focus length</span>
          </div>
          <div>
            <b>5:00</b>
            <span>short break</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function StatsView() {
  return (
    <div className="iu__stats">
      <div className="iu__statgrid">
        <div className="iu-stat">
          <span>FPS</span>
          <b>144</b>
        </div>
        <div className="iu-stat">
          <span>1% low</span>
          <b>96</b>
        </div>
        <div className="iu-stat">
          <span>Frame time</span>
          <b>
            6.9<small>ms</small>
          </b>
        </div>
      </div>
      <div className="iu__graph">
        <div className="iu__graphhead">
          <span>Frame time · last 30 s</span>
          <span className="iu-chip">
            <ShieldCheck size={11} aria-hidden="true" /> Game overlay on
          </span>
        </div>
        <svg viewBox="0 0 640 110" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="iuGraphFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgba(182,156,255,.45)" />
              <stop offset="100%" stopColor="rgba(182,156,255,0)" />
            </linearGradient>
          </defs>
          <polyline
            className="iu__graphfill"
            points="0,110 0,70 24,64 48,68 72,58 96,62 120,52 144,58 168,60 192,54 216,50 240,56 264,62 288,57 312,60 336,65 360,60 384,56 408,60 432,54 456,58 480,62 504,58 528,60 552,55 576,59 600,62 624,58 640,60 640,110"
          />
          <polyline
            className="iu__graphline"
            points="0,70 24,64 48,68 72,58 96,62 120,52 144,58 168,60 192,54 216,50 240,56 264,62 288,57 312,60 336,65 360,60 384,56 408,60 432,54 456,58 480,62 504,58 528,60 552,55 576,59 600,62 624,58 640,60"
          />
        </svg>
      </div>
      <div className="iu-meters">
        {[
          { name: "CPU", value: 22, color: "var(--mint)" },
          { name: "GPU", value: 48, color: "var(--violet)" },
          { name: "RAM", value: 61, color: "var(--accent)" },
        ].map((m) => (
          <div key={m.name} className="iu-meter">
            <span>{m.name}</span>
            <div className="iu-meter__track">
              <i style={{ width: `${m.value}%`, background: m.color }} />
            </div>
            <b>{m.value}%</b>
          </div>
        ))}
      </div>
    </div>
  );
}

function NotifyView() {
  const rows = [
    { app: "S", tone: "mint", title: "Slack", text: "Bloop 3.0.1 is live.", when: "now" },
    { app: "D", tone: "violet", title: "Discord", text: "Game night at 9?", when: "2m" },
    { app: "O", tone: "blue", title: "Outlook", text: "Design review moved to 14:30", when: "12m" },
  ];
  return (
    <div className="iu__notify">
      <div className="iu__nhead">
        <div>
          <h4>Notifications</h4>
          <span>3 apps · 4 alerts</span>
        </div>
        <span className="iu-clear">Clear all</span>
      </div>
      <div className="iu__nlist">
        {rows.map((r) => (
          <div key={r.title} className="iu-nrow">
            <span className={`iu-napp iu-napp--${r.tone}`} aria-hidden="true">
              {r.app}
            </span>
            <div className="iu-nrow__meta">
              <b>{r.title}</b>
              <span>{r.text}</span>
            </div>
            <span className="iu-nrow__when">{r.when}</span>
            <div className="iu-nrow__acts" aria-hidden="true">
              <span>
                <Bell size={11} /> Snooze
              </span>
              <span className="primary">Open</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

const VIEWS: Record<IslandMode, () => React.ReactElement> = {
  home: HomeView,
  music: MusicView,
  focus: FocusView,
  stats: StatsView,
  notify: NotifyView,
};

export function IslandMock({
  mode,
  className = "",
  style,
}: {
  mode: IslandMode;
  className?: string;
  style?: CSSProperties;
}) {
  const View = VIEWS[mode];
  return (
    <div className={`iu iu--${mode} ${className}`.trim()} style={style} aria-hidden="true">
      <div className="iu__glass" />
      <div className="iu__inner">
        <header className="iu__bar">
          <div className="iu__brand">
            <span className="iu__logo">
              <Eyes size={19} />
            </span>
            <span className="iu__word">Bloop</span>
          </div>
          <div className="iu__clock">
            <span className="iu__live" />
            21:06
          </div>
        </header>
        <div className="iu__body">
          <View />
        </div>
      </div>
    </div>
  );
}

export function IslandPill({ className = "", style }: { className?: string; style?: CSSProperties }) {
  return (
    <div className={`iu-pill ${className}`.trim()} style={style} aria-hidden="true">
      <span className="iu-pill__logo">
        <Eyes size={17} />
      </span>
      <span className="iu-pill__word">Bloop</span>
      <span className="iu-pill__state">
        <i />
        Focus · 24:38
      </span>
      <span className="iu-pill__time">21:06</span>
    </div>
  );
}
