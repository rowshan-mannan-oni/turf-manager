import type { PostgrestError } from "@supabase/supabase-js";
import type { z } from "zod";

import type { ActionResult } from "@/lib/types";

export function field(formData: FormData, name: string) {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

export function ok(message: string): ActionResult {
  return { ok: true, message };
}

export function fail(message: string): ActionResult {
  return { ok: false, message };
}

export function firstIssue(error: z.ZodError, fallback: string) {
  return error.issues[0]?.message ?? fallback;
}

/**
 * Messages raised by our own SQL functions (`raise exception`, code P0001)
 * are written for players, so show them. Anything else gets the fallback.
 */
export function dbMessage(error: PostgrestError | null, fallback: string) {
  if (!error) return fallback;
  if (error.message.includes("TURF_CONFLICT")) {
    return "That turf is already booked during that time. Pick another slot.";
  }
  if (error.code === "P0001") return error.message;
  if (error.code === "23505") return "That already exists.";
  return fallback;
}
