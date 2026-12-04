"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { fail, field, firstIssue, ok } from "@/lib/action-helpers";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/types";

export async function updateProfile(_: ActionResult, formData: FormData): Promise<ActionResult> {
  const viewer = await requireViewer();
  const parsed = z
    .object({
      displayName: z.string().trim().min(2, "Name must be at least 2 characters.").max(80),
      phone: z.string().trim().max(30, "Phone must be 30 characters or fewer."),
      avatarUrl: z.union([
        z.literal(""),
        z.url({ protocol: /^https$/, message: "Avatar must be an https:// image link." }).max(500),
      ]),
    })
    .safeParse({
      displayName: field(formData, "displayName"),
      phone: field(formData, "phone"),
      avatarUrl: field(formData, "avatarUrl"),
    });
  if (!parsed.success) return fail(firstIssue(parsed.error, "Check your profile details."));

  const supabase = await createClient();
  const { error } = await supabase
    .from("profiles")
    .update({
      display_name: parsed.data.displayName,
      phone: parsed.data.phone || null,
      avatar_url: parsed.data.avatarUrl || null,
    })
    .eq("id", viewer.id);
  if (error) return fail("Could not save your profile.");

  // Keep the session's display name (used in the header) in sync.
  await supabase.auth.updateUser({ data: { display_name: parsed.data.displayName } });

  refresh();
  return ok("Profile saved.");
}
