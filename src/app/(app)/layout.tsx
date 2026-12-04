import Link from "next/link";
import { Suspense } from "react";

import { signOut } from "@/app/auth/actions";
import { NotificationBell } from "@/components/notification-bell";
import { LineSkeleton } from "@/components/skeletons";
import { getViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

async function UserMenu() {
  const viewer = await getViewer();
  if (!viewer) return null;

  const supabase = await createClient();
  const { count } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", viewer.id)
    .is("read_at", null);

  return (
    <div className="flex items-center gap-1 sm:gap-3">
      <NotificationBell userId={viewer.id} unread={count ?? 0} />
      <Link
        href="/profile"
        className="flex items-center gap-2 rounded-full px-2 py-1 text-sm text-slate-300 hover:bg-white/10 hover:text-white"
      >
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-300/15 text-sm font-semibold text-emerald-300">
          {viewer.displayName.slice(0, 1).toUpperCase()}
        </span>
        <span className="hidden max-w-40 truncate sm:block">{viewer.displayName}</span>
      </Link>
      <form action={signOut}>
        <button className="btn-secondary" type="submit">
          Sign out
        </button>
      </form>
    </div>
  );
}

// The header is static and renders instantly. Only the user menu waits for
// the session, so pages are never blocked on auth.
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#07150f] text-slate-100">
      <header className="sticky top-0 z-20 border-b border-white/10 bg-[#07150f]/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link href="/dashboard" className="text-lg font-semibold tracking-tight">
            Turf <span className="text-emerald-300">Manager</span>
          </Link>
          <Suspense fallback={<LineSkeleton className="h-9 w-40" />}>
            <UserMenu />
          </Suspense>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-10">{children}</main>
    </div>
  );
}
