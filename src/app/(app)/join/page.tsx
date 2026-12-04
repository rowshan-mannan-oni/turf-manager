import Link from "next/link";
import { Suspense } from "react";

import { joinGroup } from "@/app/actions/groups";
import { ActionForm, SubmitButton } from "@/components/action-form";

type SearchParams = Promise<{ code?: string }>;

async function JoinForm({ searchParams }: { searchParams: SearchParams }) {
  const { code = "" } = await searchParams;
  return <JoinFormFields code={code} />;
}

function JoinFormFields({ code }: { code: string }) {
  return (
    <ActionForm action={joinGroup} className="mt-6 space-y-4" resetOnSuccess={false}>
      <label className="block text-sm font-medium text-slate-200">
        Invite code
        <input
          className="form-input mt-2"
          name="code"
          defaultValue={code}
          required
          placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
        />
      </label>
      <SubmitButton className="btn-primary w-full" pendingText="Joining…">
        Join group
      </SubmitButton>
    </ActionForm>
  );
}

export default function JoinPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <div className="mx-auto max-w-lg">
      <Link href="/dashboard" className="text-sm text-slate-400 hover:text-emerald-300">
        ← Back to dashboard
      </Link>
      <section className="panel mt-6 p-8">
        <p className="text-sm font-semibold tracking-widest text-emerald-300 uppercase">Group invite</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">Join your crew</h1>
        <p className="mt-3 text-sm leading-6 text-slate-400">
          You&apos;ve been invited to a group. Join to see its matches, teams, and chat.
        </p>
        <Suspense fallback={<JoinFormFields code="" />}>
          <JoinForm searchParams={searchParams} />
        </Suspense>
      </section>
    </div>
  );
}
