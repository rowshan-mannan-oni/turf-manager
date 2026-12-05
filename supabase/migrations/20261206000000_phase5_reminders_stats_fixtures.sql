-- Phase 5: goal scorers and player stats, editable and re-drawable fixtures,
-- match reminders, and phone push notifications.
-- Run after the Phase 4 migration.

-- ---------------------------------------------------------------------------
-- 0. Private settings (not exposed through the API).
-- ---------------------------------------------------------------------------

create schema if not exists private;
revoke all on schema private from public;

create table if not exists private.settings (
  key text primary key,
  value text not null
);

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on schema private from anon, authenticated;
    revoke all on all tables in schema private from anon, authenticated;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 1. Goal scorers.
-- ---------------------------------------------------------------------------

create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  match_id uuid references public.matches (id) on delete cascade,
  fixture_id uuid references public.tournament_fixtures (id) on delete cascade,
  scorer_id uuid not null references public.profiles (id) on delete cascade,
  side text not null,
  goals integer not null,
  created_at timestamptz not null default now(),
  constraint goal_subject check ((match_id is null) <> (fixture_id is null)),
  constraint goal_side check (side in ('home', 'away')),
  constraint goal_count check (goals between 1 and 99)
);

create unique index if not exists goals_match_scorer_idx
  on public.goals (match_id, scorer_id) where match_id is not null;
create unique index if not exists goals_fixture_scorer_idx
  on public.goals (fixture_id, scorer_id) where fixture_id is not null;
create index if not exists goals_group_idx on public.goals (group_id);

alter table public.goals enable row level security;

create policy "Group members can view goals"
  on public.goals for select to authenticated
  using (public.is_group_member(group_id));

-- Rows are written only by the score functions below.
revoke insert, update, delete on public.goals from anon, authenticated;

