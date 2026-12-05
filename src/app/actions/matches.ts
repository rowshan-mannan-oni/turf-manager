"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { dbMessage, fail, field, firstIssue, ok, parseScorers } from "@/lib/action-helpers";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { localDateTimeToUtc } from "@/lib/time";
import type { ActionResult, RsvpResponse } from "@/lib/types";

const optionalUuid = z.union([z.uuid(), z.literal("")]).transform((value) => value || null);

export async function createMatch(_: ActionResult, formData: FormData): Promise<ActionResult> {
  await requireViewer();
  const parsed = z
    .object({
      groupId: z.uuid(),
      title: z
        .string()
        .trim()
        .min(2, "Give the match a title (2+ characters).")
        .max(80, "Match title must be 80 characters or fewer."),
      matchSize: z.coerce.number().refine((size) => [5, 7, 11].includes(size), "Invalid match size."),
      scheduledAt: z.string().min(1, "Choose a date and time."),
      location: z.string().trim().max(120, "Location must be 120 characters or fewer."),
      durationMinutes: z.coerce.number().int().min(15).max(240),
      homeTeamId: optionalUuid,
      awayTeamId: optionalUuid,
      turfId: optionalUuid,
    })
    .safeParse({
      groupId: field(formData, "groupId"),
      title: field(formData, "title"),
      matchSize: field(formData, "matchSize"),
      scheduledAt: field(formData, "scheduledAt"),
      location: field(formData, "location"),
      durationMinutes: field(formData, "durationMinutes"),
      homeTeamId: field(formData, "homeTeamId"),
      awayTeamId: field(formData, "awayTeamId"),
      turfId: field(formData, "turfId"),
    });
  if (!parsed.success) return fail(firstIssue(parsed.error, "Check the match details."));

  const data = parsed.data;
  if (!data.turfId && data.location.length < 2) {
    return fail("Enter a location or choose one of your turfs.");
  }
  if (data.homeTeamId && data.homeTeamId === data.awayTeamId) {
    return fail("Choose two different teams.");
  }

  const scheduledAt = localDateTimeToUtc(data.scheduledAt, field(formData, "timeZone"));
  if (!scheduledAt) return fail("Enter a valid date and time.");

  const supabase = await createClient();
  const { error } = await supabase.rpc("create_match", {
    target_group_id: data.groupId,
    match_title: data.title,
    match_size_value: data.matchSize,
    match_scheduled_at: scheduledAt.toISOString(),
    match_location: data.location,
    match_duration: data.durationMinutes,
    home_team: data.homeTeamId,
    away_team: data.awayTeamId,
    target_turf_id: data.turfId,
  });
  if (error) return fail(dbMessage(error, "Could not create the match. Please try again."));

  refresh();
  return ok(
    data.turfId
      ? "Match created and turf booked. Players can now RSVP."
      : "Match created. Players can now RSVP.",
  );
}

/** Called directly (not via a form) for optimistic RSVP buttons. */
export async function setMatchRsvp(matchId: string, response: RsvpResponse): Promise<ActionResult> {
  const viewer = await requireViewer();
  const parsed = z
    .object({ matchId: z.uuid(), response: z.enum(["going", "maybe", "not_going"]) })
    .safeParse({ matchId, response });
  if (!parsed.success) return fail("Choose a valid RSVP.");

  const supabase = await createClient();
  const { error } = await supabase.from("match_rsvps").upsert({
    match_id: parsed.data.matchId,
    user_id: viewer.id,
    response: parsed.data.response,
  });
  if (error) return fail("Could not save your RSVP. Please try again.");

  refresh();
  return ok("RSVP saved.");
}

export async function recordMatchScore(_: ActionResult, formData: FormData): Promise<ActionResult> {
  await requireViewer();
  const parsed = z
    .object({
      matchId: z.uuid(),
      homeScore: z.coerce.number().int().min(0).max(99),
      awayScore: z.coerce.number().int().min(0).max(99),
    })
    .safeParse({
      matchId: field(formData, "matchId"),
      homeScore: field(formData, "homeScore"),
      awayScore: field(formData, "awayScore"),
    });
  if (!parsed.success) return fail("Scores must be whole numbers from 0 to 99.");
  const scorers = parseScorers(formData);
  if (scorers === "invalid") return fail("Check the goal scorers.");

  const supabase = await createClient();
  const { error } = await supabase.rpc("record_match_score", {
    target_match_id: parsed.data.matchId,
    new_home_score: parsed.data.homeScore,
    new_away_score: parsed.data.awayScore,
    scorers,
  });
  if (error) return fail(dbMessage(error, "Could not save the score."));

  refresh();
  return ok("Final score saved.");
}

export async function setMatchStatus(_: ActionResult, formData: FormData): Promise<ActionResult> {
  await requireViewer();
  const parsed = z
    .object({ matchId: z.uuid(), status: z.enum(["scheduled", "cancelled"]) })
    .safeParse({ matchId: field(formData, "matchId"), status: field(formData, "status") });
  if (!parsed.success) return fail("Invalid match status.");

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_match_status", {
    target_match_id: parsed.data.matchId,
    new_status: parsed.data.status,
  });
  if (error) return fail(dbMessage(error, "Could not update the match."));

  refresh();
  return ok(parsed.data.status === "cancelled" ? "Match cancelled." : "Match reopened.");
}

export async function splitPickupTeams(_: ActionResult, formData: FormData): Promise<ActionResult> {
  await requireViewer();
  const matchId = field(formData, "matchId");
  if (!z.uuid().safeParse(matchId).success) return fail("Invalid match.");

  const supabase = await createClient();
  const { error } = await supabase.rpc("split_pickup_teams", { target_match_id: matchId });
  if (error) return fail(dbMessage(error, "Could not split the teams."));

  refresh();
  return ok("Teams shuffled.");
}

export async function deleteMatch(_: ActionResult, formData: FormData): Promise<ActionResult> {
  await requireViewer();
  const matchId = field(formData, "matchId");
  if (!z.uuid().safeParse(matchId).success) return fail("Invalid match.");

  const supabase = await createClient();
  const { data, error } = await supabase.from("matches").delete().eq("id", matchId).select("id");
  if (error || !data?.length) return fail("Only the match creator or a group admin can delete it.");

  refresh();
  return ok("Match deleted.");
}
