import { useLyrics, usePlaybackPosition } from "../../hooks/useLyrics";
import { useNow } from "../../hooks/useNow";
import type {
  AnimationCommand,
  BatteryInfo,
  BloopSettings,
  DeviceInfo,
  EyeVector,
  GameInfo,
  HardwareInfo,
  MediaAction,
  MediaInfo,
} from "../../services/bridge";
import { activeLineIndex } from "../../services/lyrics";
import { useMediaArt } from "../../services/mediaArt";
import { MediaArtBackdrop } from "../MediaArtBackdrop";
import { conditionLabel, displayTemp, type WeatherState } from "../../services/weather";
import { Blob } from "../Blob";
import { Icon } from "../icons";
import { WeatherIcon } from "../WeatherIcon";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function dateKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

interface HomePanelProps {
  command: AnimationCommand;
  media: MediaInfo;
  battery: BatteryInfo;
  hardware: HardwareInfo;
  devices: DeviceInfo;
  game: GameInfo;
  weather: WeatherState & { refresh: () => void };
  settings: BloopSettings;
  eye: EyeVector | null;
  onOpenPage: (id: "media" | "calendar" | "performance" | "privacy" | "settings") => void;
  onControl: (action: MediaAction) => void;
}

function contextLine(props: HomePanelProps): string {
  const { media, game, battery, devices, weather } = props;
  if (game.active) return `Locked in with ${game.name}`;
  if (media.playing) return media.title ? `Vibing to ${media.title}` : "Vibing to your music";
  if (devices.microphone || devices.camera) return "Listening and keeping an eye on things";
  if (battery.low && !battery.charging) return "Running low — plug me in?";
  if (battery.charging) return "Charging up and feeling warm";
  if (weather.data?.condition === "storm") return "Cozy weather for staying in";
  if (weather.data?.condition === "rain" || weather.data?.condition === "drizzle") {
    return "Listening to the rain outside";
  }
  return "Just chilling with you";
}

function shortGpu(name: string): string {
  return name
    .replace(/NVIDIA GeForce /i, "")
    .replace(/AMD Radeon\(TM\) /i, "Radeon ")
    .replace(/Intel\(R\) /i, "")
    .replace(/ Laptop GPU/i, "")
    .replace(/\(TM\)|\(R\)/g, "")
    .trim();
}

