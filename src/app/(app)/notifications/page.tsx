import Link from "next/link";
import { Suspense } from "react";

import { clearReadNotifications, markAllNotificationsRead } from "@/app/actions/notifications";
import { respondToJoinRequest, respondToTeamInvitation } from "@/app/actions/teams";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { DataError } from "@/components/data-error";
import { LocalTime } from "@/components/local-time";
import { SectionSkeleton } from "@/components/skeletons";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { AppNotification } from "@/lib/types";

const icons: Record<string, string> = {
  team_invite: "✉️",
  join_request: "🙋",
  invite_accepted: "✅",
  request_accepted: "✅",
  invite_declined: "➖",
  request_declined: "➖",
  team_captain: "©️",
  team_removed: "➖",
  match_created: "⚽",
  match_cancelled: "🚫",
  match_result: "🏁",
  pickup_teams: "🎽",
  notice: "📌",
  tournament_created: "🏆",
  fixture_result: "🏁",
  member_joined: "👋",
  match_reminder: "⏰",
  match_rsvp_nudge: "❓",
  fixture_reminder: "⏰",
  fixture_scheduled: "📅",
  tournament_redrawn: "🔀",
};

async function NotificationList() {
  const viewer = await requireViewer();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("notifications")
    .select("id,type,title,body,link,data,read_at,created_at")
    .eq("user_id", viewer.id)
    .order("created_at", { ascending: false })
    .limit(60);

  if (error) return <DataError detail={error.message} />;
  const notifications = data as AppNotification[];

  // Which invitations/requests are still waiting for an answer?
  const invitationIds = notifications
    .filter((item) => item.type === "team_invite" || item.type === "join_request")
    .map((item) => item.data.invitation_id)
    .filter((id): id is string => typeof id === "string");
  const pending = new Set<string>();
  if (invitationIds.length > 0) {
    const { data: rows } = await supabase
      .from("team_invitations")
      .select("id")
      .in("id", invitationIds)
      .eq("status", "pending");
    rows?.forEach((row) => pending.add(row.id));
  }

  const unread = notifications.filter((item) => !item.read_at).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-400">{unread > 0 ? `${unread} unread` : "You're all caught up."}</p>
        <div className="flex gap-2">
          {unread > 0 ? (
            <ActionForm action={markAllNotificationsRead}>
              <SubmitButton className="btn-secondary" pendingText="…">
                Mark all as read
              </SubmitButton>
            </ActionForm>
          ) : null}
          {notifications.length > unread ? (
            <ActionForm action={clearReadNotifications} confirmMessage="Delete all read notifications?">
              <SubmitButton className="btn-ghost" pendingText="…">
                Clear read
              </SubmitButton>
            </ActionForm>
          ) : null}
        </div>
      </div>

      {notifications.length === 0 ? (
        <p className="rounded-3xl border border-dashed border-white/15 p-10 text-center text-sm text-slate-400">
          No notifications yet. You&apos;ll hear about invites, new matches, results, and notices here.
        </p>
      ) : (
        <ul className="space-y-2">
          {notifications.map((item) => {
            const invitationId = item.data.invitation_id;
            const awaiting = typeof invitationId === "string" && pending.has(invitationId);
            return (
              <li
                key={item.id}
                className={`panel flex gap-3 p-4 ${item.read_at ? "opacity-75" : "border-amber-300/30 bg-amber-300/[0.04]"}`}
              >
                <span className="text-lg leading-6" aria-hidden="true">
                  {icons[item.type] ?? "🔔"}
                </span>
                <div className="min-w-0 flex-1">
                  <a href={`/notifications/${item.id}/open`} className="group block">
                    <p className={`text-sm ${item.read_at ? "text-slate-300" : "font-medium text-slate-100"} group-hover:text-emerald-200`}>
                      {item.title}
                    </p>
                    {item.body ? <p className="mt-0.5 text-sm text-slate-400">{item.body}</p> : null}
                    <p className="mt-1 text-xs text-slate-500">
                      <LocalTime iso={item.created_at} style="relative" />
                    </p>
                  </a>

                  {awaiting && item.type === "team_invite" ? (
                    <ActionForm action={respondToTeamInvitation} className="mt-3 flex flex-wrap gap-2">
                      <input type="hidden" name="invitationId" value={invitationId} />
                      <SubmitButton name="answer" value="accept" className="btn-primary px-4 py-1.5" pendingText="…">
                        Accept
                      </SubmitButton>
                      <SubmitButton name="answer" value="decline" className="btn-secondary px-4 py-1.5" pendingText="…">
                        Decline
                      </SubmitButton>
                    </ActionForm>
                  ) : null}
                  {awaiting && item.type === "join_request" ? (
                    <ActionForm action={respondToJoinRequest} className="mt-3 flex flex-wrap gap-2">
                      <input type="hidden" name="requestId" value={invitationId} />
                      <SubmitButton name="answer" value="approve" className="btn-primary px-4 py-1.5" pendingText="…">
                        Approve
                      </SubmitButton>
                      <SubmitButton name="answer" value="decline" className="btn-secondary px-4 py-1.5" pendingText="…">
                        Decline
                      </SubmitButton>
                    </ActionForm>
                  ) : null}
                  {!awaiting && (item.type === "team_invite" || item.type === "join_request") ? (
                    <p className="mt-2 text-xs text-slate-500">Already answered.</p>
                  ) : null}
                </div>
                {!item.read_at ? <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-amber-300" aria-label="Unread" /> : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export default function NotificationsPage() {
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <Link href="/dashboard" className="text-sm text-slate-400 hover:text-emerald-300">
          ← Dashboard
        </Link>
        <h1 className="mt-4 text-3xl font-semibold tracking-tight">Notifications</h1>
      </div>
      <Suspense fallback={<SectionSkeleton rows={4} />}>
        <NotificationList />
      </Suspense>
    </div>
  );
}
