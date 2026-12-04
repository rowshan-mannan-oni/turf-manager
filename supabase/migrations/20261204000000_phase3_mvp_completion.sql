-- Phase 3: MVP completion.
-- Run after the Phase 0, Phase 1, and Phase 2 migrations.
--
-- Adds: atomic tournament creation (fixes an RLS bug), result recording with
-- automatic knockout advancement, friendly-match scores/teams/pick-up splits,
-- group-scoped turfs with race-free booking conflicts, notice read receipts,
-- realtime group chat, and profile foreign keys so the app can load names in
-- the same query as the rows that reference them.

-- ---------------------------------------------------------------------------
-- 1. Profiles: backfill and foreign keys for single-query embedding.
-- ---------------------------------------------------------------------------

insert into public.profiles (id, display_name)
select
  u.id,
  left(
    coalesce(
      nullif(u.raw_user_meta_data ->> 'display_name', ''),
      nullif(split_part(u.email, '@', 1), ''),
      'Player'
    ),
    80
  )
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id);

alter table public.group_members
  add constraint group_members_profile_fkey
  foreign key (user_id) references public.profiles (id) on delete cascade;

alter table public.team_members
  add constraint team_members_profile_fkey
  foreign key (user_id) references public.profiles (id) on delete cascade;

alter table public.notices
  add constraint notices_author_profile_fkey
  foreign key (author_id) references public.profiles (id) on delete cascade;

alter table public.match_rsvps
  add constraint match_rsvps_profile_fkey
  foreign key (user_id) references public.profiles (id) on delete cascade;

alter table public.team_invitations
  add constraint team_invitations_profile_fkey
  foreign key (invited_user_id) references public.profiles (id) on delete cascade;

create index if not exists team_invitations_team_idx
  on public.team_invitations (team_id, status);

-- ---------------------------------------------------------------------------
-- 2. Shared helpers.
-- ---------------------------------------------------------------------------

create or replace function public.team_in_group(target_team_id uuid, target_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select target_team_id is null or exists (
    select 1 from public.teams
    where id = target_team_id and group_id = target_group_id
  );
$$;

-- ---------------------------------------------------------------------------
-- 3. Turfs become group-scoped, with a cost per hour.
-- ---------------------------------------------------------------------------

alter table public.turfs
  add column if not exists group_id uuid references public.groups (id) on delete cascade,
  add column if not exists cost_per_hour numeric(10, 2);

alter table public.turfs
  add constraint turf_cost_valid check (cost_per_hour is null or cost_per_hour >= 0),
  add constraint turf_notes_length check (notes is null or char_length(notes) <= 500);

create index if not exists turfs_group_idx on public.turfs (group_id);
create index if not exists turf_bookings_group_time_idx on public.turf_bookings (group_id, starts_at);

create or replace function public.turf_in_group(target_turf_id uuid, target_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select target_turf_id is null or exists (
    select 1 from public.turfs
    where id = target_turf_id and group_id = target_group_id
  );
$$;

drop policy if exists "Group members can view turfs" on public.turfs;
drop policy if exists "Users can create turfs" on public.turfs;
drop policy if exists "Turf creators can update turfs" on public.turfs;

create policy "Group members can view turfs"
  on public.turfs for select to authenticated
  using (
    (group_id is not null and public.is_group_member(group_id))
    or created_by = (select auth.uid())
  );

create policy "Group members can add turfs"
  on public.turfs for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and group_id is not null
    and public.is_group_member(group_id)
  );

create policy "Turf creators and admins can update turfs"
  on public.turfs for update to authenticated
  using (created_by = (select auth.uid()) or public.is_group_admin(group_id))
  with check (group_id is not null and public.is_group_member(group_id));

create policy "Turf creators and admins can delete turfs"
  on public.turfs for delete to authenticated
  using (created_by = (select auth.uid()) or public.is_group_admin(group_id));

drop policy if exists "Group members can create turf bookings" on public.turf_bookings;

create policy "Group members can create turf bookings"
  on public.turf_bookings for insert to authenticated
  with check (
    public.is_group_member(group_id)
    and booked_by = (select auth.uid())
    and public.turf_in_group(turf_id, group_id)
  );

-- Serialize bookings per turf so two simultaneous requests cannot both pass
-- the overlap check.
create or replace function public.reject_turf_booking_conflict()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext(new.turf_id::text));
  if new.status = 'reserved' and public.has_booking_conflict(
    new.turf_id, new.starts_at, new.ends_at, new.id
  ) then
    raise exception 'TURF_CONFLICT: This turf is already booked during that time';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Friendly matches: optional fixed teams, turf link, pick-up split.
