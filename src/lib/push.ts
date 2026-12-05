import webpush, { WebPushError } from "web-push";

/** Server-only helpers for phone push notifications (Web Push + VAPID). */

export type PushTarget = { endpoint: string; p256dh: string; auth: string };

export type PushPayload = {
  title: string;
  body?: string | null;
  url?: string;
  tag?: string;
};

let configured: boolean | null = null;

export function pushConfigured() {
  if (configured !== null) return configured;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) {
    configured = false;
    return configured;
  }
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:admin@example.com", publicKey, privateKey);
  configured = true;
  return configured;
}

export type PushOutcome = "sent" | "gone" | "failed";

/** Sends one push. "gone" means the subscription no longer exists. */
export async function sendPush(target: PushTarget, payload: PushPayload): Promise<PushOutcome> {
  if (!pushConfigured()) return "failed";
  try {
    await webpush.sendNotification(
      { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
      JSON.stringify(payload),
      { TTL: 60 * 60, urgency: "high" },
    );
    return "sent";
  } catch (error) {
    if (error instanceof WebPushError && (error.statusCode === 404 || error.statusCode === 410)) {
      return "gone";
    }
    console.error("Push failed", error instanceof WebPushError ? error.statusCode : error);
    return "failed";
  }
}
