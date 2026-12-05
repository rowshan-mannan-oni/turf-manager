import { createClient } from "@supabase/supabase-js";

import { pushConfigured, sendPush } from "@/lib/push";
import { getSupabaseConfig } from "@/lib/supabase/config";

type BatchRow = {
  notification_id: string;
  n_title: string;
  n_body: string | null;
  n_link: string | null;
  n_type: string;
  sub_endpoint: string;
  sub_p256dh: string;
  sub_auth: string;
};

/**
 * Called every minute by the database (pg_cron + pg_net) when there are
 * notifications to deliver. The database checks the shared secret, so this
 * route needs no service key: it forwards the bearer token to the RPC.
 */
export async function POST(request: Request) {
  const secret = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const config = getSupabaseConfig();
  if (!secret || !config) return Response.json({ error: "Not allowed" }, { status: 401 });
  if (!pushConfigured()) return Response.json({ error: "Push keys are not configured" }, { status: 503 });

  const supabase = createClient(config.url, config.publishableKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data, error } = await supabase.rpc("claim_push_batch", { dispatch_secret: secret });
  if (error) {
    const denied = error.message.includes("Not allowed");
    return Response.json({ error: denied ? "Not allowed" : "Could not load notifications" }, { status: denied ? 401 : 500 });
  }

  const rows = (data ?? []) as BatchRow[];
  const outcomes = await Promise.all(
    rows.map((row) =>
      sendPush(
        { endpoint: row.sub_endpoint, p256dh: row.sub_p256dh, auth: row.sub_auth },
        {
          title: row.n_title,
          body: row.n_body,
          // Opening marks the notification read, then goes to its page.
          url: `/notifications/${row.notification_id}/open`,
          tag: row.notification_id,
        },
      ),
    ),
  );

  const gone = [...new Set(rows.filter((_, index) => outcomes[index] === "gone").map((row) => row.sub_endpoint))];
  await Promise.all(
    gone.map((endpoint) => supabase.rpc("remove_push_endpoint", { dispatch_secret: secret, sub_endpoint: endpoint })),
  );

  return Response.json({
    sent: outcomes.filter((outcome) => outcome === "sent").length,
    failed: outcomes.filter((outcome) => outcome === "failed").length,
    removed: gone.length,
  });
}
