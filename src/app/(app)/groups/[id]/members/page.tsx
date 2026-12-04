import { Suspense } from "react";

import { deleteGroup, removeMember, resetInviteCode, updateMemberRole } from "@/app/actions/groups";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { SectionSkeleton } from "@/components/skeletons";
import { getGroupContext } from "@/lib/data";

type Params = Promise<{ id: string }>;

async function MembersContent({ params }: { params: Params }) {
  const { id } = await params;
  const { group, members, viewer, isAdmin } = await getGroupContext(id);
  const sorted = [...members].sort(
    (a, b) => (a.role === b.role ? a.displayName.localeCompare(b.displayName) : a.role === "admin" ? -1 : 1),
  );

  return (
    <div className="space-y-8">
      <section className="panel p-6">
        <h2 className="text-xl font-semibold">Members ({members.length})</h2>
        <ul className="mt-4 divide-y divide-white/5">
          {sorted.map((member) => {
            const isSelf = member.user_id === viewer.id;
            return (
              <li key={member.user_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-300/10 text-sm font-semibold text-emerald-300">
                    {member.displayName.slice(0, 1).toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">
                      {member.displayName}
                      {isSelf ? <span className="text-slate-500"> (you)</span> : null}
                    </p>
                    <p className="text-xs text-slate-500 capitalize">{member.role}</p>
                  </div>
                </div>
                <div className="flex gap-1">
                  {isAdmin && !isSelf ? (
                    <>
                      <ActionForm action={updateMemberRole}>
                        <input type="hidden" name="groupId" value={id} />
                        <input type="hidden" name="userId" value={member.user_id} />
                        <input type="hidden" name="role" value={member.role === "admin" ? "member" : "admin"} />
                        <SubmitButton className="btn-ghost" pendingText="…">
                          {member.role === "admin" ? "Make member" : "Make admin"}
                        </SubmitButton>
                      </ActionForm>
                      <ActionForm action={removeMember} confirmMessage={`Remove ${member.displayName} from the group?`}>
                        <input type="hidden" name="groupId" value={id} />
                        <input type="hidden" name="userId" value={member.user_id} />
                        <SubmitButton className="btn-ghost text-red-300" pendingText="…">
                          Remove
                        </SubmitButton>
                      </ActionForm>
                    </>
                  ) : null}
                  {isSelf ? (
                    <ActionForm action={removeMember} confirmMessage={`Leave ${group.name}?`}>
                      <input type="hidden" name="groupId" value={id} />
                      <input type="hidden" name="userId" value={member.user_id} />
                      <SubmitButton className="btn-ghost" pendingText="Leaving…">
                        Leave group
                      </SubmitButton>
                    </ActionForm>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {isAdmin ? (
        <section className="panel border-red-400/20 p-6">
          <h2 className="text-xl font-semibold">Admin settings</h2>
          <div className="mt-4 space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-slate-400">Invite link leaked? Create a new one; old links stop working.</p>
              <ActionForm action={resetInviteCode} confirmMessage="Reset the invite link? Old links will stop working.">
                <input type="hidden" name="groupId" value={id} />
                <SubmitButton className="btn-secondary" pendingText="Resetting…">
                  Reset invite link
                </SubmitButton>
              </ActionForm>
            </div>
            <div className="flex flex-col gap-3 border-t border-white/10 pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-slate-400">Delete the group with all its teams, matches, and chat.</p>
              <ActionForm action={deleteGroup} confirmMessage={`Delete ${group.name} permanently? This cannot be undone.`}>
                <input type="hidden" name="groupId" value={id} />
                <SubmitButton className="btn-secondary border-red-400/30 text-red-200" pendingText="Deleting…">
                  Delete group
                </SubmitButton>
              </ActionForm>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}

export default function MembersPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<SectionSkeleton rows={2} />}>
      <MembersContent params={params} />
    </Suspense>
  );
}
