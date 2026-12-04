export function DataError({ detail }: { detail?: string }) {
  return (
    <section className="panel p-6">
      <h2 className="text-lg font-semibold">We couldn’t load this data</h2>
      <p className="mt-2 text-sm leading-6 text-slate-400">
        Check that every SQL migration in <code>supabase/migrations</code> has
        been applied in Supabase (in order), then refresh this page.
      </p>
      {detail ? <p className="mt-2 font-mono text-xs text-slate-500">{detail}</p> : null}
    </section>
  );
}
