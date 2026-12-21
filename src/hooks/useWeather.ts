import { useCallback, useEffect, useState } from "react";

import type { BloopSettings } from "../services/bridge";
import {
  loadWeather,
  weatherErrorMessage,
  type WeatherState,
} from "../services/weather";

const REFRESH_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 14_000;

/**
 * Loads and periodically refreshes weather for the configured location (or
 * IP-detected city when the setting is empty). Shared by the compact pill,
 * the Weather panel and settings changes.
 */
export function useWeather(settings: Pick<BloopSettings, "weather_location">): WeatherState & {
  refresh: () => void;
} {
  const location = settings.weather_location.trim();
  const [state, setState] = useState<WeatherState>({
    status: "loading",
    data: null,
    error: null,
  });
  const [tick, setTick] = useState(0);

  const refresh = useCallback(() => setTick((value) => value + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    let disposed = false;
    let timedOut = false;

    setState((previous) =>
      previous.data && previous.data.requestedLocation === location
        ? previous
        : { status: "loading", data: null, error: null },
    );

    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, REQUEST_TIMEOUT_MS);

    void loadWeather(location, controller.signal)
      .then((data) => {
        if (disposed) return;
        setState({ status: "ready", data, error: null });
      })
      .catch((error: unknown) => {
        if (disposed) return;
        if (error instanceof Error && error.name === "AbortError" && !timedOut) return;
        const message = timedOut
          ? "The weather request timed out. Check your connection and try again."
          : weatherErrorMessage(error);
        setState((previous) => ({
          status: "error",
          data:
            previous.data && previous.data.requestedLocation === location
              ? previous.data
              : null,
          error: message,
        }));
      })
      .finally(() => window.clearTimeout(timeout));

    const interval = window.setInterval(refresh, REFRESH_MS);
    return () => {
      disposed = true;
      window.clearTimeout(timeout);
      window.clearInterval(interval);
      controller.abort();
    };
  }, [location, tick, refresh]);

  return { ...state, refresh };
}
