import Link from "next/link";
import { Suspense } from "react";

import { createTournament } from "@/app/actions/tournaments";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { TimeZoneField } from "@/components/local-time";
import { SectionSkeleton } from "@/components/skeletons";
import { DataLoadError, getGroupContext } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";
import type { Tournament } from "@/lib/types";

type Params = Promise<{ id: string }>;

const formatLabels: Record<Tournament["format"], string> = {
  round_robin: "League (round robin)",
  knockout: "Knockout",
  group_knockout: "Groups + knockout",
};

const statusLabels: Record<Tournament["status"], string> = {
  draft: "Not started",
  scheduled: "Scheduled",
  in_progress: "In progress",
  completed: "Finished",
  cancelled: "Cancelled",
};

async function TournamentsContent({ params }: { params: Params }) {
  const { id } = await params;
  const supabase = await createClient();
  const [context, tournamentsResult] = await Promise.all([
    getGroupContext(id),
    supabase
      .from("tournaments")
      .select("id,name,format,match_size,organizer_id,status,starts_at,created_at,tournament_groups!inner(group_id),tournament_teams(count)")
      .eq("tournament_groups.group_id", id)
      .order("created_at", { ascending: false }),
  ]);

  if (tournamentsResult.error) throw new DataLoadError(tournamentsResult.error.message);

  const tournaments = tournamentsResult.data as unknown as (Tournament & { tournament_teams: { count: number }[] })[];
  const { teams, memberName } = context;

  return (
    <div className="space-y-6">
      <details className="panel group p-6" open={tournaments.length === 0 && teams.length >= 2}>
        <summary className="flex cursor-pointer list-none items-center justify-between">
          <span>
            <span className="text-xl font-semibold">Create a tournament</span>
            <span className="mt-1 block text-sm text-slate-400">Pick teams and a format; fixtures are drawn automatically.</span>
          </span>
          <span className="btn-primary group-open:hidden">+ New tournament</span>
        </summary>
        {teams.length < 2 ? (
          <p className="mt-5 rounded-xl bg-amber-300/10 px-4 py-3 text-sm text-amber-200">
            You need at least two teams.{" "}
            <Link href={`/groups/${id}/teams`} className="underline">
              Create teams first
            </Link>
            .
          </p>
        ) : (
          <ActionForm action={createTournament} className="mt-5 space-y-5">
            <input type="hidden" name="groupId" value={id} />
            <TimeZoneField />
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-sm text-slate-300">
                Tournament name
                <input className="form-input mt-2" name="name" required minLength={2} maxLength={100} placeholder="Summer Cup" />
              </label>
              <label className="text-sm text-slate-300">
                Starts <span className="text-slate-500">(optional)</span>
                <input className="form-input mt-2" type="datetime-local" name="startsAt" />
              </label>
              <label className="text-sm text-slate-300">
                Format
                <select className="form-input mt-2" name="format" defaultValue="round_robin">
                  <option value="round_robin">League: everyone plays everyone</option>
                  <option value="knockout">Knockout: lose and you&apos;re out</option>
                </select>
              </label>
              <label className="text-sm text-slate-300">
                Match size
                <select className="form-input mt-2" name="matchSize" defaultValue="5">
                  <option value="5">5-a-side</option>
                  <option value="7">7-a-side</option>
                  <option value="11">11-a-side</option>
                </select>
              </label>
            </div>
            <fieldset>
              <legend className="text-sm font-medium text-slate-300">Teams (pick at least 2)</legend>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {teams.map((team) => (
                  <label
                    key={team.id}
                    className="flex cursor-pointer items-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm text-slate-200 hover:bg-white/[0.08] has-[:checked]:border-emerald-300/50"
                  >
                    <input className="accent-emerald-300" type="checkbox" name="teamIds" value={team.id} />
                    <span className="h-3 w-3 rounded-full" style={{ backgroundColor: team.color }} />
                    {team.name}
                  </label>
                ))}
              </div>
            </fieldset>
            <SubmitButton pendingText="Drawing fixtures…">Create &amp; draw fixtures</SubmitButton>
          </ActionForm>
        )}
      </details>

      {tournaments.length === 0 ? (
        <p className="rounded-3xl border border-dashed border-white/15 p-8 text-center text-sm text-slate-400">
          No tournaments yet.
        </p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {tournaments.map((tournament) => (
            <Link
              key={tournament.id}
              href={`/tournaments/${tournament.id}`}
              className="panel p-6 transition hover:border-emerald-300/35 hover:bg-white/[0.07]"
            >
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-lg font-semibold">{tournament.name}</h3>
                <span className="shrink-0 rounded-full bg-emerald-300/10 px-3 py-1 text-xs text-emerald-300">
                  {statusLabels[tournament.status]}
                </span>
              </div>
              <p className="mt-3 text-sm text-slate-400">
                {formatLabels[tournament.format]} · {tournament.match_size}-a-side ·{" "}
                {tournament.tournament_teams[0]?.count ?? 0} teams
              </p>
              <p className="mt-1 text-xs text-slate-500">Organized by {memberName(tournament.organizer_id)}</p>
              <p className="mt-4 text-sm font-medium text-emerald-300">Fixtures &amp; table →</p>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export default function TournamentsPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<SectionSkeleton />}>
      <TournamentsContent params={params} />
    </Suspense>
  );
}
