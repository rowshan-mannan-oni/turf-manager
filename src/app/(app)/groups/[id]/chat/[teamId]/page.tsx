import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { GroupChat } from "@/components/group-chat";
import { SectionSkeleton } from "@/components/skeletons";
import { DataLoadError, getGroupContext, getMyTeamIds, isUuid } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";
import type { ChatMessage } from "@/lib/types";

type Params = Promise<{ id: string; teamId: string }>;

const PAGE_SIZE = 50;

async function TeamChatContent({ params }: { params: Params }) {
  const { id, teamId } = await params;
  if (!isUuid(teamId)) notFound();

  const [context, myTeamIds] = await Promise.all([getGroupContext(id), getMyTeamIds(id)]);
  const team = context.teams.find((item) => item.id === teamId);
  if (!team) notFound();

  if (!myTeamIds.has(teamId)) {
    return (
      <section className="panel p-8 text-center">
        <h2 className="text-lg font-semibold">{team.name} chat is private</h2>
        <p className="mt-2 text-sm text-slate-400">Only players on {team.name} can read and post here.</p>
        <Link href={`/groups/${id}/teams`} className="btn-secondary mt-5">
          Ask to join the team
        </Link>
      </section>
    );
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("messages")
    .select("id,group_id,team_id,author_id,body,created_at")
    .eq("team_id", teamId)
    .order("created_at", { ascending: false })
    .limit(PAGE_SIZE);
  if (error) throw new DataLoadError(error.message);

  const messages = (data as ChatMessage[]).reverse();
  const names = Object.fromEntries(context.members.map((member) => [member.user_id, member.displayName]));

  return (
    <GroupChat
      groupId={id}
      teamId={teamId}
      title={`${team.name} · team only`}
      viewerId={context.viewer.id}
      canModerate={team.captain_id === context.viewer.id}
      initialMessages={messages}
      initialHasMore={messages.length === PAGE_SIZE}
      names={names}
    />
  );
}

export default function TeamChatPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<SectionSkeleton rows={1} />}>
      <TeamChatContent params={params} />
    </Suspense>
  );
}
