import Link from "next/link";
import { Suspense } from "react";

import { createGroup, joinGroup } from "@/app/actions/groups";
import { respondToTeamInvitation } from "@/app/actions/teams";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { DataError } from "@/components/data-error";
import { LocalTime } from "@/components/local-time";
import { PushSetup } from "@/components/push-setup";
import { RsvpButtons } from "@/components/rsvp-buttons";
import { SectionSkeleton } from "@/components/skeletons";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { MatchSize, RsvpResponse } from "@/lib/types";

type InvitationRow = {
  id: string;
  teams: { name: string; color: string; groups: { name: string } | null } | null;
};

type UpcomingRow = {
  id: string;
  title: string;
  scheduled_at: string;
  location: string;
  match_size: MatchSize;
  group_id: string;
  groups: { name: string } | null;
  match_rsvps: { user_id: string; response: RsvpResponse }[];
};

type GroupRow = {
  id: string;
  name: string;
  group_members: { count: number }[];
};

async function DashboardData() {
  const viewer = await requireViewer();
  const supabase = await createClient();
  const now = new Date().toISOString();

  // Three independent queries in one parallel round-trip.
  const [groupsResult, invitationsResult, upcomingResult] = await Promise.all([
    supabase.from("groups").select("id,name,group_members(count)").order("created_at"),
    supabase
      .from("team_invitations")
      .select("id,teams(name,color,groups(name))")
      .eq("invited_user_id", viewer.id)
      .eq("status", "pending")
      .order("created_at"),
    supabase
      .from("matches")
      .select("id,title,scheduled_at,location,match_size,group_id,groups(name),match_rsvps(user_id,response)")
      .eq("status", "scheduled")
      .gte("scheduled_at", now)
      .order("scheduled_at")
      .limit(6),
  ]);

  if (groupsResult.error || invitationsResult.error || upcomingResult.error) {
    return (
      <DataError
        detail={groupsResult.error?.message ?? invitationsResult.error?.message ?? upcomingResult.error?.message}
      />
    );
  }

  const groups = groupsResult.data as unknown as GroupRow[];
  const invitations = invitationsResult.data as unknown as InvitationRow[];
  const upcoming = upcomingResult.data as unknown as UpcomingRow[];
  const needsReply = upcoming.filter(
    (match) => !match.match_rsvps.some((rsvp) => rsvp.user_id === viewer.id),
  ).length;

  return (
    <div className="space-y-8">
      {invitations.length > 0 ? (
        <section className="panel border-emerald-300/30 p-6">
          <h2 className="text-xl font-semibold">Team invitations</h2>
          <div className="mt-4 space-y-3">
            {invitations.map((invitation) => (
              <div
                key={invitation.id}
                className="flex flex-col gap-4 rounded-2xl bg-white/[0.05] p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-center gap-3">
                  <span className="h-3 w-3 rounded-full" style={{ backgroundColor: invitation.teams?.color ?? "#34d399" }} />
                  <div>
                    <p className="font-medium">{invitation.teams?.name ?? "A team"}</p>
                    <p className="text-sm text-slate-400">in {invitation.teams?.groups?.name ?? "your group"}</p>
                  </div>
                </div>
                <ActionForm action={respondToTeamInvitation} className="flex flex-wrap gap-2">
                  <input type="hidden" name="invitationId" value={invitation.id} />
                  <SubmitButton name="answer" value="accept" pendingText="…">
                    Accept
                  </SubmitButton>
                  <SubmitButton name="answer" value="decline" className="btn-secondary" pendingText="…">
                    Decline
                  </SubmitButton>
                </ActionForm>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {upcoming.length > 0 ? (
        <section>
          <div className="mb-4 flex items-baseline justify-between gap-4">
            <h2 className="text-2xl font-semibold tracking-tight">Upcoming matches</h2>
            {needsReply > 0 ? (
              <span className="rounded-full bg-amber-300/10 px-3 py-1 text-xs font-medium text-amber-200">
                {needsReply} awaiting your RSVP
              </span>
            ) : null}
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            {upcoming.map((match) => {
              const mine = match.match_rsvps.find((rsvp) => rsvp.user_id === viewer.id)?.response ?? null;
              return (
                <article key={match.id} className={`panel p-5 ${mine ? "" : "border-amber-300/30"}`}>
                  <Link href={`/groups/${match.group_id}/matches`} className="group block">
                    <p className="text-xs font-medium tracking-wider text-emerald-300 uppercase">
                      {match.groups?.name}
                    </p>
                    <h3 className="mt-1 text-lg font-semibold group-hover:text-emerald-200">{match.title}</h3>
                    <p className="mt-1 text-sm text-slate-400">
                      <LocalTime iso={match.scheduled_at} /> · {match.location}
                    </p>
                  </Link>
                  <div className="mt-4">
                    <RsvpButtons
                      compact
                      matchId={match.id}
                      response={mine}
                      going={match.match_rsvps.filter((rsvp) => rsvp.response === "going").length}
                      maybe={match.match_rsvps.filter((rsvp) => rsvp.response === "maybe").length}
                      target={match.match_size}
                    />
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ) : null}

      <section>
        <h2 className="mb-4 text-2xl font-semibold tracking-tight">Your groups</h2>
        {groups.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-white/15 px-6 py-12 text-center">
            <h3 className="text-xl font-semibold">No groups yet</h3>
            <p className="mt-2 text-slate-400">
              Create one below for your crew, or paste an invite link a friend sent you.
            </p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {groups.map((group) => (
              <Link
                key={group.id}
                href={`/groups/${group.id}`}
                className="panel group p-6 transition hover:border-emerald-300/35 hover:bg-white/[0.07]"
              >
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-300/15 text-lg font-semibold text-emerald-300">
                  {group.name.slice(0, 1).toUpperCase()}
                </div>
                <h3 className="mt-5 text-xl font-semibold group-hover:text-emerald-200">{group.name}</h3>
                <p className="mt-2 text-sm text-slate-400">
                  {group.group_members[0]?.count ?? 0} members · Open →
                </p>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <div className="space-y-8">
      <div>
        <p className="text-sm font-semibold tracking-widest text-emerald-300 uppercase">Your football hub</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Dashboard</h1>
      </div>

      <PushSetup variant="banner" />

      <Suspense fallback={<SectionSkeleton rows={2} />}>
        <DashboardData />
      </Suspense>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="panel p-6">
          <h2 className="text-xl font-semibold">Create a group</h2>
          <p className="mt-1 text-sm text-slate-400">For your Sunday league, office crew, or friends.</p>
          <ActionForm action={createGroup} className="mt-5 flex flex-col flex-wrap gap-3 sm:flex-row">
            <input
              className="form-input sm:flex-1"
              name="name"
              minLength={2}
              maxLength={60}
              required
              placeholder="Sunday Football Crew"
              aria-label="Group name"
            />
            <SubmitButton pendingText="Creating…" className="btn-primary shrink-0">
              Create group
            </SubmitButton>
          </ActionForm>
        </section>

        <section className="panel p-6">
          <h2 className="text-xl font-semibold">Join a group</h2>
          <p className="mt-1 text-sm text-slate-400">Paste the invite link or code a friend sent you.</p>
          <ActionForm action={joinGroup} className="mt-5 flex flex-col flex-wrap gap-3 sm:flex-row" resetOnSuccess={false}>
            <input
              className="form-input sm:flex-1"
              name="code"
              required
              placeholder="Invite link or code"
              aria-label="Group invite link or code"
            />
            <SubmitButton pendingText="Joining…" className="btn-secondary shrink-0">
              Join group
            </SubmitButton>
          </ActionForm>
        </section>
      </div>
    </div>
  );
}