-- ---------------------------------------------------------------------------

alter table public.matches
  add column if not exists home_team_id uuid references public.teams (id) on delete set null,
  add column if not exists away_team_id uuid references public.teams (id) on delete set null,
  add column if not exists turf_id uuid references public.turfs (id) on delete set null,
  add column if not exists pickup_teams jsonb;

alter table public.matches
  add constraint match_teams_distinct check (
    home_team_id is null or away_team_id is null or home_team_id <> away_team_id
  ),
  add constraint match_scores_upper check (
    (home_score is null or home_score <= 99) and (away_score is null or away_score <= 99)
  );

drop policy if exists "Group members can create matches" on public.matches;
drop policy if exists "Match creators and admins can update matches" on public.matches;

create policy "Group members can create matches"
  on public.matches for insert to authenticated
  with check (
    public.is_group_member(group_id)
    and created_by = (select auth.uid())
    and public.team_in_group(home_team_id, group_id)
    and public.team_in_group(away_team_id, group_id)
    and public.turf_in_group(turf_id, group_id)
  );

create policy "Match creators and admins can update matches"
  on public.matches for update to authenticated
  using (created_by = (select auth.uid()) or public.is_group_admin(group_id))
  with check (
    public.is_group_member(group_id)
    and (created_by = (select auth.uid()) or public.is_group_admin(group_id))
    and public.team_in_group(home_team_id, group_id)
    and public.team_in_group(away_team_id, group_id)
    and public.turf_in_group(turf_id, group_id)
  );

-- Match creators, group admins, and captains of either fixed team.
create or replace function public.can_manage_match(target_match_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.matches m
    where m.id = target_match_id
      and (
        m.created_by = (select auth.uid())
        or public.is_group_admin(m.group_id)
        or exists (
          select 1 from public.teams t
          where t.id in (m.home_team_id, m.away_team_id)
            and t.captain_id = (select auth.uid())
        )
      )
  );
$$;

