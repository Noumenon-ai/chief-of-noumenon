"use client";
import { notificationText } from "@/lib/notification-text";
import Link from "next/link";

import { waitingNotification } from "@/lib/control-room";
import { Bell } from "lucide-react";
import { EmptyPanel, LoadingState } from "./PanelState";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type AppNotification, type NotificationPreferences } from "@/lib/api";
import { badgeText, formatWhen } from "@/lib/routines";
import { useT } from "@/lib/use-i18n";
import { IconButton } from "@/components/ui/IconButton";
import { dispatchNotification, getNewUnreadNotifications } from "@/lib/desktop-notifications";

const POLL_MS = 15_000;

// The header's bell: the unread count, and the feed when opened. A click on an
// entry marks it read and opens its conversation when it has one.
export function NotificationBell({
  waitingThreadIds = [],
  elevated = false,
  onOpen,
}: {
  waitingThreadIds?: number[];
  elevated?: boolean;
  onOpen?: () => void;
}) {
  const t = useT();
  const router = useRouter();
  const [latestItems, setLatestItems] = useState<AppNotification[]>([]);
  const isWaiting = (item: AppNotification) => waitingNotification(item.kind) && item.thread_id !== null && waitingThreadIds.includes(item.thread_id);
  const waiting = latestItems.some(item => !item.read_at && isWaiting(item));
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AppNotification[] | null>(null);
  const [feedError, setFeedError] = useState(false);
  const [feedTick, setFeedTick] = useState(0);
  const [marking, setMarking] = useState(false);
  const [failed, setFailed] = useState(false);
  const [preferences, setPreferences] = useState<NotificationPreferences | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const seenNotificationIds = useRef<Set<number> | null>(null);

  useEffect(() => {
    let alive = true;
    api.getNotificationPreferences().then((prefs) => {
      if (alive) setPreferences(prefs);
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const bridge = (window as unknown as { openDots?: { onNotificationClicked?: (cb: (data: { thread_id?: number }) => void) => () => void } }).openDots;
    if (!bridge?.onNotificationClicked) return;
    return bridge.onNotificationClicked((data) => {
      if (data?.thread_id != null) {
        router.push(`/chat?thread=${data.thread_id}`);
      }
    });
  }, [router]);

  const refresh = useCallback(() => {
    api.unreadNotifications()
      .then((r) => {
        setUnread(r.unread);
        setFailed(false);
        // Compare IDs so a read item being replaced by a new one cannot hide the alert.
        // The first successful list establishes a baseline without alerting old unread items.
        void api.listNotifications(200).then((latest) => {
          setLatestItems(latest);
          const seenIds = seenNotificationIds.current;
          seenNotificationIds.current = new Set(latest.map((item) => item.id));
          if (!seenIds || !preferences?.desktop_enabled) return;
          for (const item of getNewUnreadNotifications(latest, seenIds)) {
            dispatchNotification(item, preferences, (threadId) => {
              router.push(`/chat?thread=${threadId}`);
            });
          }
        }).catch(() => {});
      })
      .catch(() => setFailed(true));
  }, [preferences, router]);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, POLL_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    api.listNotifications().then(value => { if (alive) { setItems(value); setFeedError(false); } }).catch(() => { if (alive) setFeedError(true); });
    return () => { alive = false; };
  }, [open, unread, feedTick]);

  // Escape closes the feed and puts focus back on the bell, wherever focus is inside it.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      opener.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const choose = async (item: AppNotification) => {
    if (!item.read_at) await api.readNotification(item.id).catch(() => undefined);
    setOpen(false);
    refresh();
    if (item.thread_id !== null) router.push(`/chat?thread=${item.thread_id}`);
  };

  const readAll = async () => {
    if (marking) return;
    setMarking(true);
    try {
      await api.readAllNotifications();
      setItems((current) => current?.map((item) => ({ ...item, read_at: item.read_at ?? new Date().toISOString() })) ?? null);
      setFeedError(false);
      refresh();
    } catch { setFeedError(true); }
    finally { setMarking(false); }
  };

  if (failed && unread === 0 && !open) return null; // an older backend without the feed
  const badge = badgeText(unread);

  return (
    <div className={`relative ${elevated ? "z-50" : ""}`}>
      <IconButton
        ref={opener}
        label={badge ? t("notifications.unread", { count: unread }) : t("notifications.title")}
        aria-expanded={open}
        onClick={() => {
          if (!open) onOpen?.();
          setOpen(!open);
        }}
        className="relative"
      >
        <Bell size={18} />
        {badge && (
          <span className={`notification-badge ${waiting ? "waiting" : ""} absolute right-0.5 top-0.5 min-w-4 rounded-full px-1 text-center text-[10px] font-semibold leading-4`}>{badge}</span>
        )}
      </IconButton>
      {open && (
        <div role="dialog" aria-label={t("notifications.title")} className="notification-panel absolute right-0 top-11 z-40 w-[min(20rem,calc(100vw-1.5rem))] animate-pop-in rounded-card border border-line bg-raised shadow-xl">
          <div className="flex items-center gap-2 border-b border-line px-3 py-2">
            <p className="flex-1 text-xs font-semibold">{t("notifications.title")}</p>
            {unread > 0 && <button disabled={marking} onClick={() => void readAll()} className="cursor-pointer text-xs text-accent underline">{t("notifications.markAll")}</button>}
          </div>
          {unread > 0 && <p className="px-3 py-2 text-xs text-muted">{t(unread === 1 ? "notifications.countOne" : "notifications.countMany", {count: unread})}{waiting ? ` · ${t("status.waiting")}` : ""}</p>}
          <Link className="flex min-h-11 items-center px-3 text-sm underline" href="/notifications/">{t("away.title")}</Link>
          <ul className="max-h-96 overflow-y-auto">
            {feedError ? <li className="p-3 text-xs" role="alert">{t("notifications.loadError")} <button className="underline" onClick={() => setFeedTick(value => value + 1)}>{t("auth.tryAgain")}</button></li> : items === null ? (
              <li className="p-3"><LoadingState rows={3} /></li>
            ) : items.length === 0 ? (
              <li><EmptyPanel title={t("notifications.empty")} /></li>
            ) : (
              items.map((item) => (
                <li key={item.id}>
                  <button onClick={() => void choose(item)} className={`notification-row block w-full cursor-pointer px-3 py-2 text-start hover:bg-hover ${item.read_at ? "" : "bg-accent/10"}`}>
                    <p dir="auto" className="notification-row-title text-xs font-medium">{notificationText(item.title, 120)}</p>
                    {item.body && <p dir="auto" className="notification-row-body text-xs text-muted">{notificationText(item.body)}</p>}
                    {waitingNotification(item.kind) && <p className="text-xs text-muted">{isWaiting(item) ? t("status.waiting") : t("notifications.noLongerWaiting")}</p>}
                    <p dir="auto" className="text-[10px] text-faint">{formatWhen(item.created_at)}</p>
                  </button>
                </li>
              ))
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
