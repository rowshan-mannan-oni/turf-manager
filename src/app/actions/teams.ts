"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { dbMessage, fail, field, firstIssue, ok } from "@/lib/action-helpers";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/types";

/** Answering an invite or request also clears its notification. */
async function markInvitationNotificationsRead(invitationId: string) {
  const supabase = await createClient();
  await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("data->>invitation_id", invitationId)
    .is("read_at", null);
}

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
      captainId: z.union([z.uuid(), z.literal("")]).transform((value) => value || null),
    })
    .safeParse({
      groupId: field(formData, "groupId"),
      name: field(formData, "name"),
      color: field(formData, "color"),
      captainId: field(formData, "captainId"),
    });
  if (!parsed.success) return fail(firstIssue(parsed.error, "Check the team details."));

  const supabase = await createClient();
  const { error } = await supabase.rpc("create_team", {
    target_group_id: parsed.data.groupId,
    team_name: parsed.data.name,
    team_color: parsed.data.color,
    captain_user_id: parsed.data.captainId,
  });
  if (error) {
    return fail(
      error.code === "23505"
        ? "A team with that name already exists in this group."
        : dbMessage(error, "Could not create the team."),
    );
  }

  refresh();
  return ok(`${parsed.data.name} created.`);
}

export async function inviteTeamMember(_: ActionResult, formData: FormData): Promise<ActionResult> {
  await requireViewer();
  const parsed = z
    .object({ teamId: z.uuid(), invitedUserId: z.uuid() })
    .safeParse({
      teamId: field(formData, "teamId"),
      invitedUserId: field(formData, "invitedUserId"),
    });
  if (!parsed.success) return fail("Choose a group member to invite.");

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("invite_to_team", {
    target_team_id: parsed.data.teamId,
    target_user_id: parsed.data.invitedUserId,
  });
  if (error) return fail(dbMessage(error, "Could not send the invitation."));

  refresh();
  return ok(
    data === "added"
      ? "They had already asked to join, so they're on the team now."
      : "Invitation sent. They'll get a notification.",
  );
}

export async function requestToJoinTeam(_: ActionResult, formData: FormData): Promise<ActionResult> {
  await requireViewer();
  const teamId = field(formData, "teamId");
  if (!z.uuid().safeParse(teamId).success) return fail("Invalid team.");

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("request_to_join_team", { target_team_id: teamId });
  if (error) return fail(dbMessage(error, "Could not send your request."));

  refresh();
  return ok(data === "joined" ? "You were already invited, so you've joined the team." : "Request sent to the captain.");
}

export async function withdrawJoinRequest(_: ActionResult, formData: FormData): Promise<ActionResult> {
  await requireViewer();
  const requestId = field(formData, "requestId");
  if (!z.uuid().safeParse(requestId).success) return fail("Invalid request.");

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("team_invitations")
    .update({ status: "declined", responded_at: new Date().toISOString() })
    .eq("id", requestId)
    .eq("status", "pending")
    .select("id");
  if (error || !data?.length) return fail("That request is no longer pending.");

  refresh();
  return ok("Request withdrawn.");
}

export async function respondToJoinRequest(_: ActionResult, formData: FormData): Promise<ActionResult> {
  await requireViewer();
  const parsed = z
    .object({ requestId: z.uuid(), answer: z.enum(["approve", "decline"]) })
    .safeParse({ requestId: field(formData, "requestId"), answer: field(formData, "answer") });
  if (!parsed.success) return fail("Could not answer that request.");

  const supabase = await createClient();
  const { error } = await supabase.rpc("respond_to_join_request", {
    target_request_id: parsed.data.requestId,
    approve: parsed.data.answer === "approve",
  });
  if (error) return fail(dbMessage(error, "Could not answer that request."));
  await markInvitationNotificationsRead(parsed.data.requestId);

  refresh();
  return ok(parsed.data.answer === "approve" ? "Player added to the team." : "Request declined.");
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
  if (error) return fail(dbMessage(error, "That invitation is no longer available."));
  await markInvitationNotificationsRead(parsed.data.invitationId);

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
  if (error || !data?.length) return fail("Only group admins can delete teams.");

  refresh();
  return ok("Team deleted.");
}
