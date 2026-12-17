export type ItemType = 'note' | 'shape' | 'freehand' | 'connector' | 'frame';
export type ItemContent = { text?: string; points?: number[]; color?: string; shape?: 'rect' | 'ellipse' };
export type BoardItem = { id: string; type: ItemType; x: number; y: number; w: number; h: number; z: number; content: ItemContent; createdAt: string; updatedAt: string };
export type BoardDoc = { schemaVersion: 1; items: BoardItem[] };
export const CURRENT_SCHEMA_VERSION = 1 as const;
export const emptyDoc = (): BoardDoc => ({ schemaVersion: CURRENT_SCHEMA_VERSION, items: [] });
const types = new Set<ItemType>(['note', 'shape', 'freehand', 'connector', 'frame']);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

export function validateBoard(value: unknown): BoardDoc {
  if (!value || typeof value !== 'object') throw new Error('Board must be a JSON object');
  const candidate = value as Record<string, unknown>;
  if (candidate.schemaVersion !== CURRENT_SCHEMA_VERSION) throw new Error(`Unsupported schema version: ${String(candidate.schemaVersion)}`);
  if (!Array.isArray(candidate.items)) throw new Error('Board items must be an array');
  if (candidate.items.length > 100_000) throw new Error('Board exceeds the 100,000 item safety limit');
  const ids = new Set<string>();
  const items = candidate.items.map((raw, index): BoardItem => {
    if (!raw || typeof raw !== 'object') throw new Error(`Item ${index + 1} is invalid`);
    const item = raw as Record<string, unknown>;
    if (typeof item.id !== 'string' || item.id.length === 0 || item.id.length > 256 || ids.has(item.id)) throw new Error(`Item ${index + 1} has a missing or duplicate ID`);
    ids.add(item.id);
    if (typeof item.type !== 'string' || !types.has(item.type as ItemType)) throw new Error(`Item ${index + 1} has an unsupported type`);
    for (const key of ['x', 'y', 'w', 'h', 'z'] as const) if (!finite(item[key])) throw new Error(`Item ${index + 1} has invalid ${key}`);
    if (Math.abs(item.x as number) > 1_000_000 || Math.abs(item.y as number) > 1_000_000 || Math.abs(item.z as number) > 1_000_000_000_000_000) throw new Error(`Item ${index + 1} has unsafe position or order`);
    if ((item.w as number) < 0 || (item.h as number) < 0 || (item.w as number) > 1_000_000 || (item.h as number) > 1_000_000) throw new Error(`Item ${index + 1} has unsafe dimensions`);
    if (!item.content || typeof item.content !== 'object' || Array.isArray(item.content)) throw new Error(`Item ${index + 1} has invalid content`);
    const rawContent = item.content as Record<string, unknown>;
    if (rawContent.text !== undefined && (typeof rawContent.text !== 'string' || rawContent.text.length > 100_000)) throw new Error(`Item ${index + 1} has invalid text content`);
    if (rawContent.points !== undefined && (!Array.isArray(rawContent.points) || rawContent.points.length > 200_000 || !rawContent.points.every((point) => finite(point) && Math.abs(point) <= 1_000_000))) throw new Error(`Item ${index + 1} has invalid points`);
    if (item.createdAt !== undefined && typeof item.createdAt !== 'string') throw new Error(`Item ${index + 1} has invalid createdAt`);
    if (item.updatedAt !== undefined && typeof item.updatedAt !== 'string') throw new Error(`Item ${index + 1} has invalid updatedAt`);
    const now = new Date().toISOString();
    return { id: item.id, type: item.type as ItemType, x: item.x as number, y: item.y as number, w: item.w as number, h: item.h as number, z: item.z as number, content: { text: rawContent.text as string | undefined, color: typeof rawContent.color === 'string' && /^#[\da-f]{3,8}$/i.test(rawContent.color) ? rawContent.color : undefined, shape: rawContent.shape === 'ellipse' ? 'ellipse' : 'rect', points: rawContent.points as number[] | undefined }, createdAt: item.createdAt as string ?? now, updatedAt: item.updatedAt as string ?? now };
  });
  return { schemaVersion: CURRENT_SCHEMA_VERSION, items };
}
