"use client";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <section className="panel p-6">
      <h2 className="text-lg font-semibold">Something went wrong loading this page</h2>
      <p className="mt-2 text-sm leading-6 text-slate-400">
        Check your connection and try again. If this keeps happening, make sure
        every SQL migration in <code>supabase/migrations</code> has been applied
        in Supabase.
      </p>
      {error.digest ? <p className="mt-2 font-mono text-xs text-slate-500">Ref: {error.digest}</p> : null}
      <button className="btn-primary mt-5" type="button" onClick={reset}>
        Try again
      </button>
    </section>
  );
}
