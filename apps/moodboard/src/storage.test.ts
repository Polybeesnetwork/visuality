import { describe, expect, it } from 'vitest';
import { StorageFullError, toStorageError } from './storage';

describe('storage errors', () => {
  it('turns a full device into a clear, non-destructive message', () => {
    const error = toStorageError(new DOMException('full', 'QuotaExceededError'));
    expect(error).toBeInstanceOf(StorageFullError);
    expect(error.message).toContain('Nothing was changed');
    expect(error.message).toContain('ZIP backup');
  });

  it('passes other errors through with a message', () => {
    expect(toStorageError(new Error('boom')).message).toBe('boom');
    expect(toStorageError('odd').message).toContain('board was not changed');
  });
});
