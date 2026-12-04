import Link from "next/link";
import type { ReactNode } from "react";

type AuthShellProps = {
  eyebrow: string;
  title: string;
  subtitle: string;
  children: ReactNode;
  footer?: ReactNode;
};

export function AuthShell({ eyebrow, title, subtitle, children, footer }: AuthShellProps) {
  return (
    <main className="flex flex-1 items-center justify-center px-6 py-12">
      <div className="w-full max-w-md">
        <Link href="/" className="text-sm text-slate-400 hover:text-emerald-300">
          ← Back to Turf Manager
        </Link>
        <section className="panel mt-6 p-8">
          <p className="text-sm font-semibold tracking-widest text-emerald-300 uppercase">{eyebrow}</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-2 text-sm text-slate-400">{subtitle}</p>
          {children}
        </section>
        {footer ? <p className="mt-6 text-center text-sm text-slate-400">{footer}</p> : null}
      </div>
    </main>
  );
}

export function Notice({ error, message }: { error?: string; message?: string }) {
  if (error) {
    return (
      <p className="mt-6 rounded-xl border border-red-400/20 bg-red-400/10 px-4 py-3 text-sm text-red-200">
        {error}
      </p>
    );
  }
  if (message) {
    return (
      <p className="mt-6 rounded-xl border border-emerald-400/20 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-200">
        {message}
      </p>
    );
  }
  return null;
}
