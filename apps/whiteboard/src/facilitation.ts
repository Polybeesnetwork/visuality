export type SharedTimer = { endsAt: number | null; durationSeconds: number; running: boolean };
export type SharedVote = { id: string; prompt: string; options: string[]; active: boolean; startedAt: number };

/** An absolute deadline makes timer hydration consistent for late joiners. */
export function remainingSeconds(timer: SharedTimer | null, now = Date.now()): number {
  if (!timer) return 0;
  if (!timer.running || timer.endsAt === null) return Math.max(0, timer.durationSeconds);
  return Math.max(0, Math.ceil((timer.endsAt - now) / 1000));
}

export function countVotes(votes: Iterable<string>, options: string[]): Record<string, number> {
  const counts = Object.fromEntries(options.map((option) => [option, 0]));
  for (const vote of votes) if (Object.hasOwn(counts, vote)) counts[vote] += 1;
  return counts;
}
