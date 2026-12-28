import { useEffect, useRef, useState } from "react";
import type { BloopState, BloopTabId } from "./BloopPanel";
import { useNow } from "../hooks/useNow";
import { bridge, type NotificationEntry, type NotificationInfo } from "../services/bridge";
import { BloopIcon } from "./icons";
import { NotificationLogo } from "./NotificationLogo";

/** How long an arrival toast stays up; hovering pauses the countdown. */
const NOTICE_VISIBLE_MS = 5200;

function timeAgo(createdAt: number, nowMs: number): string {
  if (!createdAt) return "";
  const seconds = Math.max(0, Math.floor((nowMs - createdAt) / 1000));
  if (seconds < 45) return "Just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${Math.max(1, minutes)}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return new Date(createdAt).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/** Finds the stored tray entry (and its id) that matches a live notification. */
function matchEntry(list: NotificationEntry[], info: NotificationInfo): NotificationEntry | undefined {
  return (
    list.find((n) => n.app === info.app && n.title === info.title && n.body === info.body) ??
    list.find((n) => n.app === info.app && n.title === info.title) ??
    (info.title ? list.find((n) => n.title === info.title) : undefined)
  );
}

export function BloopNotifications({ b }: { b: BloopState }) {
  const nowMs = useNow(1000).getTime();
  const live = b.notifications.filter((n) => !(n.snoozed_until_ms > nowMs));
  const open = (id: string) => {
    void bridge.openNotification(id).catch(() => undefined);
  };
  return (
    <div className="bloop-tray">
      <div className="bloop-tray__head">
        <div className="bloop-tray__headtext">
          <h1 className="bloop-tray__heading">Notifications</h1>
          <span className="bloop-tray__count">
            {live.length > 0 ? `${live.length} active` : "Everything is quiet"}
          </span>
        </div>
        {live.length > 0 && (
          <button type="button" className="bloop-tray__clear" onClick={() => b.clearNotifications()}>Clear all</button>
        )}
      </div>
      {live.length === 0 ? (
        <div className="bloop-tray__empty">
          <span className="bloop-tray__emptyicon" aria-hidden="true"><BloopIcon name="bell" size={19} /></span>
          <span className="bloop-tray__emptytitle">You're all caught up</span>
          <span className="bloop-tray__emptysub">New notifications will land here.</span>
        </div>
      ) : (
        <div className="bloop-tray__list">
          {live.map((n) => (
            <div key={n.id} className="bloop-tray__item">
              <button type="button" className="bloop-tray__row" onClick={() => open(n.id)} title="Open notification">
                <NotificationLogo className="bloop-tray__badge" logo={n.logo} app={n.app} iconSize={16} />
                <span className="bloop-tray__main">
                  <span className="bloop-tray__meta">
                    <span className="bloop-tray__app">{n.app || "Notification"}</span>
                    {n.created_at_ms > 0 && <span className="bloop-tray__time">{timeAgo(n.created_at_ms, nowMs)}</span>}
                  </span>
                  {n.title && <span className="bloop-tray__title">{n.title}</span>}
                  {n.body && <span className="bloop-tray__body">{n.body}</span>}
                </span>
              </button>
              <span className="bloop-tray__actions">
                <button
                  type="button"
                  className="bloop-tray__act"
                  onClick={() => b.snoozeNotification(n.id, 10)}
                  title="Snooze 10 minutes"
                  aria-label={`Snooze ${n.title || "notification"} for 10 minutes`}
                >
                  <BloopIcon name="timer" size={15} />
                </button>
                <button
                  type="button"
                  className="bloop-tray__act"
                  onClick={() => b.dismissNotification(n.id)}
                  title="Dismiss"
                  aria-label={`Dismiss ${n.title || "notification"}`}
                >
                  <BloopIcon name="close" size={14} />
                </button>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Arrival toast mounted once in BloopPanel so it floats above whichever
 * section is open — Home, Performance, Music, Timer, Shelf, anything.
 */
export function BloopNotificationToast({ b, onOpenTab }: { b: BloopState; onOpenTab: (tab: BloopTabId) => void }) {
  const ping = b.notificationPing;
  const seq = ping?.seq ?? 0;
  const [hiddenSeq, setHiddenSeq] = useState(0);
  const [paused, setPaused] = useState(false);
  // Pings that landed while the panel was closed already showed in the compact
  // pill; only notifications arriving while Bloop is open raise the toast.
  const mountedAtRef = useRef(Date.now());
  const fresh = !!ping && ping.receivedAt >= mountedAtRef.current;
  const visible = fresh && hiddenSeq < seq;

  useEffect(() => {
    if (!visible || paused) return;
    const timer = window.setTimeout(() => setHiddenSeq(seq), NOTICE_VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [visible, paused, seq]);

  const info = ping?.info;
  const entry = info ? matchEntry(b.notifications, info) : undefined;
  const hide = () => setHiddenSeq(seq);
  const open = () => {
    if (!info) return;
    if (entry) void bridge.openNotification(entry.id).catch(() => undefined);
    else onOpenTab("notifications");
    hide();
  };
  const dismiss = () => {
    if (entry) b.dismissNotification(entry.id);
    hide();
  };

  return (
    <div className="bloop-notice-slot" role="status" aria-live="polite" aria-atomic="false">
      {visible && info && (
        <div
          key={seq}
          className="bloop-notice"
          data-glass={b.settings.surface_style === "glass"}
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
        >
          <NotificationLogo className="bloop-notice__badge" logo={info.logo} app={info.app} iconSize={16} />
          <button type="button" className="bloop-notice__copy" onClick={open} title="Open notification">
            <span className="bloop-notice__app">{info.app || "Notification"}</span>
            <span className="bloop-notice__title">{info.title || "New notification"}</span>
            {info.body && <span className="bloop-notice__body">{info.body}</span>}
          </button>
          <span className="bloop-notice__actions">
            <button type="button" className="bloop-notice__open" onClick={open}>Open</button>
            <button type="button" className="bloop-notice__x" aria-label="Dismiss notification" title="Dismiss" onClick={dismiss}>
              <BloopIcon name="close" size={14} />
            </button>
          </span>
        </div>
      )}
    </div>
  );
}
