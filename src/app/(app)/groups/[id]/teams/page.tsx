import { Suspense } from "react";

import {
  cancelInvitation,
  createTeam,
  deleteTeam,
  inviteTeamMember,
  makeCaptain,
  removeTeamMember,
} from "@/app/actions/teams";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { SectionSkeleton } from "@/components/skeletons";
import { DataLoadError, getGroupContext } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";
import type { TeamMember } from "@/lib/types";

type Params = Promise<{ id: string }>;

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

async function TeamsContent({ params }: { params: Params }) {
  const { id } = await params;
  const supabase = await createClient();

  // Filtering through the embedded team avoids a second round-trip for ids.
  const [context, rosterResult, invitesResult] = await Promise.all([
    getGroupContext(id),
    supabase.from("team_members").select("team_id,user_id,role,teams!inner(group_id)").eq("teams.group_id", id),
    supabase
      .from("team_invitations")
      .select("id,team_id,invited_user_id,teams!inner(group_id)")
      .eq("teams.group_id", id)
      .eq("status", "pending"),
  ]);

  if (rosterResult.error || invitesResult.error) {
    throw new DataLoadError(rosterResult.error?.message ?? invitesResult.error?.message);
  }

  const { viewer, isAdmin, teams, members, memberName } = context;
  const roster = rosterResult.data as unknown as TeamMember[];
  const invites = invitesResult.data as { id: string; team_id: string; invited_user_id: string }[];

  return (
    <div className="space-y-6">
      <details className="panel group p-6">
        <summary className="flex cursor-pointer list-none items-center justify-between">
          <span>
            <span className="text-xl font-semibold">Create a team</span>
            <span className="mt-1 block text-sm text-slate-400">You&apos;ll be captain and can invite group members.</span>
          </span>
          <span className="btn-primary group-open:hidden">+ New team</span>
        </summary>
        <ActionForm action={createTeam} className="mt-5 flex flex-col flex-wrap gap-3 sm:flex-row">
          <input type="hidden" name="groupId" value={id} />
          <input
            className="form-input sm:flex-1"
            name="name"
            minLength={2}
            maxLength={60}
            required
            placeholder="Team name"
            aria-label="Team name"
          />
          <select className="form-input sm:w-36" name="color" defaultValue="#34d399" aria-label="Team color">
            {colors.map((color) => (
              <option key={color.value} value={color.value}>
                {color.label}
              </option>
            ))}
          </select>
          <SubmitButton pendingText="Creating…">Create team</SubmitButton>
        </ActionForm>
      </details>

      {teams.length === 0 ? (
        <p className="rounded-3xl border border-dashed border-white/15 p-8 text-center text-sm text-slate-400">
          No teams yet. Create the first one above.
        </p>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          {teams.map((team) => {
            const players = roster
              .filter((member) => member.team_id === team.id)
              .sort((a, b) => (a.role === "captain" ? -1 : b.role === "captain" ? 1 : 0));
            const pending = invites.filter((invite) => invite.team_id === team.id);
            const taken = new Set([...players.map((p) => p.user_id), ...pending.map((i) => i.invited_user_id)]);
            const available = members.filter((member) => !taken.has(member.user_id));
            const canManage = isAdmin || team.captain_id === viewer.id;
            const isPlayer = players.some((player) => player.user_id === viewer.id);

            return (
              <article key={team.id} className="panel p-6">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <span className="h-4 w-4 rounded-full ring-2 ring-white/10" style={{ backgroundColor: team.color }} />
                    <h3 className="text-xl font-semibold">{team.name}</h3>
                  </div>
                  <span className="rounded-full bg-white/[0.06] px-3 py-1 text-xs text-slate-400">
                    {players.length} {players.length === 1 ? "player" : "players"}
                  </span>
                </div>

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

                {pending.length > 0 ? (
                  <div className="mt-3 space-y-1">
                    {pending.map((invite) => (
                      <div key={invite.id} className="flex items-center justify-between text-sm text-slate-400">
                        <span>
                          {memberName(invite.invited_user_id)} <span className="text-xs">(invited)</span>
                        </span>
                        {canManage ? (
                          <ActionForm action={cancelInvitation}>
                            <input type="hidden" name="invitationId" value={invite.id} />
                            <SubmitButton className="btn-ghost" pendingText="…">
                              Cancel
                            </SubmitButton>
                          </ActionForm>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : null}

                {canManage ? (
                  <div className="mt-5 space-y-3 border-t border-white/10 pt-5">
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
                    <ActionForm action={deleteTeam} confirmMessage={`Delete ${team.name}? This can't be undone.`}>
                      <input type="hidden" name="teamId" value={team.id} />
                      <SubmitButton className="btn-ghost text-red-300" pendingText="Deleting…">
                        Delete team
                      </SubmitButton>
                    </ActionForm>
                  </div>
                ) : isPlayer ? (
                  <div className="mt-5 border-t border-white/10 pt-4">
                    <ActionForm action={removeTeamMember} confirmMessage={`Leave ${team.name}?`}>
                      <input type="hidden" name="teamId" value={team.id} />
                      <input type="hidden" name="userId" value={viewer.id} />
                      <SubmitButton className="btn-ghost" pendingText="Leaving…">
                        Leave team
                      </SubmitButton>
                    </ActionForm>
                  </div>
                ) : null}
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