/** Home: today's balanced glance — Bloop, clock, weather, media, notes, system. */
export function HomePanel(props: HomePanelProps) {
  const { command, media, hardware, devices, game, weather, settings, eye, onOpenPage, onControl } = props;
  const now = useNow(1000);
  const w = weather.data;
  const temp = w ? displayTemp(w.temperatureC, settings.weather_unit) : "—";
  const time = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  const date = `${WEEKDAYS[now.getDay()]}, ${now.getDate()} ${MONTHS[now.getMonth()]} ${now.getFullYear()}`;
  const todayKey = dateKey(now);
  const todayNotes = settings.calendar_notes.filter((note) => note.date === todayKey);
  const lyrics = useLyrics(media);
  const position = usePlaybackPosition(media);
  const activeLine =
    lyrics.status === "ready" && lyrics.result?.kind === "synced"
      ? lyrics.result.lines[activeLineIndex(lyrics.result.lines, position)]
      : undefined;
  const progress = media.duration_ms > 0 ? Math.min(100, (position / media.duration_ms) * 100) : 0;
  const art = useMediaArt(media);
  const bloop = (settings.ui_style ?? "bloop") === "bloop";

  if (bloop) {
    const shortDate = `${WEEKDAYS[now.getDay()].slice(0, 3)} ${now.getDate()} ${MONTHS[now.getMonth()].slice(0, 3)}`;
    const statusLine = game.active
      ? `In game · ${game.name}`
      : devices.microphone || devices.camera
        ? [devices.microphone ? "Mic live" : "Mic quiet", devices.camera ? "Cam live" : "Cam quiet"].join(" · ")
        : todayNotes.length > 0
          ? todayNotes[0].text
          : media.playing
            ? "Listening along"
            : "Bloop is here";
    return (
      <div className="view view--home view--bloop-home">
        <div className="bloop-home">
          <div className="bloop-home__left">
            <div className="bloop-clock">{time}</div>
            <div className="bloop-date">{shortDate}</div>
            <div className="bloop-sub">{contextLine(props)}</div>
            <button
              type="button"
              className="bloop-wx"
              onClick={() => onOpenPage("settings")}
              title="Weather · change city or unit in Settings"
            >
              {w ? (
                <>
                  <WeatherIcon condition={w.condition} isDay={w.isDay} size={20} />
                  <span className="bloop-wx__temp">{temp}</span>
                  <span className="bloop-wx__meta">
                    {conditionLabel(w.code)} · {w.place}
                  </span>
                </>
              ) : weather.status === "error" ? (
                <>
                  <Icon name="alert" size={15} />
                  <span className="bloop-wx__meta">{weather.error ?? "Weather unavailable"}</span>
                </>
              ) : (
                <>
                  <span className="spinner" />
                  <span className="bloop-wx__meta">Loading weather</span>
                </>
              )}
            </button>
          </div>

          <div className="bloop-home__center">
            <button
              type="button"
              className="bloop-orb"
              aria-label="Open Bloop"
              title="Bloop"
              onClick={() => onOpenPage("settings")}
            >
              <Blob
                mood={command.state}
                animation={command.animation}
                nonce={command.nonce}
                size="hero"
                eye={settings.eye_tracking ? eye : null}
              />
            </button>
          </div>

          <div className="bloop-home__right">
            {media.has_session && media.title ? (
              <button type="button" className="bloop-now" onClick={() => onOpenPage("media")}>
                <span className="bloop-now__title">{media.title}</span>
                <span className="bloop-now__artist">{media.artist || "Unknown artist"}</span>
                <span className="bloop-now__bar">
                  <span className="bloop-eq" data-playing={media.playing} aria-hidden="true">
                    <i />
                    <i />
                    <i />
                    <i />
                  </span>
                  <span className="bloop-progress">
                    <span style={{ width: `${progress}%` }} />
                  </span>
                </span>
              </button>
            ) : (
              <div className="bloop-now bloop-now--empty">
                <span className="bloop-now__title">Nothing playing</span>
                <span className="bloop-now__artist">Start a track anywhere</span>
                <span className="bloop-now__bar">
                  <span className="bloop-eq" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                    <i />
                  </span>
                  <span className="bloop-progress">
                    <span style={{ width: "0%" }} />
                  </span>
                </span>
              </div>
            )}
            <div className="bloop-status">
              <Icon name="sparkles" size={16} />
              <span>{statusLine}</span>
            </div>
            {activeLine && media.playing && (
              <p className="bloop-home__lyric">“{activeLine.text}”</p>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="view view--home">
      <section className="home-hero card">
        <div className="home-hero__blob">
          <Blob
            mood={command.state}
            animation={command.animation}
            nonce={command.nonce}
            size="hero"
            eye={settings.eye_tracking ? eye : null}
          />
        </div>
        <div className="home-hero__clock">
          <div className="home-time">{time}</div>
          <div className="home-date">{date}</div>
          <p className="home-line">{contextLine(props)}</p>
        </div>
        <button
          type="button"
          className="home-wx"
          onClick={() => onOpenPage("settings")}
          title="Weather refreshes every 10 minutes. Change city or unit in Settings."
        >
          {w ? (
            <>
              <span className="home-wx__icon">
                <WeatherIcon condition={w.condition} isDay={w.isDay} size={44} />
              </span>
              <span className="home-wx__main">
                <span className="home-wx__now">
                  <span className="home-wx__temp">{temp}</span>
                  <span className="home-wx__cond">{conditionLabel(w.code)}</span>
                </span>
                <span className="home-wx__place">
                  <Icon name="location" size={11} />
                  {w.place}
                </span>
                <span className="home-wx__meta">
                  <span><b>H</b> {displayTemp(w.highC, settings.weather_unit)}</span>
                  <span><b>L</b> {displayTemp(w.lowC, settings.weather_unit)}</span>
                  <span><b>Feels</b> {displayTemp(w.feelsLikeC, settings.weather_unit)}</span>
                </span>
              </span>
            </>
          ) : weather.status === "error" ? (
            <span className="home-wx__loading">
              <Icon name="alert" size={15} />
              <span>{weather.error ?? "Weather unavailable"}</span>
            </span>
          ) : (
            <span className="home-wx__loading">
              <span className="spinner" />
              <span>Loading weather…</span>
            </span>
          )}
        </button>
      </section>

      <div className="home-grid">
        <section className="home-now card">
          <MediaArtBackdrop art={art} playing={media.playing} />
          <div className="home-now__head">
            <span className="eyebrow">Now playing</span>
            <button type="button" className="link-btn" onClick={() => onOpenPage("media")}>
              Open player <Icon name="chevronRight" size={12} />
            </button>
          </div>
          {media.has_session && media.title ? (
            <>
              <div className="home-now__main">
                <span className="home-now__art" data-playing={media.playing} aria-hidden="true">
                  {art.url ? <img src={art.url} alt="" /> : <Icon name="media" size={22} />}
                </span>
                <div className="home-now__copy">
                  <span className="home-now__title">{media.title}</span>
                  <span className="home-now__artist">
                    {[media.artist, media.album].filter(Boolean).join(" · ") || "Unknown artist"}
                  </span>
                </div>
                <div className="home-now__controls">
                  <button type="button" className="now-controls__btn" aria-label="Previous track" onClick={() => onControl("prev")}>
                    <Icon name="prev" size={13} />
                  </button>
                  <button type="button" className="now-controls__btn now-controls__btn--primary" aria-label={media.playing ? "Pause" : "Play"} onClick={() => onControl("toggle")}>
                    <Icon name={media.playing ? "pause" : "play"} size={14} />
                  </button>
                  <button type="button" className="now-controls__btn" aria-label="Next track" onClick={() => onControl("next")}>
                    <Icon name="next" size={13} />
                  </button>
                </div>
              </div>
              <div className="progress">
                <div className="progress__bar">
                  <span className="progress__fill" style={{ width: `${progress}%` }} />
                </div>
              </div>
              <p className="home-now__lyric">
                {activeLine ? `“${activeLine.text}”` : media.playing ? "Listening for lyrics…" : "Paused"}
              </p>
            </>
          ) : (
            <div className="home-now__empty">
              <span className="home-now__empty-icon" aria-hidden="true">
                <Icon name="media" size={22} />
              </span>
              <div>
                <strong>Nothing playing right now</strong>
                <span>Start a track in any media app and Bloop picks it up automatically.</span>
              </div>
            </div>
          )}
        </section>

        <section className="home-notes card">
          <div className="home-now__head">
            <span className="eyebrow">
              Today · {todayNotes.length > 0 ? `${todayNotes.length} ${todayNotes.length === 1 ? "note" : "notes"}` : "clear"}
            </span>
            <button type="button" className="link-btn" onClick={() => onOpenPage("calendar")}>
              Calendar <Icon name="chevronRight" size={12} />
            </button>
          </div>
          {todayNotes.length > 0 ? (
            <ul className="home-notes__list">
              {todayNotes.map((note, index) => (
                <li key={`${index}-${note.text}`}>
                  <span className="home-notes__dot" aria-hidden="true" />
                  {note.text}
                </li>
              ))}
            </ul>
          ) : (
            <div className="home-notes__empty">
              <span className="home-notes__empty-icon" aria-hidden="true">
                <Icon name="calendar" size={19} />
              </span>
              <div>
                <strong>Nothing planned today</strong>
                <span>Open the calendar to jot a quick note — it stays on this PC.</span>
              </div>
            </div>
          )}
        </section>
      </div>

      <div className="home-glance">
        <button type="button" className="glance card" onClick={() => onOpenPage("performance")}>
          <span className="glance__icon"><Icon name="cpu" size={16} /></span>
          <span className="glance__copy">
            <span className="glance__label">System</span>
            <span className="glance__value">CPU {Math.round(hardware.cpu_percent)}% · RAM {Math.round(hardware.memory_percent)}%</span>
          </span>
        </button>
        <button type="button" className="glance card" onClick={() => onOpenPage("performance")}>
          <span className="glance__icon glance__icon--violet">
            <Icon name={game.active ? "game" : "gpu"} size={16} />
          </span>
          <span className="glance__copy">
            <span className="glance__label">{game.active ? "In game" : "Graphics"}</span>
            <span className="glance__value">
              {game.active
                ? game.name
                : hardware.gpu_name
                  ? `${hardware.gpu_percent != null ? `${Math.round(hardware.gpu_percent)}% · ` : ""}${shortGpu(hardware.gpu_name)}`
                  : "No GPU telemetry"}
            </span>
          </span>
        </button>
        <button type="button" className="glance card" onClick={() => onOpenPage("privacy")}>
          <span className="glance__icon glance__icon--green"><Icon name="shield" size={16} /></span>
          <span className="glance__copy">
            <span className="glance__label">Devices</span>
            <span className="glance__value">{devices.microphone ? "Mic in use" : "Mic free"} · {devices.camera ? "Cam in use" : "Cam free"}</span>
          </span>
        </button>
      </div>
    </div>
  );
}
