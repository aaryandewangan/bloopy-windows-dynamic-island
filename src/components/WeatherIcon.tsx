import type { WeatherCondition } from "../services/weather";

const CLOUD = "M17.5 18H7a4 4 0 0 1-.6-7.95A5.5 5.5 0 0 1 17.3 9.2 4.5 4.5 0 0 1 17.5 18Z";
const CLOUD_COLOR = "#d5deea";

function Sun({ cx, cy, r, rays = true }: { cx: number; cy: number; r: number; rays?: boolean }) {
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} fill="#ffd166" />
      {rays && (
        <g stroke="#ffd166" strokeWidth="1.7" strokeLinecap="round">
          <path d={`M${cx} ${cy - r - 1.4}v-1.9`} />
          <path d={`M${cx} ${cy + r + 1.4}v1.9`} />
          <path d={`M${cx - r - 1.4} ${cy}h-1.9`} />
          <path d={`M${cx + r + 1.4} ${cy}h1.9`} />
          <path d={`M${cx - r - 1.1} ${cy - r - 1.1}l-1.3-1.3`} />
          <path d={`M${cx + r + 1.1} ${cy - r - 1.1}l1.3-1.3`} />
          <path d={`M${cx - r - 1.1} ${cy + r + 1.1}l-1.3 1.3`} />
          <path d={`M${cx + r + 1.1} ${cy + r + 1.1}l1.3 1.3`} />
        </g>
      )}
    </g>
  );
}

function Moon({ cx, cy }: { cx: number; cy: number }) {
  return (
    <path
      d={`M${cx + 4.2} ${cy - 4.6} A5.6 5.6 0 1 0 ${cx + 4.2} ${cy + 4.6} A4.5 4.5 0 1 1 ${cx + 4.2} ${cy - 4.6} Z`}
      fill="#c7d2fe"
    />
  );
}

/** Colorful condition glyph used in the compact pill and weather widgets. */
export function WeatherIcon({
  condition,
  isDay = true,
  size = 20,
  className,
}: {
  condition: WeatherCondition;
  isDay?: boolean;
  size?: number;
  className?: string;
}) {
  let content;

  switch (condition) {
    case "clear":
      content = isDay ? <Sun cx={12} cy={12} r={4.4} /> : <Moon cx={12} cy={12} />;
      break;
    case "partly":
      content = (
        <>
          {isDay ? <Sun cx={8.6} cy={8.4} r={3.1} /> : <Moon cx={8.6} cy={8.4} />}
          <g transform="translate(3.2 3.4) scale(0.86)">
            <path d={CLOUD} fill={CLOUD_COLOR} />
          </g>
        </>
      );
      break;
    case "cloudy":
      content = (
        <>
          <g transform="translate(2.4 -1.4) scale(0.72)" opacity="0.55">
            <path d={CLOUD} fill={CLOUD_COLOR} />
          </g>
          <g transform="translate(0 1.4)">
            <path d={CLOUD} fill={CLOUD_COLOR} />
          </g>
        </>
      );
      break;
    case "fog":
      content = (
        <>
          <g transform="translate(2 0) scale(0.84) translate(0 -3)">
            <path d={CLOUD} fill={CLOUD_COLOR} />
          </g>
          <g stroke="#cbd5e1" strokeWidth="1.7" strokeLinecap="round">
            <path d="M5 18.5h14M7.5 21.5h9" />
          </g>
        </>
      );
      break;
    case "drizzle":
      content = (
        <>
          <g transform="translate(0 -2.6)">
            <path d={CLOUD} fill={CLOUD_COLOR} />
          </g>
          <g stroke="#7cc4ff" strokeWidth="1.8" strokeLinecap="round">
            <path d="M9 19.2v1.6M13.6 19.2v1.6M18.2 19.2v1.6" />
          </g>
        </>
      );
      break;
    case "rain":
      content = (
        <>
          <g transform="translate(0 -3)">
            <path d={CLOUD} fill={CLOUD_COLOR} />
          </g>
          <g stroke="#7cc4ff" strokeWidth="1.8" strokeLinecap="round">
            <path d="M8.4 18.8 7.4 22M13 18.8 12 22M17.6 18.8 16.6 22" />
          </g>
        </>
      );
      break;
    case "snow":
      content = (
        <>
          <g transform="translate(0 -3)">
            <path d={CLOUD} fill={CLOUD_COLOR} />
          </g>
          <g fill="#e8f4ff">
            <circle cx="8.2" cy="20" r="1.2" />
            <circle cx="12.4" cy="22" r="1.2" />
            <circle cx="16.6" cy="20" r="1.2" />
          </g>
        </>
      );
      break;
    case "storm":
      content = (
        <>
          <g transform="translate(0 -3.4)">
            <path d={CLOUD} fill="#9aa7b8" />
          </g>
          <path d="M12.6 17.4 9.6 22h2.4l-1 2.4" fill="none" stroke="#ffd166" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
        </>
      );
      break;
    default:
      content = <g transform="translate(0 1.4)"><path d={CLOUD} fill={CLOUD_COLOR} /></g>;
  }

  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      {content}
    </svg>
  );
}
