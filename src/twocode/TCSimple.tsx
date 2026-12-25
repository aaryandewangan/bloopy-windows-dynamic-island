import type { BloopState, TCTabId } from "./TCPanel";
import { Performance } from "./TCPerf";
import { TCGoogleCalendar } from "./TCGoogleCalendar";
import { TCNotifications } from "./TCNotifications";

type Props = { tab: TCTabId; b: BloopState };
export function TCSimple({ tab, b }: Props) {
  if (tab === "performance") return <Performance b={b} />;
  if (tab === "calendar") return <TCGoogleCalendar b={b} />;
  return <TCNotifications b={b} />;
}
