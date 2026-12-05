"use client";

import { useEffect, useState } from "react";

import { removePushSubscription, savePushSubscription, sendTestPush } from "@/app/actions/push";
import type { ActionResult } from "@/lib/types";

type Status = "loading" | "unsupported" | "ios-install" | "blocked" | "off" | "on";

const DISMISS_KEY = "turf:push-banner-dismissed";
const SYNC_KEY = "turf:push-synced";

function keyToBytes(base64: string) {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index);
  return bytes;
}

function isIos() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isStandalone() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

async function detect(): Promise<Status> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return isIos() && !isStandalone() ? "ios-install" : "unsupported";
  }
  if (Notification.permission === "denied") return "blocked";
  const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return "off";

  // Keep the server copy in step, e.g. after signing in as someone else on
  // this device. Once per browser session is enough.
  if (!sessionStorage.getItem(SYNC_KEY)) {
    sessionStorage.setItem(SYNC_KEY, "1");
    void savePushSubscription(subscription.toJSON(), navigator.userAgent);
  }
  return "on";
}

/**
 * Turns phone/desktop push notifications on or off for this device.
 * `banner` is the dismissible prompt on the dashboard; `card` is the full
 * control on the profile page.
 */
export function PushSetup({ variant }: { variant: "banner" | "card" }) {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const [status, setStatus] = useState<Status>("loading");
  const [dismissed, setDismissed] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ActionResult>(null);

  useEffect(() => {
    let cancelled = false;
    detect()
      .then((next) => {
        if (cancelled) return;
        setStatus(next);
        setDismissed(localStorage.getItem(DISMISS_KEY) === "1");
      })
      .catch(() => {
        if (!cancelled) setStatus("unsupported");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function turnOn() {
    if (!publicKey) return;
    setBusy(true);
    setResult(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setStatus(permission === "denied" ? "blocked" : "off");
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      const subscription =
        (await registration.pushManager.getSubscription()) ??
        (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(publicKey) }));
      const saved = await savePushSubscription(subscription.toJSON(), navigator.userAgent);
      setResult(saved);
      if (saved?.ok) {
        sessionStorage.setItem(SYNC_KEY, "1");
        setStatus("on");
      }
    } catch {
      setResult({ ok: false, message: "This browser would not turn on notifications. Try again, or use another browser." });
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    setResult(null);
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        await removePushSubscription(subscription.endpoint);
        await subscription.unsubscribe();
      }
      setStatus("off");
      setResult({ ok: true, message: "Notifications are off for this device." });
    } catch {
      setResult({ ok: false, message: "Could not turn notifications off. Please try again." });
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    setBusy(true);
    setResult(await sendTestPush());
    setBusy(false);
  }

  if (!publicKey || status === "loading") return null;

  if (variant === "banner") {
    if (dismissed || (status !== "off" && status !== "ios-install")) return null;
    return (
      <section className="panel flex flex-col gap-3 border-emerald-300/25 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-semibold">Get match reminders on your phone</p>
          <p className="mt-1 text-sm text-slate-400">
            {status === "ios-install"
              ? "On iPhone: tap Share, then “Add to Home Screen”. Open Turf Manager from your home screen and turn on notifications."
              : "A reminder the day before and 2 hours before kick-off, plus invites, results and new matches."}
          </p>
          {result && !result.ok ? <p className="mt-2 text-sm text-red-300">{result.message}</p> : null}
        </div>
        <div className="flex shrink-0 gap-2">
          {status === "off" ? (
            <button type="button" className="btn-primary" onClick={turnOn} disabled={busy}>
              {busy ? "Turning on…" : "Turn on"}
            </button>
          ) : null}
          <button
            type="button"
            className="btn-ghost"
            onClick={() => {
              localStorage.setItem(DISMISS_KEY, "1");
              setDismissed(true);
            }}
          >
            Not now
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="panel p-6 sm:p-8">
      <h2 className="text-lg font-semibold">Phone notifications</h2>
      <p className="mt-1 text-sm text-slate-400">
        Match reminders the day before and 2 hours before kick-off, a nudge if you haven&apos;t RSVP&apos;d, and
        everything in your notification bell. Turn it on for each phone or computer you use.
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        {status === "on" ? (
          <>
            <span className="flex items-center gap-2 text-sm text-emerald-300">
              <span className="h-2 w-2 rounded-full bg-emerald-400" /> On for this device
            </span>
            <button type="button" className="btn-secondary" onClick={test} disabled={busy}>
              Send a test
            </button>
            <button type="button" className="btn-ghost" onClick={turnOff} disabled={busy}>
              Turn off
            </button>
          </>
        ) : status === "off" ? (
          <button type="button" className="btn-primary" onClick={turnOn} disabled={busy}>
            {busy ? "Turning on…" : "Turn on for this device"}
          </button>
        ) : status === "blocked" ? (
          <p className="text-sm text-amber-200">
            Notifications are blocked for this site. Allow them in your browser or phone settings, then reload.
          </p>
        ) : status === "ios-install" ? (
          <p className="text-sm text-amber-200">
            On iPhone and iPad, notifications only work from the home screen app: tap Share, then “Add to Home
            Screen”, open Turf Manager from there and come back to this page.
          </p>
        ) : (
          <p className="text-sm text-slate-400">This browser doesn&apos;t support notifications.</p>
        )}
      </div>
      {result ? (
        <p role={result.ok ? "status" : "alert"} className={`mt-3 text-sm ${result.ok ? "text-emerald-300" : "text-red-300"}`}>
          {result.message}
        </p>
      ) : null}
    </section>
  );
}
