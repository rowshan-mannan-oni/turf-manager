"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { dbMessage, fail, field, firstIssue, ok } from "@/lib/action-helpers";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/types";

export async function createTeam(_: ActionResult, formData: FormData): Promise<ActionResult> {
  await requireViewer();
  const parsed = z
    .object({
      groupId: z.uuid(),
      name: z
        .string()
        .trim()
        .min(2, "Team name must be at least 2 characters.")
        .max(60, "Team name must be 60 characters or fewer."),
      color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, "Choose a team color."),
    })
    .safeParse({
      groupId: field(formData, "groupId"),
      name: field(formData, "name"),
      color: field(formData, "color"),
    });
  if (!parsed.success) return fail(firstIssue(parsed.error, "Check the team details."));

  const supabase = await createClient();
  const { error } = await supabase.rpc("create_team", {
    target_group_id: parsed.data.groupId,
    team_name: parsed.data.name,
    team_color: parsed.data.color,
  });
  if (error) {
    return fail(
      error.code === "23505"
        ? "A team with that name already exists in this group."
        : dbMessage(error, "Could not create the team."),
    );
  }

  refresh();
  return ok(`${parsed.data.name} created. You are its captain.`);
}

export async function inviteTeamMember(_: ActionResult, formData: FormData): Promise<ActionResult> {
  const viewer = await requireViewer();
  const parsed = z
    .object({ teamId: z.uuid(), invitedUserId: z.uuid() })
    .safeParse({
      teamId: field(formData, "teamId"),
      invitedUserId: field(formData, "invitedUserId"),
    });
  if (!parsed.success) return fail("Choose a group member to invite.");

  const supabase = await createClient();
  const { error } = await supabase.from("team_invitations").insert({
    team_id: parsed.data.teamId,
    invited_user_id: parsed.data.invitedUserId,
    invited_by: viewer.id,
  });
  if (error) {
    return fail(
      error.code === "23505"
        ? "That player already has a pending invitation."
        : "Only the captain or a group admin can invite players.",
    );
  }

  refresh();
  return ok("Invitation sent. They'll see it on their dashboard.");
}

export async function respondToTeamInvitation(
  _: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  await requireViewer();
  const parsed = z
    .object({ invitationId: z.uuid(), answer: z.enum(["accept", "decline"]) })
    .safeParse({
      invitationId: field(formData, "invitationId"),
      answer: field(formData, "answer"),
    });
  if (!parsed.success) return fail("Could not answer that invitation.");

  const supabase = await createClient();
  const { error } = await supabase.rpc("respond_to_team_invitation", {
    target_invitation_id: parsed.data.invitationId,
    accept_invitation: parsed.data.answer === "accept",
  });
  if (error) return fail("That invitation is no longer available.");

  refresh();
  return ok(parsed.data.answer === "accept" ? "You joined the team." : "Invitation declined.");
}

export async function cancelInvitation(_: ActionResult, formData: FormData): Promise<ActionResult> {
  await requireViewer();
  const invitationId = field(formData, "invitationId");
  if (!z.uuid().safeParse(invitationId).success) return fail("Invalid invitation.");

  const supabase = await createClient();
  // Managers can see invitations; deletion is not exposed by RLS, so decline it.
  const { data, error } = await supabase
    .from("team_invitations")
    .update({ status: "declined", responded_at: new Date().toISOString() })
    .eq("id", invitationId)
    .select("id");
  if (error || !data?.length) return fail("Could not cancel that invitation.");

  refresh();
  return ok("Invitation cancelled.");
}

export async function removeTeamMember(_: ActionResult, formData: FormData): Promise<ActionResult> {
  const viewer = await requireViewer();
  const parsed = z
    .object({ teamId: z.uuid(), userId: z.uuid() })
    .safeParse({ teamId: field(formData, "teamId"), userId: field(formData, "userId") });
  if (!parsed.success) return fail("Invalid player.");

  const supabase = await createClient();
  const { data: team } = await supabase
    .from("teams")
    .select("captain_id")
    .eq("id", parsed.data.teamId)
    .maybeSingle();
  if (team?.captain_id === parsed.data.userId) {
    return fail("Make someone else captain before the captain leaves.");
  }

  const { data, error } = await supabase
    .from("team_members")
    .delete()
    .eq("team_id", parsed.data.teamId)
    .eq("user_id", parsed.data.userId)
    .select("user_id");
  if (error || !data?.length) return fail("Only the captain or a group admin can remove players.");

  refresh();
  return ok(parsed.data.userId === viewer.id ? "You left the team." : "Player removed.");
}

export async function makeCaptain(_: ActionResult, formData: FormData): Promise<ActionResult> {
  await requireViewer();
  const parsed = z
    .object({ teamId: z.uuid(), userId: z.uuid() })
    .safeParse({ teamId: field(formData, "teamId"), userId: field(formData, "userId") });
  if (!parsed.success) return fail("Invalid player.");

  const supabase = await createClient();
  const { error } = await supabase.rpc("transfer_captaincy", {
    target_team_id: parsed.data.teamId,
    new_captain_id: parsed.data.userId,
  });
  if (error) return fail(dbMessage(error, "Could not change the captain."));

  refresh();
  return ok("Captain changed.");
}

export async function deleteTeam(_: ActionResult, formData: FormData): Promise<ActionResult> {
  await requireViewer();
  const teamId = field(formData, "teamId");
  if (!z.uuid().safeParse(teamId).success) return fail("Invalid team.");

  const supabase = await createClient();
  const { data, error } = await supabase.from("teams").delete().eq("id", teamId).select("id");
  if (error || !data?.length) return fail("Only the captain or a group admin can delete the team.");

  refresh();
  return ok("Team deleted.");
}
