import * as Y from 'yjs';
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
