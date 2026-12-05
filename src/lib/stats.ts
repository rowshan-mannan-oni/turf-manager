/**
 * Player and team stats for a group, computed from finished games. Pure
 * functions with no I/O, so they are easy to test.
 */

type Side = "home" | "away";

export type StatsMatch = {
  id: string;
  scheduled_at: string;
  home_team_id: string | null;
  away_team_id: string | null;
  home_score: number | null;
  away_score: number | null;
  pickup_teams: { home: string[]; away: string[] } | null;
  match_rsvps: { user_id: string; response: string }[];
};

export type StatsFixture = {
  home_team_id: string | null;
  away_team_id: string | null;
  home_score: number | null;
  away_score: number | null;
};

export type StatsGoal = {
  scorer_id: string;
  goals: number;
  side: Side;
  match_id: string | null;
  fixture_id: string | null;
};

export type PlayerStats = {
  userId: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goals: number;
  matchGoals: number;
  tournamentGoals: number;
  /** Share of finished friendlies since joining that they played, or null. */
  attendance: number | null;
};

export type TeamStats = {
  teamId: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
};

type Result = "won" | "drawn" | "lost";

function resultFor(side: Side, home: number, away: number): Result {
  const mine = side === "home" ? home : away;
  const theirs = side === "home" ? away : home;
  return mine > theirs ? "won" : mine < theirs ? "lost" : "drawn";
}

/** Which side a player was on: pick-up split first, then fixed-team rosters. */
function sideOf(match: StatsMatch, userId: string, rosters: Map<string, string[]>, scoredFor?: Side): Side | null {
  if (match.pickup_teams?.home.includes(userId)) return "home";
  if (match.pickup_teams?.away.includes(userId)) return "away";
  const onHome = Boolean(match.home_team_id && rosters.get(match.home_team_id)?.includes(userId));
  const onAway = Boolean(match.away_team_id && rosters.get(match.away_team_id)?.includes(userId));
  if (onHome !== onAway) return onHome ? "home" : "away";
  return scoredFor ?? null;
}

export function computePlayerStats(
  members: { user_id: string; joined_at: string }[],
  matches: StatsMatch[],
  goals: StatsGoal[],
  rosters: Map<string, string[]>,
): PlayerStats[] {
  const finished = matches.filter((match) => match.home_score !== null && match.away_score !== null);
  const goalsByMatch = new Map<string, StatsGoal[]>();
  for (const goal of goals) {
    if (!goal.match_id) continue;
    goalsByMatch.set(goal.match_id, [...(goalsByMatch.get(goal.match_id) ?? []), goal]);
  }

  return members.map(({ user_id: userId, joined_at: joinedAt }) => {
    const row: PlayerStats = {
      userId,
      played: 0,
      won: 0,
      drawn: 0,
      lost: 0,
      goals: 0,
      matchGoals: 0,
      tournamentGoals: 0,
      attendance: null,
    };

    let eligible = 0;
    let attended = 0;
    for (const match of finished) {
      const scored = goalsByMatch.get(match.id)?.find((goal) => goal.scorer_id === userId);
      const inSplit = Boolean(match.pickup_teams?.home.includes(userId) || match.pickup_teams?.away.includes(userId));
      const going = match.match_rsvps.some((rsvp) => rsvp.user_id === userId && rsvp.response === "going");
      const played = going || inSplit || Boolean(scored);
      if (Date.parse(match.scheduled_at) >= Date.parse(joinedAt)) {
        eligible += 1;
        if (played) attended += 1;
      }
      if (!played) continue;

      row.played += 1;
      const side = sideOf(match, userId, rosters, scored?.side);
      if (side) row[resultFor(side, match.home_score!, match.away_score!)] += 1;
    }
    row.attendance = eligible > 0 ? attended / eligible : null;

    for (const goal of goals) {
      if (goal.scorer_id !== userId) continue;
      row.goals += goal.goals;
      if (goal.match_id) row.matchGoals += goal.goals;
      else row.tournamentGoals += goal.goals;
    }
    return row;
  });
}

export function computeTeamStats(teamIds: string[], matches: StatsMatch[], fixtures: StatsFixture[]): TeamStats[] {
  const rows = new Map<string, TeamStats>(
    teamIds.map((teamId) => [teamId, { teamId, played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0 }]),
  );
  const games: StatsFixture[] = [...matches, ...fixtures];
  for (const game of games) {
    if (game.home_score === null || game.away_score === null || !game.home_team_id || !game.away_team_id) continue;
    for (const side of ["home", "away"] as const) {
      const row = rows.get(side === "home" ? game.home_team_id : game.away_team_id);
      if (!row) continue;
      row.played += 1;
      row.goalsFor += side === "home" ? game.home_score : game.away_score;
      row.goalsAgainst += side === "home" ? game.away_score : game.home_score;
      row[resultFor(side, game.home_score, game.away_score)] += 1;
    }
  }
  return [...rows.values()];
}
