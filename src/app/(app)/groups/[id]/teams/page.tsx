import Link from "next/link";
import { Suspense } from "react";

import {
  cancelInvitation,
  createTeam,
  deleteTeam,
  inviteTeamMember,
  makeCaptain,
  removeTeamMember,
  requestToJoinTeam,
  respondToJoinRequest,
  respondToTeamInvitation,
  withdrawJoinRequest,
} from "@/app/actions/teams";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { SectionSkeleton } from "@/components/skeletons";
import { DataLoadError, getGroupContext } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";
import type { MemberView, TeamMember } from "@/lib/types";

type Params = Promise<{ id: string }>;
type PendingRow = { id: string; team_id: string; invited_user_id: string; kind: "invite" | "request" };

const colors = [
  { value: "#34d399", label: "Green" },
  { value: "#60a5fa", label: "Blue" },
  { value: "#f87171", label: "Red" },
  { value: "#fbbf24", label: "Amber" },
  { value: "#a78bfa", label: "Purple" },
  { value: "#f472b6", label: "Pink" },
  { value: "#f8fafc", label: "White" },
  { value: "#fb923c", label: "Orange" },
];

function CreateTeamForm({ groupId, members, viewerId }: { groupId: string; members: MemberView[]; viewerId: string }) {
  return (
    <details className="panel group p-6">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4">
        <span>
          <span className="text-xl font-semibold">Create a team</span>
          <span className="mt-1 block text-sm text-slate-400">
            As an admin you pick the captain, who can then invite players.
          </span>
        </span>
        <span className="btn-primary shrink-0 group-open:hidden">+ New team</span>
      </summary>
      <ActionForm action={createTeam} className="mt-5 grid gap-3 sm:grid-cols-[1fr_9rem_1fr_auto]">
        <input type="hidden" name="groupId" value={groupId} />
        <input className="form-input" name="name" minLength={2} maxLength={60} required placeholder="Team name" aria-label="Team name" />
        <select className="form-input" name="color" defaultValue="#34d399" aria-label="Team color">
          {colors.map((color) => (
            <option key={color.value} value={color.value}>
              {color.label}
            </option>
          ))}
        </select>
        <select className="form-input" name="captainId" defaultValue={viewerId} aria-label="Captain">
          {members.map((member) => (
            <option key={member.user_id} value={member.user_id}>
              Captain: {member.user_id === viewerId ? "me" : member.displayName}
            </option>
          ))}
        </select>
        <SubmitButton pendingText="Creating…">Create team</SubmitButton>
      </ActionForm>
    </details>
  );
}

