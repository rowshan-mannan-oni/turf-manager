"use server";

import { refresh } from "next/cache";

import { fail, ok } from "@/lib/action-helpers";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/types";

export async function markAllNotificationsRead(): Promise<ActionResult> {
  const viewer = await requireViewer();
  const supabase = await createClient();
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("user_id", viewer.id)
    .is("read_at", null);
  if (error) return fail("Could not update notifications.");

  refresh();
  return ok("All caught up.");
}

export async function clearReadNotifications(): Promise<ActionResult> {
  const viewer = await requireViewer();
  const supabase = await createClient();
  const { error } = await supabase
    .from("notifications")
    .delete()
    .eq("user_id", viewer.id)
    .not("read_at", "is", null);
  if (error) return fail("Could not clear notifications.");

  refresh();
  return ok("Cleared read notifications.");
}
