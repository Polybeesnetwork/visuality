import { describe, expect, it } from 'vitest';
import { createLimiter, Lru } from './media';

describe('createLimiter', () => {
  it('never runs more tasks than its limit at once', async () => {
    const run = createLimiter(2);
    let active = 0;
    let peak = 0;
    const task = (ms: number) => async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, ms));
      active -= 1;
      return ms;
    };
    const results = await Promise.all([10, 5, 15, 1, 8].map((ms) => run(task(ms))));
    expect(results).toEqual([10, 5, 15, 1, 8]);
    expect(peak).toBe(2);
  });

  it('keeps going after a task fails', async () => {
    const run = createLimiter(1);
    await expect(run(async () => Promise.reject(new Error('decode failed')))).rejects.toThrow('decode failed');
    await expect(run(async () => 'next')).resolves.toBe('next');
  });
});

describe('Lru', () => {
  it('evicts the least recently used entry first', () => {
    const cache = new Lru<number>(2);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.get('a'); // a is now the most recent
    cache.set('c', 3);
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe(1);
    expect(cache.get('c')).toBe(3);
    expect(cache.size).toBe(2);
  });
});
