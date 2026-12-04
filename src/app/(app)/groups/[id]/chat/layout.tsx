import { Suspense } from "react";

import { ChatChannels } from "@/components/chat-channels";
import { getGroupContext, getMyTeamIds } from "@/lib/data";

type Params = Promise<{ id: string }>;

async function Channels({ params }: { params: Params }) {
  const { id } = await params;
  const [{ teams }, myTeamIds] = await Promise.all([getGroupContext(id), getMyTeamIds(id)]);
  const myTeams = teams.filter((team) => myTeamIds.has(team.id));

  return (
    <div className="space-y-2">
      <p className="hidden px-3 text-xs font-medium tracking-wider text-slate-500 uppercase lg:block">Chats</p>
      <ChatChannels
        channels={[
          { href: `/groups/${id}/chat`, label: "Everyone" },
          ...myTeams.map((team) => ({ href: `/groups/${id}/chat/${team.id}`, label: team.name, color: team.color })),
        ]}
      />
      {myTeams.length === 0 ? (
        <p className="hidden px-3 text-xs text-slate-500 lg:block">Join a team to get its private chat.</p>
      ) : null}
    </div>
  );
}

export default function ChatLayout({ children, params }: { children: React.ReactNode; params: Params }) {
  return (
    <div className="grid gap-4 lg:grid-cols-[14rem_1fr]">
      <Suspense fallback={<div className="skeleton h-10 rounded-xl lg:h-40" />}>
        <Channels params={params} />
      </Suspense>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
