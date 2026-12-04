-- Phase 4: admin-only teams, team chats, reliable team invites/join requests,
-- and in-app notifications.
-- Run after 20261204000000_phase3_mvp_completion.sql.

-- ---------------------------------------------------------------------------
-- 1. Helpers.
-- ---------------------------------------------------------------------------

create or replace function public.is_team_member(target_team_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.team_members
    where team_id = target_team_id
      and user_id = (select auth.uid())
  );
$$;

create or replace function public.display_name_of(target_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select display_name from public.profiles where id = target_user),
    'Someone'
  );
$$;

-- ---------------------------------------------------------------------------
-- 2. Only group admins create teams; they choose the captain.
-- ---------------------------------------------------------------------------

drop function if exists public.create_team(uuid, text, text);

create or replace function public.create_team(
  target_group_id uuid,
  team_name text,
  team_color text default '#34d399',
  captain_user_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_team_id uuid;
  captain uuid := coalesce(captain_user_id, (select auth.uid()));
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required';
  end if;

  if not public.is_group_admin(target_group_id) then
    raise exception 'Only group admins can create teams';
  end if;

  if not exists (
    select 1 from public.group_members
    where group_id = target_group_id and user_id = captain
  ) then
    raise exception 'The captain must be a member of this group';
  end if;

  if char_length(trim(team_name)) < 2 or char_length(trim(team_name)) > 60 then
    raise exception 'Team name must be between 2 and 60 characters';
  end if;

  if team_color !~ '^#[0-9A-Fa-f]{6}$' then
    raise exception 'Invalid team color';
  end if;

  insert into public.teams (group_id, name, color, captain_id)
  values (target_group_id, trim(team_name), team_color, captain)
  returning id into new_team_id;

  insert into public.team_members (team_id, user_id, role)
  values (new_team_id, captain, 'captain');

  return new_team_id;
end;
$$;

revoke all on function public.create_team(uuid, text, text, uuid) from public;
grant execute on function public.create_team(uuid, text, text, uuid) to authenticated;

-- Deleting a team is now an admin decision too.
drop policy if exists "Captains and admins can delete teams" on public.teams;
create policy "Admins can delete teams"
  on public.teams for delete to authenticated
  using (public.is_group_admin(group_id));

-- Close a gap: managers could add any user id to a roster, even people
-- outside the group. Team members must belong to the team's group.
drop policy if exists "Captains and admins can add team members" on public.team_members;
create policy "Captains and admins can add group members to teams"
  on public.team_members for insert to authenticated
  with check (
    public.can_manage_team(team_id)
    and exists (
      select 1
      from public.teams t
      join public.group_members gm on gm.group_id = t.group_id
      where t.id = team_members.team_id
        and gm.user_id = team_members.user_id
    )
  );

-- ---------------------------------------------------------------------------
-- 3. Team invitations and join requests.
-- ---------------------------------------------------------------------------

alter table public.team_invitations
  add column if not exists kind text not null default 'invite';

alter table public.team_invitations
  add constraint team_invitation_kind check (kind in ('invite', 'request'));

-- Every invite/request now goes through the functions below.
drop policy if exists "Team managers can invite group members" on public.team_invitations;

-- Players may withdraw their own pending join request.
create policy "Requesters can withdraw join requests"
  on public.team_invitations for update to authenticated
  using (kind = 'request' and invited_user_id = (select auth.uid()))
  with check (kind = 'request' and invited_user_id = (select auth.uid()) and status = 'declined');

create or replace function public.add_to_team_from_invitation(invitation public.team_invitations)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.team_members (team_id, user_id, role)
  values (invitation.team_id, invitation.invited_user_id, 'player')
  on conflict (team_id, user_id) do nothing;

  update public.team_invitations
  set status = 'accepted', responded_at = now()
  where id = invitation.id;
end;
$$;

revoke all on function public.add_to_team_from_invitation(public.team_invitations) from public;

-- Invite a group member. If they already asked to join, they are added.
create or replace function public.invite_to_team(target_team_id uuid, target_user_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  team_record public.teams%rowtype;
  pending public.team_invitations%rowtype;
begin
  if not public.can_manage_team(target_team_id) then
    raise exception 'Only the captain or a group admin can invite players';
  end if;

  select * into team_record from public.teams where id = target_team_id;

  if not exists (
    select 1 from public.group_members
    where group_id = team_record.group_id and user_id = target_user_id
  ) then
    raise exception 'That player is not in this group';
  end if;

  if exists (
    select 1 from public.team_members
    where team_id = target_team_id and user_id = target_user_id
  ) then
    raise exception 'That player is already on the team';
  end if;

  select * into pending from public.team_invitations
  where team_id = target_team_id
    and invited_user_id = target_user_id
    and status = 'pending'
  for update;

  if found and pending.kind = 'request' then
    perform public.add_to_team_from_invitation(pending);
    return 'added';
  elsif found then
    raise exception 'That player already has a pending invitation';
  end if;

  insert into public.team_invitations (team_id, invited_user_id, invited_by, kind)
  values (target_team_id, target_user_id, (select auth.uid()), 'invite');
  return 'invited';
end;
$$;

-- Ask to join a team. If you were already invited, you join straight away.
create or replace function public.request_to_join_team(target_team_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  team_record public.teams%rowtype;
  pending public.team_invitations%rowtype;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required';
  end if;

  select * into team_record from public.teams where id = target_team_id;
  if not found or not public.is_group_member(team_record.group_id) then
    raise exception 'Team not found';
  end if;

  if public.is_team_member(target_team_id) then
    raise exception 'You are already on this team';
  end if;

  select * into pending from public.team_invitations
  where team_id = target_team_id
    and invited_user_id = (select auth.uid())
    and status = 'pending'
  for update;

  if found and pending.kind = 'invite' then
    perform public.add_to_team_from_invitation(pending);
    return 'joined';
  elsif found then
    raise exception 'You have already asked to join this team';
  end if;

  insert into public.team_invitations (team_id, invited_user_id, invited_by, kind)
  values (target_team_id, (select auth.uid()), (select auth.uid()), 'request');
  return 'requested';
end;
$$;

-- Captain/admin answers a join request.
create or replace function public.respond_to_join_request(target_request_id uuid, approve boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  request_record public.team_invitations%rowtype;
begin
  select * into request_record from public.team_invitations
  where id = target_request_id and kind = 'request' and status = 'pending'
  for update;

  if not found then
    raise exception 'That request is no longer pending';
  end if;

  if not public.can_manage_team(request_record.team_id) then
    raise exception 'Only the captain or a group admin can answer join requests';
  end if;

  if approve then
    perform public.add_to_team_from_invitation(request_record);
  else
    update public.team_invitations
    set status = 'declined', responded_at = now()
    where id = request_record.id;
  end if;
end;
$$;

-- Invitee answers an invitation. Previously a requester could "accept" their
-- own join request with this function, and people who had left the group
-- could still accept.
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
  team_group uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required';
  end if;

  select * into invitation_record
  from public.team_invitations
  where id = target_invitation_id
    and invited_user_id = (select auth.uid())
    and kind = 'invite'
    and status = 'pending'
  for update;

  if not found then
    raise exception 'Invitation not found or already answered';
  end if;

  select group_id into team_group from public.teams where id = invitation_record.team_id;
  if accept_invitation and not public.is_group_member(team_group) then
    raise exception 'You are no longer a member of this group';
  end if;

  if accept_invitation then
    perform public.add_to_team_from_invitation(invitation_record);
  else
    update public.team_invitations
    set status = 'declined', responded_at = now()
    where id = target_invitation_id;
  end if;
end;
$$;

revoke all on function public.invite_to_team(uuid, uuid) from public;
revoke all on function public.request_to_join_team(uuid) from public;
revoke all on function public.respond_to_join_request(uuid, boolean) from public;
grant execute on function public.invite_to_team(uuid, uuid) to authenticated;
grant execute on function public.request_to_join_team(uuid) to authenticated;
grant execute on function public.respond_to_join_request(uuid, boolean) to authenticated;
grant execute on function public.respond_to_team_invitation(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Team chats: messages with a team_id are visible to that team only.
-- ---------------------------------------------------------------------------

alter table public.messages
  add column if not exists team_id uuid references public.teams (id) on delete cascade;

create index if not exists messages_team_date_idx
  on public.messages (team_id, created_at desc)
  where team_id is not null;

drop policy if exists "Group members can read chat" on public.messages;
drop policy if exists "Group members can post in chat" on public.messages;
drop policy if exists "Authors and admins can delete chat messages" on public.messages;

create policy "Members can read their group and team chats"
  on public.messages for select to authenticated
  using (
    (team_id is null and public.is_group_member(group_id))
    or (team_id is not null and public.is_team_member(team_id))
  );

create policy "Members can post in their group and team chats"
  on public.messages for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and (
      (team_id is null and public.is_group_member(group_id))
      or (
        team_id is not null
        and public.is_team_member(team_id)
        and public.team_in_group(team_id, group_id)
      )
    )
  );

create policy "Authors and moderators can delete chat messages"
  on public.messages for delete to authenticated
  using (
    author_id = (select auth.uid())
    or (team_id is null and public.is_group_admin(group_id))
    or (
      team_id is not null
      and exists (
        select 1 from public.teams
        where id = messages.team_id and captain_id = (select auth.uid())
      )
    )
  );

-- ---------------------------------------------------------------------------
-- 5. Notifications.
-- ---------------------------------------------------------------------------

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  type text not null,
  title text not null,
  body text,
  link text,
  data jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_date_idx
  on public.notifications (user_id, created_at desc);
create index if not exists notifications_unread_idx
  on public.notifications (user_id)
  where read_at is null;

alter table public.notifications enable row level security;

create policy "Users see their own notifications"
  on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Users mark their own notifications read"
  on public.notifications for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "Users delete their own notifications"
  on public.notifications for delete to authenticated
  using (user_id = (select auth.uid()));

-- Clients may only change read_at; rows are created by the triggers below.
revoke insert, update on public.notifications from anon, authenticated;
grant update (read_at) on public.notifications to authenticated;

-- Internal helpers. The actor is never notified about their own action.
create or replace function public.notify_users(
  target_users uuid[],
  n_type text,
  n_title text,
  n_body text,
  n_link text,
  n_data jsonb default '{}'::jsonb
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (user_id, type, title, body, link, data)
  select distinct u, n_type, left(n_title, 200), left(n_body, 500), n_link, coalesce(n_data, '{}'::jsonb)
  from unnest(target_users) as u
  where u is not null and u is distinct from (select auth.uid());
$$;

create or replace function public.notify_group(
  target_group_id uuid,
  n_type text,
  n_title text,
  n_body text,
  n_link text,
  n_data jsonb default '{}'::jsonb
)
returns void
language sql
security definer
set search_path = ''
as $$
  select public.notify_users(
    array(select user_id from public.group_members where group_id = target_group_id),
    n_type, n_title, n_body, n_link, n_data
  );
$$;

revoke all on function public.notify_users(uuid[], text, text, text, text, jsonb) from public;
revoke all on function public.notify_group(uuid, text, text, text, text, jsonb) from public;
revoke all on function public.display_name_of(uuid) from public;
revoke all on function public.add_to_team_from_invitation(public.team_invitations) from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.notify_users(uuid[], text, text, text, text, jsonb) from anon, authenticated;
    revoke all on function public.notify_group(uuid, text, text, text, text, jsonb) from anon, authenticated;
    revoke all on function public.display_name_of(uuid) from anon, authenticated;
    revoke all on function public.add_to_team_from_invitation(public.team_invitations) from anon, authenticated;
  end if;
end;
$$;

-- Team invitations and join requests.
create or replace function public.notify_on_team_invitation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  team_record public.teams%rowtype;
  link text;
begin
  select * into team_record from public.teams where id = new.team_id;
  if not found then
    return new;
  end if;
  link := '/groups/' || team_record.group_id || '/teams';

  if tg_op = 'INSERT' and new.status = 'pending' then
    if new.kind = 'invite' then
      perform public.notify_users(
        array[new.invited_user_id], 'team_invite',
        public.display_name_of(new.invited_by) || ' invited you to join ' || team_record.name,
        null, link,
        jsonb_build_object('invitation_id', new.id, 'team_id', team_record.id)
      );
    else
      perform public.notify_users(
        array[team_record.captain_id], 'join_request',
        public.display_name_of(new.invited_user_id) || ' asked to join ' || team_record.name,
        null, link,
        jsonb_build_object('invitation_id', new.id, 'team_id', team_record.id)
      );
    end if;
  elsif tg_op = 'UPDATE' and old.status = 'pending' and new.status <> 'pending' then
    if new.kind = 'invite' and new.invited_user_id = (select auth.uid()) then
      perform public.notify_users(
        array[new.invited_by],
        case when new.status = 'accepted' then 'invite_accepted' else 'invite_declined' end,
        public.display_name_of(new.invited_user_id)
          || case when new.status = 'accepted' then ' joined ' else ' declined your invite to ' end
          || team_record.name,
        null, link, jsonb_build_object('team_id', team_record.id)
      );
    elsif new.kind = 'request' and new.invited_user_id is distinct from (select auth.uid()) then
      perform public.notify_users(
        array[new.invited_user_id],
        case when new.status = 'accepted' then 'request_accepted' else 'request_declined' end,
        case when new.status = 'accepted'
          then 'You joined ' || team_record.name
          else 'Your request to join ' || team_record.name || ' was declined'
        end,
        null, link, jsonb_build_object('team_id', team_record.id)
      );
    end if;
  end if;

  return new;
end;
$$;

create trigger notify_team_invitation
  after insert or update of status on public.team_invitations
  for each row execute function public.notify_on_team_invitation();

-- Captain changes and removals from a team.
create or replace function public.notify_on_team_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  team_record public.teams%rowtype;
begin
  select * into team_record from public.teams
  where id = coalesce(new.team_id, old.team_id);
  if not found then
    -- Team or group is being deleted.
    return coalesce(new, old);
  end if;

  if tg_op = 'DELETE' then
    perform public.notify_users(
      array[old.user_id], 'team_removed',
      'You were removed from ' || team_record.name,
      null, '/groups/' || team_record.group_id || '/teams', '{}'::jsonb
    );
    return old;
  end if;

  if new.role = 'captain' and (tg_op = 'INSERT' or old.role is distinct from 'captain') then
    perform public.notify_users(
      array[new.user_id], 'team_captain',
      'You are now captain of ' || team_record.name,
      'You can invite players and manage the roster.',
      '/groups/' || team_record.group_id || '/teams',
      jsonb_build_object('team_id', team_record.id)
    );
  end if;

  return new;
end;
$$;

create trigger notify_team_member
  after insert or update of role or delete on public.team_members
  for each row execute function public.notify_on_team_member();

-- Matches: new, cancelled, final score, pick-up teams.
create or replace function public.notify_on_match()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  link text := '/groups/' || new.group_id || '/matches';
  data jsonb := jsonb_build_object('match_id', new.id);
begin
  if tg_op = 'INSERT' then
    perform public.notify_group(
      new.group_id, 'match_created',
      'New match: ' || new.title,
      new.location || ' · RSVP so everyone knows you''re coming', link, data
    );
  elsif new.status = 'cancelled' and old.status <> 'cancelled' then
    perform public.notify_users(
      array(select user_id from public.match_rsvps
            where match_id = new.id and response in ('going', 'maybe')),
      'match_cancelled', 'Cancelled: ' || new.title, new.location, link, data
    );
  elsif new.status = 'completed'
    and (old.status <> 'completed'
         or old.home_score is distinct from new.home_score
         or old.away_score is distinct from new.away_score) then
    perform public.notify_users(
      array(select user_id from public.match_rsvps
            where match_id = new.id and response = 'going'),
      'match_result',
      'Final score in ' || new.title || ': ' || new.home_score || '–' || new.away_score,
      null, link, data
    );
  elsif new.pickup_teams is distinct from old.pickup_teams and new.pickup_teams is not null then
    perform public.notify_users(
      array(select user_id from public.match_rsvps
            where match_id = new.id and response = 'going'),
      'pickup_teams', 'Teams are picked for ' || new.title,
      'See which side you''re on.', link, data
    );
  end if;
  return new;
end;
$$;

create trigger notify_match
  after insert or update of status, home_score, away_score, pickup_teams on public.matches
  for each row execute function public.notify_on_match();

-- Notices.
create or replace function public.notify_on_notice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.notify_group(
    new.group_id, 'notice',
    'Notice: ' || new.title,
    left(new.body, 140),
    '/groups/' || new.group_id,
    jsonb_build_object('notice_id', new.id)
  );
  return new;
end;
$$;

create trigger notify_notice
  after insert on public.notices
  for each row execute function public.notify_on_notice();

-- Tournaments: creation (when linked to the group) and results.
create or replace function public.notify_on_tournament_group()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  tournament_name text;
begin
  select name into tournament_name from public.tournaments where id = new.tournament_id;
  perform public.notify_group(
    new.group_id, 'tournament_created',
    'New tournament: ' || coalesce(tournament_name, 'Tournament'),
    'Fixtures are out.', '/tournaments/' || new.tournament_id,
    jsonb_build_object('tournament_id', new.tournament_id)
  );
  return new;
end;
$$;

create trigger notify_tournament_group
  after insert on public.tournament_groups
  for each row execute function public.notify_on_tournament_group();

create or replace function public.notify_on_fixture_result()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  tournament_name text;
  home_name text;
  away_name text;
begin
  if new.status <> 'completed'
    or new.home_team_id is null or new.away_team_id is null
    or (old.status = 'completed'
        and old.home_score is not distinct from new.home_score
        and old.away_score is not distinct from new.away_score) then
    return new;
  end if;

  select name into tournament_name from public.tournaments where id = new.tournament_id;
  select name into home_name from public.teams where id = new.home_team_id;
  select name into away_name from public.teams where id = new.away_team_id;

  perform public.notify_users(
    array(select user_id from public.team_members
          where team_id in (new.home_team_id, new.away_team_id)),
    'fixture_result',
    coalesce(home_name, 'Home') || ' ' || new.home_score || '–' || new.away_score || ' '
      || coalesce(away_name, 'Away'),
    coalesce(tournament_name, 'Tournament') || ' result',
    '/tournaments/' || new.tournament_id,
    jsonb_build_object('tournament_id', new.tournament_id, 'fixture_id', new.id)
  );
  return new;
end;
$$;

create trigger notify_fixture_result
  after update of status, home_score, away_score on public.tournament_fixtures
  for each row execute function public.notify_on_fixture_result();

-- New member joined the group: tell the admins.
create or replace function public.notify_on_group_join()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  group_name text;
begin
  if new.role <> 'member' or new.user_id is distinct from (select auth.uid()) then
    return new;
  end if;

  select name into group_name from public.groups where id = new.group_id;
  perform public.notify_users(
    array(select user_id from public.group_members
          where group_id = new.group_id and role = 'admin'),
    'member_joined',
    public.display_name_of(new.user_id) || ' joined ' || coalesce(group_name, 'your group'),
    null, '/groups/' || new.group_id || '/members',
    jsonb_build_object('group_id', new.group_id)
  );
  return new;
end;
$$;

create trigger notify_group_join
  after insert on public.group_members
  for each row execute function public.notify_on_group_join();

-- ---------------------------------------------------------------------------
-- 6. Realtime: live notification badge.
-- ---------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications'
    ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end;
$$;
