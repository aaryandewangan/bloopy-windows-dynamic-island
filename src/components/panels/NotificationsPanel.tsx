import { useMemo, useState } from "react";

import { useNow } from "../../hooks/useNow";
import { bridge, type NotificationEntry } from "../../services/bridge";
import { Icon } from "../icons";
import "../../styles/notifications.css";

const SNOOZE_OPTIONS = [
  { minutes: 15, label: "15 min" },
  { minutes: 60, label: "1 hour" },
  { minutes: 240, label: "4 hours" },
];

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

function remainingLabel(untilMs: number, now: number): string {
  const minutes = Math.max(1, Math.ceil((untilMs - now) / 60000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}

function appTone(app: string): number {
  let hash = 0;
  for (let i = 0; i < app.length; i += 1) hash = (hash * 31 + app.charCodeAt(i)) >>> 0;
  return hash % 6;
}

function initialOf(app: string): string {
  return app.trim().charAt(0).toUpperCase() || "!";
}

interface NotificationGroup {
  key: string;
  app: string;
  entries: NotificationEntry[];
  latest: number;
}

/** Groups active notifications by app, newest group first; entries stay newest-first. */
function groupNotifications(entries: NotificationEntry[]): NotificationGroup[] {
  const groups = new Map<string, NotificationGroup>();
  for (const entry of entries) {
    const app = entry.app.trim() || "Notification";
    const key = (entry.app_id || app).toLowerCase();
    const existing = groups.get(key);
    if (existing) {
      existing.entries.push(entry);
      existing.latest = Math.max(existing.latest, entry.created_at_ms);
    } else {
      groups.set(key, { key, app, entries: [entry], latest: entry.created_at_ms });
    }
  }
  return [...groups.values()].sort((a, b) => b.latest - a.latest);
}

const SNOOZE_LIMIT_MINUTES = 480;

export function NotificationsPanel({
  notifications,
  onDismiss,
  onClearAll,
  onSnooze,
  onUnsnooze,
}: {
  notifications: NotificationEntry[];
  onDismiss: (id: string) => void;
  onClearAll: () => void;
  onSnooze: (id: string, minutes: number) => void;
  onUnsnooze: (id: string) => void;
}) {
  const now = useNow(5000).getTime();
  const [error, setError] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [snoozeOpen, setSnoozeOpen] = useState<string | null>(null);
  const [showSnoozed, setShowSnoozed] = useState(true);

  const active = useMemo(
    () => notifications.filter((entry) => !(entry.snoozed_until_ms > now)),
    [notifications, now],
  );
  const snoozed = useMemo(
    () =>
      notifications
        .filter((entry) => entry.snoozed_until_ms > now)
        .sort((a, b) => a.snoozed_until_ms - b.snoozed_until_ms),
    [notifications, now],
  );
  const groups = useMemo(() => groupNotifications(active), [active]);

  const open = (entry: NotificationEntry) => {
    setError(null);
    void bridge.openNotification(entry.id).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : String(err));
    });
  };

  const snooze = (entry: NotificationEntry, minutes: number) => {
    if (minutes < 1 || minutes > SNOOZE_LIMIT_MINUTES) return;
    setSnoozeOpen(null);
    onSnooze(entry.id, minutes);
  };

  const title =
    notifications.length === 0
      ? "No notifications right now"
      : active.length > 0
        ? `${active.length} notification${active.length === 1 ? "" : "s"} in Windows Notification Center${snoozed.length ? ` · ${snoozed.length} snoozed` : ""}`
        : `${snoozed.length} notification${snoozed.length === 1 ? "" : "s"} snoozed in Bloop`;

  return (
    <div className="view view--notifications">
      <section className="notif-head card">
        <span className="notif-head__icon" aria-hidden="true">
          <Icon name="bell" size={16} />
        </span>
        <span className="notif-head__text">
          <span className="notif-head__title">{title}</span>
          <span className="notif-head__sub">
            Grouped by app. Click one to open its app, snooze it here for later (Windows keeps it),
            or dismiss it with ×.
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
      {notifications.length === 0 && (
        <section className="notif-empty card">
          <span className="notif-empty__icon" aria-hidden="true"><Icon name="bell" size={22} /></span>
          <span className="notif-empty__title">Nothing to show yet</span>
          <span className="notif-empty__text">
            When an app sends a toast and Bloop has notification access, it appears here. Click one to open that app.
          </span>
        </section>
      )}
      {groups.length > 0 && (
        <div className="notif-list">
          {groups.map((group) => {
            const isCollapsed = collapsed[group.key] ?? false;
            const toggle = () =>
              setCollapsed((prev) => ({ ...prev, [group.key]: !isCollapsed }));
            return (
              <section key={group.key} className="notif-group">
                <button
                  type="button"
                  className="notif-group__head"
                  aria-expanded={!isCollapsed}
                  onClick={toggle}
                >
                  <span className="notif-item__badge" data-tone={appTone(group.app)} aria-hidden="true">
                    {initialOf(group.app)}
                  </span>
                  <span className="notif-group__title">{group.app}</span>
                  <span className="notif-group__count" title={`${group.entries.length} from ${group.app}`}>
                    {group.entries.length}
                  </span>
                  <span className="notif-group__latest">{timeAgo(group.latest, now)}</span>
                  <Icon
                    name="chevronRight"
                    size={13}
                    className={`notif-group__chev${isCollapsed ? "" : " notif-group__chev--open"}`}
                  />
                </button>
                {!isCollapsed && (
                  <div className="notif-group__list">
                    {group.entries.map((entry) => (
                      <div key={entry.id} className="notif-entry">
                        <div className="notif-item">
                          <button
                            type="button"
                            className="notif-item__open"
                            title={`Open ${entry.app || "the app"}`}
                            onClick={() => open(entry)}
                          >
                            <span className="notif-item__badge" data-tone={appTone(entry.app)} aria-hidden="true">
                              {initialOf(entry.app)}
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
                            className="notif-item__action"
                            aria-label={`Snooze notification from ${entry.app || "app"}`}
                            title="Snooze in Bloop (stays in Windows)"
                            aria-expanded={snoozeOpen === entry.id}
                            onClick={() =>
                              setSnoozeOpen((current) => (current === entry.id ? null : entry.id))
                            }
                          >
                            <Icon name="clock" size={13} />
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
                        {snoozeOpen === entry.id && (
                          <div
                            className="notif-snooze"
                            role="group"
                            aria-label={`Snooze ${entry.app || "notification"} in Bloop`}
                          >
                            <span className="notif-snooze__label">
                              <Icon name="clock" size={11} /> Snooze in Bloop
                            </span>
                            {SNOOZE_OPTIONS.map((option) => (
                              <button
                                key={option.minutes}
                                type="button"
                                className="notif-snooze__btn"
                                onClick={() => snooze(entry, option.minutes)}
                              >
                                {option.label}
                              </button>
                            ))}
                            <button
                              type="button"
                              className="notif-snooze__cancel"
                              aria-label="Cancel snooze"
                              title="Cancel"
                              onClick={() => setSnoozeOpen(null)}
                            >
                              <Icon name="x" size={11} />
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
      {snoozed.length > 0 && (
        <section className="notif-group notif-group--snoozed">
          <button
            type="button"
            className="notif-group__head"
            aria-expanded={showSnoozed}
            onClick={() => setShowSnoozed((value) => !value)}
          >
            <span className="notif-snoozed__icon" aria-hidden="true">
              <Icon name="clock" size={14} />
            </span>
            <span className="notif-group__title">Snoozed in Bloop</span>
            <span className="notif-group__count">{snoozed.length}</span>
            <span className="notif-group__latest">Still in Windows</span>
            <Icon
              name="chevronRight"
              size={13}
              className={`notif-group__chev${showSnoozed ? " notif-group__chev--open" : ""}`}
            />
          </button>
          {showSnoozed && (
            <div className="notif-group__list">
              {snoozed.map((entry) => (
                <div key={entry.id} className="notif-item notif-item--snoozed">
                  <span className="notif-item__badge" data-tone={appTone(entry.app)} aria-hidden="true">
                    {initialOf(entry.app)}
                  </span>
                  <span className="notif-item__main">
                    <span className="notif-item__top">
                      <span className="notif-item__app">{entry.app || "Notification"}</span>
                      <span className="notif-item__time">
                        Back in {remainingLabel(entry.snoozed_until_ms, now)}
                      </span>
                    </span>
                    {entry.title && <span className="notif-item__title">{entry.title}</span>}
                  </span>
                  <button
                    type="button"
                    className="notif-restore"
                    title="Bring this notification back now"
                    onClick={() => onUnsnooze(entry.id)}
                  >
                    Restore
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
