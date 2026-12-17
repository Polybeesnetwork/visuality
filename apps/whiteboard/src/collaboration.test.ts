import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { applyItemDelta, getObjectsMap, readObjectMap, readValidObjectMap, reconcileObjectMap } from './collaboration';
import { validateBoard } from './document';
import type { BoardItem } from './document';

const item = (id: string, text: string, z = 1): BoardItem => ({ id, type: 'note', x: 0, y: 0, w: 100, h: 80, z, content: { text }, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' });

describe('Yjs object map', () => {
  it('stores one top-level map entry per object and applies deletion', () => {
    const ydoc = new Y.Doc(); const map = getObjectsMap(ydoc);
    reconcileObjectMap(map, [item('a', 'one'), item('b', 'two')], 'local');
    expect(map.size).toBe(2);
    reconcileObjectMap(map, [item('b', 'updated')], 'local');
    expect(map.size).toBe(1);
    expect(map.get('b')?.content.text).toBe('updated');
  });

  it('applies local deltas without deleting objects unknown to the local snapshot', () => {
    const map = getObjectsMap(new Y.Doc()); const local = item('local', 'before'); const remote = item('remote', 'from another peer');
    reconcileObjectMap(map, [local, remote], 'seed');
    applyItemDelta(map, [local], [item('local', 'after')], 'local');
    expect(map.get('local')?.content.text).toBe('after');
    expect(map.get('remote')?.content.text).toBe('from another peer');
  });

  it('scopes undo to this client and preserves another participant’s note', () => {
    const a = new Y.Doc(); const b = new Y.Doc(); const mapA = getObjectsMap(a); const mapB = getObjectsMap(b);
    const seedOrigin = {}; const originA = {}; const originB = {};
    reconcileObjectMap(mapA, [item('shared', 'shared')], seedOrigin);
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    const undo = new Y.UndoManager(mapA, { trackedOrigins: new Set([originA]) });
    reconcileObjectMap(mapA, [item('shared', 'shared'), item('from-a', 'A note')], originA);
    reconcileObjectMap(mapB, [item('shared', 'shared'), item('from-b', 'B note')], originB);
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    expect(mapA.has('from-b')).toBe(true);
    undo.undo();
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    expect(mapA.has('from-a')).toBe(false);
    expect(mapA.has('from-b')).toBe(true);
    expect(mapB.has('from-a')).toBe(false);
    expect(mapB.has('from-b')).toBe(true);
    undo.destroy();
  });

  it('converges distinct offline edits and hydrates a late peer', () => {
    const a = new Y.Doc(); const b = new Y.Doc();
    reconcileObjectMap(getObjectsMap(a), [item('offline-a', 'from A')], 'a');
    reconcileObjectMap(getObjectsMap(b), [item('offline-b', 'from B')], 'b');
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    const expected = ['offline-a', 'offline-b'];
    expect(readObjectMap(getObjectsMap(a)).map((entry) => entry.id).sort()).toEqual(expected);
    expect(readObjectMap(getObjectsMap(b)).map((entry) => entry.id).sort()).toEqual(expected);
    const late = new Y.Doc(); Y.applyUpdate(late, Y.encodeStateAsUpdate(a));
    expect(readObjectMap(getObjectsMap(late))).toEqual(readObjectMap(getObjectsMap(a)));
  });

  it('keeps valid room objects visible when a remote value is malformed', () => {
    const map = getObjectsMap(new Y.Doc());
    map.set('valid', item('valid', 'keep me'));
    map.set('bad', { ...item('wrong-key', 'drop me'), x: Infinity } as BoardItem);
    map.set('mismatch', item('another-id', 'drop me') as BoardItem);
    const normalized = validateBoard({ schemaVersion: 1, items: [item('valid', 'keep me')] }).items;
    expect(readValidObjectMap(map)).toEqual({ items: normalized, rejected: 2 });
  });
});
