import Link from "next/link";
import { Suspense } from "react";

import { AuthForm } from "@/components/auth-form";
import { AuthShell } from "@/components/auth-shell";

type SearchParams = Promise<{ next?: string }>;

async function SignUpForm({ searchParams }: { searchParams: SearchParams }) {
  const { next } = await searchParams;
  return <AuthForm mode="signup" nextPath={next} />;
}

export default function SignUpPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <AuthShell
      eyebrow="Join your crew"
      title="Create your account"
      subtitle="Start a group, build a team, and organize your next match."
      footer={
        <>
          Already have an account?{" "}
          <Link href="/login" className="text-emerald-300 hover:text-emerald-200">
            Sign in
          </Link>
        </>
      }
    >
      <Suspense fallback={<AuthForm mode="signup" />}>
        <SignUpForm searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}
