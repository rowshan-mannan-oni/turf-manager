import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { deleteTournament, recordFixtureResult, setTournamentStatus } from "@/app/actions/tournaments";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { LiveRefresh } from "@/components/live-refresh";
import { LocalTime } from "@/components/local-time";
import { LineSkeleton, SectionSkeleton } from "@/components/skeletons";
import { requireViewer } from "@/lib/auth";
import { DataLoadError, isUuid } from "@/lib/data";
import { computeStandings, knockoutRoundName } from "@/lib/fixtures";
import { createClient } from "@/lib/supabase/server";
import type { Team, Tournament, TournamentFixture } from "@/lib/types";

type Params = Promise<{ id: string }>;

const statusLabels: Record<Tournament["status"], string> = {
  draft: "Not started",
  scheduled: "Scheduled",
  in_progress: "In progress",
  completed: "Finished",
  cancelled: "Cancelled",
};

function ResultForm({
  fixture,
  isKnockout,
  teamName,
}: {
  fixture: TournamentFixture;
  isKnockout: boolean;
  teamName: (id: string | null) => string;
}) {
  return (
    <details className="mt-3">
      <summary className="cursor-pointer text-xs font-medium text-emerald-300">
        {fixture.status === "completed" ? "Edit result" : "Enter result"}
      </summary>
      <ActionForm action={recordFixtureResult} className="mt-3 flex flex-wrap items-end gap-2" resetOnSuccess={false}>
        <input type="hidden" name="fixtureId" value={fixture.id} />
        <label className="text-xs text-slate-400">
          {teamName(fixture.home_team_id)}
          <input
            className="form-input mt-1 w-16 px-2 py-2"
            type="number"
            name="homeScore"
            min={0}
            max={99}
            required
            defaultValue={fixture.home_score ?? ""}
          />
        </label>
        <label className="text-xs text-slate-400">
          {teamName(fixture.away_team_id)}
          <input
            className="form-input mt-1 w-16 px-2 py-2"
            type="number"
            name="awayScore"
            min={0}
            max={99}
            required
            defaultValue={fixture.away_score ?? ""}
          />
        </label>
        {isKnockout ? (
          <label className="text-xs text-slate-400">
            If drawn, winner on penalties
            <select className="form-input mt-1 px-2 py-2" name="penaltyWinnerId" defaultValue={fixture.winner_team_id ?? ""}>
              <option value="">n/a</option>
              <option value={fixture.home_team_id ?? ""}>{teamName(fixture.home_team_id)}</option>
              <option value={fixture.away_team_id ?? ""}>{teamName(fixture.away_team_id)}</option>
            </select>
          </label>
        ) : null}
        <SubmitButton className="btn-primary px-4 py-2" pendingText="…">
          Save
        </SubmitButton>
      </ActionForm>
    </details>
  );
}

function FixtureCard({
  fixture,
  canRecord,
  isKnockout,
  teamName,
  teamColor,
}: {
  fixture: TournamentFixture;
  canRecord: boolean;
  isKnockout: boolean;
  teamName: (id: string | null) => string;
  teamColor: (id: string | null) => string | undefined;
}) {
  const done = fixture.status === "completed";
  const row = (teamId: string | null, score: number | null) => {
    const won = done && fixture.winner_team_id === teamId;
    const lost = done && fixture.winner_team_id && fixture.winner_team_id !== teamId;
    return (
      <div className={`flex items-center justify-between gap-3 ${lost ? "text-slate-500" : ""}`}>
        <span className="flex min-w-0 items-center gap-2">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: teamColor(teamId) ?? "#475569" }} />
          <span className={`truncate ${won ? "font-semibold text-emerald-200" : ""}`}>
            {teamId ? teamName(teamId) : fixture.status === "bye" ? "Bye" : "TBD"}
          </span>
        </span>
        <strong className="tabular-nums">{score ?? "–"}</strong>
      </div>
    );
  };

  return (
    <article className="rounded-2xl bg-white/[0.05] p-4">
      <div className="space-y-2 text-sm">
        {row(fixture.home_team_id, fixture.home_score)}
        {row(fixture.away_team_id, fixture.away_score)}
      </div>
      {fixture.status === "bye" ? (
        <p className="mt-2 text-xs text-slate-500">Bye: {teamName(fixture.winner_team_id)} advances</p>
      ) : done && fixture.home_score === fixture.away_score && fixture.winner_team_id ? (
        <p className="mt-2 text-xs text-slate-500">{teamName(fixture.winner_team_id)} won on penalties</p>
      ) : null}
      {canRecord && fixture.home_team_id && fixture.away_team_id && fixture.status !== "bye" ? (
        <ResultForm fixture={fixture} isKnockout={isKnockout} teamName={teamName} />
      ) : null}
    </article>
  );
}

