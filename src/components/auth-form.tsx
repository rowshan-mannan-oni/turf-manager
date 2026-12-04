"use client";

import Link from "next/link";
import { useActionState } from "react";

import {
  requestPasswordReset,
  signIn,
  signUp,
  updatePassword,
  type AuthState,
} from "@/app/auth/actions";

type Mode = "signin" | "signup" | "forgot" | "reset";

const actions = {
  signin: signIn,
  signup: signUp,
  forgot: requestPasswordReset,
  reset: updatePassword,
} as const;

const submitLabels: Record<Mode, string> = {
  signin: "Sign in",
  signup: "Create account",
  forgot: "Send reset link",
  reset: "Save new password",
};

type AuthFormProps = {
  mode: Mode;
  nextPath?: string;
};

export function AuthForm({ mode, nextPath }: AuthFormProps) {
  const [state, formAction, pending] = useActionState<AuthState, FormData>(actions[mode], {});
  const needsEmail = mode !== "reset";
  const needsPassword = mode !== "forgot";

  return (
    <form action={formAction} className="mt-8 space-y-5">
      {nextPath ? <input type="hidden" name="next" value={nextPath} /> : null}
      {mode === "signup" ? (
        <label className="block text-sm font-medium text-slate-200">
          Your name
          <input
            className="form-input mt-2"
            type="text"
            name="displayName"
            autoComplete="name"
            minLength={2}
            maxLength={80}
            required
            placeholder="Alex"
          />
        </label>
      ) : null}
      {needsEmail ? (
        <label className="block text-sm font-medium text-slate-200">
          Email
          <input
            className="form-input mt-2"
            type="email"
            name="email"
            autoComplete="email"
            required
            placeholder="you@example.com"
          />
        </label>
      ) : null}
      {needsPassword ? (
        <label className="block text-sm font-medium text-slate-200">
          <span className="flex items-center justify-between">
            {mode === "reset" ? "New password" : "Password"}
            {mode === "signin" ? (
              <Link href="/forgot-password" className="text-xs font-normal text-emerald-300 hover:text-emerald-200">
                Forgot password?
              </Link>
            ) : null}
          </span>
          <input
            className="form-input mt-2"
            type="password"
            name="password"
            autoComplete={mode === "signin" ? "current-password" : "new-password"}
            minLength={8}
            maxLength={72}
            required
            placeholder="At least 8 characters"
          />
        </label>
      ) : null}

      <div aria-live="polite">
        {state.error ? (
          <p className="rounded-xl border border-red-400/20 bg-red-400/10 px-4 py-3 text-sm text-red-200">
            {state.error}
          </p>
        ) : null}
        {state.message ? (
          <p className="rounded-xl border border-emerald-400/20 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-200">
            {state.message}
          </p>
        ) : null}
      </div>

      <button className="btn-primary w-full" type="submit" disabled={pending}>
        {pending ? "Please wait…" : submitLabels[mode]}
      </button>
    </form>
  );
}
