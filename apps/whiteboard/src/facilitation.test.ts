import { describe, expect, it } from 'vitest';
import { countVotes, remainingSeconds } from './facilitation';

describe('facilitation state', () => {
  it('calculates the same timer deadline for late join hydration', () => {
    expect(remainingSeconds({ endsAt: 10_000, durationSeconds: 60, running: true }, 1_500)).toBe(9);
    expect(remainingSeconds({ endsAt: 10_000, durationSeconds: 60, running: true }, 10_100)).toBe(0);
    expect(remainingSeconds({ endsAt: null, durationSeconds: 60, running: false }, 50_000)).toBe(60);
  });

  it('counts only votes for the current options', () => {
    expect(countVotes(['yes', 'no', 'yes', 'removed-option'], ['yes', 'no'])).toEqual({ yes: 2, no: 1 });
  });
});
