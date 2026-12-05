import type { PostgrestError } from "@supabase/supabase-js";
import { z } from "zod";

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

/**
 * Parses the `scorers` field posted by ScoreFields. Returns null when the
 * form has no scorers field (keep existing scorers), or "invalid".
 */
export function parseScorers(formData: FormData): { user_id: string; side: "home" | "away"; goals: number }[] | null | "invalid" {
  const raw = formData.get("scorers");
  if (typeof raw !== "string") return null;
  try {
    const parsed = scorersSchema.safeParse(JSON.parse(raw || "[]"));
    return parsed.success ? parsed.data : "invalid";
  } catch {
    return "invalid";
  }
}

const scorersSchema = z
  .array(
    z.object({
      user_id: z.uuid(),
      side: z.enum(["home", "away"]),
      goals: z.number().int().min(1).max(99),
    }),
  )
  .max(60);