async function TournamentContent({ params }: { params: Params }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const viewer = await requireViewer();
  const supabase = await createClient();

  const [tournamentResult, fixturesResult, teamsResult] = await Promise.all([
    supabase
      .from("tournaments")
      .select("id,name,format,match_size,organizer_id,status,starts_at,created_at,tournament_groups(group_id,groups(name))")
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("tournament_fixtures")
      .select("id,tournament_id,round_number,fixture_number,home_team_id,away_team_id,home_score,away_score,winner_team_id,status")
      .eq("tournament_id", id)
      .order("round_number")
      .order("fixture_number"),
    supabase.from("tournament_teams").select("seed,teams(id,group_id,name,color,captain_id)").eq("tournament_id", id).order("seed"),
  ]);

  if (tournamentResult.error || fixturesResult.error || teamsResult.error) {
    throw new DataLoadError(tournamentResult.error?.message ?? fixturesResult.error?.message ?? teamsResult.error?.message);
  }
  if (!tournamentResult.data) notFound();

  const tournament = tournamentResult.data as unknown as Tournament & {
    tournament_groups: { group_id: string; groups: { name: string } | null }[];
  };
  const fixtures = fixturesResult.data as TournamentFixture[];
  const teams = (teamsResult.data as unknown as { teams: Team | null }[])
    .map((row) => row.teams)
    .filter((team): team is Team => Boolean(team));
  const homeGroup = tournament.tournament_groups[0];

  let isGroupAdmin = false;
  if (homeGroup && tournament.organizer_id !== viewer.id) {
    const { data } = await supabase
      .from("group_members")
      .select("role")
      .eq("group_id", homeGroup.group_id)
      .eq("user_id", viewer.id)
      .maybeSingle();
    isGroupAdmin = data?.role === "admin";
  }
  const canManage = tournament.organizer_id === viewer.id || isGroupAdmin;
  const canRecord = canManage && tournament.status !== "cancelled";

  const teamById = new Map(teams.map((team) => [team.id, team]));
  const teamName = (teamId: string | null) => (teamId ? (teamById.get(teamId)?.name ?? "Removed team") : "TBD");
  const teamColor = (teamId: string | null) => (teamId ? teamById.get(teamId)?.color : undefined);
  const isKnockout = tournament.format === "knockout";
  const rounds = [...new Set(fixtures.map((fixture) => fixture.round_number))];
  const totalRounds = rounds.length;
  const played = fixtures.filter((fixture) => fixture.status === "completed").length;
  const playable = fixtures.filter((fixture) => fixture.status !== "bye").length;
  const standings = isKnockout ? [] : computeStandings(teams.map((team) => team.id), fixtures, (teamId) => teamName(teamId));
  const finalFixture = isKnockout ? fixtures.find((fixture) => fixture.round_number === totalRounds) : undefined;
  const champion =
    tournament.status === "completed"
      ? isKnockout
        ? finalFixture?.winner_team_id
        : standings[0]?.teamId
      : null;

  return (
    <div className="space-y-8">
      <LiveRefresh
        channel={`tournament:${id}`}
        subscriptions={[{ table: "tournament_fixtures", filter: `tournament_id=eq.${id}` }]}
      />
      <div>
        <Link
          href={homeGroup ? `/groups/${homeGroup.group_id}/tournaments` : "/dashboard"}
          className="text-sm text-slate-400 hover:text-emerald-300"
        >
          ← {homeGroup?.groups?.name ?? "Dashboard"}
        </Link>
        <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{tournament.name}</h1>
              <span className="rounded-full bg-emerald-300/10 px-3 py-1 text-xs font-medium text-emerald-300">
                {statusLabels[tournament.status]}
              </span>
            </div>
            <p className="mt-2 text-sm text-slate-400">
              {isKnockout ? "Knockout" : "League"} · {tournament.match_size}-a-side · {teams.length} teams · {played}/
              {playable} played
              {tournament.starts_at ? (
                <>
                  {" "}
                  · Starts <LocalTime iso={tournament.starts_at} />
                </>
              ) : null}
            </p>
          </div>
          {canManage ? (
            <div className="flex flex-wrap gap-2">
              {tournament.status !== "completed" ? (
                <ActionForm
                  action={setTournamentStatus}
                  confirmMessage={tournament.status === "cancelled" ? undefined : "Cancel this tournament?"}
                >
                  <input type="hidden" name="tournamentId" value={id} />
                  <input type="hidden" name="status" value={tournament.status === "cancelled" ? "in_progress" : "cancelled"} />
                  <SubmitButton className="btn-secondary" pendingText="…">
                    {tournament.status === "cancelled" ? "Resume" : "Cancel"}
                  </SubmitButton>
                </ActionForm>
              ) : null}
              <ActionForm action={deleteTournament} confirmMessage="Delete this tournament and all its results?">
                <input type="hidden" name="tournamentId" value={id} />
                <input type="hidden" name="groupId" value={homeGroup?.group_id ?? ""} />
                <SubmitButton className="btn-ghost text-red-300" pendingText="Deleting…">
                  Delete
                </SubmitButton>
              </ActionForm>
            </div>
          ) : null}
        </div>
      </div>

      {champion ? (
        <section className="panel border-amber-300/30 bg-amber-300/[0.06] p-6 text-center">
          <p className="text-sm font-semibold tracking-widest text-amber-200 uppercase">Champions</p>
          <p className="mt-2 text-3xl font-semibold">🏆 {teamName(champion)}</p>
        </section>
      ) : null}

      {!isKnockout && standings.length > 0 ? (
        <section className="panel overflow-x-auto p-5">
          <h2 className="mb-3 text-lg font-semibold">Table</h2>
          <table className="w-full min-w-[28rem] text-sm">
            <thead className="text-xs text-slate-500">
              <tr className="text-right">
                <th className="py-2 text-left font-medium">#</th>
                <th className="py-2 text-left font-medium">Team</th>
                <th className="font-medium">P</th>
                <th className="font-medium">W</th>
                <th className="font-medium">D</th>
                <th className="font-medium">L</th>
                <th className="font-medium">GD</th>
                <th className="pr-1 font-medium">Pts</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {standings.map((row, index) => (
                <tr key={row.teamId} className="text-right tabular-nums">
                  <td className="py-2.5 text-left text-slate-500">{index + 1}</td>
                  <td className="py-2.5 text-left">
                    <span className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: teamColor(row.teamId) }} />
                      {teamName(row.teamId)}
                    </span>
                  </td>
                  <td>{row.played}</td>
                  <td>{row.won}</td>
                  <td>{row.drawn}</td>
                  <td>{row.lost}</td>
                  <td>{row.goalDifference > 0 ? `+${row.goalDifference}` : row.goalDifference}</td>
                  <td className="pr-1 font-semibold text-emerald-200">{row.points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      {fixtures.length === 0 ? (
        <section className="panel p-8 text-center text-slate-400">No fixtures generated yet.</section>
      ) : (
        <div className={isKnockout ? "flex gap-4 overflow-x-auto pb-2" : "grid gap-6 md:grid-cols-2 lg:grid-cols-3"}>
          {rounds.map((round) => (
            <section key={round} className={`panel p-5 ${isKnockout ? "w-72 shrink-0" : ""}`}>
              <h2 className="text-lg font-semibold">
                {isKnockout ? knockoutRoundName(round, totalRounds) : `Round ${round}`}
              </h2>
              <div className={`mt-4 ${isKnockout ? "flex flex-col justify-around gap-3" : "space-y-3"}`}>
                {fixtures
                  .filter((fixture) => fixture.round_number === round)
                  .map((fixture) => (
                    <FixtureCard
                      key={fixture.id}
                      fixture={fixture}
                      canRecord={canRecord}
                      isKnockout={isKnockout}
                      teamName={teamName}
                      teamColor={teamColor}
                    />
                  ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

export default function TournamentPage({ params }: { params: Params }) {
  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          <LineSkeleton className="h-10 w-72" />
          <SectionSkeleton />
        </div>
      }
    >
      <TournamentContent params={params} />
    </Suspense>
  );
}
