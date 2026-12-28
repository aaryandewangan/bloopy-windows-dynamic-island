import type { BloopState, BloopTabId } from "./BloopPanel";
import { Performance } from "./BloopPerf";
import { BloopCalendar } from "./BloopCalendar";
import { BloopNotifications } from "./BloopNotifications";

type Props = { tab: BloopTabId; b: BloopState };
export function BloopSimple({ tab, b }: Props) {
  if (tab === "performance") return <Performance b={b} />;
  if (tab === "calendar") return <BloopCalendar b={b} />;
  return <BloopNotifications b={b} />;
}
