import Link from "next/link";
import { Suspense } from "react";

import { updateProfile } from "@/app/actions/profile";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { DataError } from "@/components/data-error";
import { PushSetup } from "@/components/push-setup";
import { SectionSkeleton } from "@/components/skeletons";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

async function ProfileForm() {
  const viewer = await requireViewer();
  const supabase = await createClient();
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("display_name,avatar_url,phone")
    .eq("id", viewer.id)
    .maybeSingle();

  if (error || !profile) return <DataError detail={error?.message} />;

  return (
    <section className="panel p-6 sm:p-8">
      <div className="flex items-center gap-4">
        {profile.avatar_url ? (
          // eslint-disable-next-line @next/next/no-img-element -- arbitrary user-supplied host
          <img src={profile.avatar_url} alt="" className="h-16 w-16 rounded-full object-cover" />
        ) : (
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-300/15 text-2xl font-semibold text-emerald-300">
            {profile.display_name.slice(0, 1).toUpperCase()}
          </span>
        )}
        <div className="min-w-0">
          <p className="truncate text-xl font-semibold">{profile.display_name}</p>
          <p className="truncate text-sm text-slate-400">{viewer.email}</p>
        </div>
      </div>

      <ActionForm action={updateProfile} className="mt-8 space-y-5" resetOnSuccess={false}>
        <label className="block text-sm font-medium text-slate-200">
          Display name
          <input
            className="form-input mt-2"
            name="displayName"
            defaultValue={profile.display_name}
            minLength={2}
            maxLength={80}
            required
          />
        </label>
        <label className="block text-sm font-medium text-slate-200">
          Phone <span className="font-normal text-slate-500">(optional, visible to your groups)</span>
          <input className="form-input mt-2" name="phone" type="tel" defaultValue={profile.phone ?? ""} maxLength={30} />
        </label>
        <label className="block text-sm font-medium text-slate-200">
          Avatar image link <span className="font-normal text-slate-500">(optional, https://)</span>
          <input
            className="form-input mt-2"
            name="avatarUrl"
            type="url"
            defaultValue={profile.avatar_url ?? ""}
            placeholder="https://…"
          />
        </label>
        <SubmitButton pendingText="Saving…">Save profile</SubmitButton>
      </ActionForm>

      <div className="mt-8 border-t border-white/10 pt-6 text-sm text-slate-400">
        Want a new password?{" "}
        <Link href="/reset-password" className="text-emerald-300 hover:text-emerald-200">
          Change password
        </Link>
      </div>
    </section>
  );
}

export default function ProfilePage() {
  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div>
        <Link href="/dashboard" className="text-sm text-slate-400 hover:text-emerald-300">
          ← Dashboard
        </Link>
        <h1 className="mt-4 text-3xl font-semibold tracking-tight">Your profile</h1>
      </div>
      <Suspense fallback={<SectionSkeleton rows={1} />}>
        <ProfileForm />
      </Suspense>
      <PushSetup variant="card" />
    </div>
  );
}
