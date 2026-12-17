import * as Y from 'yjs';
import { validateBoard } from './document';
import type { BoardItem } from './document';

export const OBJECTS_MAP = 'objects';
export type BoardObjectsMap = Y.Map<BoardItem>;

export function getObjectsMap(doc: Y.Doc): BoardObjectsMap {
  return doc.getMap<BoardItem>(OBJECTS_MAP);
}

/** One Y.Map entry per object; replacing an item is an atomic map value update. */
export function reconcileObjectMap(map: BoardObjectsMap, items: BoardItem[], origin: unknown): void {
  const wanted = new Map(items.map((item) => [item.id, item]));
  map.doc?.transact(() => {
    for (const id of map.keys()) if (!wanted.has(id)) map.delete(id);
    for (const [id, item] of wanted) {
      const existing = map.get(id);
      if (!existing || JSON.stringify(existing) !== JSON.stringify(item)) map.set(id, structuredClone(item));
    }
  }, origin);
}

export function applyItemDelta(map: BoardObjectsMap, before: BoardItem[], after: BoardItem[], origin: unknown): void {
  const next = new Map(after.map((item) => [item.id, item]));
  const previous = new Map(before.map((item) => [item.id, item]));
  map.doc?.transact(() => {
    for (const id of previous.keys()) if (!next.has(id)) map.delete(id);
    for (const [id, item] of next) {
      const oldItem = previous.get(id);
      if (!oldItem || JSON.stringify(oldItem) !== JSON.stringify(item)) map.set(id, structuredClone(item));
    }
  }, origin);
}

export function readObjectMap(map: BoardObjectsMap): BoardItem[] {
  return [...map.values()].map((item) => structuredClone(item)).sort((a, b) => a.z - b.z || a.id.localeCompare(b.id));
}

/** Validate each remote value independently so one malformed peer update cannot hide the whole board. */
export function readValidObjectMap(map: BoardObjectsMap): { items: BoardItem[]; rejected: number } {
  const items: BoardItem[] = [];
  const seen = new Set<string>();
  let rejected = 0;
  for (const [key, raw] of map.entries()) {
    try {
      const item = validateBoard({ schemaVersion: 1, items: [structuredClone(raw)] }).items[0];
      if (!item || item.id !== key || seen.has(item.id)) throw new Error('Invalid object map entry');
      seen.add(item.id);
      items.push(item);
    } catch {
      rejected += 1;
    }
  }
  return { items: items.sort((a, b) => a.z - b.z || a.id.localeCompare(b.id)), rejected };
}
