"use client";

import { useOptimistic, useState, useTransition } from "react";

import { setMatchRsvp } from "@/app/actions/matches";
import type { RsvpResponse } from "@/lib/types";

const options: { value: RsvpResponse; label: string }[] = [
  { value: "going", label: "Going" },
  { value: "maybe", label: "Maybe" },
  { value: "not_going", label: "Can't make it" },
];

type RsvpState = { response: RsvpResponse | null; going: number; maybe: number };

type RsvpButtonsProps = {
  matchId: string;
  response: RsvpResponse | null;
  going: number;
  maybe: number;
  target?: number;
  compact?: boolean;
};

/** RSVP with optimistic UI: the choice and headcount update immediately. */
export function RsvpButtons({ matchId, response, going, maybe, target, compact = false }: RsvpButtonsProps) {
  const [error, setError] = useState("");
  const [, startTransition] = useTransition();
  const [state, setOptimistic] = useOptimistic<RsvpState, RsvpResponse>(
    { response, going, maybe },
    (current, next) => {
      const count = (value: RsvpResponse, total: number) =>
        total - (current.response === value ? 1 : 0) + (next === value ? 1 : 0);
      return {
        response: next,
        going: count("going", current.going),
        maybe: count("maybe", current.maybe),
      };
    },
  );

  function choose(next: RsvpResponse) {
    if (next === state.response) return;
    setError("");
    startTransition(async () => {
      setOptimistic(next);
      const result = await setMatchRsvp(matchId, next);
      if (!result?.ok) setError(result?.message ?? "Could not save your RSVP.");
    });
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {options.map((option) => {
          const active = state.response === option.value;
          return (
            <button
              key={option.value}
              type="button"
              onClick={() => choose(option.value)}
              aria-pressed={active}
              className={`${active ? "btn-primary" : "btn-secondary"} ${compact ? "px-3 py-1.5 text-xs" : ""}`}
            >
              {option.label}
            </button>
          );
        })}
        <span className="ml-1 text-sm">
          <span className="font-semibold text-emerald-300">
            {state.going}
            {target ? `/${target * 2}` : ""} going
          </span>
          {state.maybe > 0 ? <span className="text-slate-500"> · {state.maybe} maybe</span> : null}
        </span>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-red-300">
          {error}
        </p>
      ) : null}
    </div>
  );
}
