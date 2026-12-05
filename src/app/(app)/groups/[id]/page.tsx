import Link from "next/link";
import { Suspense } from "react";

import { createNotice, deleteNotice, markNoticeRead } from "@/app/actions/notices";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { LocalTime } from "@/components/local-time";
import { MatchCard } from "@/components/match-card";
import { SectionSkeleton } from "@/components/skeletons";
import { DataLoadError, getGroupContext, getMyTeamIds } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";
import type { MatchWithRsvps, Notice } from "@/lib/types";

type Params = Promise<{ id: string }>;
type NoticeRow = Notice & { notice_reads: { user_id: string }[] };

async function OverviewContent({ params }: { params: Params }) {
  const { id } = await params;
  const [context, myTeamIds] = await Promise.all([getGroupContext(id), getMyTeamIds(id)]);
  const { viewer, isAdmin, isCaptain, memberName, teams, members } = context;
  const onATeam = myTeamIds.size > 0;
  const supabase = await createClient();
  const now = new Date();

  const [noticesResult, nextMatchResult, awaitingResult] = await Promise.all([
    supabase
      .from("notices")
      .select("id,group_id,title,body,author_id,created_at,notice_reads(user_id)")
      .eq("group_id", id)
      .eq("notice_reads.user_id", viewer.id)
      .order("created_at", { ascending: false })
      .limit(20),
    supabase
      .from("matches")
      .select(
        "id,group_id,title,match_size,scheduled_at,location,duration_minutes,created_by,status,home_team_id,away_team_id,turf_id,home_score,away_score,pickup_teams,match_rsvps(user_id,response)",
      )
      .eq("group_id", id)
      .eq("status", "scheduled")
      .gte("scheduled_at", now.toISOString())
      .order("scheduled_at")
      .limit(1),
    supabase
      .from("matches")
      .select("id", { count: "exact", head: true })
      .eq("group_id", id)
      .eq("status", "scheduled")
      .lt("scheduled_at", now.toISOString()),
  ]);

  if (noticesResult.error || nextMatchResult.error) {
    throw new DataLoadError(noticesResult.error?.message ?? nextMatchResult.error?.message);
  }

  const notices = noticesResult.data as unknown as NoticeRow[];
  const nextMatch = (nextMatchResult.data as unknown as MatchWithRsvps[])[0];
  const canPost = isAdmin || isCaptain;
  const awaitingScores = awaitingResult.count ?? 0;
  const unread = notices.filter((notice) => notice.notice_reads.length === 0).length;

  const gettingStarted = [
    { done: members.length > 1, label: "Invite your friends", hint: "Use the Invite friends button above." },
    isAdmin
      ? { done: teams.length > 0, label: "Create teams and pick captains", href: `/groups/${id}/teams` }
      : { done: onATeam || teams.length === 0, label: "Join a team", href: `/groups/${id}/teams` },
    { done: Boolean(nextMatch), label: "Schedule a match", href: `/groups/${id}/matches` },
  ];
  const showGettingStarted = gettingStarted.some((step) => !step.done);

  return (
    <div className="grid gap-8 lg:grid-cols-[1.2fr_1fr]">
      <div className="space-y-8">
        {awaitingScores > 0 ? (
          <Link
            href={`/groups/${id}/matches`}
            className="panel flex items-center justify-between gap-3 border-amber-300/30 p-5 hover:border-amber-300/50"
          >
            <span>
              <span className="block font-semibold">
                {awaitingScores === 1 ? "1 match is" : `${awaitingScores} matches are`} waiting for a score
              </span>
              <span className="text-sm text-slate-400">Record the result and goal scorers so stats stay up to date.</span>
            </span>
            <span className="text-amber-200">→</span>
          </Link>
        ) : null}
        {showGettingStarted ? (
          <section className="panel border-emerald-300/25 p-6">
            <h2 className="text-lg font-semibold">Get your group playing</h2>
            <ol className="mt-4 space-y-3">
              {gettingStarted.map((step) => (
                <li key={step.label} className="flex items-start gap-3 text-sm">
                  <span
                    className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs ${
                      step.done ? "bg-emerald-300 text-emerald-950" : "border border-white/20 text-slate-500"
                    }`}
                  >
                    {step.done ? "✓" : ""}
                  </span>
                  <span className={step.done ? "text-slate-500 line-through" : "text-slate-200"}>
                    {step.href && !step.done ? (
                      <Link href={step.href} className="underline decoration-emerald-300/40 hover:text-emerald-200">
                        {step.label}
                      </Link>
                    ) : (
                      step.label
                    )}
                    {"hint" in step && !step.done ? <span className="block text-slate-500">{step.hint}</span> : null}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        ) : null}

        <section className="space-y-4">
          <div className="flex items-baseline justify-between">
            <h2 className="text-2xl font-semibold tracking-tight">Next match</h2>
            <Link href={`/groups/${id}/matches`} className="text-sm text-emerald-300 hover:text-emerald-200">
              All matches →
            </Link>
          </div>
          {nextMatch ? (
            <MatchCard match={nextMatch} context={context} now={now.getTime()} />
          ) : (
            <p className="rounded-3xl border border-dashed border-white/15 p-8 text-center text-sm text-slate-400">
              Nothing scheduled.{" "}
              <Link href={`/groups/${id}/matches`} className="text-emerald-300 hover:text-emerald-200">
                Schedule a match
              </Link>
            </p>
          )}
        </section>
      </div>

      <section className="space-y-4">
        <div className="flex items-baseline justify-between">
          <h2 className="text-2xl font-semibold tracking-tight">Notices</h2>
          {unread > 0 ? (
            <span className="rounded-full bg-amber-300/10 px-3 py-1 text-xs font-medium text-amber-200">
              {unread} unread
            </span>
          ) : null}
        </div>

        {canPost ? (
          <details className="panel p-5">
            <summary className="cursor-pointer text-sm font-medium text-emerald-300">+ Post a notice</summary>
            <ActionForm action={createNotice} className="mt-4 space-y-3">
              <input type="hidden" name="groupId" value={id} />
              <input className="form-input" name="title" minLength={2} maxLength={100} required placeholder="Title" aria-label="Notice title" />
              <textarea
                className="form-input min-h-24 resize-y"
                name="body"
                minLength={2}
                maxLength={2000}
                required
                placeholder="What does everyone need to know?"
                aria-label="Notice message"
              />
              <SubmitButton pendingText="Posting…">Post notice</SubmitButton>
            </ActionForm>
          </details>
        ) : null}

        {notices.length === 0 ? (
          <p className="rounded-3xl border border-dashed border-white/15 p-8 text-center text-sm text-slate-400">
            No notices yet.{canPost ? "" : " Group admins and team captains can post them."}
          </p>
        ) : (
          notices.map((notice) => {
            const isUnread = notice.notice_reads.length === 0;
            return (
              <article key={notice.id} className={`panel p-5 ${isUnread ? "border-amber-300/35" : ""}`}>
                <div className="flex items-start justify-between gap-3">
                  <h3 className="font-semibold">{notice.title}</h3>
                  {isUnread ? (
                    <span className="shrink-0 rounded-full bg-amber-300/10 px-2.5 py-0.5 text-xs font-medium text-amber-200">
                      New
                    </span>
                  ) : null}
                </div>
                <p className="mt-2 text-sm leading-6 whitespace-pre-wrap text-slate-300">{notice.body}</p>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <span>
                    {memberName(notice.author_id)} · <LocalTime iso={notice.created_at} style="relative" />
                  </span>
                  <div className="flex gap-1">
                    {isUnread ? (
                      <ActionForm action={markNoticeRead}>
                        <input type="hidden" name="noticeId" value={notice.id} />
                        <SubmitButton className="btn-ghost" pendingText="…">
                          Mark as read
                        </SubmitButton>
                      </ActionForm>
                    ) : null}
                    {notice.author_id === viewer.id || isAdmin ? (
                      <ActionForm action={deleteNotice} confirmMessage="Delete this notice?">
                        <input type="hidden" name="noticeId" value={notice.id} />
                        <SubmitButton className="btn-ghost text-red-300" pendingText="…">
                          Delete
                        </SubmitButton>
                      </ActionForm>
                    ) : null}
                  </div>
                </div>
              </article>
            );
          })
        )}
      </section>
    </div>
  );
}

export default function GroupOverviewPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<SectionSkeleton />}>
      <OverviewContent params={params} />
    </Suspense>
  );
}
