import type { WeatherUnit } from "./bridge";

/**
 * Weather data for the Weather panel and the compact pill.
 *
 * - Location: manual city via Open-Meteo geocoding, or "auto" which asks a
 *   free IP geolocation service (geojs.io, falling back to ipinfo.io).
 * - Forecast: Open-Meteo (no API key).
 *
 * Both services are fetched directly from the webview. Everything degrades to
 * a readable error when the PC is offline, a city is not found, or a service
 * is unreachable; Bloop never invents weather values.
 */

export type WeatherCondition =
  | "clear"
  | "partly"
  | "cloudy"
  | "fog"
  | "drizzle"
  | "rain"
  | "snow"
  | "storm";

export interface WeatherDay {
  date: string;
  code: number;
  condition: WeatherCondition;
  highC: number;
  lowC: number;
  sunrise: string | null;
  sunset: string | null;
}

export interface WeatherData {
  /** Raw location setting this data was fetched for ("" = auto). */
  requestedLocation: string;
  place: string;
  latitude: number;
  longitude: number;
  temperatureC: number;
  feelsLikeC: number;
  humidity: number;
  windKmh: number;
  precipitationMm: number;
  code: number;
  condition: WeatherCondition;
  isDay: boolean;
  highC: number;
  lowC: number;
  daily: WeatherDay[];
  updatedAt: number;
  timezone: string;
  source: "auto" | "manual";
}

export interface WeatherState {
  status: "loading" | "ready" | "error";
  data: WeatherData | null;
  error: string | null;
}

/** Maps a WMO weather interpretation code to a small icon condition. */
export function conditionFor(code: number): WeatherCondition {
  if (code === 0) return "clear";
  if (code === 1 || code === 2) return "partly";
  if (code === 3) return "cloudy";
  if (code === 45 || code === 48) return "fog";
  if ((code >= 51 && code <= 57) || code === 80) return "drizzle";
  if (code >= 61 && code <= 67) return "rain";
  if (code === 81 || code === 82) return "rain";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95) return "storm";
  return "cloudy";
}

/** Human-readable condition label for WMO codes. */
export function conditionLabel(code: number): string {
  switch (code) {
    case 0:
      return "Clear sky";
    case 1:
      return "Mainly clear";
    case 2:
      return "Partly cloudy";
    case 3:
      return "Overcast";
    case 45:
    case 48:
      return "Foggy";
    case 51:
    case 53:
    case 55:
      return "Drizzle";
    case 56:
    case 57:
      return "Freezing drizzle";
    case 61:
    case 63:
    case 65:
      return "Rain";
    case 66:
    case 67:
      return "Freezing rain";
    case 71:
    case 73:
    case 75:
    case 77:
      return "Snow";
    case 80:
    case 81:
    case 82:
      return "Rain showers";
    case 85:
    case 86:
      return "Snow showers";
    case 95:
      return "Thunderstorm";
    case 96:
    case 99:
      return "Thunderstorm with hail";
    default:
      return "Unsettled";
  }
}

export function displayTemp(celsius: number, unit: WeatherUnit): string {
  const value = unit === "fahrenheit" ? (celsius * 9) / 5 + 32 : celsius;
  return `${Math.round(value)}°`;
}

export function displayWind(kmh: number, unit: WeatherUnit): string {
  const value = unit === "fahrenheit" ? kmh * 0.621371 : kmh;
  return `${Math.round(value)} ${unit === "fahrenheit" ? "mph" : "km/h"}`;
}

class WeatherRequestError extends Error {}

async function fetchJson<T>(url: string, signal: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      signal,
      headers: { Accept: "application/json" },
      referrerPolicy: "no-referrer",
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new WeatherRequestError("Couldn't reach the weather service. Check your internet connection.");
  }
  if (!response.ok) {
    throw new WeatherRequestError(`Weather service returned HTTP ${response.status}.`);
  }
  return (await response.json()) as T;
}

interface GeoPoint {
  latitude: number;
  longitude: number;
  place: string;
}

const GEO_CACHE_KEY = "bloop.weather.geo.v1";
const GEO_CACHE_MAX_AGE_MS = 12 * 60 * 60 * 1000;

function readCachedGeo(): GeoPoint | null {
  try {
    const raw = localStorage.getItem(GEO_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GeoPoint & { at: number };
    if (
      typeof parsed.at !== "number" ||
      Date.now() - parsed.at > GEO_CACHE_MAX_AGE_MS ||
      !Number.isFinite(parsed.latitude) ||
      !Number.isFinite(parsed.longitude) ||
      typeof parsed.place !== "string"
    ) {
      return null;
    }
    return { latitude: parsed.latitude, longitude: parsed.longitude, place: parsed.place };
  } catch {
    return null;
  }
}

function writeCachedGeo(point: GeoPoint) {
  try {
    localStorage.setItem(GEO_CACHE_KEY, JSON.stringify({ ...point, at: Date.now() }));
  } catch {
    // Storage can be unavailable in private/restricted contexts; caching is optional.
  }
}

interface GeoJsResponse {
  latitude?: string;
  longitude?: string;
  city?: string;
  region?: string;
  country_code?: string;
  country?: string;
}

interface IpInfoResponse {
  loc?: string;
  city?: string;
  region?: string;
  country?: string;
}

/** Approximates the current city from the public IP address. */
async function locateByIp(signal: AbortSignal): Promise<GeoPoint> {
  try {
    const data = await fetchJson<GeoJsResponse>("https://get.geojs.io/v1/ip/geo.json", signal);
    const latitude = Number(data.latitude);
    const longitude = Number(data.longitude);
    if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
      const city = (data.city ?? "").trim();
      const area = (data.region ?? "").trim();
      const country = (data.country_code ?? "").trim();
      const place = [
        city || area || "Your area",
        country && country !== city ? country : "",
      ]
        .filter(Boolean)
        .join(", ");
      return { latitude, longitude, place };
    }
  } catch (error) {
    if (signal.aborted) throw error;
  }

  // Fallback IP locator.
  const data = await fetchJson<IpInfoResponse>("https://ipinfo.io/json", signal);
  const [latText, lonText] = (data.loc ?? "").split(",");
  const latitude = Number(latText);
  const longitude = Number(lonText);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    throw new WeatherRequestError(
      "Couldn't detect your location from the internet. Set a city in Settings.",
    );
  }
  const place = [data.city?.trim() || data.region?.trim() || "Your area", data.country?.trim()]
    .filter(Boolean)
    .join(", ");
  return { latitude, longitude, place };
}

