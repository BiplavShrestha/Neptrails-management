"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { getErrorMessage, requestJson } from "@/components/discovery/management-shared";

type AreaNotification = {
  id: string;
  type: "AREA_VERIFICATION_NEEDED" | "OSM_SUGGESTION_AWAITING_APPROVAL" | "AREA_DETECTION_FAILED";
  readAt: string | null;
  createdAt: string;
  discovery: { id: string; fid: number; name: string | null; propertyName: string | null };
};

type NotificationResponse = { notifications: AreaNotification[]; unreadCount: number };

export function AreaNotifications() {
  const [notifications, setNotifications] = useState<AreaNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");

  async function refresh(signal?: AbortSignal) {
    try {
      const response = await requestJson<NotificationResponse>("/api/notifications", { cache: "no-store", signal });
      if (signal?.aborted) return;
      setNotifications(response.notifications);
      setUnreadCount(response.unreadCount);
      setError("");
    } catch (loadError) {
      if (signal?.aborted) return;
      setError(getErrorMessage(loadError, "Unable to load notifications."));
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    const initial = window.setTimeout(() => void refresh(controller.signal), 0);
    const timer = window.setInterval(() => void refresh(controller.signal), 60_000);
    return () => {
      controller.abort();
      window.clearTimeout(initial);
      window.clearInterval(timer);
    };
  }, []);

  async function markRead(id: string) {
    try {
      await requestJson(`/api/notifications/${encodeURIComponent(id)}/read`, { method: "POST" });
      await refresh();
    } catch (markError) {
      setError(getErrorMessage(markError, "Unable to update notification."));
    }
  }

  return (
    <div className="relative">
      <button
        aria-expanded={open}
        aria-label={`Area notifications${unreadCount ? `, ${unreadCount} unread` : ""}`}
        className="relative rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 p-2 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-950"
        onClick={() => setOpen((value) => !value)}
        type="button"
      >
        <Bell aria-hidden="true" className="h-5 w-5" />
        {unreadCount ? <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-rose-600 px-1 text-center text-[10px] font-bold leading-5 text-white">{unreadCount > 9 ? "9+" : unreadCount}</span> : null}
      </button>
      {open ? (
        <section className="absolute right-0 z-50 mt-2 w-[min(24rem,90vw)] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900" aria-label="Area notifications">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
            <p className="font-semibold text-slate-900 dark:text-slate-100">Area actions</p>
            <button className="text-xs font-semibold text-slate-600 hover:text-slate-950 dark:text-slate-400 dark:hover:text-white" onClick={() => void refresh()} type="button">Refresh</button>
          </div>
          {error ? <p className="px-4 py-3 text-xs text-rose-700 dark:text-rose-300">{error}</p> : null}
          {notifications.length ? <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
            {notifications.map((notification) => {
              const title = notification.discovery.propertyName ?? notification.discovery.name ?? `Discovery ${notification.discovery.fid}`;
              return <li key={notification.id}>
                <Link className={`block px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-950 ${notification.readAt ? "" : "bg-emerald-50/60 dark:bg-emerald-950/30"}`} href={`/app/discoveries/${notification.discovery.id}`} onClick={() => { if (!notification.readAt) void markRead(notification.id); setOpen(false); }}>
                  <span className="block text-sm font-semibold text-slate-900 dark:text-slate-100">{notificationTitle(notification.type)}</span>
                  <span className="mt-1 block text-sm text-slate-700 dark:text-slate-300">{title}</span>
                  <time className="mt-1 block text-xs text-slate-500 dark:text-slate-400" dateTime={notification.createdAt}>{new Date(notification.createdAt).toLocaleString()}</time>
                </Link>
              </li>;
            })}
          </ul> : <p className="px-4 py-6 text-sm text-slate-600 dark:text-slate-400">No Area actions need attention.</p>}
        </section>
      ) : null}
    </div>
  );
}

function notificationTitle(type: AreaNotification["type"]): string {
  switch (type) {
    case "OSM_SUGGESTION_AWAITING_APPROVAL": return "Area suggestion awaiting approval";
    case "AREA_DETECTION_FAILED": return "Area detection needs attention";
    case "AREA_VERIFICATION_NEEDED": return "Area verification needed";
  }
}
