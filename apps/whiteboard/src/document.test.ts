import { describe, expect, it } from 'vitest';
import { emptyDoc, validateBoard } from './document';

describe('whiteboard JSON document', () => {
  it('starts with a versioned, empty document', () => {
    expect(emptyDoc()).toEqual({ schemaVersion: 1, items: [] });
  });

  it('round-trips supported items and normalizes optional fields', () => {
    const doc = { schemaVersion: 1, items: [{ id: 'note-1', type: 'note', x: 2, y: -4, w: 180, h: 92, z: 1, content: { text: 'Idea', color: '#ffe7a3', shape: 'rect' }, createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z' }] };
    expect(validateBoard(JSON.parse(JSON.stringify(doc)))).toEqual(doc);
  });

  it('rejects an unknown schema version without partial acceptance', () => {
    expect(() => validateBoard({ schemaVersion: 99, items: [] })).toThrow('Unsupported schema version');
  });

  it('rejects duplicate IDs and non-finite geometry', () => {
    const item = { id: 'same', type: 'note', x: 0, y: 0, w: 100, h: 80, z: 0, content: {} };
    expect(() => validateBoard({ schemaVersion: 1, items: [item, item] })).toThrow('duplicate ID');
    expect(() => validateBoard({ schemaVersion: 1, items: [{ ...item, x: Infinity }] })).toThrow('invalid x');
    expect(() => validateBoard({ schemaVersion: 1, items: [{ ...item, x: 1_000_001 }] })).toThrow('unsafe position');
  });

  it('rejects unsafe content sizes and unsupported item types', () => {
    const item = { id: 'n', type: 'alien', x: 0, y: 0, w: 10, h: 10, z: 0, content: {} };
    expect(() => validateBoard({ schemaVersion: 1, items: [item] })).toThrow('unsupported type');
    expect(() => validateBoard({ schemaVersion: 1, items: [{ ...item, type: 'note', content: { text: 'x'.repeat(100_001) } }] })).toThrow('invalid text');
    expect(() => validateBoard({ schemaVersion: 1, items: [{ ...item, type: 'freehand', content: { points: [0, 1_000_001] } }] })).toThrow('invalid points');
  });
});
