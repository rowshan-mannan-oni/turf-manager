"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";

import { LocalTime } from "@/components/local-time";
import { createClient } from "@/lib/supabase/client";
import type { ChatMessage } from "@/lib/types";

const PAGE_SIZE = 50;

type GroupChatProps = {
  groupId: string;
  /** Set for a team chat; null for the whole-group chat. */
  teamId: string | null;
  title: string;
  viewerId: string;
  /** Group admin (group chat) or team captain (team chat). */
  canModerate: boolean;
  initialMessages: ChatMessage[];
  initialHasMore: boolean;
  names: Record<string, string>;
};

/**
 * Live chat over Supabase Realtime. RLS restricts group chat to group members
 * and team chat to that team's members.
 */
export function GroupChat({
  groupId,
  teamId,
  title,
  viewerId,
  canModerate,
  initialMessages,
  initialHasMore,
  names,
}: GroupChatProps) {
  const supabase = useMemo(() => createClient(), []);
  const [messages, setMessages] = useState(initialMessages);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [live, setLive] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);

  useEffect(() => {
    const channel = supabase
      .channel(`chat:${teamId ?? groupId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: teamId ? `team_id=eq.${teamId}` : `group_id=eq.${groupId}`,
        },
        (payload) => {
          const message = payload.new as ChatMessage;
          // The group filter also matches team messages the viewer can see.
          if ((message.team_id ?? null) !== teamId) return;
          setMessages((current) => (current.some((m) => m.id === message.id) ? current : [...current, message]));
        },
      )
      .subscribe((status) => setLive(status === "SUBSCRIBED"));

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [groupId, teamId, supabase]);

  useEffect(() => {
    if (stickToBottom.current) bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = draft.trim();
    if (!body || sending) return;

    setSending(true);
    setError("");
    stickToBottom.current = true;
    const { data, error: insertError } = await supabase
      .from("messages")
      .insert({ group_id: groupId, team_id: teamId, body })
      .select("id,group_id,team_id,author_id,body,created_at")
      .single();
    setSending(false);

    if (insertError || !data) {
      setError("Message not sent. Check your connection and try again.");
      return;
    }
    setDraft("");
    setMessages((current) => (current.some((m) => m.id === data.id) ? current : [...current, data]));
  }

  async function loadOlder() {
    const oldest = messages[0];
    if (!oldest) return;
    stickToBottom.current = false;
    const base = supabase.from("messages").select("id,group_id,team_id,author_id,body,created_at");
    const scoped = teamId ? base.eq("team_id", teamId) : base.eq("group_id", groupId).is("team_id", null);
    const { data, error: loadError } = await scoped
      .lt("created_at", oldest.created_at)
      .order("created_at", { ascending: false })
      .limit(PAGE_SIZE);
    if (loadError || !data) return;
    setHasMore(data.length === PAGE_SIZE);
    setMessages((current) => [...data.reverse(), ...current]);
  }

  async function remove(id: string) {
    if (!window.confirm("Delete this message?")) return;
    const { error: deleteError } = await supabase.from("messages").delete().eq("id", id);
    if (!deleteError) setMessages((current) => current.filter((message) => message.id !== id));
  }

  return (
    <section className="panel flex h-[70vh] min-h-96 flex-col overflow-hidden">
      <div className="flex items-center justify-between border-b border-white/10 px-5 py-3">
        <h2 className="font-semibold">{title}</h2>
        <span className="flex items-center gap-2 text-xs text-slate-400">
          <span className={`h-2 w-2 rounded-full ${live ? "bg-emerald-400" : "bg-slate-600"}`} />
          {live ? "Live" : "Connecting…"}
        </span>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
        {hasMore ? (
          <div className="text-center">
            <button type="button" className="btn-ghost" onClick={loadOlder}>
              Load older messages
            </button>
          </div>
        ) : null}
        {messages.length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-500">No messages yet. Say hello 👋</p>
        ) : null}
        {messages.map((message, index) => {
          const mine = message.author_id === viewerId;
          const previous = messages[index - 1];
          const grouped = previous?.author_id === message.author_id;
          return (
            <div key={message.id} className={`group flex flex-col ${mine ? "items-end" : "items-start"}`}>
              {!grouped ? (
                <span className="mb-1 text-xs text-slate-500">
                  {mine ? "You" : (names[message.author_id] ?? "Former member")} ·{" "}
                  <LocalTime iso={message.created_at} style="relative" />
                </span>
              ) : null}
              <div className="flex max-w-[85%] items-center gap-2">
                {mine || canModerate ? (
                  <button
                    type="button"
                    onClick={() => remove(message.id)}
                    className="hidden text-xs text-slate-500 group-hover:block hover:text-red-300"
                    aria-label="Delete message"
                  >
                    ✕
                  </button>
                ) : null}
                <p
                  className={`rounded-2xl px-4 py-2 text-sm whitespace-pre-wrap break-words ${
                    mine ? "bg-emerald-300 text-emerald-950" : "bg-white/[0.08] text-slate-100"
                  }`}
                >
                  {message.body}
                </p>
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      <form onSubmit={send} className="flex gap-2 border-t border-white/10 p-3">
        <input
          className="form-input"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          maxLength={1000}
          placeholder={teamId ? "Message your team…" : "Message the group…"}
          aria-label="Message"
        />
        <button className="btn-primary shrink-0" type="submit" disabled={sending || !draft.trim()}>
          {sending ? "…" : "Send"}
        </button>
      </form>
      {error ? <p className="px-4 pb-3 text-sm text-red-300">{error}</p> : null}
    </section>
  );
}
