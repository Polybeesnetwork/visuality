import { describe, expect, it } from 'vitest';
import { addChildBoard, boardPath, boardSubtree, itemsOnBoard, removeBoardCard, resolveBoard } from './boards';
import type { MoodDoc, MoodItem } from './model';

const now = '2026-01-01T00:00:00.000Z';
const note = (id: string, boardId: string): MoodItem => ({ id, type: 'note', boardId, x: 0, y: 0, w: 240, h: 140, z: 1, content: { text: id }, createdAt: now, updatedAt: now });
const card = (id: string, boardId: string, opens: string): MoodItem => ({ id, type: 'board', boardId, x: 0, y: 0, w: 260, h: 140, z: 2, content: { boardId: opens }, createdAt: now, updatedAt: now });

// main > trip > (days) and main > ideas
const doc: MoodDoc = {
  schemaVersion: 2,
  boards: [
    { id: 'root', title: 'Main', parentId: null },
    { id: 'trip', title: 'Trip', parentId: 'root' },
    { id: 'days', title: 'Days', parentId: 'trip' },
    { id: 'ideas', title: 'Ideas', parentId: 'root' },
  ],
  items: [note('a', 'root'), card('c-trip', 'root', 'trip'), note('b', 'trip'), card('c-days', 'trip', 'days'), note('d', 'days'), card('c-ideas', 'root', 'ideas'), note('e', 'ideas')],
};

describe('board tree', () => {
  it('builds the breadcrumb from the main board down', () => {
    expect(boardPath(doc, 'days').map((board) => board.id)).toEqual(['root', 'trip', 'days']);
    expect(boardPath(doc, 'root').map((board) => board.id)).toEqual(['root']);
  });

  it('falls back to the main board when the requested board no longer exists', () => {
    expect(resolveBoard(doc, 'gone').id).toBe('root');
    expect(resolveBoard(doc, 'ideas').id).toBe('ideas');
  });

  it('lists the items on one board', () => {
    expect(itemsOnBoard(doc, 'trip').map((item) => item.id)).toEqual(['b', 'c-days']);
  });

  it('collects a board and everything nested under it', () => {
    expect([...boardSubtree(doc, 'trip')].sort()).toEqual(['days', 'trip']);
    expect([...boardSubtree(doc, 'ideas')]).toEqual(['ideas']);
  });
});

describe('adding and removing boards', () => {
  it('adds a child board with the card that opens it', () => {
    const next = addChildBoard(doc, 'ideas', card('new-card', 'ideas', 'new'), { id: 'new', title: 'Untitled board', parentId: 'ideas' });
    expect(next.boards.find((board) => board.id === 'new')?.parentId).toBe('ideas');
    expect(next.items.find((item) => item.id === 'new-card')).toMatchObject({ boardId: 'ideas', content: { boardId: 'new' } });
  });

  it('removes a card with its child board, every nested board, and their items', () => {
    const next = removeBoardCard(doc, 'c-trip');
    expect(next.boards.map((board) => board.id).sort()).toEqual(['ideas', 'root']);
    expect(next.items.map((item) => item.id).sort()).toEqual(['a', 'c-ideas', 'e']);
  });

  it('leaves the document alone when the ID is not a board card', () => {
    expect(removeBoardCard(doc, 'a')).toBe(doc);
  });
});