create or replace function public.create_match(
  target_group_id uuid,
  match_title text,
  match_size_value integer,
  match_scheduled_at timestamptz,
  match_location text,
  match_duration integer,
  home_team uuid default null,
  away_team uuid default null,
  target_turf_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_match_id uuid;
  turf_record public.turfs%rowtype;
  final_location text := nullif(trim(coalesce(match_location, '')), '');
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required';
  end if;

  if not public.is_group_member(target_group_id) then
    raise exception 'You are not a member of this group';
  end if;

  if not public.team_in_group(home_team, target_group_id)
    or not public.team_in_group(away_team, target_group_id) then
    raise exception 'Teams must belong to this group';
  end if;

  if target_turf_id is not null then
    select * into turf_record from public.turfs
    where id = target_turf_id and group_id = target_group_id;
    if not found then
      raise exception 'Turf must belong to this group';
    end if;
    final_location := coalesce(final_location, left(turf_record.name || ' · ' || turf_record.location, 120));
  end if;

  if final_location is null then
    raise exception 'A location is required';
  end if;

  insert into public.matches (
    group_id, title, match_size, scheduled_at, location, duration_minutes,
    created_by, home_team_id, away_team_id, turf_id
  )
  values (
    target_group_id, trim(match_title), match_size_value, match_scheduled_at,
    final_location, match_duration, (select auth.uid()), home_team, away_team,
    target_turf_id
  )
  returning id into new_match_id;

  if target_turf_id is not null then
    -- The booking trigger raises TURF_CONFLICT, rolling back the match too.
    insert into public.turf_bookings (
      turf_id, group_id, match_id, booked_by, starts_at, ends_at
    )
    values (
      target_turf_id, target_group_id, new_match_id, (select auth.uid()),
      match_scheduled_at, match_scheduled_at + make_interval(mins => match_duration)
    );
  end if;

  return new_match_id;
end;
$$;

create or replace function public.record_match_score(
  target_match_id uuid,
  new_home_score integer,
  new_away_score integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.can_manage_match(target_match_id) then
    raise exception 'Only the match creator, a captain, or a group admin can record the score';
  end if;

  if new_home_score is null or new_away_score is null
    or new_home_score not between 0 and 99
    or new_away_score not between 0 and 99 then
    raise exception 'Scores must be between 0 and 99';
  end if;

  update public.matches
  set home_score = new_home_score,
      away_score = new_away_score,
      status = 'completed'
  where id = target_match_id;
end;
$$;

create or replace function public.set_match_status(
  target_match_id uuid,
  new_status text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.can_manage_match(target_match_id) then
    raise exception 'Only the match creator, a captain, or a group admin can change this match';
  end if;

  if new_status not in ('scheduled', 'cancelled') then
    raise exception 'Invalid match status';
  end if;

  update public.matches
  set status = new_status,
      home_score = case when new_status = 'scheduled' then null else home_score end,
      away_score = case when new_status = 'scheduled' then null else away_score end
  where id = target_match_id;

  if new_status = 'cancelled' then
    update public.turf_bookings set status = 'cancelled'
    where match_id = target_match_id and status = 'reserved';
  end if;
end;
$$;

-- Randomly split everyone who RSVP'd "going" into two even sides.
create or replace function public.split_pickup_teams(target_match_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if not public.can_manage_match(target_match_id) then
    raise exception 'Only the match creator, a captain, or a group admin can split teams';
  end if;

  with going as (
    select user_id, row_number() over (order by random()) as position
    from public.match_rsvps
    where match_id = target_match_id and response = 'going'
  )
  select jsonb_build_object(
    'home', coalesce(jsonb_agg(user_id) filter (where position % 2 = 1), '[]'::jsonb),
    'away', coalesce(jsonb_agg(user_id) filter (where position % 2 = 0), '[]'::jsonb)
  )
  into result
  from going;

  update public.matches set pickup_teams = result where id = target_match_id;
  return result;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Tournaments: atomic creation and result recording.
-- ---------------------------------------------------------------------------

-- Creating a tournament with separate inserts failed: RLS hid the new row
-- from `insert ... returning` until it was linked to a group. This function
-- creates the tournament, its group link, teams, and fixtures in one step.
create or replace function public.create_tournament(
  target_group_id uuid,
  tournament_name text,
  tournament_format text,
  tournament_match_size integer,
  tournament_starts_at timestamptz,
  team_ids uuid[],
  fixtures jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_tournament_id uuid;
  distinct_team_count integer;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required';
  end if;

  if not public.is_group_member(target_group_id) then
    raise exception 'You are not a member of this group';
  end if;

  if tournament_format not in ('round_robin', 'knockout') then
    raise exception 'Unsupported tournament format';
  end if;

  select count(distinct t) into distinct_team_count from unnest(team_ids) as t;

  if distinct_team_count < 2 or distinct_team_count > 64
    or distinct_team_count <> cardinality(team_ids) then
    raise exception 'Choose between 2 and 64 different teams';
  end if;

  if (
    select count(*) from public.teams
    where id = any(team_ids) and group_id = target_group_id
  ) <> distinct_team_count then
    raise exception 'All teams must belong to this group';
  end if;

  if jsonb_typeof(fixtures) <> 'array' or jsonb_array_length(fixtures) = 0 then
    raise exception 'Fixtures are required';
  end if;

  if exists (
    select 1 from jsonb_array_elements(fixtures) f
    where (nullif(f ->> 'home_team_id', '') is not null
           and not ((f ->> 'home_team_id')::uuid = any(team_ids)))
       or (nullif(f ->> 'away_team_id', '') is not null
           and not ((f ->> 'away_team_id')::uuid = any(team_ids)))
       or (nullif(f ->> 'winner_team_id', '') is not null
           and not ((f ->> 'winner_team_id')::uuid = any(team_ids)))
  ) then
    raise exception 'Fixtures reference teams outside this tournament';
  end if;

  insert into public.tournaments (name, format, match_size, organizer_id, status, starts_at)
  values (
    trim(tournament_name),
    tournament_format,
    tournament_match_size,
    (select auth.uid()),
    case when tournament_starts_at is null then 'draft' else 'scheduled' end,
    tournament_starts_at
  )
  returning id into new_tournament_id;

  insert into public.tournament_groups (tournament_id, group_id)
  values (new_tournament_id, target_group_id);

  insert into public.tournament_teams (tournament_id, team_id, seed)
  select new_tournament_id, t.team_id, t.seed::integer
  from unnest(team_ids) with ordinality as t(team_id, seed);

  insert into public.tournament_fixtures (
    tournament_id, round_number, fixture_number, home_team_id, away_team_id,
    winner_team_id, status
  )
  select
    new_tournament_id,
    (f ->> 'round_number')::integer,
    (f ->> 'fixture_number')::integer,
    nullif(f ->> 'home_team_id', '')::uuid,
    nullif(f ->> 'away_team_id', '')::uuid,
    nullif(f ->> 'winner_team_id', '')::uuid,
    coalesce(nullif(f ->> 'status', ''), 'pending')
  from jsonb_array_elements(fixtures) f;

  return new_tournament_id;
end;
$$;

create or replace function public.record_fixture_result(
  target_fixture_id uuid,
  new_home_score integer,
  new_away_score integer,
  penalty_winner_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  fixture_record public.tournament_fixtures%rowtype;
  tournament_record public.tournaments%rowtype;
  next_fixture public.tournament_fixtures%rowtype;
  winner uuid;
  last_round integer;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required';
  end if;

  select * into fixture_record
  from public.tournament_fixtures
  where id = target_fixture_id
  for update;

  if not found then
    raise exception 'Fixture not found';
  end if;

  if not public.can_manage_tournament(fixture_record.tournament_id) then
    raise exception 'Only the organizer or a group admin can record results';
  end if;

  select * into tournament_record
  from public.tournaments
  where id = fixture_record.tournament_id
  for update;

  if tournament_record.status = 'cancelled' then
    raise exception 'This tournament is cancelled';
  end if;

  if fixture_record.status = 'bye' then
    raise exception 'A bye has no result to record';
  end if;

  if fixture_record.home_team_id is null or fixture_record.away_team_id is null then
    raise exception 'Both teams must be known before recording a result';
  end if;

  if new_home_score is null or new_away_score is null
    or new_home_score not between 0 and 99
    or new_away_score not between 0 and 99 then
    raise exception 'Scores must be between 0 and 99';
  end if;

  if new_home_score > new_away_score then
    winner := fixture_record.home_team_id;
  elsif new_away_score > new_home_score then
    winner := fixture_record.away_team_id;
  elsif tournament_record.format = 'knockout' then
    if penalty_winner_id is null
      or penalty_winner_id not in (fixture_record.home_team_id, fixture_record.away_team_id) then
      raise exception 'A knockout draw needs a winner, for example on penalties';
    end if;
    winner := penalty_winner_id;
  else
    winner := null;
  end if;

  if tournament_record.format = 'knockout' then
    select max(round_number) into last_round
    from public.tournament_fixtures
    where tournament_id = fixture_record.tournament_id;

    if fixture_record.round_number < last_round then
      select * into next_fixture
      from public.tournament_fixtures
      where tournament_id = fixture_record.tournament_id
        and round_number = fixture_record.round_number + 1
        and fixture_number = (fixture_record.fixture_number + 1) / 2
      for update;

      if found then
        if next_fixture.status = 'completed'
          and fixture_record.winner_team_id is distinct from winner then
          raise exception 'The next round is already played, so this winner can no longer change';
        end if;

        if fixture_record.fixture_number % 2 = 1 then
          update public.tournament_fixtures set home_team_id = winner where id = next_fixture.id;
        else
          update public.tournament_fixtures set away_team_id = winner where id = next_fixture.id;
        end if;
      end if;
    end if;
  end if;

  update public.tournament_fixtures
  set home_score = new_home_score,
      away_score = new_away_score,
      winner_team_id = winner,
      status = 'completed'
  where id = target_fixture_id;

  update public.tournaments
  set status = case
    when exists (
      select 1 from public.tournament_fixtures
      where tournament_id = tournament_record.id
        and status not in ('completed', 'bye')
    ) then 'in_progress'
    else 'completed'
  end
  where id = tournament_record.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5b. Team management: cancel invitations, transfer captaincy.
-- ---------------------------------------------------------------------------

create policy "Team managers can cancel invitations"
  on public.team_invitations for update to authenticated
  using (public.can_manage_team(team_id))
  with check (public.can_manage_team(team_id) and status = 'declined');

-- A plain UPDATE cannot do this: RLS re-checks the new row, in which the
-- current captain is no longer captain.
create or replace function public.transfer_captaincy(target_team_id uuid, new_captain_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_captain_id uuid;
begin
  if not public.can_manage_team(target_team_id) then
    raise exception 'Only the captain or a group admin can change the captain';
  end if;

  if not exists (
    select 1 from public.team_members
    where team_id = target_team_id and user_id = new_captain_id
  ) then
    raise exception 'The new captain must already be on the team';
  end if;

  select captain_id into old_captain_id from public.teams where id = target_team_id for update;

  update public.team_members set role = 'player'
  where team_id = target_team_id and user_id = old_captain_id;

  update public.team_members set role = 'captain'
  where team_id = target_team_id and user_id = new_captain_id;

  update public.teams set captain_id = new_captain_id where id = target_team_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Notice read receipts.
-- ---------------------------------------------------------------------------

create table if not exists public.notice_reads (
  notice_id uuid not null references public.notices (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (notice_id, user_id)
);

create index if not exists notice_reads_user_idx on public.notice_reads (user_id);

alter table public.notice_reads enable row level security;

create policy "Users can view their own notice reads"
  on public.notice_reads for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Users can mark visible notices as read"
  on public.notice_reads for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.notices n
      where n.id = notice_reads.notice_id
        and public.is_group_member(n.group_id)
    )
  );

create policy "Users can unmark their own notice reads"
  on public.notice_reads for delete to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 7. Group chat.
-- ---------------------------------------------------------------------------

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  author_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now(),
  constraint message_body_length check (char_length(trim(body)) between 1 and 1000)
);

create index if not exists messages_group_date_idx on public.messages (group_id, created_at desc);

alter table public.messages enable row level security;

create policy "Group members can read chat"
  on public.messages for select to authenticated
  using (public.is_group_member(group_id));

create policy "Group members can post in chat"
  on public.messages for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and public.is_group_member(group_id)
  );

create policy "Authors and admins can delete chat messages"
  on public.messages for delete to authenticated
  using (author_id = (select auth.uid()) or public.is_group_admin(group_id));

-- ---------------------------------------------------------------------------
-- 8. Realtime: chat messages, RSVPs, and tournament results update live.
-- ---------------------------------------------------------------------------

do $$
declare
  table_name text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach table_name in array array['messages', 'match_rsvps', 'matches', 'tournament_fixtures']
    loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = table_name
      ) then
        execute format('alter publication supabase_realtime add table public.%I', table_name);
      end if;
    end loop;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. Function privileges.
-- ---------------------------------------------------------------------------

revoke all on function public.create_match(uuid, text, integer, timestamptz, text, integer, uuid, uuid, uuid) from public;
revoke all on function public.record_match_score(uuid, integer, integer) from public;
revoke all on function public.set_match_status(uuid, text) from public;
revoke all on function public.split_pickup_teams(uuid) from public;
revoke all on function public.create_tournament(uuid, text, text, integer, timestamptz, uuid[], jsonb) from public;
revoke all on function public.record_fixture_result(uuid, integer, integer, uuid) from public;
revoke all on function public.transfer_captaincy(uuid, uuid) from public;
grant execute on function public.transfer_captaincy(uuid, uuid) to authenticated;

grant execute on function public.create_match(uuid, text, integer, timestamptz, text, integer, uuid, uuid, uuid) to authenticated;
grant execute on function public.record_match_score(uuid, integer, integer) to authenticated;
grant execute on function public.set_match_status(uuid, text) to authenticated;
grant execute on function public.split_pickup_teams(uuid) to authenticated;
grant execute on function public.create_tournament(uuid, text, text, integer, timestamptz, uuid[], jsonb) to authenticated;
grant execute on function public.record_fixture_result(uuid, integer, integer, uuid) to authenticated;
