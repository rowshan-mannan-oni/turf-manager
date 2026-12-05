"use client";

import { useSyncExternalStore } from "react";

type Style = "datetime" | "date" | "time" | "relative";

const noopSubscribe = () => () => {};

function format(iso: string, style: Style, timeZone?: string) {
  const date = new Date(iso);
  if (style === "relative") {
    const diffMinutes = Math.round((date.getTime() - Date.now()) / 60000);
    const abs = Math.abs(diffMinutes);
    const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
    if (abs < 1) return "just now";
    if (abs < 60) return rtf.format(diffMinutes, "minute");
    if (abs < 60 * 24) return rtf.format(Math.round(diffMinutes / 60), "hour");
    if (abs < 60 * 24 * 7) return rtf.format(Math.round(diffMinutes / 1440), "day");
    style = "date";
  }
  const options: Intl.DateTimeFormatOptions =
    style === "date"
      ? { dateStyle: "medium" }
      : style === "time"
        ? { timeStyle: "short" }
        : { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" };
  return new Intl.DateTimeFormat("en", { ...options, timeZone }).format(date);
}

/**
 * Renders a timestamp in the viewer's own time zone. The server renders UTC;
 * after hydration the browser re-renders it in local time.
 */
export function LocalTime({ iso, style = "datetime" }: { iso: string; style?: Style }) {
  const text = useSyncExternalStore(
    noopSubscribe,
    () => format(iso, style),
    () => format(iso, style === "relative" ? "date" : style, "UTC"),
  );
  return (
    <time dateTime={iso} suppressHydrationWarning>
      {text}
    </time>
  );
}

/** Hidden input carrying the browser's IANA time zone to Server Actions. */
export function TimeZoneField() {
  const timeZone = useSyncExternalStore(
    noopSubscribe,
    () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    () => "UTC",
  );
  return <input type="hidden" name="timeZone" value={timeZone} />;
}

function toLocalInputValue(iso: string) {
  const date = new Date(iso);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * `datetime-local` input pre-filled with a stored time in the viewer's own
 * time zone. Pair it with TimeZoneField so the server can convert it back.
 */
export function LocalDateTimeInput({ name, iso, className }: { name: string; iso: string | null; className?: string }) {
  const value = useSyncExternalStore(
    noopSubscribe,
    () => (iso ? toLocalInputValue(iso) : ""),
    () => null,
  );
  // Remount once the local value is known (the server cannot know the zone).
  return <input key={value ?? "server"} className={className} type="datetime-local" name={name} defaultValue={value ?? ""} />;
}
