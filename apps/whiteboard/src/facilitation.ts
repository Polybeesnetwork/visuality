export const FACILITATION_SCHEMA_VERSION = 1 as const;
export type SharedTimer = { endsAt: number | null; durationSeconds: number; running: boolean };
export type SharedVote = { id: string; prompt: string; options: string[]; active: boolean; startedAt: number };

/** An absolute deadline makes timer hydration consistent for late joiners. */
export function remainingSeconds(timer: SharedTimer | null, now = Date.now()): number {
  if (!timer) return 0;
  if (!timer.running || timer.endsAt === null) return Math.max(0, timer.durationSeconds);
  return Math.max(0, Math.ceil((timer.endsAt - now) / 1000));
}

/** Keep room-authored state bounded before it reaches the React tree. */
export function parseSharedTimer(value: unknown): SharedTimer | null {
  if (!value || typeof value !== 'object') return null;
  const timer = value as Record<string, unknown>;
  if (typeof timer.durationSeconds !== 'number' || !Number.isFinite(timer.durationSeconds) || timer.durationSeconds < 0 || timer.durationSeconds > 7_200) return null;
  if (typeof timer.running !== 'boolean') return null;
  if (timer.endsAt !== null && (typeof timer.endsAt !== 'number' || !Number.isFinite(timer.endsAt))) return null;
  if (timer.running && timer.endsAt === null) return null;
  return { durationSeconds: timer.durationSeconds, endsAt: timer.endsAt as number | null, running: timer.running };
}

/** Validate synced vote metadata and normalize it to the small state shape we render. */
export function parseSharedVote(value: unknown): SharedVote | null {
  if (!value || typeof value !== 'object') return null;
  const vote = value as Record<string, unknown>;
  if (typeof vote.id !== 'string' || vote.id.length === 0 || vote.id.length > 256) return null;
  if (typeof vote.prompt !== 'string' || vote.prompt.length > 1_000) return null;
  if (!Array.isArray(vote.options) || vote.options.length < 1 || vote.options.length > 10) return null;
  const options = vote.options.filter((option): option is string => typeof option === 'string');
  if (options.length !== vote.options.length || options.some((option) => option.length === 0 || option.length > 200) || new Set(options).size !== options.length) return null;
  if (typeof vote.active !== 'boolean' || typeof vote.startedAt !== 'number' || !Number.isFinite(vote.startedAt)) return null;
  return { id: vote.id, prompt: vote.prompt, options, active: vote.active, startedAt: vote.startedAt };
}

/** Private drafts are deliberately split locally; this helper never enters shared state. */
export function splitPrivateDraft(draft: string): string[] {
  return draft.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

export function countVotes(votes: Iterable<string>, options: string[]): Record<string, number> {
  const counts = Object.fromEntries(options.map((option) => [option, 0]));
  for (const vote of votes) if (Object.hasOwn(counts, vote)) counts[vote] += 1;
  return counts;
}
