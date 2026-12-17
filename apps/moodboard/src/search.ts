import type { Board, MoodDoc, MoodItem } from './model';

/** Lower-cased text an item can be found by: provenance, tags, note text, and the title of the board a card opens. */
export function searchableText(item: MoodItem, boards: Board[]): string {
  const parts: string[] = [];
  if (item.source) parts.push(item.source.url ?? '', item.source.author ?? '', item.source.date ?? '', item.source.note ?? '');
  parts.push(...(item.content.tags ?? []), item.content.text ?? '');
  if (item.type === 'board') parts.push(boards.find((board) => board.id === item.content.boardId)?.title ?? '');
  return parts.join('\n').toLowerCase();
}

/** Items whose searchable text contains every word of the query. An empty query matches nothing. */
export function searchItems(doc: MoodDoc, query: string): MoodItem[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return doc.items.filter((item) => {
    const text = searchableText(item, doc.boards);
    return words.every((word) => text.includes(word));
  });
}

/** Trims, drops empty and repeated tags, and enforces the tag limits. Throws a readable message for a tag that is too long. */
export function parseTags(input: string): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const raw of input.split(',')) {
    const tag = raw.trim();
    if (!tag || seen.has(tag)) continue;
    if (tag.length > 40) throw new Error(`Tags must be 40 characters or fewer: "${tag.slice(0, 20)}…"`);
    seen.add(tag);
    tags.push(tag);
  }
  if (tags.length > 20) throw new Error('An item can have up to 20 tags');
  return tags;
}
