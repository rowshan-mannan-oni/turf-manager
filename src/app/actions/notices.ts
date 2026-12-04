"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { fail, field, firstIssue, ok } from "@/lib/action-helpers";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/types";

export async function createNotice(_: ActionResult, formData: FormData): Promise<ActionResult> {
  const viewer = await requireViewer();
  const parsed = z
    .object({
      groupId: z.uuid(),
      title: z.string().trim().min(2, "Add a title (2+ characters).").max(100),
      body: z.string().trim().min(2, "Add a message (2+ characters).").max(2000),
    })
    .safeParse({
      groupId: field(formData, "groupId"),
      title: field(formData, "title"),
      body: field(formData, "body"),
    });
  if (!parsed.success) return fail(firstIssue(parsed.error, "Enter a notice title and message."));

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("notices")
    .insert({
      group_id: parsed.data.groupId,
      title: parsed.data.title,
      body: parsed.data.body,
      author_id: viewer.id,
    })
    .select("id")
    .single();
  if (error) return fail("Only group admins and team captains can post notices.");

  // The author has obviously read their own notice.
  await supabase.from("notice_reads").insert({ notice_id: data.id, user_id: viewer.id });

  refresh();
  return ok("Notice posted.");
}

export async function markNoticeRead(_: ActionResult, formData: FormData): Promise<ActionResult> {
  const viewer = await requireViewer();
  const noticeId = field(formData, "noticeId");
  if (!z.uuid().safeParse(noticeId).success) return fail("Invalid notice.");

  const supabase = await createClient();
  const { error } = await supabase
    .from("notice_reads")
    .upsert({ notice_id: noticeId, user_id: viewer.id }, { ignoreDuplicates: true });
  if (error) return fail("Could not mark the notice as read.");

  refresh();
  return ok("");
}

export async function deleteNotice(_: ActionResult, formData: FormData): Promise<ActionResult> {
  await requireViewer();
  const noticeId = field(formData, "noticeId");
  if (!z.uuid().safeParse(noticeId).success) return fail("Invalid notice.");

  const supabase = await createClient();
  const { data, error } = await supabase.from("notices").delete().eq("id", noticeId).select("id");
  if (error || !data?.length) return fail("Only the author or a group admin can delete it.");

  refresh();
  return ok("Notice deleted.");
}
