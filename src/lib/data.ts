import { notFound } from "next/navigation";
import { cache } from "react";

import { requireViewer, type Viewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { Group, GroupRole, MemberView, Team } from "@/lib/types";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string) {
  return UUID_PATTERN.test(value);
}

export class DataLoadError extends Error {}

export type GroupContext = {
  viewer: Viewer;
  group: Group;
  members: MemberView[];
  teams: Team[];
  isAdmin: boolean;
  isCaptain: boolean;
  memberName: (userId: string | null | undefined) => string;
  teamName: (teamId: string | null | undefined) => string;
};

type MemberRow = {
  user_id: string;
  role: GroupRole;
  profiles: { display_name: string; avatar_url: string | null } | null;
};

/**
 * Group, members (with names), and teams in one parallel round-trip.
 * Cached per request, so the group layout and the active tab share it.
 */
export const getGroupContext = cache(async (groupId: string): Promise<GroupContext> => {
  if (!isUuid(groupId)) notFound();

  const [viewer, supabase] = await Promise.all([requireViewer(), createClient()]);
  const [groupResult, membersResult, teamsResult] = await Promise.all([
    supabase
      .from("groups")
      .select("id,name,invite_code,created_by,created_at")
      .eq("id", groupId)
      .maybeSingle(),
    supabase
      .from("group_members")
      .select("user_id,role,profiles(display_name,avatar_url)")
      .eq("group_id", groupId)
      .order("created_at"),
    supabase
      .from("teams")
      .select("id,group_id,name,color,captain_id")
      .eq("group_id", groupId)
      .order("created_at"),
  ]);

  if (groupResult.error || membersResult.error || teamsResult.error) {
    throw new DataLoadError(
      groupResult.error?.message ?? membersResult.error?.message ?? teamsResult.error?.message,
    );
  }

  // RLS hides groups the viewer is not a member of.
  if (!groupResult.data) notFound();

  const members: MemberView[] = (membersResult.data as unknown as MemberRow[]).map((row) => ({
    user_id: row.user_id,
    role: row.role,
    displayName: row.profiles?.display_name ?? `Player ${row.user_id.slice(0, 4)}`,
    avatarUrl: row.profiles?.avatar_url ?? null,
  }));
  const teams = (teamsResult.data ?? []) as Team[];
  const memberNames = new Map(members.map((member) => [member.user_id, member.displayName]));
  const teamNames = new Map(teams.map((team) => [team.id, team.name]));

  return {
    viewer,
    group: groupResult.data as Group,
    members,
    teams,
    isAdmin: members.some((member) => member.user_id === viewer.id && member.role === "admin"),
    isCaptain: teams.some((team) => team.captain_id === viewer.id),
    memberName: (userId) => (userId && memberNames.get(userId)) || "Former member",
    teamName: (teamId) => (teamId && teamNames.get(teamId)) || "TBD",
  };
});

/** Ids of the teams in this group that the viewer plays for. */
export const getMyTeamIds = cache(async (groupId: string): Promise<Set<string>> => {
  const [viewer, supabase] = await Promise.all([requireViewer(), createClient()]);
  const { data, error } = await supabase
    .from("team_members")
    .select("team_id,teams!inner(group_id)")
    .eq("user_id", viewer.id)
    .eq("teams.group_id", groupId);
  if (error) throw new DataLoadError(error.message);
  return new Set((data ?? []).map((row) => row.team_id as string));
});

/** Team id → player ids, for every team in the group. */
export const getTeamRosters = cache(async (groupId: string): Promise<Map<string, string[]>> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("team_members")
    .select("team_id,user_id,teams!inner(group_id)")
    .eq("teams.group_id", groupId)
    .order("created_at");
  if (error) throw new DataLoadError(error.message);
  const rosters = new Map<string, string[]>();
  for (const row of data ?? []) {
    const list = rosters.get(row.team_id as string) ?? [];
    list.push(row.user_id as string);
    rosters.set(row.team_id as string, list);
  }
  return rosters;
});
