"use client";

import { useState } from "react";

import type { GoalEntry } from "@/lib/types";

export type ScorerOption = { id: string; name: string };

type Side = "home" | "away";

type ScoreFieldsProps = {
  labels: [string, string];
  /** Players listed under each side with +/− buttons (e.g. the team roster). */
  candidates: Record<Side, ScorerOption[]>;
  /** Everyone who can be added as a scorer (the group's members). */
  everyone: ScorerOption[];
  initialScore: [number | null, number | null];
  initialGoals: GoalEntry[];
  compact?: boolean;
};

/**
 * Score inputs plus goal scorers, for use inside an ActionForm. Posts
 * `homeScore`, `awayScore` and `scorers` (JSON). Tapping + on a scorer raises
 * the team's score if needed, so entering scorers fills in the score.
 */
export function ScoreFields({ labels, candidates, everyone, initialScore, initialGoals, compact }: ScoreFieldsProps) {
  const [score, setScore] = useState<Record<Side, string>>({
    home: initialScore[0]?.toString() ?? "",
    away: initialScore[1]?.toString() ?? "",
  });
  const [goals, setGoals] = useState<Record<Side, Record<string, number>>>(() => {
    const result: Record<Side, Record<string, number>> = { home: {}, away: {} };
    for (const goal of initialGoals) result[goal.side][goal.scorer_id] = goal.goals;
    return result;
  });
  const [added, setAdded] = useState<Record<Side, string[]>>(() => {
    const result: Record<Side, string[]> = { home: [], away: [] };
    for (const goal of initialGoals) {
      if (!candidates[goal.side].some((option) => option.id === goal.scorer_id)) result[goal.side].push(goal.scorer_id);
    }
    return result;
  });

  const nameOf = new Map(everyone.map((option) => [option.id, option.name]));
  const total = (side: Side) => Object.values(goals[side]).reduce((sum, value) => sum + value, 0);

  function change(side: Side, userId: string, delta: number) {
    const current = goals[side][userId] ?? 0;
    const next = Math.max(0, Math.min(99, current + delta));
    const other: Side = side === "home" ? "away" : "home";
    setGoals({
      ...goals,
      [side]: { ...goals[side], [userId]: next },
      // A player scores for one side only.
      [other]: next > 0 ? Object.fromEntries(Object.entries(goals[other]).filter(([id]) => id !== userId)) : goals[other],
    });
    if (delta > 0) {
      const needed = total(side) - current + next;
      if (!score[side] || Number(score[side]) < needed) setScore({ ...score, [side]: String(needed) });
    }
  }

  const scorers = (["home", "away"] as const).flatMap((side) =>
    Object.entries(goals[side])
      .filter(([, count]) => count > 0)
      .map(([user_id, count]) => ({ user_id, side, goals: count })),
  );

  return (
    <div className="basis-full space-y-3">
      <input type="hidden" name="scorers" value={JSON.stringify(scorers)} />
      <div className={`grid gap-3 ${compact ? "" : "sm:grid-cols-2"}`}>
        {(["home", "away"] as const).map((side, index) => {
          const listed = [
            ...candidates[side],
            ...added[side].map((id) => ({ id, name: nameOf.get(id) ?? "Former member" })),
          ];
          const listedIds = new Set(listed.map((option) => option.id));
          const addable = everyone.filter((option) => !listedIds.has(option.id));
          const over = score[side] !== "" && total(side) > Number(score[side]);
          return (
            <fieldset key={side} className="rounded-2xl bg-white/[0.04] p-3">
              <div className="flex items-center justify-between gap-3">
                <legend className="truncate text-sm font-medium text-slate-200">{labels[index]}</legend>
                <input
                  className="form-input w-16 px-2 py-1.5 text-center text-lg font-semibold"
                  type="number"
                  inputMode="numeric"
                  name={side === "home" ? "homeScore" : "awayScore"}
                  min={0}
                  max={99}
                  required
                  value={score[side]}
                  onChange={(event) => setScore({ ...score, [side]: event.target.value })}
                  aria-label={`${labels[index]} score`}
                />
              </div>
              {listed.length > 0 ? (
                <ul className="mt-2 space-y-1">
                  {listed.map((option) => {
                    const count = goals[side][option.id] ?? 0;
                    return (
                      <li key={option.id} className="flex items-center justify-between gap-2 text-sm">
                        <span className={`truncate ${count ? "text-emerald-200" : "text-slate-400"}`}>
                          {count ? "⚽ " : ""}
                          {option.name}
                        </span>
                        <span className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            className="h-7 w-7 rounded-full bg-white/[0.06] text-slate-300 hover:bg-white/10 disabled:opacity-30"
                            onClick={() => change(side, option.id, -1)}
                            disabled={!count}
                            aria-label={`One goal fewer for ${option.name}`}
                          >
                            −
                          </button>
                          <span className="w-5 text-center tabular-nums">{count}</span>
                          <button
                            type="button"
                            className="h-7 w-7 rounded-full bg-emerald-300/15 text-emerald-200 hover:bg-emerald-300/25"
                            onClick={() => change(side, option.id, 1)}
                            aria-label={`Goal for ${option.name}`}
                          >
                            +
                          </button>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
              {addable.length > 0 ? (
                <select
                  className="form-input mt-2 px-2 py-1.5 text-sm"
                  value=""
                  onChange={(event) => {
                    const id = event.target.value;
                    if (!id) return;
                    setAdded({ ...added, [side]: [...added[side], id] });
                    change(side, id, 1);
                  }}
                  aria-label={`Add a scorer for ${labels[index]}`}
                >
                  <option value="">{listed.length ? "+ Another scorer…" : "+ Add a scorer…"}</option>
                  {addable.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.name}
                    </option>
                  ))}
                </select>
              ) : null}
              {over ? (
                <p className="mt-2 text-xs text-red-300">The scorers add up to more than {score[side]}.</p>
              ) : null}
            </fieldset>
          );
        })}
      </div>
    </div>
  );
}
