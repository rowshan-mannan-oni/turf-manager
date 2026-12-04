-- Phase 2 foundation: tournaments, fixtures, turfs, and bookings.
-- Run after the Phase 1 migration.

create table public.tournaments (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  format text not null,
  match_size integer not null,
  organizer_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'draft',
  starts_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tournament_name_length check (char_length(name) between 2 and 100),
  constraint tournament_format_valid check (format in ('round_robin', 'knockout', 'group_knockout')),
  constraint tournament_match_size_valid check (match_size in (5, 7, 11)),
  constraint tournament_status_valid check (status in ('draft', 'scheduled', 'in_progress', 'completed', 'cancelled'))
);

create table public.tournament_groups (
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  group_id uuid not null references public.groups (id) on delete cascade,
  primary key (tournament_id, group_id)
);

create table public.tournament_teams (
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  team_id uuid not null references public.teams (id) on delete cascade,
  seed integer,
  primary key (tournament_id, team_id)
);

create table public.tournament_fixtures (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  round_number integer not null,
  fixture_number integer not null,
  home_team_id uuid references public.teams (id) on delete set null,
  away_team_id uuid references public.teams (id) on delete set null,
  home_score integer,
  away_score integer,
  winner_team_id uuid references public.teams (id) on delete set null,
  scheduled_at timestamptz,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  constraint fixture_round_valid check (round_number > 0),
  constraint fixture_number_valid check (fixture_number > 0),
  constraint fixture_score_valid check (
    (home_score is null or home_score >= 0)
    and (away_score is null or away_score >= 0)
  ),
  constraint fixture_status_valid check (status in ('pending', 'scheduled', 'completed', 'bye')),
  unique (tournament_id, round_number, fixture_number)
);

create table public.turfs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  location text not null,
  notes text,
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint turf_name_length check (char_length(name) between 2 and 100),
  constraint turf_location_length check (char_length(location) between 2 and 200)
);

create table public.turf_bookings (
  id uuid primary key default gen_random_uuid(),
  turf_id uuid not null references public.turfs (id) on delete cascade,
  group_id uuid not null references public.groups (id) on delete cascade,
  tournament_id uuid references public.tournaments (id) on delete set null,
  match_id uuid references public.matches (id) on delete set null,
  booked_by uuid not null references auth.users (id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'reserved',
  notes text,
  created_at timestamptz not null default now(),
  constraint booking_time_order check (ends_at > starts_at),
  constraint booking_status_valid check (status in ('reserved', 'cancelled'))
);

create index tournament_groups_group_idx on public.tournament_groups (group_id);
create index tournament_teams_team_idx on public.tournament_teams (team_id);
create index tournament_fixtures_tournament_idx on public.tournament_fixtures (tournament_id, round_number, fixture_number);
create index turf_bookings_turf_time_idx on public.turf_bookings (turf_id, starts_at, ends_at);

create or replace function public.can_manage_tournament(target_tournament_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.tournaments
    where id = target_tournament_id
      and (
        organizer_id = (select auth.uid())
        or exists (
          select 1
          from public.tournament_groups
          where tournament_id = target_tournament_id
            and public.is_group_admin(group_id)
        )
      )
  );
$$;

create or replace function public.can_view_tournament(target_tournament_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.tournament_groups
    where tournament_id = target_tournament_id
      and public.is_group_member(group_id)
  );
$$;

create or replace function public.has_booking_conflict(
  target_turf_id uuid,
  target_starts_at timestamptz,
  target_ends_at timestamptz,
  ignored_booking_id uuid default null
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.turf_bookings
    where turf_id = target_turf_id
      and status = 'reserved'
      and (ignored_booking_id is null or id <> ignored_booking_id)
      and starts_at < target_ends_at
      and ends_at > target_starts_at
  );
$$;

create or replace function public.reject_turf_booking_conflict()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'reserved' and public.has_booking_conflict(
    new.turf_id, new.starts_at, new.ends_at, new.id
  ) then
    raise exception 'This turf is already booked during that time';
  end if;
  return new;
end;
$$;

create trigger reject_overlapping_turf_booking
  before insert or update on public.turf_bookings
  for each row execute function public.reject_turf_booking_conflict();

create trigger set_tournaments_updated_at
  before update on public.tournaments
  for each row execute function public.set_updated_at();

alter table public.tournaments enable row level security;
alter table public.tournament_groups enable row level security;
alter table public.tournament_teams enable row level security;
alter table public.tournament_fixtures enable row level security;
alter table public.turfs enable row level security;
alter table public.turf_bookings enable row level security;

create policy "Group members can view tournaments"
  on public.tournaments for select to authenticated
  using (public.can_view_tournament(id));

create policy "Organizers can create tournaments"
  on public.tournaments for insert to authenticated
  with check (organizer_id = (select auth.uid()));

create policy "Organizers and group admins can update tournaments"
  on public.tournaments for update to authenticated
  using (public.can_manage_tournament(id))
  with check (public.can_manage_tournament(id));

create policy "Organizers and group admins can delete tournaments"
  on public.tournaments for delete to authenticated
  using (public.can_manage_tournament(id));

create policy "Participants can view tournament groups"
  on public.tournament_groups for select to authenticated
  using (public.can_view_tournament(tournament_id));

create policy "Organizers can manage tournament groups"
  on public.tournament_groups for all to authenticated
  using (public.can_manage_tournament(tournament_id))
  with check (public.can_manage_tournament(tournament_id));

create policy "Participants can view tournament teams"
  on public.tournament_teams for select to authenticated
  using (public.can_view_tournament(tournament_id));

create policy "Organizers can manage tournament teams"
  on public.tournament_teams for all to authenticated
  using (public.can_manage_tournament(tournament_id))
  with check (public.can_manage_tournament(tournament_id));

create policy "Participants can view fixtures"
  on public.tournament_fixtures for select to authenticated
  using (public.can_view_tournament(tournament_id));

create policy "Organizers can manage fixtures"
  on public.tournament_fixtures for all to authenticated
  using (public.can_manage_tournament(tournament_id))
  with check (public.can_manage_tournament(tournament_id));

create policy "Group members can view turfs"
  on public.turfs for select to authenticated
  using (public.is_fellow_group_member(created_by));

create policy "Users can create turfs"
  on public.turfs for insert to authenticated
  with check (created_by = (select auth.uid()));

create policy "Turf creators can update turfs"
  on public.turfs for update to authenticated
  using (created_by = (select auth.uid()))
  with check (created_by = (select auth.uid()));

create policy "Group members can view turf bookings"
  on public.turf_bookings for select to authenticated
  using (public.is_group_member(group_id));

create policy "Group members can create turf bookings"
  on public.turf_bookings for insert to authenticated
  with check (
    public.is_group_member(group_id)
    and booked_by = (select auth.uid())
  );

create policy "Bookers and group admins can update bookings"
  on public.turf_bookings for update to authenticated
  using (booked_by = (select auth.uid()) or public.is_group_admin(group_id))
  with check (public.is_group_member(group_id));

create policy "Bookers and group admins can delete bookings"
  on public.turf_bookings for delete to authenticated
  using (booked_by = (select auth.uid()) or public.is_group_admin(group_id));
