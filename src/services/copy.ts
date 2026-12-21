import type { AnimationCommand, BatteryInfo, MediaInfo, NotificationInfo } from "./bridge";

export interface StatusCopy {
  headline: string;
  detail: string;
}

/** Copy shown in the expanded hero area, keyed by the animation Bloop plays. */
const ANIMATION_COPY: Record<string, StatusCopy> = {
  // Idle
  breathe: { headline: "Just chilling", detail: "Nothing much to do" },
  look_around: { headline: "Looking around", detail: "Keeping an eye on things" },
  stretch: { headline: "Stretching", detail: "A little stretch break" },
  tilt: { headline: "Hmm, curious", detail: "What's over there?" },
  hop: { headline: "Little hop", detail: "Just feeling bouncy" },
  wiggle: { headline: "Wiggling", detail: "Shaking off the cobwebs" },
  yawn: { headline: "Yawning", detail: "Getting a little drowsy" },
  doze: { headline: "Dozing off", detail: "Just resting my eyes" },
  // Happy
  bounce: { headline: "Bouncy!", detail: "Happy to see you" },
  celebrate: { headline: "Celebrating!", detail: "Something good happened" },
  perk: { headline: "Charging up!", detail: "Feeling energized" },
  settle: { headline: "Settling down", detail: "Back to chill mode" },
  // Curious
  peek: { headline: "Peeking", detail: "Hi there, friend" },
  notice: { headline: "Ooh, a ping!", detail: "Something wants attention" },
  // Surprised
  startle: { headline: "Whoa!", detail: "That woke me up" },
  // Sleepy
  sleepy: { headline: "Feeling sleepy", detail: "Battery is low — plug me in?" },
  // Music
  dance: { headline: "Dancing!", detail: "This song is a bop" },
  nod: { headline: "Nodding along", detail: "I like this one" },
  groove: { headline: "In the groove", detail: "Vibing to the music" },
};

const FALLBACK: StatusCopy = { headline: "Just chilling", detail: "Nothing much going on" };

/** "App — Title" for a notification, or null when there is nothing to show. */
function noticeLine(notification: NotificationInfo): string | null {
  const app = notification.app.trim();
  const title = notification.title.trim();
  if (app && title) return `${app} — ${title}`;
  return title || app || null;
}

/** Status copy for the expanded panel. */
export function statusCopy(
  command: AnimationCommand,
  media: MediaInfo,
  battery: BatteryInfo,
  notification: NotificationInfo,
): StatusCopy {
  const base = ANIMATION_COPY[command.animation] ?? FALLBACK;

  switch (command.animation) {
    case "notice":
      return {
        headline: base.headline,
        detail: noticeLine(notification) ?? base.detail,
      };
    case "groove":
      return {
        headline: base.headline,
        detail: media.artist ? `Vibing to ${media.artist}` : "Vibing to your music",
      };
    case "dance":
      return {
        headline: base.headline,
        detail: media.title ? `Now playing: ${media.title}` : base.detail,
      };
    case "nod":
      return {
        headline: base.headline,
        detail: media.title
          ? [media.title, media.artist].filter(Boolean).join(" — ")
          : base.detail,
      };
    case "sleepy":
    case "doze":
      return {
        headline: base.headline,
        detail:
          battery.low && !battery.charging && battery.percent !== null
            ? `Battery at ${battery.percent}% — plug me in?`
            : base.detail,
      };
    default:
      return base;
  }
}

/** Text for the compact pill: the track while music plays, or the app and
 *  heading of a notification that just arrived. */
export function compactCopy(
  command: AnimationCommand,
  media: MediaInfo,
  battery: BatteryInfo,
  notification: NotificationInfo,
): { title: string; subtitle: string } {
  const musicBase =
    command.animation === "groove" || command.animation === "dance" || command.animation === "nod";
  if (media.playing && musicBase && media.title) {
    return { title: media.title, subtitle: media.artist || "Now playing" };
  }
  if (command.animation === "notice") {
    const app = notification.app.trim();
    const title = notification.title.trim();
    const body = notification.body.trim();
    if (title) return { title, subtitle: app || body || "Just arrived" };
    if (app) return { title: app, subtitle: body || "Just arrived" };
    if (body) return { title: "New notification", subtitle: body };
  }
  const copy = statusCopy(command, media, battery, notification);
  return { title: copy.headline, subtitle: copy.detail };
}
