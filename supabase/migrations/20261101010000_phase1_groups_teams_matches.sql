-- Phase 1: groups, teams, invitations, friendly matches, RSVPs, and notices.
-- Run after 20261101000000_initial_auth_profiles.sql.

create table public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  avatar_url text,
  invite_code uuid not null default gen_random_uuid() unique,
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint group_name_length check (char_length(name) between 2 and 60)
);

create table public.group_members (
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'member',
  created_at timestamptz not null default now(),
  primary key (group_id, user_id),
  constraint group_member_role check (role in ('member', 'admin'))
);

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  name text not null,
  color text not null default '#34d399',
  captain_id uuid not null references auth.users (id) on delete cascade,
  max_players integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint team_name_length check (char_length(name) between 2 and 60),
  constraint team_color_format check (color ~ '^#[0-9A-Fa-f]{6}$'),
  constraint team_max_players check (max_players is null or max_players between 2 and 50),
  unique (group_id, name)
);

create table public.team_members (
  team_id uuid not null references public.teams (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'player',
  created_at timestamptz not null default now(),
  primary key (team_id, user_id),
  constraint team_member_role check (role in ('captain', 'player'))
);

create table public.team_invitations (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  invited_user_id uuid not null references auth.users (id) on delete cascade,
  invited_by uuid not null references auth.users (id) on delete cascade,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  constraint team_invitation_status check (status in ('pending', 'accepted', 'declined'))
);

create unique index one_pending_team_invitation
  on public.team_invitations (team_id, invited_user_id)
  where status = 'pending';

create table public.matches (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  title text not null,
  match_size integer not null default 5,
  scheduled_at timestamptz not null,
  location text not null,
  duration_minutes integer not null default 60,
  created_by uuid not null references auth.users (id) on delete cascade,
  status text not null default 'scheduled',
  home_score integer,
  away_score integer,
  created_at timestamptz not null default now(),
  constraint match_title_length check (char_length(title) between 2 and 80),
  constraint match_size_valid check (match_size in (5, 7, 11)),
  constraint match_location_length check (char_length(location) between 2 and 120),
  constraint match_duration_valid check (duration_minutes between 15 and 240),
  constraint match_status_valid check (status in ('scheduled', 'completed', 'cancelled')),
  constraint match_scores_valid check (
    (home_score is null or home_score >= 0)
    and (away_score is null or away_score >= 0)
  )
);

create table public.match_rsvps (
  match_id uuid not null references public.matches (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  response text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (match_id, user_id),
  constraint match_rsvp_response check (response in ('going', 'maybe', 'not_going'))
);

create table public.notices (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  author_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  body text not null,
  is_pinned boolean not null default true,
  created_at timestamptz not null default now(),
  constraint notice_title_length check (char_length(title) between 2 and 100),
  constraint notice_body_length check (char_length(body) between 2 and 2000)
);

create index group_members_user_idx on public.group_members (user_id);
create index teams_group_idx on public.teams (group_id);
create index team_members_user_idx on public.team_members (user_id);
create index team_invitations_user_idx
  on public.team_invitations (invited_user_id, status);
create index matches_group_date_idx on public.matches (group_id, scheduled_at);
create index match_rsvps_user_idx on public.match_rsvps (user_id);
create index notices_group_date_idx on public.notices (group_id, created_at desc);

-- Security-definer helpers avoid recursive RLS checks on membership tables.
create or replace function public.is_group_member(target_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.group_members
    where group_id = target_group_id
      and user_id = (select auth.uid())
  );
$$;

create or replace function public.is_group_admin(target_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.group_members
    where group_id = target_group_id
      and user_id = (select auth.uid())
      and role = 'admin'
  );
$$;

create or replace function public.can_manage_team(target_team_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.teams
    where id = target_team_id
      and (
        captain_id = (select auth.uid())
        or public.is_group_admin(group_id)
      )
  );
$$;

create or replace function public.can_post_notice(target_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_group_admin(target_group_id)
    or exists (
      select 1 from public.teams
      where group_id = target_group_id
        and captain_id = (select auth.uid())
    );
$$;

create or replace function public.is_fellow_group_member(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.group_members mine
    join public.group_members theirs on theirs.group_id = mine.group_id
    where mine.user_id = (select auth.uid())
      and theirs.user_id = target_user_id
  );
$$;

-- Atomic operations used by Server Actions. Every function verifies auth first.
create or replace function public.create_group(group_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_group_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required';
  end if;

  if char_length(trim(group_name)) < 2 or char_length(trim(group_name)) > 60 then
    raise exception 'Group name must be between 2 and 60 characters';
  end if;

  insert into public.groups (name, created_by)
  values (trim(group_name), (select auth.uid()))
  returning id into new_group_id;

  insert into public.group_members (group_id, user_id, role)
  values (new_group_id, (select auth.uid()), 'admin');

  return new_group_id;
end;
$$;

create or replace function public.join_group_by_code(code uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_group_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required';
  end if;

  select id into target_group_id
  from public.groups
  where invite_code = code;

  if not found then
    raise exception 'Invalid group invite code';
  end if;

  insert into public.group_members (group_id, user_id, role)
  values (target_group_id, (select auth.uid()), 'member')
  on conflict (group_id, user_id) do nothing;

  return target_group_id;
end;
$$;

create or replace function public.create_team(
  target_group_id uuid,
  team_name text,
  team_color text default '#34d399'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_team_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required';
  end if;

  if not public.is_group_member(target_group_id) then
    raise exception 'You are not a member of this group';
  end if;

  if char_length(trim(team_name)) < 2 or char_length(trim(team_name)) > 60 then
    raise exception 'Team name must be between 2 and 60 characters';
  end if;

  if team_color !~ '^#[0-9A-Fa-f]{6}$' then
    raise exception 'Invalid team color';
  end if;

  insert into public.teams (group_id, name, color, captain_id)
  values (target_group_id, trim(team_name), team_color, (select auth.uid()))
  returning id into new_team_id;

  insert into public.team_members (team_id, user_id, role)
  values (new_team_id, (select auth.uid()), 'captain');

  return new_team_id;
end;
$$;

create or replace function public.respond_to_team_invitation(
  target_invitation_id uuid,
  accept_invitation boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  invitation_record public.team_invitations%rowtype;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required';
  end if;

  select * into invitation_record
  from public.team_invitations
  where id = target_invitation_id
    and invited_user_id = (select auth.uid())
    and status = 'pending'
  for update;

  if not found then
    raise exception 'Invitation not found or already answered';
  end if;

  if accept_invitation then
    insert into public.team_members (team_id, user_id, role)
    values (invitation_record.team_id, (select auth.uid()), 'player')
    on conflict (team_id, user_id) do nothing;
  end if;

  update public.team_invitations
  set status = case when accept_invitation then 'accepted' else 'declined' end,
      responded_at = now()
  where id = target_invitation_id;
end;
$$;

revoke all on function public.create_group(text) from public;
revoke all on function public.join_group_by_code(uuid) from public;
revoke all on function public.create_team(uuid, text, text) from public;
revoke all on function public.respond_to_team_invitation(uuid, boolean) from public;

grant execute on function public.create_group(text) to authenticated;
grant execute on function public.join_group_by_code(uuid) to authenticated;
grant execute on function public.create_team(uuid, text, text) to authenticated;
grant execute on function public.respond_to_team_invitation(uuid, boolean) to authenticated;

alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.team_invitations enable row level security;
alter table public.matches enable row level security;
alter table public.match_rsvps enable row level security;
alter table public.notices enable row level security;

create policy "Members can view their groups"
  on public.groups for select to authenticated
  using (public.is_group_member(id));

create policy "Admins can update their groups"
  on public.groups for update to authenticated
  using (public.is_group_admin(id))
  with check (public.is_group_admin(id));

create policy "Admins can delete their groups"
  on public.groups for delete to authenticated
  using (public.is_group_admin(id));

create policy "Members can view group membership"
  on public.group_members for select to authenticated
  using (public.is_group_member(group_id));

create policy "Admins can add group members"
  on public.group_members for insert to authenticated
  with check (public.is_group_admin(group_id));

create policy "Admins can update group members"
  on public.group_members for update to authenticated
  using (public.is_group_admin(group_id))
  with check (public.is_group_admin(group_id));

create policy "Admins or members can remove membership"
  on public.group_members for delete to authenticated
  using (public.is_group_admin(group_id) or user_id = (select auth.uid()));

create policy "Group members can view teams"
  on public.teams for select to authenticated
  using (public.is_group_member(group_id));

create policy "Captains and admins can update teams"
  on public.teams for update to authenticated
  using (public.can_manage_team(id))
  with check (public.can_manage_team(id));

create policy "Captains and admins can delete teams"
  on public.teams for delete to authenticated
  using (public.can_manage_team(id));

create policy "Group members can view team rosters"
  on public.team_members for select to authenticated
  using (
    exists (
      select 1 from public.teams
      where teams.id = team_members.team_id
        and public.is_group_member(teams.group_id)
    )
  );

create policy "Captains and admins can add team members"
  on public.team_members for insert to authenticated
  with check (public.can_manage_team(team_id));

create policy "Captains and admins can update team members"
  on public.team_members for update to authenticated
  using (public.can_manage_team(team_id))
  with check (public.can_manage_team(team_id));

create policy "Captains admins or players can remove team membership"
  on public.team_members for delete to authenticated
  using (public.can_manage_team(team_id) or user_id = (select auth.uid()));

create policy "Invitees and managers can view invitations"
  on public.team_invitations for select to authenticated
  using (
    invited_user_id = (select auth.uid())
    or public.can_manage_team(team_id)
  );

create policy "Team managers can invite group members"
  on public.team_invitations for insert to authenticated
  with check (
    public.can_manage_team(team_id)
    and invited_by = (select auth.uid())
    and exists (
      select 1
      from public.teams
      join public.group_members on group_members.group_id = teams.group_id
      where teams.id = team_invitations.team_id
        and group_members.user_id = team_invitations.invited_user_id
    )
    and not exists (
      select 1 from public.team_members
      where team_members.team_id = team_invitations.team_id
        and team_members.user_id = team_invitations.invited_user_id
    )
  );

create policy "Group members can view matches"
  on public.matches for select to authenticated
  using (public.is_group_member(group_id));

create policy "Group members can create matches"
  on public.matches for insert to authenticated
  with check (
    public.is_group_member(group_id)
    and created_by = (select auth.uid())
  );

create policy "Match creators and admins can update matches"
  on public.matches for update to authenticated
  using (created_by = (select auth.uid()) or public.is_group_admin(group_id))
  with check (
    public.is_group_member(group_id)
    and (created_by = (select auth.uid()) or public.is_group_admin(group_id))
  );

create policy "Match creators and admins can delete matches"
  on public.matches for delete to authenticated
  using (created_by = (select auth.uid()) or public.is_group_admin(group_id));

create policy "Group members can view RSVPs"
  on public.match_rsvps for select to authenticated
  using (
    exists (
      select 1 from public.matches
      where matches.id = match_rsvps.match_id
        and public.is_group_member(matches.group_id)
    )
  );

create policy "Players can RSVP for themselves"
  on public.match_rsvps for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.matches
      where matches.id = match_rsvps.match_id
        and public.is_group_member(matches.group_id)
    )
  );

create policy "Players can update their own RSVP"
  on public.match_rsvps for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.matches
      where matches.id = match_rsvps.match_id
        and public.is_group_member(matches.group_id)
    )
  );

create policy "Players can delete their own RSVP"
  on public.match_rsvps for delete to authenticated
  using (user_id = (select auth.uid()));

create policy "Group members can view notices"
  on public.notices for select to authenticated
  using (public.is_group_member(group_id));

create policy "Admins and captains can post notices"
  on public.notices for insert to authenticated
  with check (
    public.can_post_notice(group_id)
    and author_id = (select auth.uid())
  );

create policy "Authors and admins can update notices"
  on public.notices for update to authenticated
  using (author_id = (select auth.uid()) or public.is_group_admin(group_id))
  with check (
    public.can_post_notice(group_id)
    and (author_id = (select auth.uid()) or public.is_group_admin(group_id))
  );

create policy "Authors and admins can delete notices"
  on public.notices for delete to authenticated
  using (author_id = (select auth.uid()) or public.is_group_admin(group_id));

create trigger set_groups_updated_at
  before update on public.groups
  for each row execute function public.set_updated_at();

create trigger set_teams_updated_at
  before update on public.teams
  for each row execute function public.set_updated_at();

create trigger set_match_rsvps_updated_at
  before update on public.match_rsvps
  for each row execute function public.set_updated_at();

create policy "Members can view fellow group profiles"
  on public.profiles for select to authenticated
  using (public.is_fellow_group_member(id));
