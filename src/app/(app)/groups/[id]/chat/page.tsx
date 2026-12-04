import { Suspense } from "react";

import { GroupChat } from "@/components/group-chat";
import { SectionSkeleton } from "@/components/skeletons";
import { DataLoadError, getGroupContext } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";
import type { ChatMessage } from "@/lib/types";

type Params = Promise<{ id: string }>;

const PAGE_SIZE = 50;

async function ChatContent({ params }: { params: Params }) {
  const { id } = await params;
  const supabase = await createClient();
  const [context, messagesResult] = await Promise.all([
    getGroupContext(id),
    supabase
      .from("messages")
      .select("id,group_id,team_id,author_id,body,created_at")
      .eq("group_id", id)
      .is("team_id", null)
      .order("created_at", { ascending: false })
      .limit(PAGE_SIZE),
  ]);

  if (messagesResult.error) throw new DataLoadError(messagesResult.error.message);

  const messages = (messagesResult.data as ChatMessage[]).reverse();
  const names = Object.fromEntries(context.members.map((member) => [member.user_id, member.displayName]));

  return (
    <GroupChat
      groupId={id}
      teamId={null}
      title="Everyone"
      viewerId={context.viewer.id}
      canModerate={context.isAdmin}
      initialMessages={messages}
      initialHasMore={messages.length === PAGE_SIZE}
      names={names}
    />
  );
}

export default function ChatPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<SectionSkeleton rows={1} />}>
      <ChatContent params={params} />
    </Suspense>
  );
}
