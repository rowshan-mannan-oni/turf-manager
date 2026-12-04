"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { createClient } from "@/lib/supabase/client";

type Subscription = { table: string; filter?: string };

/**
 * Re-renders the current page when rows in these tables change, so RSVPs and
 * results appear live for everyone viewing. RLS limits events to rows the
 * viewer can see. Changes are batched to avoid refresh storms.
 */
export function LiveRefresh({ channel, subscriptions }: { channel: string; subscriptions: Subscription[] }) {
  const router = useRouter();
  const key = JSON.stringify(subscriptions);

  useEffect(() => {
    const supabase = createClient();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => router.refresh(), 400);
    };

    let realtime = supabase.channel(`live:${channel}`);
    for (const { table, filter } of JSON.parse(key) as Subscription[]) {
      realtime = realtime.on(
        "postgres_changes",
        { event: "*", schema: "public", table, ...(filter ? { filter } : {}) },
        schedule,
      );
    }
    realtime.subscribe();

    return () => {
      clearTimeout(timer);
      void supabase.removeChannel(realtime);
    };
  }, [channel, key, router]);

  return null;
}
