"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { createClient } from "@/lib/supabase/client";

type Toast = { id: string; title: string };

/**
 * Bell with unread count. Listens for new notifications over Supabase
 * Realtime, shows a short toast, and refreshes the server-rendered count.
 */
export function NotificationBell({ userId, unread }: { userId: string; unread: number }) {
  const router = useRouter();
  const [toast, setToast] = useState<Toast | null>(null);

  useEffect(() => {
    const supabase = createClient();
    let hideTimer: ReturnType<typeof setTimeout> | undefined;
    const channel = supabase
      .channel(`notifications:${userId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` },
        (payload) => {
          const row = payload.new as { id: string; title: string };
          setToast({ id: row.id, title: row.title });
          clearTimeout(hideTimer);
          hideTimer = setTimeout(() => setToast(null), 6000);
          router.refresh();
        },
      )
      .subscribe();

    return () => {
      clearTimeout(hideTimer);
      void supabase.removeChannel(channel);
    };
  }, [userId, router]);

  return (
    <>
      <Link
        href="/notifications"
        className="relative flex h-9 w-9 items-center justify-center rounded-full text-slate-300 hover:bg-white/10 hover:text-white"
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M10.3 20a2 2 0 0 0 3.4 0" strokeLinecap="round" />
        </svg>
        {unread > 0 ? (
          <span className="absolute -top-0.5 -right-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-300 px-1 text-[11px] font-bold text-amber-950">
            {unread > 99 ? "99+" : unread}
          </span>
        ) : null}
      </Link>

      {toast ? (
        <div className="fixed right-4 bottom-4 z-50 w-[min(22rem,calc(100vw-2rem))]" role="status" aria-live="polite">
          <a
            href={`/notifications/${toast.id}/open`}
            className="flex items-start gap-3 rounded-2xl border border-emerald-300/30 bg-[#0d2219] p-4 text-sm shadow-2xl shadow-black/40"
          >
            <span className="mt-0.5 h-2 w-2 shrink-0 rounded-full bg-amber-300" />
            <span className="flex-1 text-slate-100">{toast.title}</span>
            <button
              type="button"
              className="text-slate-500 hover:text-white"
              aria-label="Dismiss"
              onClick={(event) => {
                event.preventDefault();
                setToast(null);
              }}
            >
              ✕
            </button>
          </a>
        </div>
      ) : null}
    </>
  );
}
