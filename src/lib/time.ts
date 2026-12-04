/**
 * Time-zone helpers. Servers (e.g. Vercel) run in UTC, so a plain
 * `new Date("2026-12-05T18:00")` on the server would treat the user's local
 * kickoff time as UTC. Forms send the browser's IANA time zone alongside the
 * local value and we convert here.
 */

function zoneOffsetMs(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

function isValidTimeZone(timeZone: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** Converts a `datetime-local` value entered in `timeZone` to a UTC Date. */
export function localDateTimeToUtc(local: string, timeZone: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(local)) return null;
  const zone = timeZone && isValidTimeZone(timeZone) ? timeZone : "UTC";
  const naive = new Date(`${local.length === 16 ? `${local}:00` : local}Z`);
  if (Number.isNaN(naive.getTime())) return null;

  const firstGuess = new Date(naive.getTime() - zoneOffsetMs(naive, zone));
  const correctedOffset = zoneOffsetMs(firstGuess, zone);
  return new Date(naive.getTime() - correctedOffset);
}
