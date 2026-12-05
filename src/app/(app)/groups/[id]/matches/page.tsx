import { Suspense } from "react";

import { createMatch } from "@/app/actions/matches";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { LiveRefresh } from "@/components/live-refresh";
import { TimeZoneField } from "@/components/local-time";
import { MatchCard } from "@/components/match-card";
import { SectionSkeleton } from "@/components/skeletons";
import { DataLoadError, getGroupContext, getTeamRosters } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";
import type { MatchWithRsvps, Team } from "@/lib/types";

type Params = Promise<{ id: string }>;

const MATCH_COLUMNS =
  "id,group_id,title,match_size,scheduled_at,location,duration_minutes,created_by,status,home_team_id,away_team_id,turf_id,home_score,away_score,pickup_teams,match_rsvps(user_id,response),goals(scorer_id,side,goals)";

function CreateMatchForm({ groupId, teams, turfs }: { groupId: string; teams: Team[]; turfs: { id: string; name: string }[] }) {
  return (
    <details className="panel group p-6" open={false}>
      <summary className="flex cursor-pointer list-none items-center justify-between">
        <span>
          <span className="text-xl font-semibold">Schedule a match</span>
          <span className="mt-1 block text-sm text-slate-400">Everyone in the group can RSVP.</span>
        </span>
        <span className="btn-primary group-open:hidden">+ New match</span>
      </summary>
      <ActionForm action={createMatch} className="mt-5 grid gap-4 sm:grid-cols-2">
        <input type="hidden" name="groupId" value={groupId} />
        <TimeZoneField />
        <label className="text-sm text-slate-300 sm:col-span-2">
          Title
          <input className="form-input mt-2" name="title" minLength={2} maxLength={80} required placeholder="Saturday kickabout" />
        </label>
        <label className="text-sm text-slate-300">
          Date and time
          <input className="form-input mt-2" type="datetime-local" name="scheduledAt" required />
        </label>
        <label className="text-sm text-slate-300">
          Duration
          <select className="form-input mt-2" name="durationMinutes" defaultValue="60">
            <option value="30">30 minutes</option>
            <option value="60">1 hour</option>
            <option value="90">90 minutes</option>
            <option value="120">2 hours</option>
          </select>
        </label>
        {turfs.length > 0 ? (
          <label className="text-sm text-slate-300">
            Turf <span className="text-slate-500">(books the slot)</span>
            <select className="form-input mt-2" name="turfId" defaultValue="">
              <option value="">Somewhere else</option>
              {turfs.map((turf) => (
                <option key={turf.id} value={turf.id}>
                  {turf.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <input type="hidden" name="turfId" value="" />
        )}
        <label className="text-sm text-slate-300">
          Location {turfs.length > 0 ? <span className="text-slate-500">(if not a saved turf)</span> : null}
          <input className="form-input mt-2" name="location" maxLength={120} placeholder="Greenfield Turf, Pitch 2" />
        </label>
        <label className="text-sm text-slate-300">
          Match size
          <select className="form-input mt-2" name="matchSize" defaultValue="5">
            <option value="5">5-a-side</option>
            <option value="7">7-a-side</option>
            <option value="11">11-a-side</option>
          </select>
        </label>
        {teams.length >= 2 ? (
          <fieldset className="grid gap-4 sm:col-span-2 sm:grid-cols-2">
            <legend className="mb-2 text-sm text-slate-300">
              Teams <span className="text-slate-500">(leave empty for a pick-up game; split teams from RSVPs later)</span>
            </legend>
            {(["homeTeamId", "awayTeamId"] as const).map((name, index) => (
              <select key={name} className="form-input" name={name} defaultValue="" aria-label={index === 0 ? "Home team" : "Away team"}>
                <option value="">{index === 0 ? "Home: pick-up" : "Away: pick-up"}</option>
                {teams.map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name}
                  </option>
                ))}
              </select>
            ))}
          </fieldset>
        ) : null}
        <div className="sm:col-span-2">
          <SubmitButton pendingText="Creating…">Create match</SubmitButton>
        </div>
      </ActionForm>
    </details>
  );
}

async function MatchesContent({ params }: { params: Params }) {
  const { id } = await params;
  const supabase = await createClient();
  const now = new Date();
  const nowIso = now.toISOString();

  // Three lists: kicked off but no score yet (any age, so none get lost),
  // still to come, and finished or cancelled.
  const [context, rosters, awaitingResult, upcomingResult, pastResult, turfsResult] = await Promise.all([
    getGroupContext(id),
    getTeamRosters(id),
    supabase
      .from("matches")
      .select(MATCH_COLUMNS)
      .eq("group_id", id)
      .eq("status", "scheduled")
      .lt("scheduled_at", nowIso)
      .order("scheduled_at", { ascending: false })
      .limit(30),
    supabase
      .from("matches")
      .select(MATCH_COLUMNS)
      .eq("group_id", id)
      .eq("status", "scheduled")
      .gte("scheduled_at", nowIso)
      .order("scheduled_at"),
    supabase
      .from("matches")
      .select(MATCH_COLUMNS)
      .eq("group_id", id)
      .in("status", ["completed", "cancelled"])
      .order("scheduled_at", { ascending: false })
      .limit(30),
    supabase.from("turfs").select("id,name").eq("group_id", id).order("name"),
  ]);

  const failed = awaitingResult.error ?? upcomingResult.error ?? pastResult.error ?? turfsResult.error;
  if (failed) throw new DataLoadError(failed.message);

  const awaiting = awaitingResult.data as unknown as MatchWithRsvps[];
  const upcoming = upcomingResult.data as unknown as MatchWithRsvps[];
  const past = pastResult.data as unknown as MatchWithRsvps[];
  const nowMs = now.getTime();
  const card = (match: MatchWithRsvps) => (
    <MatchCard key={match.id} match={match} context={context} now={nowMs} rosters={rosters} />
  );

  return (
    <div className="space-y-8">
      <LiveRefresh
        channel={`matches:${id}`}
        subscriptions={[{ table: "matches", filter: `group_id=eq.${id}` }, { table: "match_rsvps" }]}
      />
      {awaiting.length > 0 ? (
        <section className="space-y-4">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight">Waiting for a score</h2>
            <p className="mt-1 text-sm text-slate-400">
              These have kicked off. The match creator, a group admin or a team captain can tap “Record final score”,
              or cancel the match if it didn&apos;t happen.
            </p>
          </div>
          {awaiting.map(card)}
        </section>
      ) : null}

      <CreateMatchForm groupId={id} teams={context.teams} turfs={turfsResult.data ?? []} />

      <section className="space-y-4">
        <h2 className="text-2xl font-semibold tracking-tight">Upcoming</h2>
        {upcoming.length === 0 ? (
          <p className="rounded-3xl border border-dashed border-white/15 p-8 text-center text-sm text-slate-400">
            No upcoming matches. Schedule one above.
          </p>
        ) : (
          upcoming.map(card)
        )}
      </section>

      <section className="space-y-4">
        <h2 className="text-2xl font-semibold tracking-tight">Results</h2>
        {past.length === 0 ? (
          <p className="rounded-3xl border border-dashed border-white/15 p-8 text-center text-sm text-slate-400">
            No finished matches yet. Scores you record appear here.
          </p>
        ) : (
          past.map(card)
        )}
      </section>
    </div>
  );
}

export default function MatchesPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<SectionSkeleton />}>
      <MatchesContent params={params} />
    </Suspense>
  );
}
