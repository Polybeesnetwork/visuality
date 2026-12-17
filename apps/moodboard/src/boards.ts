import { ROOT_BOARD_ID, type Board, type MoodDoc, type MoodItem } from './model';

export const boardById = (doc: MoodDoc, id: string): Board | undefined => doc.boards.find((board) => board.id === id);

/** The board to show: the requested one if it still exists, otherwise the main board (for example after an undo removed it). */
export function resolveBoard(doc: MoodDoc, id: string): Board {
  return boardById(doc, id) ?? (boardById(doc, ROOT_BOARD_ID) as Board);
}

/** Path from the main board down to `id`, for the breadcrumb. */
export function boardPath(doc: MoodDoc, id: string): Board[] {
  const path: Board[] = [];
  let cursor: Board | undefined = resolveBoard(doc, id);
  while (cursor) {
    path.unshift(cursor);
    cursor = cursor.parentId === null ? undefined : boardById(doc, cursor.parentId);
  }
  return path;
}

/** `id` and every board nested under it. */
export function boardSubtree(doc: MoodDoc, id: string): Set<string> {
  const found = new Set<string>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const board of doc.boards) {
      if (board.parentId !== null && found.has(board.parentId) && !found.has(board.id)) {
        found.add(board.id);
        grew = true;
      }
    }
  }
  return found;
}

export const itemsOnBoard = (doc: MoodDoc, boardId: string): MoodItem[] => doc.items.filter((item) => item.boardId === boardId);

/** Adds a child board and the card that opens it, on `parentId`. */
export function addChildBoard(doc: MoodDoc, parentId: string, card: MoodItem, board: Board): MoodDoc {
  return { ...doc, boards: [...doc.boards, board], items: [...doc.items, { ...card, boardId: parentId, content: { ...card.content, boardId: board.id } }] };
}

/** Removes a board card, and with it the child board, every board nested under it, and all their items. Blobs are cleaned up at the next load. */
export function removeBoardCard(doc: MoodDoc, cardId: string): MoodDoc {
  const card = doc.items.find((item) => item.id === cardId);
  if (!card || card.type !== 'board' || !card.content.boardId) return doc;
  const removed = boardSubtree(doc, card.content.boardId);
  return {
    ...doc,
    boards: doc.boards.filter((board) => !removed.has(board.id)),
    items: doc.items.filter((item) => item.id !== cardId && !removed.has(item.boardId)),
  };
}