async function TeamsContent({ params }: { params: Params }) {
  const { id } = await params;
  const supabase = await createClient();

  const [context, rosterResult, pendingResult] = await Promise.all([
    getGroupContext(id),
    supabase.from("team_members").select("team_id,user_id,role,teams!inner(group_id)").eq("teams.group_id", id),
    // RLS returns only rows the viewer may see: their own invites/requests,
    // plus everything for teams they manage.
    supabase
      .from("team_invitations")
      .select("id,team_id,invited_user_id,kind,teams!inner(group_id)")
      .eq("teams.group_id", id)
      .eq("status", "pending"),
  ]);

  if (rosterResult.error || pendingResult.error) {
    throw new DataLoadError(rosterResult.error?.message ?? pendingResult.error?.message);
  }

  const { viewer, isAdmin, teams, members, memberName } = context;
  const roster = rosterResult.data as unknown as TeamMember[];
  const pendingRows = pendingResult.data as unknown as PendingRow[];

  return (
    <div className="space-y-6">
      {isAdmin ? (
        <CreateTeamForm groupId={id} members={members} viewerId={viewer.id} />
      ) : (
        <p className="rounded-2xl bg-white/[0.04] px-4 py-3 text-sm text-slate-400">
          Group admins create teams. Ask to join one below, or accept an invite from a captain.
        </p>
      )}

      {teams.length === 0 ? (
        <p className="rounded-3xl border border-dashed border-white/15 p-8 text-center text-sm text-slate-400">
          No teams yet.{isAdmin ? " Create the first one above." : ""}
        </p>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          {teams.map((team) => {
            const players = roster
              .filter((member) => member.team_id === team.id)
              .sort((a, b) => (a.role === "captain" ? -1 : b.role === "captain" ? 1 : 0));
            const pending = pendingRows.filter((row) => row.team_id === team.id);
            const invites = pending.filter((row) => row.kind === "invite");
            const requests = pending.filter((row) => row.kind === "request");
            const taken = new Set([...players.map((p) => p.user_id), ...pending.map((row) => row.invited_user_id)]);
            const available = members.filter((member) => !taken.has(member.user_id));
            const canManage = isAdmin || team.captain_id === viewer.id;
            const isPlayer = players.some((player) => player.user_id === viewer.id);
            const myInvite = invites.find((row) => row.invited_user_id === viewer.id);
            const myRequest = requests.find((row) => row.invited_user_id === viewer.id);

            return (
              <article key={team.id} className="panel flex flex-col p-6">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <span className="h-4 w-4 rounded-full ring-2 ring-white/10" style={{ backgroundColor: team.color }} />
                    <h3 className="text-xl font-semibold">{team.name}</h3>
                  </div>
                  <span className="rounded-full bg-white/[0.06] px-3 py-1 text-xs text-slate-400">
                    {players.length} {players.length === 1 ? "player" : "players"}
                  </span>
                </div>

                {/* The viewer's own status with this team */}
                {isPlayer ? (
                  <Link
                    href={`/groups/${id}/chat/${team.id}`}
                    className="mt-4 inline-flex w-fit items-center gap-2 rounded-full bg-emerald-300/10 px-4 py-2 text-sm font-medium text-emerald-200 hover:bg-emerald-300/20"
                  >
                    💬 Team chat
                  </Link>
                ) : myInvite ? (
                  <div className="mt-4 rounded-2xl border border-emerald-300/30 bg-emerald-300/[0.06] p-4">
                    <p className="text-sm text-emerald-100">You&apos;re invited to join {team.name}.</p>
                    <ActionForm action={respondToTeamInvitation} className="mt-3 flex flex-wrap gap-2">
                      <input type="hidden" name="invitationId" value={myInvite.id} />
                      <SubmitButton name="answer" value="accept" pendingText="…">
                        Accept
                      </SubmitButton>
                      <SubmitButton name="answer" value="decline" className="btn-secondary" pendingText="…">
                        Decline
                      </SubmitButton>
                    </ActionForm>
                  </div>
                ) : myRequest ? (
                  <ActionForm action={withdrawJoinRequest} className="mt-4 flex flex-wrap items-center gap-3">
                    <input type="hidden" name="requestId" value={myRequest.id} />
                    <span className="text-sm text-amber-200">Request sent. Waiting for the captain.</span>
                    <SubmitButton className="btn-ghost" pendingText="…">
                      Withdraw
                    </SubmitButton>
                  </ActionForm>
                ) : (
                  <ActionForm action={requestToJoinTeam} className="mt-4 flex flex-wrap items-center gap-3">
                    <input type="hidden" name="teamId" value={team.id} />
                    <SubmitButton className="btn-secondary" pendingText="Sending…">
                      Ask to join
                    </SubmitButton>
                  </ActionForm>
                )}

                <ul className="mt-5 divide-y divide-white/5">
                  {players.map((player) => (
                    <li key={player.user_id} className="flex items-center justify-between gap-2 py-2 text-sm">
                      <span className="text-slate-200">
                        {memberName(player.user_id)}
                        {player.user_id === viewer.id ? <span className="text-slate-500"> (you)</span> : null}
                      </span>
                      {player.role === "captain" ? (
                        <span className="text-xs font-medium text-emerald-300">Captain</span>
                      ) : canManage ? (
                        <span className="flex gap-1">
                          <ActionForm action={makeCaptain} confirmMessage={`Make ${memberName(player.user_id)} captain?`}>
                            <input type="hidden" name="teamId" value={team.id} />
                            <input type="hidden" name="userId" value={player.user_id} />
                            <SubmitButton className="btn-ghost" pendingText="…">
                              Make captain
                            </SubmitButton>
                          </ActionForm>
                          <ActionForm action={removeTeamMember} confirmMessage={`Remove ${memberName(player.user_id)}?`}>
                            <input type="hidden" name="teamId" value={team.id} />
                            <input type="hidden" name="userId" value={player.user_id} />
                            <SubmitButton className="btn-ghost text-red-300" pendingText="…">
                              Remove
                            </SubmitButton>
                          </ActionForm>
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>

                {canManage && requests.length > 0 ? (
                  <div className="mt-4 space-y-2 rounded-2xl bg-amber-300/[0.06] p-3">
                    <p className="text-xs font-medium tracking-wider text-amber-200 uppercase">Join requests</p>
                    {requests.map((request) => (
                      <ActionForm key={request.id} action={respondToJoinRequest} className="flex flex-wrap items-center justify-between gap-2">
                        <input type="hidden" name="requestId" value={request.id} />
                        <span className="text-sm">{memberName(request.invited_user_id)}</span>
                        <span className="flex gap-1">
                          <SubmitButton name="answer" value="approve" className="btn-primary px-3 py-1 text-xs" pendingText="…">
                            Approve
                          </SubmitButton>
                          <SubmitButton name="answer" value="decline" className="btn-ghost" pendingText="…">
                            Decline
                          </SubmitButton>
                        </span>
                      </ActionForm>
                    ))}
                  </div>
                ) : null}

                {canManage && invites.length > 0 ? (
                  <div className="mt-3 space-y-1">
                    {invites.map((invite) => (
                      <div key={invite.id} className="flex items-center justify-between text-sm text-slate-400">
                        <span>
                          {memberName(invite.invited_user_id)} <span className="text-xs">(invited, waiting)</span>
                        </span>
                        <ActionForm action={cancelInvitation}>
                          <input type="hidden" name="invitationId" value={invite.id} />
                          <SubmitButton className="btn-ghost" pendingText="…">
                            Cancel
                          </SubmitButton>
                        </ActionForm>
                      </div>
                    ))}
                  </div>
                ) : null}

                <div className="mt-auto pt-5">
                  {canManage ? (
                    <div className="space-y-3 border-t border-white/10 pt-5">
                      {available.length > 0 ? (
                        <ActionForm action={inviteTeamMember} className="flex flex-col flex-wrap gap-3 sm:flex-row">
                          <input type="hidden" name="teamId" value={team.id} />
                          <select
                            className="form-input sm:flex-1"
                            name="invitedUserId"
                            required
                            defaultValue=""
                            aria-label={`Invite a player to ${team.name}`}
                          >
                            <option value="" disabled>
                              Invite a group member…
                            </option>
                            {available.map((member) => (
                              <option key={member.user_id} value={member.user_id}>
                                {member.displayName}
                              </option>
                            ))}
                          </select>
                          <SubmitButton className="btn-secondary shrink-0" pendingText="Inviting…">
                            Invite
                          </SubmitButton>
                        </ActionForm>
                      ) : (
                        <p className="text-sm text-slate-500">Everyone in the group is on this team or invited.</p>
                      )}
                    </div>
                  ) : null}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {isPlayer && team.captain_id !== viewer.id ? (
                      <ActionForm action={removeTeamMember} confirmMessage={`Leave ${team.name}?`}>
                        <input type="hidden" name="teamId" value={team.id} />
                        <input type="hidden" name="userId" value={viewer.id} />
                        <SubmitButton className="btn-ghost" pendingText="Leaving…">
                          Leave team
                        </SubmitButton>
                      </ActionForm>
                    ) : null}
                    {isAdmin ? (
                      <ActionForm action={deleteTeam} confirmMessage={`Delete ${team.name}? Its chat is deleted too.`}>
                        <input type="hidden" name="teamId" value={team.id} />
                        <SubmitButton className="btn-ghost text-red-300" pendingText="Deleting…">
                          Delete team
                        </SubmitButton>
                      </ActionForm>
                    ) : null}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function TeamsPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<SectionSkeleton />}>
      <TeamsContent params={params} />
    </Suspense>
  );
}
