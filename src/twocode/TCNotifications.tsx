import type { BloopState } from "./TCPanel";
import { bridge } from "../services/bridge";
import { Orb } from "./Orb";
import { TCIcon } from "./icons";

export function TCNotifications({ b }: { b: BloopState }) {
  const live = b.notifications.filter((n) => !(n.snoozed_until_ms > Date.now()));
  const top = live[0];
  const open = (id: string) => {
    void bridge.openNotification(id).catch(() => undefined);
  };
  return (
    <div className="tc-tray">
      <div className="tc-tray__hero">
        <div className="tc-tray__orb"><Orb size={128} mood={top ? "happy" : "sleepy"} /></div>
        <div className="tc-tray__copy">
          <div className="tc-tray__title">{top ? `${top.title}${top.app ? ` · ${top.app}` : ""}` : "Everything is quiet."}</div>
          <div className="tc-tray__sub">{top ? top.body || "Tap an action below." : "New notifications land here. Nothing leaves this PC."}</div>
          {top && (
            <div className="tc-tray__actions">
              <button type="button" className="tc-btn tc-btn--primary" onClick={() => open(top.id)}><TCIcon name="bell" size={17} /> Open</button>
              <button type="button" className="tc-btn" onClick={() => b.snoozeNotification(top.id, 10)}><TCIcon name="timer" size={17} /> Snooze 10m</button>
              <button type="button" className="tc-btn" onClick={() => b.dismissNotification(top.id)}><TCIcon name="check" size={17} /> Dismiss</button>
            </div>
          )}
        </div>
      </div>
      {live.length > 1 && (
        <div className="tc-tray__list">
          {live.slice(1, 5).map((n) => (
            <button type="button" key={n.id} className="tc-tray__row" onClick={() => open(n.id)}>
              <span className="tc-tray__app">{n.app || "App"}</span>
              <span className="tc-tray__rtext">{n.title}</span>
              <span className="tc-tray__x" role="button" aria-label="Dismiss" onClick={(e) => { e.stopPropagation(); b.dismissNotification(n.id); }}><TCIcon name="close" size={14} /></span>
            </button>
          ))}
        </div>
      )}
      {live.length > 0 && <button type="button" className="tc-link" onClick={() => b.clearNotifications()}>Clear all</button>}
    </div>
  );
}
