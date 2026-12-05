"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { dbMessage, fail, field, firstIssue, ok, parseScorers } from "@/lib/action-helpers";
import { requireViewer } from "@/lib/auth";
import { makeKnockoutFixtures, makeRoundRobinFixtures, shuffle } from "@/lib/fixtures";
import { createClient } from "@/lib/supabase/server";
import { localDateTimeToUtc } from "@/lib/time";
import type { ActionResult } from "@/lib/types";

export async function createTournament(_: ActionResult, formData: FormData): Promise<ActionResult> {
  await requireViewer();
  const parsed = z
    .object({
      groupId: z.uuid(),
      name: z.string().trim().min(2, "Tournament name must be at least 2 characters.").max(100),
      format: z.enum(["round_robin", "knockout"], "Choose a format."),
      matchSize: z.coerce.number().refine((size) => [5, 7, 11].includes(size), "Invalid match size."),
      startsAt: z.string(),
      teamIds: z
        .array(z.uuid())
        .min(2, "Select at least two teams.")
        .max(64, "A tournament can have at most 64 teams."),
    })
    .safeParse({
      groupId: field(formData, "groupId"),
      name: field(formData, "name"),
      format: field(formData, "format"),
      matchSize: field(formData, "matchSize"),
      startsAt: field(formData, "startsAt"),
      teamIds: [...new Set(formData.getAll("teamIds").filter((value) => typeof value === "string"))],
    });
  if (!parsed.success) return fail(firstIssue(parsed.error, "Check the tournament details."));

  let startsAt: string | null = null;
  if (parsed.data.startsAt) {
    const date = localDateTimeToUtc(parsed.data.startsAt, field(formData, "timeZone"));
    if (!date) return fail("Enter a valid start date.");
    startsAt = date.toISOString();
  }

  // Random draw for seeding and fixture order.
  const seeded = shuffle(parsed.data.teamIds);
  const fixtures =
    parsed.data.format === "round_robin"
      ? makeRoundRobinFixtures(seeded)
      : makeKnockoutFixtures(seeded);

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_tournament", {
    target_group_id: parsed.data.groupId,
    tournament_name: parsed.data.name,
    tournament_format: parsed.data.format,
    tournament_match_size: parsed.data.matchSize,
    tournament_starts_at: startsAt,
    team_ids: seeded,
    fixtures,
  });
  if (error || typeof data !== "string") {
    return fail(dbMessage(error, "Could not create the tournament."));
  }

  redirect(`/tournaments/${data}`);
}

export async function recordFixtureResult(_: ActionResult, formData: FormData): Promise<ActionResult> {
  await requireViewer();
  const parsed = z
    .object({
      fixtureId: z.uuid(),
      homeScore: z.coerce.number().int().min(0).max(99),
      awayScore: z.coerce.number().int().min(0).max(99),
      penaltyWinnerId: z.union([z.uuid(), z.literal("")]).transform((value) => value || null),
    })
    .safeParse({
      fixtureId: field(formData, "fixtureId"),
      homeScore: field(formData, "homeScore"),
      awayScore: field(formData, "awayScore"),
      penaltyWinnerId: field(formData, "penaltyWinnerId"),
    });
  if (!parsed.success) return fail("Scores must be whole numbers from 0 to 99.");
  const scorers = parseScorers(formData);
  if (scorers === "invalid") return fail("Check the goal scorers.");

  const supabase = await createClient();
  const { error } = await supabase.rpc("record_fixture_result", {
    target_fixture_id: parsed.data.fixtureId,
    new_home_score: parsed.data.homeScore,
    new_away_score: parsed.data.awayScore,
    penalty_winner_id: parsed.data.penaltyWinnerId,
    scorers,
  });
  if (error) return fail(dbMessage(error, "Could not save the result."));

  refresh();
  return ok("Result saved.");
}

