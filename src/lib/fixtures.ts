/**
 * Pure tournament logic: fixture generation and standings. No I/O, so it is
 * safe to run on the server or the client and easy to test.
 */

export type GeneratedFixture = {
  round_number: number;
  fixture_number: number;
  home_team_id: string | null;
  away_team_id: string | null;
  winner_team_id: string | null;
  status: "pending" | "bye";
};

export type FixtureResult = {
  home_team_id: string | null;
  away_team_id: string | null;
  home_score: number | null;
  away_score: number | null;
  status: string;
};

export type StandingRow = {
  teamId: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
  points: number;
};

/** Fisher–Yates shuffle: a fair "draw" for seeding. Returns a new array. */
export function shuffle<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [result[index], result[swap]] = [result[swap], result[index]];
  }
  return result;
}

/** Circle-method round robin: every team plays every other team once. */
export function makeRoundRobinFixtures(teamIds: readonly string[]): GeneratedFixture[] {
  const teams: (string | null)[] = [...teamIds];
  if (teams.length % 2 === 1) teams.push(null);

  const fixtures: GeneratedFixture[] = [];
  const rounds = teams.length - 1;
  const half = teams.length / 2;

  for (let round = 0; round < rounds; round += 1) {
    let fixtureNumber = 1;
    for (let slot = 0; slot < half; slot += 1) {
      const first = teams[slot];
      const second = teams[teams.length - 1 - slot];
      if (!first || !second) continue;
      // Alternate home/away so the fixed team is not always at home.
      const flip = round % 2 === 1;
      fixtures.push({
        round_number: round + 1,
        fixture_number: fixtureNumber,
        home_team_id: flip ? second : first,
        away_team_id: flip ? first : second,
        winner_team_id: null,
        status: "pending",
      });
      fixtureNumber += 1;
    }
    const [fixed, ...rotating] = teams;
    rotating.unshift(rotating.pop() ?? null);
    teams.splice(0, teams.length, fixed, ...rotating);
  }

  return fixtures;
}

/** Standard bracket order so seed 1 and seed 2 can only meet in the final. */
function bracketOrder(size: number): number[] {
  let order = [1, 2];
  while (order.length < size) {
    const total = order.length * 2 + 1;
    order = order.flatMap((seed) => [seed, total - seed]);
  }
  return order;
}

/**
 * Single-elimination bracket. Pads to the next power of two with byes, which
 * go to the top seeds; bye winners are placed straight into round two. Later
 * rounds are created empty and filled as results are recorded.
 */
export function makeKnockoutFixtures(teamIds: readonly string[]): GeneratedFixture[] {
  if (teamIds.length < 2) return [];

  let size = 2;
  while (size < teamIds.length) size *= 2;
  const totalRounds = Math.log2(size);
  const order = bracketOrder(size);
  const fixtures: GeneratedFixture[] = [];

  for (let round = 1; round <= totalRounds; round += 1) {
    const count = size / 2 ** round;
    for (let number = 1; number <= count; number += 1) {
      fixtures.push({
        round_number: round,
        fixture_number: number,
        home_team_id: null,
        away_team_id: null,
        winner_team_id: null,
        status: "pending",
      });
    }
  }

  const find = (round: number, number: number) =>
    fixtures.find((fixture) => fixture.round_number === round && fixture.fixture_number === number)!;

  for (let index = 0; index < size / 2; index += 1) {
    const fixture = find(1, index + 1);
    const home = teamIds[order[index * 2] - 1] ?? null;
    const away = teamIds[order[index * 2 + 1] - 1] ?? null;
    fixture.home_team_id = home;
    fixture.away_team_id = away;

    if (!home || !away) {
      const advancing = home ?? away;
      fixture.status = "bye";
      fixture.winner_team_id = advancing;
      if (totalRounds > 1) {
        const next = find(2, Math.ceil((index + 1) / 2));
        if ((index + 1) % 2 === 1) next.home_team_id = advancing;
        else next.away_team_id = advancing;
      }
    }
  }

  return fixtures;
}

/** League table: 3 points for a win, 1 for a draw. */
export function computeStandings(
  teamIds: readonly string[],
  fixtures: readonly FixtureResult[],
  teamName: (id: string) => string = (id) => id,
): StandingRow[] {
  const rows = new Map<string, StandingRow>(
    teamIds.map((teamId) => [
      teamId,
      {
        teamId,
        played: 0,
        won: 0,
        drawn: 0,
        lost: 0,
        goalsFor: 0,
        goalsAgainst: 0,
        goalDifference: 0,
        points: 0,
      },
    ]),
  );

  for (const fixture of fixtures) {
    if (
      fixture.status !== "completed" ||
      fixture.home_score === null ||
      fixture.away_score === null ||
      !fixture.home_team_id ||
      !fixture.away_team_id
    ) {
      continue;
    }
    const home = rows.get(fixture.home_team_id);
    const away = rows.get(fixture.away_team_id);
    if (!home || !away) continue;

    home.played += 1;
    away.played += 1;
    home.goalsFor += fixture.home_score;
    home.goalsAgainst += fixture.away_score;
    away.goalsFor += fixture.away_score;
    away.goalsAgainst += fixture.home_score;

    if (fixture.home_score > fixture.away_score) {
      home.won += 1;
      away.lost += 1;
      home.points += 3;
    } else if (fixture.home_score < fixture.away_score) {
      away.won += 1;
      home.lost += 1;
      away.points += 3;
    } else {
      home.drawn += 1;
      away.drawn += 1;
      home.points += 1;
      away.points += 1;
    }
  }

  return [...rows.values()]
    .map((row) => ({ ...row, goalDifference: row.goalsFor - row.goalsAgainst }))
    .sort(
      (a, b) =>
        b.points - a.points ||
        b.goalDifference - a.goalDifference ||
        b.goalsFor - a.goalsFor ||
        teamName(a.teamId).localeCompare(teamName(b.teamId)),
    );
}

export function knockoutRoundName(round: number, totalRounds: number): string {
  const fromEnd = totalRounds - round;
  if (fromEnd === 0) return "Final";
  if (fromEnd === 1) return "Semi-finals";
  if (fromEnd === 2) return "Quarter-finals";
  return `Round of ${2 ** (fromEnd + 1)}`;
}