-- Replaces the scorers of one match or fixture. `scorers` is a JSON array of
-- {"user_id": uuid, "side": "home"|"away", "goals": 1-99}; null keeps the
-- existing scorers.
create or replace function public.replace_goals(
  target_group_id uuid,
  target_match_id uuid,
  target_fixture_id uuid,
  scorers jsonb,
  home_total integer,
  away_total integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  item jsonb;
  scorer uuid;
  amount integer;
  scorer_side text;
  scorer_ids uuid[] := '{}';
  sides text[] := '{}';
  amounts integer[] := '{}';
  home_sum integer := 0;
  away_sum integer := 0;
begin
  if scorers is null then
    return;
  end if;

  if jsonb_typeof(scorers) <> 'array' or jsonb_array_length(scorers) > 60 then
    raise exception 'Invalid list of scorers';
  end if;

  for item in select value from jsonb_array_elements(scorers) loop
    begin
      scorer := (item ->> 'user_id')::uuid;
      amount := (item ->> 'goals')::integer;
    exception when others then
      raise exception 'Invalid list of scorers';
    end;
    scorer_side := item ->> 'side';

    if scorer is null or amount is null or amount not between 1 and 99
      or scorer_side is null or scorer_side not in ('home', 'away') then
      raise exception 'Invalid list of scorers';
    end if;

    if scorer = any(scorer_ids) then
      raise exception 'Each player can only be listed once';
    end if;

    if not exists (
      select 1 from public.group_members
      where group_id = target_group_id and user_id = scorer
    ) then
      raise exception 'Scorers must be members of this group';
    end if;

    scorer_ids := scorer_ids || scorer;
    sides := sides || scorer_side;
    amounts := amounts || amount;
    if scorer_side = 'home' then
      home_sum := home_sum + amount;
    else
      away_sum := away_sum + amount;
    end if;
  end loop;

  if home_sum > home_total or away_sum > away_total then
    raise exception 'The scorers add up to more goals than the final score';
  end if;

  delete from public.goals
  where (target_match_id is not null and match_id = target_match_id)
     or (target_fixture_id is not null and fixture_id = target_fixture_id);

  insert into public.goals (group_id, match_id, fixture_id, scorer_id, side, goals)
  select target_group_id, target_match_id, target_fixture_id, s.scorer, s.side, s.amount
  from unnest(scorer_ids, sides, amounts) as s(scorer, side, amount);
end;
$$;

-- Friendly matches: score plus optional scorers.
drop function if exists public.record_match_score(uuid, integer, integer);

create or replace function public.record_match_score(
  target_match_id uuid,
  new_home_score integer,
  new_away_score integer,
  scorers jsonb default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  match_group uuid;
  match_status text;
begin
  if not public.can_manage_match(target_match_id) then
    raise exception 'Only the match creator, a captain, or a group admin can record the score';
  end if;

  if new_home_score is null or new_away_score is null
    or new_home_score not between 0 and 99
    or new_away_score not between 0 and 99 then
    raise exception 'Scores must be between 0 and 99';
  end if;

  select group_id, status into match_group, match_status
  from public.matches where id = target_match_id for update;

  if match_status = 'cancelled' then
    raise exception 'Reopen the match before recording a score';
  end if;

  update public.matches
  set home_score = new_home_score,
      away_score = new_away_score,
      status = 'completed'
  where id = target_match_id;

  perform public.replace_goals(
    match_group, target_match_id, null, scorers, new_home_score, new_away_score
  );
end;
$$;

-- Reopening a match clears its score, so clear its scorers too.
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

  if new_status = 'scheduled' then
    delete from public.goals where match_id = target_match_id;
  end if;

  if new_status = 'cancelled' then
    update public.turf_bookings set status = 'cancelled'
    where match_id = target_match_id and status = 'reserved';
  end if;
end;
$$;

-- Tournament fixtures: result plus optional scorers.
drop function if exists public.record_fixture_result(uuid, integer, integer, uuid);

create or replace function public.record_fixture_result(
  target_fixture_id uuid,
  new_home_score integer,
  new_away_score integer,
  penalty_winner_id uuid default null,
  scorers jsonb default null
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
  home_group uuid;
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

  if scorers is not null then
    select group_id into home_group
    from public.tournament_groups
    where tournament_id = tournament_record.id
    limit 1;

    perform public.replace_goals(
      home_group, null, target_fixture_id, scorers, new_home_score, new_away_score
    );
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Reminder bookkeeping (one row per match/fixture and reminder kind).
-- ---------------------------------------------------------------------------

create table if not exists public.reminders_sent (
  subject_id uuid not null,
  kind text not null,
  sent_at timestamptz not null default now(),
  primary key (subject_id, kind)
);

alter table public.reminders_sent enable row level security;
revoke all on public.reminders_sent from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Editing and re-drawing fixtures.
-- ---------------------------------------------------------------------------

-- Reschedule a fixture, swap home/away, or (knockout round 1 only) change the
-- draw. A team moved into this fixture trades places with the team it
-- replaces, so every team still plays exactly once in round 1.
create or replace function public.edit_fixture(
  target_fixture_id uuid,
  new_scheduled_at timestamptz,
  new_home_team uuid,
  new_away_team uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  fixture_record public.tournament_fixtures%rowtype;
  tournament_record public.tournaments%rowtype;
  other public.tournament_fixtures%rowtype;
  incoming uuid[];
  outgoing uuid[];
  i integer;
  home_name text;
  away_name text;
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
    raise exception 'Only the organizer or a group admin can edit fixtures';
  end if;

  select * into tournament_record
  from public.tournaments
  where id = fixture_record.tournament_id;

  if tournament_record.status = 'cancelled' then
    raise exception 'This tournament is cancelled';
  end if;

  if fixture_record.status = 'bye' then
    raise exception 'A bye has no match to edit';
  end if;

  if new_home_team is distinct from fixture_record.home_team_id
    or new_away_team is distinct from fixture_record.away_team_id then

    if fixture_record.status = 'completed' then
      raise exception 'This fixture is already played, so its teams can no longer change';
    end if;

    if new_home_team is null or new_away_team is null or new_home_team = new_away_team then
      raise exception 'Choose two different teams';
    end if;

    if new_home_team = fixture_record.away_team_id
      and new_away_team = fixture_record.home_team_id then
      -- Plain home/away swap. In a knockout, later rounds are filled by slot
      -- from the previous round, so only round 1 can be swapped.
      if tournament_record.format = 'knockout' and fixture_record.round_number > 1 then
        raise exception 'Only first-round knockout fixtures can be changed';
      end if;
    else
      if tournament_record.format <> 'knockout' then
        raise exception 'In a league every pairing is fixed. Swap home and away, or redraw the fixtures';
      end if;
      if fixture_record.round_number <> 1 then
        raise exception 'Only first-round knockout fixtures can be changed';
      end if;
      if fixture_record.home_team_id is null or fixture_record.away_team_id is null then
        raise exception 'This fixture cannot be changed';
      end if;

      if (
        select count(*) from public.tournament_teams
        where tournament_id = tournament_record.id
          and team_id in (new_home_team, new_away_team)
      ) <> 2 then
        raise exception 'Both teams must be in this tournament';
      end if;

      incoming := array(
        select t from unnest(array[new_home_team, new_away_team]) t
        where t not in (fixture_record.home_team_id, fixture_record.away_team_id)
      );
      outgoing := array(
        select t from unnest(array[fixture_record.home_team_id, fixture_record.away_team_id]) t
        where t not in (new_home_team, new_away_team)
      );

      for i in 1 .. coalesce(array_length(incoming, 1), 0) loop
        select * into other
        from public.tournament_fixtures
        where tournament_id = tournament_record.id
          and round_number = 1
          and id <> fixture_record.id
          and incoming[i] in (home_team_id, away_team_id)
        for update;

        if not found then
          raise exception 'That team is not in the first round';
        end if;
        if other.status in ('completed', 'bye') then
          raise exception 'That team already has a result or a bye in this round';
        end if;

        update public.tournament_fixtures
        set home_team_id = case when home_team_id = incoming[i] then outgoing[i] else home_team_id end,
            away_team_id = case when away_team_id = incoming[i] then outgoing[i] else away_team_id end
        where id = other.id;
        delete from public.reminders_sent where subject_id = other.id;
      end loop;
    end if;

    update public.tournament_fixtures
    set home_team_id = new_home_team,
        away_team_id = new_away_team
    where id = fixture_record.id;
    delete from public.reminders_sent where subject_id = fixture_record.id;
  end if;

  if new_scheduled_at is distinct from fixture_record.scheduled_at then
    update public.tournament_fixtures
    set scheduled_at = new_scheduled_at,
        status = case
          when status in ('pending', 'scheduled') then
            case when new_scheduled_at is null then 'pending' else 'scheduled' end
          else status
        end
    where id = fixture_record.id;
    delete from public.reminders_sent where subject_id = fixture_record.id;

    if new_scheduled_at is not null and fixture_record.status <> 'completed' then
      select name into home_name from public.teams where id = new_home_team;
      select name into away_name from public.teams where id = new_away_team;
      perform public.notify_users(
        array(select user_id from public.team_members
              where team_id in (new_home_team, new_away_team)),
        'fixture_scheduled',
        'Kick-off set: ' || coalesce(home_name, 'TBD') || ' vs ' || coalesce(away_name, 'TBD'),
        tournament_record.name || ' · see the new time',
        '/tournaments/' || tournament_record.id,
        jsonb_build_object('tournament_id', tournament_record.id, 'fixture_id', fixture_record.id)
      );
    end if;
  end if;
end;
$$;

-- Replace a tournament's teams and fixtures with a fresh draw. All results
-- and scorers are wiped. Fixtures are generated by the app, as on creation.
create or replace function public.regenerate_tournament(
  target_tournament_id uuid,
  tournament_format text,
  team_ids uuid[],
  fixtures jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  tournament_record public.tournaments%rowtype;
  home_group uuid;
  distinct_team_count integer;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required';
  end if;

  select * into tournament_record
  from public.tournaments
  where id = target_tournament_id
  for update;

  if not found then
    raise exception 'Tournament not found';
  end if;

  if not public.can_manage_tournament(target_tournament_id) then
    raise exception 'Only the organizer or a group admin can redraw fixtures';
  end if;

  if tournament_format not in ('round_robin', 'knockout') then
    raise exception 'Unsupported tournament format';
  end if;

  select group_id into home_group
  from public.tournament_groups
  where tournament_id = target_tournament_id
  limit 1;

  select count(distinct t) into distinct_team_count from unnest(team_ids) as t;

  if distinct_team_count < 2 or distinct_team_count > 64
    or distinct_team_count <> cardinality(team_ids) then
    raise exception 'Choose between 2 and 64 different teams';
  end if;

  if (
    select count(*) from public.teams
    where id = any(team_ids) and group_id = home_group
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

  delete from public.tournament_fixtures where tournament_id = target_tournament_id;
  delete from public.tournament_teams where tournament_id = target_tournament_id;

  insert into public.tournament_teams (tournament_id, team_id, seed)
  select target_tournament_id, t.team_id, t.seed::integer
  from unnest(team_ids) with ordinality as t(team_id, seed);

  insert into public.tournament_fixtures (
    tournament_id, round_number, fixture_number, home_team_id, away_team_id,
    winner_team_id, status
  )
  select
    target_tournament_id,
    (f ->> 'round_number')::integer,
    (f ->> 'fixture_number')::integer,
    nullif(f ->> 'home_team_id', '')::uuid,
    nullif(f ->> 'away_team_id', '')::uuid,
    nullif(f ->> 'winner_team_id', '')::uuid,
    coalesce(nullif(f ->> 'status', ''), 'pending')
  from jsonb_array_elements(fixtures) f;

  update public.tournaments
  set format = tournament_format,
      status = case when starts_at is null then 'draft' else 'scheduled' end
  where id = target_tournament_id;

  perform public.notify_users(
    array(select user_id from public.team_members where team_id = any(team_ids)),
    'tournament_redrawn',
    'New fixtures: ' || tournament_record.name,
    'The draw was redone. Check when you play.',
    '/tournaments/' || target_tournament_id,
    jsonb_build_object('tournament_id', target_tournament_id)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Phone push notifications.
-- ---------------------------------------------------------------------------

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth_key text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  constraint push_endpoint_https check (endpoint like 'https://%' and char_length(endpoint) <= 1000),
  constraint push_keys_length check (char_length(p256dh) <= 200 and char_length(auth_key) <= 100)
);

create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

create policy "Users see their own push subscriptions"
  on public.push_subscriptions for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Users remove their own push subscriptions"
  on public.push_subscriptions for delete to authenticated
  using (user_id = (select auth.uid()));

revoke insert, update on public.push_subscriptions from anon, authenticated;

-- A browser has one endpoint. If someone else signed in on this device
-- before, the subscription moves to the current user.
create or replace function public.save_push_subscription(
  sub_endpoint text,
  sub_p256dh text,
  sub_auth text,
  sub_user_agent text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required';
  end if;

  delete from public.push_subscriptions where endpoint = sub_endpoint;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth_key, user_agent)
  values ((select auth.uid()), sub_endpoint, sub_p256dh, sub_auth, left(sub_user_agent, 200));
end;
$$;

alter table public.notifications
  add column if not exists pushed_at timestamptz;

-- Older notifications are not pushed.
update public.notifications set pushed_at = created_at where pushed_at is null;

create index if not exists notifications_unpushed_idx
  on public.notifications (created_at)
  where pushed_at is null;

-- Called by the app's push route with the shared secret from
-- private.settings. Claims unsent notifications and returns one row per
-- device to deliver to.
create or replace function public.claim_push_batch(dispatch_secret text)
returns table (
  notification_id uuid,
  n_title text,
  n_body text,
  n_link text,
  n_type text,
  sub_endpoint text,
  sub_p256dh text,
  sub_auth text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  expected text;
begin
  select value into expected from private.settings where key = 'push_dispatch_secret';
  if expected is null or dispatch_secret is distinct from expected then
    raise exception 'Not allowed';
  end if;

  -- Anything older than 30 minutes is no longer worth a phone alert.
  update public.notifications
  set pushed_at = now()
  where pushed_at is null and created_at < now() - interval '30 minutes';

  return query
  with claimed as (
    update public.notifications n
    set pushed_at = now()
    where n.id in (
      select x.id from public.notifications x
      where x.pushed_at is null
      order by x.created_at
      limit 500
      for update skip locked
    )
    returning n.id, n.user_id, n.title, n.body, n.link, n.type
  )
  select c.id, c.title, c.body, c.link, c.type, s.endpoint, s.p256dh, s.auth_key
  from claimed c
  join public.push_subscriptions s on s.user_id = c.user_id;
end;
$$;

-- Push services answer 404/410 for subscriptions that no longer exist.
create or replace function public.remove_push_endpoint(dispatch_secret text, sub_endpoint text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  expected text;
begin
  select value into expected from private.settings where key = 'push_dispatch_secret';
  if expected is null or dispatch_secret is distinct from expected then
    raise exception 'Not allowed';
  end if;
  delete from public.push_subscriptions where endpoint = sub_endpoint;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Match and fixture reminders.
-- ---------------------------------------------------------------------------

create or replace function public.time_until_phrase(kickoff timestamptz)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when extract(epoch from kickoff - now()) < 90 * 60 then
      'in ' || greatest(5, (round(extract(epoch from kickoff - now()) / 300) * 5)::integer) || ' minutes'
    else
      'in about ' || round(extract(epoch from kickoff - now()) / 3600)::integer || ' hours'
  end;
$$;

-- Runs every minute from pg_cron. Each reminder is sent once:
--   day:  kickoff within 24 hours (only for matches set up at least 6 hours
--         earlier, so a brand-new match does not ping twice). Going/maybe get
--         a reminder; members who have not answered get a nudge to RSVP.
--   soon: kickoff within 2 hours, to going/maybe.
create or replace function public.queue_reminders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  m record;
  f record;
  inserted integer;
  total integer := 0;
  link text;
  data jsonb;
begin
  delete from public.reminders_sent where sent_at < now() - interval '14 days';

  for m in
    select mt.*,
      case when mt.scheduled_at <= now() + interval '2 hours' then 'soon' else 'day' end as kind
    from public.matches mt
    where mt.status = 'scheduled'
      and mt.scheduled_at > now()
      and mt.scheduled_at <= now() + interval '24 hours'
  loop
    if m.kind = 'day' and m.created_at > now() - interval '6 hours' then
      continue;
    end if;
    if m.kind = 'soon' and m.created_at > now() - interval '30 minutes' then
      continue;
    end if;

    insert into public.reminders_sent (subject_id, kind)
    values (m.id, m.kind)
    on conflict do nothing;
    get diagnostics inserted = row_count;
    if inserted = 0 then
      continue;
    end if;

    link := '/groups/' || m.group_id || '/matches';
    data := jsonb_build_object('match_id', m.id, 'reminder', m.kind);

    perform public.notify_users(
      array(select user_id from public.match_rsvps
            where match_id = m.id and response in ('going', 'maybe')),
      'match_reminder',
      m.title || ' kicks off ' || public.time_until_phrase(m.scheduled_at),
      m.location,
      link, data
    );

    if m.kind = 'day' then
      perform public.notify_users(
        array(
          select gm.user_id from public.group_members gm
          where gm.group_id = m.group_id
            and not exists (
              select 1 from public.match_rsvps r
              where r.match_id = m.id and r.user_id = gm.user_id
            )
        ),
        'match_rsvp_nudge',
        'Are you playing? ' || m.title || ' is ' || public.time_until_phrase(m.scheduled_at),
        'Tap to RSVP so the organizer knows the numbers.',
        link, data
      );
    end if;

    total := total + 1;
  end loop;

  for f in
    select fx.id, fx.tournament_id, fx.scheduled_at, fx.home_team_id, fx.away_team_id,
      t.name as tournament_name,
      ht.name as home_name,
      at.name as away_name,
      case when fx.scheduled_at <= now() + interval '2 hours' then 'soon' else 'day' end as kind
    from public.tournament_fixtures fx
    join public.tournaments t on t.id = fx.tournament_id
    left join public.teams ht on ht.id = fx.home_team_id
    left join public.teams at on at.id = fx.away_team_id
    where fx.status in ('pending', 'scheduled')
      and t.status <> 'cancelled'
      and fx.home_team_id is not null
      and fx.away_team_id is not null
      and fx.scheduled_at > now()
      and fx.scheduled_at <= now() + interval '24 hours'
  loop
    insert into public.reminders_sent (subject_id, kind)
    values (f.id, f.kind)
    on conflict do nothing;
    get diagnostics inserted = row_count;
    if inserted = 0 then
      continue;
    end if;

    perform public.notify_users(
      array(select user_id from public.team_members
            where team_id in (f.home_team_id, f.away_team_id)),
      'fixture_reminder',
      coalesce(f.home_name, 'Home') || ' vs ' || coalesce(f.away_name, 'Away') || ' '
        || public.time_until_phrase(f.scheduled_at),
      f.tournament_name,
      '/tournaments/' || f.tournament_id,
      jsonb_build_object('tournament_id', f.tournament_id, 'fixture_id', f.id, 'reminder', f.kind)
    );
    total := total + 1;
  end loop;

  return total;
end;
$$;

-- Runs every minute: queues reminders, then asks the app to deliver any
-- unsent notifications as phone pushes. Needs pg_net and two settings:
--   insert into private.settings values
--     ('push_dispatch_url', 'https://<your-app>/api/push/dispatch'),
--     ('push_dispatch_secret', '<long random secret>');
create or replace function public.run_notification_jobs()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  dispatch_url text;
  dispatch_secret text;
begin
  perform public.queue_reminders();

  select value into dispatch_url from private.settings where key = 'push_dispatch_url';
  select value into dispatch_secret from private.settings where key = 'push_dispatch_secret';
  if dispatch_url is null or dispatch_secret is null then
    return;
  end if;

  if not exists (
    select 1 from public.notifications n
    where n.pushed_at is null
      and n.created_at > now() - interval '30 minutes'
      and exists (select 1 from public.push_subscriptions s where s.user_id = n.user_id)
  ) then
    return;
  end if;

  perform net.http_post(
    url := dispatch_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || dispatch_secret
    ),
    timeout_milliseconds := 10000
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Function privileges.
-- ---------------------------------------------------------------------------

revoke all on function public.replace_goals(uuid, uuid, uuid, jsonb, integer, integer) from public;
revoke all on function public.queue_reminders() from public;
revoke all on function public.run_notification_jobs() from public;
revoke all on function public.time_until_phrase(timestamptz) from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.replace_goals(uuid, uuid, uuid, jsonb, integer, integer) from anon, authenticated;
    revoke all on function public.queue_reminders() from anon, authenticated;
    revoke all on function public.run_notification_jobs() from anon, authenticated;
    revoke all on function public.time_until_phrase(timestamptz) from anon, authenticated;
    revoke all on function public.save_push_subscription(text, text, text, text) from anon;
    revoke all on function public.edit_fixture(uuid, timestamptz, uuid, uuid) from anon;
    revoke all on function public.regenerate_tournament(uuid, text, uuid[], jsonb) from anon;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Schedule the jobs (Supabase has pg_cron and pg_net available).
-- ---------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron')
    and exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net with schema extensions;
    create extension if not exists pg_cron with schema pg_catalog;
    perform cron.schedule(
      'turf-manager-notifications',
      '* * * * *',
      'select public.run_notification_jobs()'
    );
  end if;
end;
$$;

-- Live updates for scorers on the tournament page.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.goals;
  end if;
end;
$$;
