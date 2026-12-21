import { useState } from "react";

import { useNow } from "../../hooks/useNow";
import { bridge, type NotificationEntry } from "../../services/bridge";
import { Icon } from "../icons";
import "../../styles/notifications.css";

function timeAgo(createdAt: number, now: number): string {
  if (!createdAt) return "";
  const seconds = Math.max(0, Math.floor((now - createdAt) / 1000));
  if (seconds < 45) return "Just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${Math.max(1, minutes)}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return new Date(createdAt).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function appTone(app: string): number {
  let hash = 0;
  for (let i = 0; i < app.length; i += 1) hash = (hash * 31 + app.charCodeAt(i)) >>> 0;
  return hash % 6;
}
export function NotificationsPanel({
  notifications,
  onDismiss,
  onClearAll,
}: {
  notifications: NotificationEntry[];
  onDismiss: (id: string) => void;
  onClearAll: () => void;
}) {
  const now = useNow(15000).getTime();
  const [error, setError] = useState<string | null>(null);

  const open = (entry: NotificationEntry) => {
    setError(null);
    void bridge.openNotification(entry.id).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : String(err));
    });
  };

  return (
    <div className="view view--notifications">
      <section className="notif-head card">
        <span className="notif-head__icon" aria-hidden="true">
          <Icon name="bell" size={16} />
        </span>
        <span className="notif-head__text">
          <span className="notif-head__title">
            {notifications.length > 0
              ? `${notifications.length} notification${notifications.length === 1 ? "" : "s"} in Windows Notification Center`
              : "No notifications right now"}
          </span>
          <span className="notif-head__sub">
            Click a notification to open the app that sent it, or dismiss it with ×.
          </span>
        </span>
        {notifications.length > 0 && (
          <button
            type="button"
            className="notif-head__clear"
            title="Dismiss all notifications"
            onClick={() => {
              setError(null);
              onClearAll();
            }}
          >
            <Icon name="trash" size={12} />
            <span>Dismiss all</span>
          </button>
        )}
      </section>
      {error && <p className="notif-error" role="alert">{error}</p>}
      {notifications.length === 0 ? (
        <section className="notif-empty card">
          <span className="notif-empty__icon" aria-hidden="true"><Icon name="bell" size={22} /></span>
          <span className="notif-empty__title">Nothing to show yet</span>
          <span className="notif-empty__text">
            When an app sends a toast and Bloop has notification access, it appears here. Click one to open that app.
          </span>
        </section>
      ) : (
        <div className="notif-list">
          {notifications.map((entry) => (
            <div key={entry.id} className="notif-item">
              <button
                type="button"
                className="notif-item__open"
                title={`Open ${entry.app || "the app"}`}
                onClick={() => open(entry)}
              >
                <span className="notif-item__badge" data-tone={appTone(entry.app)} aria-hidden="true">
                  {entry.app.trim().charAt(0).toUpperCase() || "!"}
                </span>
                <span className="notif-item__main">
                  <span className="notif-item__top">
                    <span className="notif-item__app">{entry.app || "Notification"}</span>
                    <span className="notif-item__time">{timeAgo(entry.created_at_ms, now)}</span>
                  </span>
                  {entry.title && <span className="notif-item__title">{entry.title}</span>}
                  {entry.body && <span className="notif-item__body">{entry.body}</span>}
                </span>
              </button>
              <button
                type="button"
                className="notif-item__dismiss"
                aria-label={`Dismiss notification from ${entry.app || "app"}`}
                title="Dismiss notification"
                onClick={() => onDismiss(entry.id)}
              >
                <Icon name="x" size={12} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