/** Reschedule a fixture, swap home/away, or change a first-round knockout pairing. */
export async function editFixture(_: ActionResult, formData: FormData): Promise<ActionResult> {
  await requireViewer();
  const optionalUuid = z.union([z.uuid(), z.literal("")]).transform((value) => value || null);
  const parsed = z
    .object({ fixtureId: z.uuid(), homeTeamId: optionalUuid, awayTeamId: optionalUuid, scheduledAt: z.string() })
    .safeParse({
      fixtureId: field(formData, "fixtureId"),
      homeTeamId: field(formData, "homeTeamId"),
      awayTeamId: field(formData, "awayTeamId"),
      scheduledAt: field(formData, "scheduledAt"),
    });
  if (!parsed.success) return fail("Check the fixture details.");

  let scheduledAt: string | null = null;
  if (parsed.data.scheduledAt) {
    const date = localDateTimeToUtc(parsed.data.scheduledAt, field(formData, "timeZone"));
    if (!date) return fail("Enter a valid date and time.");
    scheduledAt = date.toISOString();
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("edit_fixture", {
    target_fixture_id: parsed.data.fixtureId,
    new_scheduled_at: scheduledAt,
    new_home_team: parsed.data.homeTeamId,
    new_away_team: parsed.data.awayTeamId,
  });
  if (error) return fail(dbMessage(error, "Could not update the fixture."));

  refresh();
  return ok("Fixture updated.");
}

/** New random draw with the chosen teams and format. Wipes all results. */
export async function regenerateTournament(_: ActionResult, formData: FormData): Promise<ActionResult> {
  await requireViewer();
  const parsed = z
    .object({
      tournamentId: z.uuid(),
      format: z.enum(["round_robin", "knockout"], "Choose a format."),
      teamIds: z
        .array(z.uuid())
        .min(2, "Select at least two teams.")
        .max(64, "A tournament can have at most 64 teams."),
    })
    .safeParse({
      tournamentId: field(formData, "tournamentId"),
      format: field(formData, "format"),
      teamIds: [...new Set(formData.getAll("teamIds").filter((value) => typeof value === "string"))],
    });
  if (!parsed.success) return fail(firstIssue(parsed.error, "Check the teams and format."));

  const seeded = shuffle(parsed.data.teamIds);
  const fixtures =
    parsed.data.format === "round_robin" ? makeRoundRobinFixtures(seeded) : makeKnockoutFixtures(seeded);

  const supabase = await createClient();
  const { error } = await supabase.rpc("regenerate_tournament", {
    target_tournament_id: parsed.data.tournamentId,
    tournament_format: parsed.data.format,
    team_ids: seeded,
    fixtures,
  });
  if (error) return fail(dbMessage(error, "Could not redraw the fixtures."));

  refresh();
  return ok("New fixtures drawn.");
}

export async function setTournamentStatus(_: ActionResult, formData: FormData): Promise<ActionResult> {
  await requireViewer();
  const parsed = z
    .object({ tournamentId: z.uuid(), status: z.enum(["cancelled", "in_progress"]) })
    .safeParse({ tournamentId: field(formData, "tournamentId"), status: field(formData, "status") });
  if (!parsed.success) return fail("Invalid status.");

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tournaments")
    .update({ status: parsed.data.status })
    .eq("id", parsed.data.tournamentId)
    .select("id");
  if (error || !data?.length) return fail("Only the organizer or a group admin can do that.");

  refresh();
  return ok(parsed.data.status === "cancelled" ? "Tournament cancelled." : "Tournament resumed.");
}

export async function deleteTournament(_: ActionResult, formData: FormData): Promise<ActionResult> {
  await requireViewer();
  const tournamentId = field(formData, "tournamentId");
  const groupId = field(formData, "groupId");
  if (!z.uuid().safeParse(tournamentId).success) return fail("Invalid tournament.");

  const supabase = await createClient();
  const { data, error } = await supabase.from("tournaments").delete().eq("id", tournamentId).select("id");
  if (error || !data?.length) return fail("Only the organizer or a group admin can delete it.");

  redirect(z.uuid().safeParse(groupId).success ? `/groups/${groupId}/tournaments` : "/dashboard");
}
