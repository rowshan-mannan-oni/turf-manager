export type MatchSize = 5 | 7 | 11;

export type Group = {
  id: string;
  name: string;
  invite_code: string;
  created_by: string;
  created_at: string;
};

export type Profile = {
  id: string;
  display_name: string;
  avatar_url: string | null;
  phone?: string | null;
};

export type GroupRole = "member" | "admin";

export type MemberView = {
  user_id: string;
  role: GroupRole;
  displayName: string;
  avatarUrl: string | null;
};

export type Team = {
  id: string;
  group_id: string;
  name: string;
  color: string;
  captain_id: string;
};

export type TeamMember = {
  team_id: string;
  user_id: string;
  role: "captain" | "player";
};

export type RsvpResponse = "going" | "maybe" | "not_going";

export type MatchRsvp = {
  match_id?: string;
  user_id: string;
  response: RsvpResponse;
};

export type Match = {
  id: string;
  group_id: string;
  title: string;
  match_size: MatchSize;
  scheduled_at: string;
  location: string;
  duration_minutes: number;
  created_by: string;
  status: "scheduled" | "completed" | "cancelled";
  home_team_id: string | null;
  away_team_id: string | null;
  turf_id: string | null;
  home_score: number | null;
  away_score: number | null;
  pickup_teams: { home: string[]; away: string[] } | null;
};

export type GoalEntry = { scorer_id: string; side: "home" | "away"; goals: number };

export type MatchWithRsvps = Match & { match_rsvps: MatchRsvp[]; goals?: GoalEntry[] };

export type Notice = {
  id: string;
  group_id: string;
  title: string;
  body: string;
  author_id: string;
  created_at: string;
};

export type TournamentFormat = "round_robin" | "knockout" | "group_knockout";

export type Tournament = {
  id: string;
  name: string;
  format: TournamentFormat;
  match_size: MatchSize;
  organizer_id: string;
  status: "draft" | "scheduled" | "in_progress" | "completed" | "cancelled";
  starts_at: string | null;
  created_at: string;
};

export type TournamentFixture = {
  id: string;
  tournament_id: string;
  round_number: number;
  fixture_number: number;
  home_team_id: string | null;
  away_team_id: string | null;
  home_score: number | null;
  away_score: number | null;
  winner_team_id: string | null;
  scheduled_at: string | null;
  status: "pending" | "scheduled" | "completed" | "bye";
  goals?: GoalEntry[];
};

export type Turf = {
  id: string;
  group_id: string | null;
  name: string;
  location: string;
  notes: string | null;
  cost_per_hour: number | null;
  created_by: string;
};

export type TurfBooking = {
  id: string;
  turf_id: string;
  match_id: string | null;
  booked_by: string;
  starts_at: string;
  ends_at: string;
  status: "reserved" | "cancelled";
  notes: string | null;
};

export type ChatMessage = {
  id: string;
  group_id: string;
  team_id: string | null;
  author_id: string;
  body: string;
  created_at: string;
};

export type AppNotification = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  data: { invitation_id?: string; team_id?: string; [key: string]: unknown };
  read_at: string | null;
  created_at: string;
};

export type ActionResult = { ok: boolean; message: string } | null;
