"use server";

import { z } from "zod";

import { fail, ok } from "@/lib/action-helpers";
import { requireViewer } from "@/lib/auth";
import { pushConfigured, sendPush } from "@/lib/push";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/types";

const subscriptionSchema = z.object({
  endpoint: z.url().startsWith("https://").max(1000),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});

/** Stores this browser's push subscription for the signed-in user. */
export async function savePushSubscription(subscription: unknown, userAgent: string): Promise<ActionResult> {
  await requireViewer();
  const parsed = subscriptionSchema.safeParse(subscription);
  if (!parsed.success) return fail("This browser returned an invalid push subscription.");

  const supabase = await createClient();
  const { error } = await supabase.rpc("save_push_subscription", {
    sub_endpoint: parsed.data.endpoint,
    sub_p256dh: parsed.data.keys.p256dh,
    sub_auth: parsed.data.keys.auth,
    sub_user_agent: userAgent.slice(0, 200),
  });
  if (error) return fail("Could not turn on notifications. Please try again.");
  return ok("Notifications are on for this device.");
}

export async function removePushSubscription(endpoint: string): Promise<ActionResult> {
  await requireViewer();
  const supabase = await createClient();
  const { error } = await supabase.from("push_subscriptions").delete().eq("endpoint", endpoint);
  if (error) return fail("Could not turn off notifications.");
  return ok("Notifications are off for this device.");
}

/** Sends a test notification to every device the viewer has turned on. */
export async function sendTestPush(): Promise<ActionResult> {
  const viewer = await requireViewer();
  if (!pushConfigured()) return fail("Push keys are not set up on the server yet.");

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("push_subscriptions")
    .select("endpoint,p256dh,auth_key")
    .eq("user_id", viewer.id);
  if (error) return fail("Could not load your devices.");
  if (!data?.length) return fail("Turn on notifications on this device first.");

  const outcomes = await Promise.all(
    data.map(async (row) => {
      const outcome = await sendPush(
        { endpoint: row.endpoint, p256dh: row.p256dh, auth: row.auth_key },
        { title: "Turf Manager", body: "Notifications are working ⚽", url: "/notifications", tag: "test" },
      );
      if (outcome === "gone") await supabase.from("push_subscriptions").delete().eq("endpoint", row.endpoint);
      return outcome;
    }),
  );
  const sent = outcomes.filter((outcome) => outcome === "sent").length;
  if (!sent) return fail("The test could not be delivered. Turn notifications off and on again.");
  return ok(sent === 1 ? "Test sent. It should arrive in a few seconds." : `Test sent to ${sent} devices.`);
}
