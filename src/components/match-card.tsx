import {
  deleteMatch,
  recordMatchScore,
  setMatchStatus,
  splitPickupTeams,
} from "@/app/actions/matches";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { LocalTime } from "@/components/local-time";
import { RsvpButtons } from "@/components/rsvp-buttons";
import { ScoreFields, type ScorerOption } from "@/components/score-form";
import { ScorerLine } from "@/components/scorer-line";
import type { GroupContext } from "@/lib/data";
import type { MatchWithRsvps } from "@/lib/types";

type MatchCardProps = {
  match: MatchWithRsvps;
  context: GroupContext;
  /** Server render time, passed in so every card agrees on "now". */
  now: number;
  /** Team id → player ids; lists fixed-team players as possible scorers. */
  rosters?: Map<string, string[]>;
};

const statusStyles = {
  scheduled: "bg-emerald-300/10 text-emerald-300",
  completed: "bg-sky-300/10 text-sky-200",
  cancelled: "bg-red-300/10 text-red-200",
} as const;

export function MatchCard({ match, context, now, rosters }: MatchCardProps) {
  const { viewer, isAdmin, teams, members, memberName, teamName } = context;
  const fixedTeams = Boolean(match.home_team_id && match.away_team_id);
  const captainOfEither = teams.some(
    (team) => team.captain_id === viewer.id && (team.id === match.home_team_id || team.id === match.away_team_id),
  );
  const canManage = match.created_by === viewer.id || isAdmin || captainOfEither;
  const kickoff = new Date(match.scheduled_at).getTime();
  const started = kickoff <= now;
  const isOpen = match.status === "scheduled";

  const going = match.match_rsvps.filter((rsvp) => rsvp.response === "going");
  const maybe = match.match_rsvps.filter((rsvp) => rsvp.response === "maybe");
  const mine = match.match_rsvps.find((rsvp) => rsvp.user_id === viewer.id)?.response ?? null;
  const needed = match.match_size * 2;
  const sideLabels: [string, string] = fixedTeams
    ? [teamName(match.home_team_id), teamName(match.away_team_id)]
    : ["Bibs", "Skins"];
  const option = (userId: string): ScorerOption => ({ id: userId, name: memberName(userId) });
  const sidePlayers = (side: "home" | "away") => {
    if (fixedTeams) {
      const teamId = side === "home" ? match.home_team_id : match.away_team_id;
      return (rosters?.get(teamId ?? "") ?? []).map(option);
    }
    return (match.pickup_teams?.[side] ?? []).map(option);
  };
  // People who said they were going come first in the "add a scorer" list.
  const goingIds = new Set(going.map((rsvp) => rsvp.user_id));
  const everyone = [...members]
    .sort((a, b) => Number(goingIds.has(b.user_id)) - Number(goingIds.has(a.user_id)))
    .map((member) => option(member.user_id));

  return (
    <article className={`panel p-5 sm:p-6 ${match.status === "cancelled" ? "opacity-70" : ""}`}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xl font-semibold">{match.title}</h3>
            <span className="rounded-full bg-white/[0.06] px-2.5 py-0.5 text-xs text-slate-300">
              {match.match_size}-a-side
            </span>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${statusStyles[match.status]}`}>
              {match.status === "scheduled" && started ? "kicked off" : match.status}
            </span>
          </div>
          <p className="mt-2 text-sm text-slate-200">
            <LocalTime iso={match.scheduled_at} /> · {match.duration_minutes} min
          </p>
          <p className="mt-0.5 text-sm text-slate-400">{match.location}</p>
          {fixedTeams ? (
            <p className="mt-2 text-sm font-medium">
              {sideLabels[0]} <span className="text-slate-500">vs</span> {sideLabels[1]}
            </p>
          ) : null}
        </div>

        {match.status === "completed" && match.home_score !== null && match.away_score !== null ? (
          <div className="rounded-2xl bg-white/[0.06] px-4 py-3 text-center">
            <p className="text-xs text-slate-400">Final score</p>
            <p className="text-2xl font-semibold tabular-nums">
              {match.home_score} – {match.away_score}
            </p>
            <p className="text-xs text-slate-500">
              {sideLabels[0]} vs {sideLabels[1]}
            </p>
          </div>
        ) : null}
      </div>

      {match.status === "completed" && match.goals?.length ? (
        <div className="mt-3 grid gap-1 text-sm text-slate-300 sm:grid-cols-2">
          {(["home", "away"] as const).map((side, index) =>
            match.goals!.some((goal) => goal.side === side) ? (
              <p key={side}>
                <span className="text-slate-500">{sideLabels[index]}: </span>
                <ScorerLine goals={match.goals} side={side} name={memberName} />
              </p>
            ) : null,
          )}
        </div>
      ) : null}

      {isOpen ? (
        <div className="mt-5 border-t border-white/10 pt-4">
          <RsvpButtons
            matchId={match.id}
            response={mine}
            going={going.length}
            maybe={maybe.length}
            target={match.match_size}
          />
          {going.length > 0 && going.length < needed ? (
            <p className="mt-2 text-xs text-amber-200/80">Need {needed - going.length} more for a full game.</p>
          ) : null}
        </div>
      ) : null}

      {going.length > 0 || maybe.length > 0 ? (
        <details className="group mt-4">
          <summary className="cursor-pointer text-sm text-slate-400 hover:text-slate-200">
            Who&apos;s coming ({going.length})
          </summary>
          <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <p className="text-xs font-medium tracking-wider text-emerald-300 uppercase">Going</p>
              <ul className="mt-1 space-y-0.5 text-slate-200">
                {going.map((rsvp) => (
                  <li key={rsvp.user_id}>{memberName(rsvp.user_id)}</li>
                ))}
              </ul>
            </div>
            {maybe.length > 0 ? (
              <div>
                <p className="text-xs font-medium tracking-wider text-slate-400 uppercase">Maybe</p>
                <ul className="mt-1 space-y-0.5 text-slate-300">
                  {maybe.map((rsvp) => (
                    <li key={rsvp.user_id}>{memberName(rsvp.user_id)}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </details>
      ) : null}

      {!fixedTeams && match.pickup_teams && match.pickup_teams.home.length + match.pickup_teams.away.length > 0 ? (
        <div className="mt-4 grid gap-3 rounded-2xl bg-white/[0.04] p-4 text-sm sm:grid-cols-2">
          {(["home", "away"] as const).map((side, index) => (
            <div key={side}>
              <p className="text-xs font-medium tracking-wider text-slate-400 uppercase">
                {sideLabels[index]} ({match.pickup_teams![side].length})
              </p>
              <ul className="mt-1 space-y-0.5">
                {match.pickup_teams![side].map((userId) => (
                  <li key={userId}>{memberName(userId)}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : null}

      {canManage ? (
        <div className="mt-4 flex flex-wrap items-start gap-2 border-t border-white/10 pt-4">
          {isOpen && !fixedTeams && going.length >= 2 ? (
            <ActionForm action={splitPickupTeams} className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="matchId" value={match.id} />
              <SubmitButton className="btn-secondary" pendingText="Shuffling…">
                {match.pickup_teams ? "Reshuffle teams" : "Split into teams"}
              </SubmitButton>
            </ActionForm>
          ) : null}

          {match.status !== "cancelled" && started ? (
            <details className="basis-full">
              <summary className="btn-secondary cursor-pointer list-none">
                {match.status === "completed" ? "Edit score" : "Record final score"}
              </summary>
              <ActionForm action={recordMatchScore} className="mt-3 flex flex-wrap items-end gap-3" resetOnSuccess={false}>
                <input type="hidden" name="matchId" value={match.id} />
                <ScoreFields
                  labels={sideLabels}
                  candidates={{ home: sidePlayers("home"), away: sidePlayers("away") }}
                  everyone={everyone}
                  initialScore={[match.home_score, match.away_score]}
                  initialGoals={match.goals ?? []}
                />
                <p className="basis-full text-xs text-slate-500">
                  Tap + for each goal. Scorers are optional; they feed the group&apos;s stats.
                </p>
                <SubmitButton pendingText="Saving…">Save score</SubmitButton>
              </ActionForm>
            </details>
          ) : null}

          {match.status === "scheduled" ? (
            <ActionForm action={setMatchStatus} confirmMessage="Cancel this match? Any turf booking is released.">
              <input type="hidden" name="matchId" value={match.id} />
              <input type="hidden" name="status" value="cancelled" />
              <SubmitButton className="btn-ghost" pendingText="…">
                Cancel match
              </SubmitButton>
            </ActionForm>
          ) : match.status === "cancelled" ? (
            <ActionForm action={setMatchStatus}>
              <input type="hidden" name="matchId" value={match.id} />
              <input type="hidden" name="status" value="scheduled" />
              <SubmitButton className="btn-ghost" pendingText="…">
                Reopen
              </SubmitButton>
            </ActionForm>
          ) : null}

          {match.created_by === viewer.id || isAdmin ? (
            <ActionForm action={deleteMatch} confirmMessage="Delete this match and its RSVPs?">
              <input type="hidden" name="matchId" value={match.id} />
              <SubmitButton className="btn-ghost text-red-300" pendingText="…">
                Delete
              </SubmitButton>
            </ActionForm>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