interface GeocodingResponse {
  results?: Array<{
    name?: string;
    latitude?: number;
    longitude?: number;
    country_code?: string;
    country?: string;
    admin1?: string;
  }>;
}

/** Looks up a city name with Open-Meteo's free geocoder. */
async function geocodeCity(city: string, signal: AbortSignal): Promise<GeoPoint> {
  const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
  url.searchParams.set("name", city);
  url.searchParams.set("count", "1");
  url.searchParams.set("language", "en");
  url.searchParams.set("format", "json");
  const data = await fetchJson<GeocodingResponse>(url.toString(), signal);
  const result = data.results?.[0];
  if (
    !result ||
    !Number.isFinite(result.latitude) ||
    !Number.isFinite(result.longitude) ||
    !result.name
  ) {
    throw new WeatherRequestError(`No place found for "${city}". Check the spelling in Settings.`);
  }
  const country = result.country_code || result.country || "";
  return {
    latitude: result.latitude as number,
    longitude: result.longitude as number,
    place: [result.name, country].filter(Boolean).join(", "),
  };
}

interface ForecastResponse {
  timezone?: string;
  current?: {
    temperature_2m?: number;
    relative_humidity_2m?: number;
    apparent_temperature?: number;
    is_day?: number;
    precipitation?: number;
    weather_code?: number;
    wind_speed_10m?: number;
  };
  daily?: {
    time?: string[];
    weather_code?: number[];
    temperature_2m_max?: number[];
    temperature_2m_min?: number[];
    sunrise?: string[];
    sunset?: string[];
  };
}

/** Fetches current conditions and a seven-day outlook. */
export async function loadWeather(location: string, signal: AbortSignal): Promise<WeatherData> {
  const requestedLocation = location.trim();
  let point: GeoPoint;
  let source: "auto" | "manual";

  if (requestedLocation) {
    point = await geocodeCity(requestedLocation, signal);
    source = "manual";
  } else {
    const cached = readCachedGeo();
    if (cached) {
      point = cached;
    } else {
      point = await locateByIp(signal);
      writeCachedGeo(point);
    }
    source = "auto";
  }

  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", point.latitude.toFixed(4));
  url.searchParams.set("longitude", point.longitude.toFixed(4));
  url.searchParams.set(
    "current",
    "temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m",
  );
  url.searchParams.set(
    "daily",
    "weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset",
  );
  url.searchParams.set("timezone", "auto");
  url.searchParams.set("forecast_days", "7");
  url.searchParams.set("temperature_unit", "celsius");
  url.searchParams.set("wind_speed_unit", "kmh");

  const data = await fetchJson<ForecastResponse>(url.toString(), signal);
  const current = data.current;
  const daily = data.daily;
  if (!current || typeof current.temperature_2m !== "number" || !daily?.time?.length) {
    throw new WeatherRequestError("The weather service sent an unexpected response.");
  }

  const code = current.weather_code ?? 0;
  const dailyDays: WeatherDay[] = daily.time.map((date, index) => {
    const dayCode = daily.weather_code?.[index] ?? 0;
    return {
      date,
      code: dayCode,
      condition: conditionFor(dayCode),
      highC: daily.temperature_2m_max?.[index] ?? current.temperature_2m ?? 0,
      lowC: daily.temperature_2m_min?.[index] ?? current.temperature_2m ?? 0,
      sunrise: daily.sunrise?.[index] ?? null,
      sunset: daily.sunset?.[index] ?? null,
    };
  });

  const first = dailyDays[0];
  return {
    requestedLocation,
    place: point.place,
    latitude: point.latitude,
    longitude: point.longitude,
    temperatureC: current.temperature_2m,
    feelsLikeC: current.apparent_temperature ?? current.temperature_2m,
    humidity: Math.round(current.relative_humidity_2m ?? 0),
    windKmh: current.wind_speed_10m ?? 0,
    precipitationMm: current.precipitation ?? 0,
    code,
    condition: conditionFor(code),
    isDay: current.is_day !== 0,
    highC: first?.highC ?? current.temperature_2m,
    lowC: first?.lowC ?? current.temperature_2m,
    daily: dailyDays,
    updatedAt: Date.now(),
    timezone: data.timezone ?? "",
    source,
  };
}

/** Converts an unknown thrown value into a readable weather error. */
export function weatherErrorMessage(error: unknown): string {
  if (error instanceof WeatherRequestError) return error.message;
  if (error instanceof Error && error.name === "AbortError") return "Weather request timed out.";
  if (error instanceof Error && error.message) return error.message;
  return "Weather is unavailable right now.";
}
