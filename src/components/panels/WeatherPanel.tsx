import type { BloopSettings } from "../../services/bridge";
import {
  conditionLabel,
  displayTemp,
  displayWind,
  type WeatherState,
} from "../../services/weather";
import { Icon } from "../icons";
import { WeatherIcon } from "../WeatherIcon";
import { ErrorState, LoadingState } from "./shared";

const WEEKDAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function shortDay(dateKey: string): string {
  const date = new Date(`${dateKey}T12:00:00`);
  if (Number.isNaN(date.getTime())) return dateKey;
  return `${WEEKDAYS_SHORT[date.getDay()]} ${date.getDate()} ${MONTHS_SHORT[date.getMonth()]}`;
}

function clockPart(iso: string | null): string | null {
  if (!iso) return null;
  const match = iso.match(/T(\d{2}:\d{2})/);
  return match ? match[1] : null;
}

interface WeatherPanelProps {
  weather: WeatherState & { refresh: () => void };
  settings: BloopSettings;
  onSettings: (patch: Partial<BloopSettings>) => void;
  onOpenSettings: () => void;
}

/** Weather tab: live current conditions and seven-day outlook from Open-Meteo. */
export function WeatherPanel({
  weather,
  settings,
  onSettings,
  onOpenSettings,
}: WeatherPanelProps) {
  const { status, data, error, refresh } = weather;
  const unit = settings.weather_unit;
  const configuredCity = settings.weather_location.trim();

  if (!data && status === "loading") {
    return (
      <div className="view view--weather">
        <div className="state-card card">
          <LoadingState
            title={configuredCity ? `Looking up ${configuredCity}…` : "Finding your sky…"}
            text={
              configuredCity
                ? "Looking up the city with Open-Meteo, then fetching its forecast."
                : "Detecting an approximate location from your internet connection, then fetching the forecast from Open-Meteo."
            }
          />
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="view view--weather">
        <div className="state-card card">
          <ErrorState
            title="Weather unavailable"
            text={
              error ??
              "Couldn't load the weather. Check your internet connection or set a city in Settings."
            }
            actionLabel="Try again"
            onAction={refresh}
          />
          <div className="state-card__actions">
            <button type="button" className="btn btn--ghost btn--sm" onClick={onOpenSettings}>
              <Icon name="location" size={13} /> Set a city in Settings
            </button>
          </div>
        </div>
      </div>
    );
  }

  const updated = new Date(data.updatedAt).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  const today = data.daily[0];
  const sunrise = clockPart(today?.sunrise ?? null);
  const sunset = clockPart(today?.sunset ?? null);

  return (
    <div className="view view--weather">
      {status === "error" && error && (
        <div className="banner banner--warn" role="status">
          <Icon name="alert" size={14} /> Couldn't refresh: {error} Showing the last reading from{" "}
          {updated}.
        </div>
      )}

      <section className="wx-hero card">
        <div className="wx-hero__main">
          <div className="wx-icon">
            <WeatherIcon condition={data.condition} isDay={data.isDay} size={76} />
          </div>
          <div className="wx-main">
            <div className="wx-temp-row">
              <span className="wx-temp">{displayTemp(data.temperatureC, unit)}</span>
              <span className="wx-temp__unit">{unit === "fahrenheit" ? "F" : "C"}</span>
            </div>
            <span className="wx-cond">{conditionLabel(data.code)}</span>
            <span className="wx-place" title={data.place}>
              <Icon name="location" size={13} /> {data.place}
            </span>
          </div>
        </div>

        <div className="wx-hero__side">
          <div className="segmented" role="group" aria-label="Temperature unit">
            <button
              type="button"
              aria-pressed={unit === "celsius"}
              onClick={() => onSettings({ weather_unit: "celsius" })}
            >
              °C
            </button>
            <button
              type="button"
              aria-pressed={unit === "fahrenheit"}
              onClick={() => onSettings({ weather_unit: "fahrenheit" })}
            >
              °F
            </button>
          </div>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={refresh}
            disabled={status === "loading"}
          >
            <Icon name="refresh" size={13} /> Refresh
          </button>
          <span className="wx-updated">Updated {updated}</span>
        </div>
      </section>

      <section className="wx-stats" aria-label="Current conditions">
        <div className="stat card">
          <span className="stat__icon stat__icon--amber">
            <Icon name="thermometer" size={16} />
          </span>
          <span className="stat__label">Feels like</span>
          <span className="stat__value">{displayTemp(data.feelsLikeC, unit)}</span>
        </div>
        <div className="stat card">
          <span className="stat__icon stat__icon--sky">
            <Icon name="drop" size={16} />
          </span>
          <span className="stat__label">Humidity</span>
          <span className="stat__value">{data.humidity}%</span>
        </div>
        <div className="stat card">
          <span className="stat__icon stat__icon--mint">
            <Icon name="wind" size={16} />
          </span>
          <span className="stat__label">Wind</span>
          <span className="stat__value">{displayWind(data.windKmh, unit)}</span>
        </div>
        <div className="stat card">
          <span className="stat__icon stat__icon--lilac">
            <Icon name="drop" size={16} />
          </span>
          <span className="stat__label">Precipitation</span>
          <span className="stat__value">{data.precipitationMm.toFixed(1)} mm</span>
        </div>
      </section>

      <section className="wx-forecast" aria-label="Seven day forecast">
        <div className="wx-forecast__head">
          <span className="eyebrow">Next 7 days</span>
          <span className="wx-forecast__hilo">
            H {displayTemp(data.highC, unit)} · L {displayTemp(data.lowC, unit)} today
            {sunrise && sunset ? ` · Sunrise ${sunrise} · Sunset ${sunset}` : ""}
          </span>
        </div>
        <div className="forecast">
          {data.daily.map((day, index) => (
            <div className="forecast__day card" key={day.date}>
              <span className="forecast__name">
                {index === 0 ? "Today" : index === 1 ? "Tomorrow" : WEEKDAYS_SHORT[new Date(`${day.date}T12:00:00`).getDay()]}
              </span>
              <span className="forecast__date">{shortDay(day.date)}</span>
              <span className="forecast__icon" title={conditionLabel(day.code)}>
                <WeatherIcon condition={day.condition} isDay size={34} />
              </span>
              <span className="forecast__temps">
                <strong>{displayTemp(day.highC, unit)}</strong>
                <span>{displayTemp(day.lowC, unit)}</span>
              </span>
            </div>
          ))}
        </div>
      </section>

      <p className="footnote">
        Forecast by Open-Meteo ·{" "}
        {data.source === "auto"
          ? "approximate location from your public IP (geojs.io / ipinfo.io)"
          : "the city saved in Settings"}{" "}
        · No API key or account.
      </p>
    </div>
  );
}
