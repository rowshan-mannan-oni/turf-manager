import type { GoalEntry } from "@/lib/types";

/** "⚽ Alice 2, Bob" for one side of a finished game. */
export function ScorerLine({
  goals,
  side,
  name,
}: {
  goals: GoalEntry[] | undefined;
  side: "home" | "away";
  name: (id: string) => string;
}) {
  const list = (goals ?? []).filter((goal) => goal.side === side).sort((a, b) => b.goals - a.goals);
  if (list.length === 0) return null;
  return (
    <span>
      ⚽ {list.map((goal) => (goal.goals > 1 ? `${name(goal.scorer_id)} ${goal.goals}` : name(goal.scorer_id))).join(", ")}
    </span>
  );
}
