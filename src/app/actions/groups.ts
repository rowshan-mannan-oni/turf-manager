"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { dbMessage, fail, field, firstIssue, ok } from "@/lib/action-helpers";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/types";

const groupName = z
  .string()
  .trim()
  .min(2, "Group name must be at least 2 characters.")
  .max(60, "Group name must be 60 characters or fewer.");

/** Accepts a bare invite code or a full invite link. */
function extractCode(input: string) {
  const match = input.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  return match?.[0] ?? "";
}

export async function createGroup(_: ActionResult, formData: FormData): Promise<ActionResult> {
  await requireViewer();
  const parsed = groupName.safeParse(field(formData, "name"));
  if (!parsed.success) return fail(firstIssue(parsed.error, "Invalid group name."));

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_group", { group_name: parsed.data });
  if (error || typeof data !== "string") {
    return fail(dbMessage(error, "Could not create the group. Please try again."));
  }

  redirect(`/groups/${data}`);
}

export async function joinGroup(_: ActionResult, formData: FormData): Promise<ActionResult> {
  await requireViewer();
  const code = extractCode(field(formData, "code"));
  if (!code) return fail("Paste a valid invite link or code.");

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("join_group_by_code", { code });
  if (error || typeof data !== "string") {
    return fail("That invite link is invalid or no longer available.");
  }

  redirect(`/groups/${data}`);
}

export async function updateMemberRole(_: ActionResult, formData: FormData): Promise<ActionResult> {
  await requireViewer();
  const parsed = z
    .object({
      groupId: z.uuid(),
      userId: z.uuid(),
      role: z.enum(["member", "admin"]),
    })
    .safeParse({
      groupId: field(formData, "groupId"),
      userId: field(formData, "userId"),
      role: field(formData, "role"),
    });
  if (!parsed.success) return fail("Invalid role change.");

  const supabase = await createClient();
  if (parsed.data.role === "member") {
    const { count } = await supabase
      .from("group_members")
      .select("user_id", { count: "exact", head: true })
      .eq("group_id", parsed.data.groupId)
      .eq("role", "admin");
    if ((count ?? 0) <= 1) return fail("A group needs at least one admin.");
  }

  const { data, error } = await supabase
    .from("group_members")
    .update({ role: parsed.data.role })
    .eq("group_id", parsed.data.groupId)
    .eq("user_id", parsed.data.userId)
    .select("user_id");
  if (error || !data?.length) return fail("Only group admins can change roles.");

  refresh();
  return ok(parsed.data.role === "admin" ? "Promoted to admin." : "Changed to member.");
}

export async function removeMember(_: ActionResult, formData: FormData): Promise<ActionResult> {
  const viewer = await requireViewer();
  const groupId = field(formData, "groupId");
  const userId = field(formData, "userId");
  if (!z.uuid().safeParse(groupId).success || !z.uuid().safeParse(userId).success) {
    return fail("Invalid member.");
  }

  const supabase = await createClient();
  const leaving = userId === viewer.id;

  const { data: admins } = await supabase
    .from("group_members")
    .select("user_id")
    .eq("group_id", groupId)
    .eq("role", "admin");
  if (admins?.length === 1 && admins[0].user_id === userId) {
    return fail("Promote another admin before the last admin leaves.");
  }

  const { data, error } = await supabase
    .from("group_members")
    .delete()
    .eq("group_id", groupId)
    .eq("user_id", userId)
    .select("user_id");
  if (error || !data?.length) return fail("Only group admins can remove other members.");

  if (leaving) redirect("/dashboard");
  refresh();
  return ok("Member removed.");
}

export async function deleteGroup(_: ActionResult, formData: FormData): Promise<ActionResult> {
  await requireViewer();
  const groupId = field(formData, "groupId");
  if (!z.uuid().safeParse(groupId).success) return fail("Invalid group.");

  const supabase = await createClient();
  const { data, error } = await supabase.from("groups").delete().eq("id", groupId).select("id");
  if (error || !data?.length) return fail("Only group admins can delete the group.");

  redirect("/dashboard");
}

export async function resetInviteCode(_: ActionResult, formData: FormData): Promise<ActionResult> {
  await requireViewer();
  const groupId = field(formData, "groupId");
  if (!z.uuid().safeParse(groupId).success) return fail("Invalid group.");

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("groups")
    .update({ invite_code: crypto.randomUUID() })
    .eq("id", groupId)
    .select("id");
  if (error || !data?.length) return fail("Only group admins can reset the invite link.");

  refresh();
  return ok("New invite link created. Old links no longer work.");
}
