import Link from "next/link";
import { Suspense } from "react";

import { AuthForm } from "@/components/auth-form";
import { AuthShell, Notice } from "@/components/auth-shell";

type SearchParams = Promise<{ error?: string; message?: string; next?: string }>;

async function LoginForm({ searchParams }: { searchParams: SearchParams }) {
  const { error, message, next } = await searchParams;
  return (
    <>
      <Notice error={error} message={message} />
      <AuthForm mode="signin" nextPath={next} />
    </>
  );
}

export default function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <AuthShell
      eyebrow="Welcome back"
      title="Sign in"
      subtitle="Get back to your teams and matches."
      footer={
        <>
          New here?{" "}
          <Link href="/signup" className="text-emerald-300 hover:text-emerald-200">
            Create an account
          </Link>
        </>
      }
    >
      <Suspense fallback={<AuthForm mode="signin" />}>
        <LoginForm searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}
