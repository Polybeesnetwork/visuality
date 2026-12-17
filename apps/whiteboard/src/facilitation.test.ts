import { describe, expect, it } from 'vitest';
import { countVotes, parseSharedTimer, parseSharedVote, remainingSeconds, splitPrivateDraft } from './facilitation';

describe('facilitation state', () => {
  it('calculates the same timer deadline for late join hydration', () => {
    expect(remainingSeconds({ endsAt: 10_000, durationSeconds: 60, running: true }, 1_500)).toBe(9);
    expect(remainingSeconds({ endsAt: 10_000, durationSeconds: 60, running: true }, 10_100)).toBe(0);
    expect(remainingSeconds({ endsAt: null, durationSeconds: 60, running: false }, 50_000)).toBe(60);
  });

  it('counts only votes for the current options', () => {
    expect(countVotes(['yes', 'no', 'yes', 'removed-option'], ['yes', 'no'])).toEqual({ yes: 2, no: 1 });
  });

  it('bounds and parses synced timer and vote state', () => {
    expect(parseSharedTimer({ durationSeconds: 60, endsAt: 10_000, running: true })).toEqual({ durationSeconds: 60, endsAt: 10_000, running: true });
    expect(parseSharedTimer({ durationSeconds: 9_999, endsAt: null, running: false })).toBeNull();
    expect(parseSharedVote({ id: 'vote-1', prompt: 'Pick one', options: ['A', 'B'], active: true, startedAt: 10 })).toEqual({ id: 'vote-1', prompt: 'Pick one', options: ['A', 'B'], active: true, startedAt: 10 });
    expect(parseSharedVote({ id: 'vote-1', prompt: 'Pick one', options: ['A', 'A'], active: true, startedAt: 10 })).toBeNull();
  });

  it('splits private writing into local notes without retaining blank lines', () => {
    expect(splitPrivateDraft(' first idea\n\nsecond idea\r\n ')).toEqual(['first idea', 'second idea']);
  });
});
