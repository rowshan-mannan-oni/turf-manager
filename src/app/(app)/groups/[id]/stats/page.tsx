import Link from "next/link";
import { Suspense } from "react";

import { SectionSkeleton } from "@/components/skeletons";
import { DataLoadError, getGroupContext, getTeamRosters } from "@/lib/data";
import { computePlayerStats, computeTeamStats, type StatsFixture, type StatsGoal, type StatsMatch } from "@/lib/stats";
import { createClient } from "@/lib/supabase/server";

type Params = Promise<{ id: string }>;

type TournamentRow = {
  tournaments: { tournament_fixtures: (StatsFixture & { status: string })[] } | null;
};

const percent = (value: number | null) => (value === null ? "–" : `${Math.round(value * 100)}%`);

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-2xl bg-white/[0.05] p-4">
      <p className="text-xs text-slate-400">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}

async function StatsContent({ params }: { params: Params }) {
  const { id } = await params;
  const supabase = await createClient();
  const [context, rosters, membersResult, matchesResult, goalsResult, tournamentsResult] = await Promise.all([
    getGroupContext(id),
    getTeamRosters(id),
    supabase.from("group_members").select("user_id,created_at").eq("group_id", id),
    supabase
      .from("matches")
      .select("id,scheduled_at,home_team_id,away_team_id,home_score,away_score,pickup_teams,match_rsvps(user_id,response)")
      .eq("group_id", id)
      .eq("status", "completed")
      .order("scheduled_at", { ascending: false })
      .limit(500),
    supabase.from("goals").select("scorer_id,goals,side,match_id,fixture_id").eq("group_id", id),
    supabase
      .from("tournament_groups")
      .select("tournaments(tournament_fixtures(home_team_id,away_team_id,home_score,away_score,status))")
      .eq("group_id", id),
  ]);

  const failed = membersResult.error ?? matchesResult.error ?? goalsResult.error ?? tournamentsResult.error;
  if (failed) throw new DataLoadError(failed.message);

  const { viewer, members, teams, memberName, teamName } = context;
  const matches = matchesResult.data as unknown as StatsMatch[];
  const goals = goalsResult.data as StatsGoal[];
  const fixtures = (tournamentsResult.data as unknown as TournamentRow[]).flatMap((row) =>
    (row.tournaments?.tournament_fixtures ?? []).filter((fixture) => fixture.status === "completed"),
  );

  const joined = (membersResult.data ?? []).map((row) => ({ user_id: row.user_id as string, joined_at: row.created_at as string }));
  const players = computePlayerStats(joined, matches, goals, rosters);
  const teamRows = computeTeamStats(
    teams.map((team) => team.id),
    matches,
    fixtures,
  )
    .filter((row) => row.played > 0)
    .sort((a, b) => b.won * 3 + b.drawn - (a.won * 3 + a.drawn) || b.goalsFor - b.goalsAgainst - (a.goalsFor - a.goalsAgainst));
  const teamColor = new Map(teams.map((team) => [team.id, team.color]));

  const me = players.find((row) => row.userId === viewer.id);
  const scorers = players
    .filter((row) => row.goals > 0)
    .sort((a, b) => b.goals - a.goals || a.played - b.played || memberName(a.userId).localeCompare(memberName(b.userId)))
    .slice(0, 10);
  const table = players
    .filter((row) => row.played > 0 || row.goals > 0)
    .sort((a, b) => b.played - a.played || b.goals - a.goals || memberName(a.userId).localeCompare(memberName(b.userId)));

  if (matches.length === 0 && fixtures.length === 0) {
    return (
      <section className="rounded-3xl border border-dashed border-white/15 p-10 text-center">
        <p className="text-lg font-semibold">No stats yet</p>
        <p className="mt-2 text-sm text-slate-400">
          Stats appear once a match has a final score. Tick the goal scorers when you record it to build the top
          scorers table.
        </p>
        <Link href={`/groups/${id}/matches`} className="btn-primary mt-5 inline-flex">
          Go to matches
        </Link>
      </section>
    );
  }

  return (
    <div className="space-y-8">
      {me ? (
        <section className="space-y-3">
          <h2 className="text-2xl font-semibold tracking-tight">You</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Matches played" value={me.played} />
            <Stat label="Won · drawn · lost" value={`${me.won} · ${me.drawn} · ${me.lost}`} />
            <Stat label="Goals" value={me.goals} />
            <Stat label="Attendance" value={percent(me.attendance)} />
          </div>
        </section>
      ) : null}

      <div className="grid gap-8 lg:grid-cols-[1fr_1.4fr]">
        <section className="panel p-5">
          <h2 className="text-lg font-semibold">Top scorers</h2>
          {scorers.length === 0 ? (
            <p className="mt-3 text-sm text-slate-400">
              No scorers recorded yet. When you enter a final score, tap + next to whoever scored.
            </p>
          ) : (
            <ol className="mt-3 divide-y divide-white/5 text-sm">
              {scorers.map((row, index) => (
                <li key={row.userId} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="min-w-0">
                    <span className="mr-3 text-slate-500 tabular-nums">{index + 1}</span>
                    <span className={row.userId === viewer.id ? "font-semibold text-emerald-200" : ""}>
                      {memberName(row.userId)}
                    </span>
                    {row.tournamentGoals > 0 && row.matchGoals > 0 ? (
                      <span className="ml-2 text-xs text-slate-500">
                        {row.matchGoals} friendly · {row.tournamentGoals} tournament
                      </span>
                    ) : row.tournamentGoals > 0 ? (
                      <span className="ml-2 text-xs text-slate-500">tournament</span>
                    ) : null}
                  </span>
                  <span className="text-lg font-semibold text-emerald-200 tabular-nums">{row.goals}</span>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="panel overflow-x-auto p-5">
          <h2 className="text-lg font-semibold">Players</h2>
          <p className="mt-1 text-xs text-slate-500">
            Friendly matches with a final score. Played = said “going”, was picked for a side, or scored. Attendance
            counts games since they joined the group.
          </p>
          {table.length === 0 ? (
            <p className="mt-3 text-sm text-slate-400">Nobody has played a finished friendly yet.</p>
          ) : (
            <table className="mt-3 w-full min-w-[30rem] text-sm">
              <thead className="text-xs text-slate-500">
                <tr className="text-right">
                  <th className="py-2 text-left font-medium">Player</th>
                  <th className="font-medium" title="Played">
                    P
                  </th>
                  <th className="font-medium" title="Won">
                    W
                  </th>
                  <th className="font-medium" title="Drawn">
                    D
                  </th>
                  <th className="font-medium" title="Lost">
                    L
                  </th>
                  <th className="font-medium" title="Goals (all games)">
                    Goals
                  </th>
                  <th className="pr-1 font-medium">Attend.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {table.map((row) => (
                  <tr key={row.userId} className="text-right tabular-nums">
                    <td className={`py-2.5 text-left ${row.userId === viewer.id ? "font-semibold text-emerald-200" : ""}`}>
                      {memberName(row.userId)}
                    </td>
                    <td>{row.played}</td>
                    <td>{row.won}</td>
                    <td>{row.drawn}</td>
                    <td>{row.lost}</td>
                    <td className="font-semibold">{row.goals}</td>
                    <td className="pr-1 text-slate-300">{percent(row.attendance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>

      {teamRows.length > 0 ? (
        <section className="panel overflow-x-auto p-5">
          <h2 className="text-lg font-semibold">Teams</h2>
          <p className="mt-1 text-xs text-slate-500">Team-vs-team friendlies and tournament games.</p>
          <table className="mt-3 w-full min-w-[28rem] text-sm">
            <thead className="text-xs text-slate-500">
              <tr className="text-right">
                <th className="py-2 text-left font-medium">Team</th>
                <th className="font-medium">P</th>
                <th className="font-medium">W</th>
                <th className="font-medium">D</th>
                <th className="font-medium">L</th>
                <th className="font-medium">GF</th>
                <th className="font-medium">GA</th>
                <th className="pr-1 font-medium">GD</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {teamRows.map((row) => {
                const difference = row.goalsFor - row.goalsAgainst;
                return (
                  <tr key={row.teamId} className="text-right tabular-nums">
                    <td className="py-2.5 text-left">
                      <span className="flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: teamColor.get(row.teamId) }} />
                        {teamName(row.teamId)}
                      </span>
                    </td>
                    <td>{row.played}</td>
                    <td>{row.won}</td>
                    <td>{row.drawn}</td>
                    <td>{row.lost}</td>
                    <td>{row.goalsFor}</td>
                    <td>{row.goalsAgainst}</td>
                    <td className="pr-1">{difference > 0 ? `+${difference}` : difference}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      ) : null}

      {members.length > table.length ? (
        <p className="text-xs text-slate-500">
          {members.length - table.length} member{members.length - table.length === 1 ? " hasn't" : "s haven't"} played a
          finished game yet.
        </p>
      ) : null}
    </div>
  );
}

export default function StatsPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<SectionSkeleton />}>
      <StatsContent params={params} />
    </Suspense>
  );
}
