import Link from "next/link";
import { Suspense } from "react";

import { CopyInviteLink } from "@/components/copy-invite-link";
import { GroupNav, GroupNavSkeleton } from "@/components/group-nav";
import { LineSkeleton } from "@/components/skeletons";
import { getGroupContext } from "@/lib/data";

type Params = Promise<{ id: string }>;

async function GroupHeader({ params }: { params: Params }) {
  const { id } = await params;
  const { group, members, teams, isAdmin } = await getGroupContext(id);

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="truncate text-3xl font-semibold tracking-tight sm:text-4xl">{group.name}</h1>
          {isAdmin ? (
            <span className="rounded-full bg-emerald-300/10 px-3 py-1 text-xs font-medium text-emerald-300">
              Admin
            </span>
          ) : null}
        </div>
        <p className="mt-2 text-sm text-slate-400">
          {members.length} {members.length === 1 ? "member" : "members"} · {teams.length}{" "}
          {teams.length === 1 ? "team" : "teams"}
        </p>
      </div>
      <CopyInviteLink code={group.invite_code} groupName={group.name} />
    </div>
  );
}

function HeaderSkeleton() {
  return (
    <div className="space-y-3">
      <LineSkeleton className="h-10 w-64" />
      <LineSkeleton className="h-4 w-36" />
    </div>
  );
}

export default function GroupLayout({ children, params }: { children: React.ReactNode; params: Params }) {
  return (
    <div className="space-y-6">
      <Link href="/dashboard" className="text-sm text-slate-400 hover:text-emerald-300">
        ← Dashboard
      </Link>
      <Suspense fallback={<HeaderSkeleton />}>
        <GroupHeader params={params} />
      </Suspense>
      <Suspense fallback={<GroupNavSkeleton />}>
        <GroupNav />
      </Suspense>
      <div className="pt-2">{children}</div>
    </div>
  );
}
