import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { FocusView } from './focus';
import { arrangeItems } from './reference';
import { createRoot } from 'react-dom/client';
import { Group, Image as KonvaImage, Layer, Rect, Stage, Text, Transformer } from 'react-konva';
import Konva from 'konva';
import { ACCEPTED_IMAGE_TYPES, prepareImage, isAcceptedImage } from './images';
import { useOriginal, useThumbnail } from './media';
import { boardRect, overlaps, selectOriginals, visibleItems } from './viewport';

const HISTORY_LIMIT = 100;
const NUDGE_GROUP_MS = 1000;
const ARROW_STEPS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
import { emptyDoc, isHttpUrl, MAX_BOARDS, MAX_ITEMS, NO_CROP, ROOT_BOARD_ID, type Board, type Crop, type MoodDoc, type MoodItem, type Source } from './model';
import { addChildBoard, boardById, boardPath, itemsOnBoard, removeBoardCard, resolveBoard } from './boards';
import { searchItems } from './search';
import { DetailsPanel } from './details';
import { commit, getBlob, loadDoc, removeOrphanBlobs, requestPersistence } from './storage';
import { decodeBackup, encodeBackup, MAX_BACKUP_CHARS } from './backup';
import { readArchive, writeArchive } from './archive';
import { renderBoardPng, MAX_EXPORT_EDGE } from './export';
import './style.css';

const NOTE_SIZE = { w: 240, h: 140 };
const IMAGE_MAX_EDGE = 320;
const HEADER_HEIGHT = 56;
const NOTE_COLOR = '#ffe7a3';

const makeId = (): string => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

/** Konva scales a node; fold that scale back into width and height so the stored size stays true. */
function transformPatch(node: Konva.Node): Partial<MoodItem> {
  const sx = node.scaleX();
  const sy = node.scaleY();
  node.scaleX(1);
  node.scaleY(1);
  return {
    x: Math.round(node.x()),
    y: Math.round(node.y()),
    w: Math.max(16, Math.round(node.width() * sx)),
    h: Math.max(16, Math.round(node.height() * sy)),
  };
}

/** The part of the stored thumbnail that stays visible after cropping, in thumbnail pixels. */
function visibleRect(image: HTMLImageElement, crop: Crop | undefined) {
  if (!crop) return undefined;
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  return { x: width * crop.left, y: height * crop.top, width: width * (1 - crop.left - crop.right), height: height * (1 - crop.top - crop.bottom) };
}

function ItemNode({ item, wantOriginal, dimmed, card, onSelect, onChange, onEditNote, onOpenBoard }: {
  item: MoodItem;
  wantOriginal: boolean;
  dimmed: boolean;
  /** Board cards only: the title and item count of the board they open. */
  card?: { title: string; count: number };
  onSelect: () => void;
  onChange: (patch: Partial<MoodItem>, node?: Konva.Node) => void;
  onEditNote: () => void;
  onOpenBoard: () => void;
}) {
  const thumbnail = useThumbnail(item.type === 'image' ? item.content.thumbKey : undefined);
  const original = useOriginal(item.type === 'image' ? item.content.originalKey : undefined, wantOriginal);
  const image = original ?? thumbnail;
  const imageNode = useRef<Konva.Image>(null);
  const grayscale = item.type === 'image' && !!item.content.grayscale;
  // Grayscale is a Konva filter, which needs the node cached. Re-cache when the picture or its size changes.
  useEffect(() => {
    const node = imageNode.current;
    if (!node) return;
    if (grayscale) {
      node.filters([Konva.Filters.Grayscale]);
      node.cache();
    } else {
      node.clearCache();
      node.filters([]);
    }
    node.getLayer()?.batchDraw();
  }, [grayscale, image, item.w, item.h]);
  const common = {
    id: item.id,
    name: 'mood-item',
    x: item.x,
    y: item.y,
    width: item.w,
    height: item.h,
    opacity: dimmed ? 0.3 : 1,
    draggable: true,
    onClick: onSelect,
    onTap: onSelect,
    onDragEnd: (event: Konva.KonvaEventObject<Event>) => onChange({ x: Math.round(event.target.x()), y: Math.round(event.target.y()) }),
    onTransformEnd: (event: Konva.KonvaEventObject<Event>) => onChange(transformPatch(event.target)),
  };
  if (item.type === 'board') {
    return (
      <Group {...common} onDblClick={onOpenBoard} onTap={onOpenBoard}>
        <Rect width={item.w} height={item.h} fill="#dfe7f5" stroke="#5b7bb8" strokeWidth={2} cornerRadius={9} />
        <Text x={14} y={14} width={item.w - 28} text={card?.title ?? 'Board'} fontFamily="Arial" fontSize={18} fontStyle="bold" fill="#1f2d44" ellipsis wrap="none" listening={false} />
        <Text x={14} y={item.h - 30} width={item.w - 28} text={`${card?.count ?? 0} ${card?.count === 1 ? 'item' : 'items'} · double-click to open`} fontFamily="Arial" fontSize={13} fill="#3d4f6b" ellipsis wrap="none" listening={false} />
      </Group>
    );
  }
  if (item.type === 'note') {
    return (
      <Group {...common} onDblClick={onEditNote}>
        <Rect width={item.w} height={item.h} fill={item.content.color ?? NOTE_COLOR} cornerRadius={9} stroke="#d8d4b8" strokeWidth={1} />
        <Text x={12} y={12} width={item.w - 24} height={item.h - 24} text={item.content.text ?? ''} fontFamily="Arial" fontSize={15} fill="#2d2d29" wrap="word" listening={false} />
      </Group>
    );
  }
  return (
    <Group {...common}>
      {image ? (
        <KonvaImage
          ref={imageNode}
          image={image}
          width={item.w}
          height={item.h}
          crop={visibleRect(image, item.content.crop)}
          // Flipping mirrors the picture around its own edge, so the position moves by the width or height.
          x={item.content.flipH ? item.w : 0}
          y={item.content.flipV ? item.h : 0}
          scaleX={item.content.flipH ? -1 : 1}
          scaleY={item.content.flipV ? -1 : 1}
        />
      ) : (
        <Rect width={item.w} height={item.h} fill="#9aa0a6" cornerRadius={4} listening={false} />
      )}
    </Group>
  );
}

/** Short label for a search result: the most identifying text the item has. */
function resultLabel(item: MoodItem, boardTitle: string | undefined): string {
  if (item.type === 'board') return `Board: ${boardTitle ?? 'Untitled'}`;
  if (item.type === 'note') return (item.content.text ?? '').slice(0, 60) || 'Note';
  return item.source?.note || item.source?.author || (isHttpUrl(item.source?.url) ? new URL(item.source?.url as string).hostname : '') || 'Image';
}

export function App() {
  const [doc, setDoc] = useState<MoodDoc>(emptyDoc);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [status, setStatus] = useState('Opening board…');
  const [notice, setNotice] = useState('');
  const [viewport, setViewport] = useState({ x: 0, y: 0, scale: 1 });
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight - HEADER_HEIGHT });
  const [theme, setTheme] = useState<'light' | 'dark'>(() => (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  const [persistent, setPersistent] = useState<boolean | null>(null);
  const [history, setHistory] = useState({ undo: 0, redo: 0 });
  const undoStack = useRef<MoodDoc[]>([]);
  const redoStack = useRef<MoodDoc[]>([]);
  const restoreInput = useRef<HTMLInputElement>(null);
  const archiveInput = useRef<HTMLInputElement>(null);
  const nudgeRun = useRef<{ id: string; time: number } | null>(null);
  const [currentBoardId, setCurrentBoardId] = useState(ROOT_BOARD_ID);
  const [query, setQuery] = useState('');
  const [focusId, setFocusId] = useState<string | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);

  const docRef = useRef(doc);
  const committedRef = useRef(doc);
  const epoch = useRef(0);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const stageRef = useRef<Konva.Stage>(null);
  const transformerRef = useRef<Konva.Transformer>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;
  const pinch = useRef<{ distance: number; scale: number } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    loadDoc()
      .then((loaded) => {
        if (cancelled) return;
        docRef.current = loaded;
        committedRef.current = loaded;
        setDoc(loaded);
        setLoadState('ready');
        setStatus(summary(loaded));
        void removeOrphanBlobs(loaded).catch(() => undefined);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setLoadState('error');
        setStatus('Board not open');
        setNotice(`Could not open the saved board, so editing is disabled to protect it: ${(error as Error).message}`);
      });
    void requestPersistence().then((granted) => {
      if (!cancelled) setPersistent(granted);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight - HEADER_HEIGHT });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    const stage = stageRef.current;
    const transformer = transformerRef.current;
    if (!transformer || !stage) return;
    const node = selectedId ? stage.findOne((candidate: Konva.Node) => candidate.id() === selectedId) : undefined;
    transformer.nodes(node ? [node] : []);
    transformer.getLayer()?.batchDraw();
  }, [selectedId, doc]);

  /** Every change goes through here: optimistic UI, then one atomic write. A failed write rolls back and blocks stale writes. */
  const syncHistory = () => setHistory({ undo: undoStack.current.length, redo: redoStack.current.length });

  const persist = (next: MoodDoc, blobs: Record<string, Blob> = {}, removedKeys: string[] = [], record = true) => {
    if (loadState !== 'ready') {
      setNotice('The board is not open, so nothing was changed.');
      return;
    }
    if (record) {
      undoStack.current.push(docRef.current);
      if (undoStack.current.length > HISTORY_LIMIT) undoStack.current.shift();
      redoStack.current = [];
      syncHistory();
    }
    docRef.current = next;
    setDoc(next);
    const myEpoch = epoch.current;
    queue.current = queue.current
      .then(async () => {
        if (myEpoch !== epoch.current) return;
        await commit(next, blobs, removedKeys);
        committedRef.current = next;
        setStatus(summary(next));
        setNotice('');
      })
      .catch((error: unknown) => {
        epoch.current += 1;
        docRef.current = committedRef.current;
        setDoc(committedRef.current);
        undoStack.current = [];
        redoStack.current = [];
        syncHistory();
        setNotice((error as Error).message);
        setStatus(summary(committedRef.current));
      });
  };

  const activeBoard = resolveBoard(doc, currentBoardId);
  const activeBoardId = activeBoard.id;

  const viewCenter = () => ({
    x: (size.w / 2 - viewport.x) / viewport.scale,
    y: (size.h / 2 - viewport.y) / viewport.scale,
  });

  const addFiles = async (files: File[], at?: { x: number; y: number }) => {
    const images = files.filter((file) => isAcceptedImage(file));
    if (!images.length) {
      if (files.length) setNotice('Only PNG, JPEG, WebP and GIF images can be added');
      return;
    }
    if (docRef.current.items.length + images.length > MAX_ITEMS) {
      setNotice(`A board can hold up to ${MAX_ITEMS.toLocaleString()} items`);
      return;
    }
    const origin = at ?? viewCenter();
    for (const [index, file] of images.entries()) {
      try {
        const prepared = await prepareImage(file);
        const id = makeId();
        const scale = Math.min(1, IMAGE_MAX_EDGE / Math.max(prepared.width, prepared.height));
        const now = new Date().toISOString();
        const item: MoodItem = {
          id,
          type: 'image',
          boardId: activeBoardId,
          x: Math.round(origin.x + index * 24),
          y: Math.round(origin.y + index * 24),
          w: Math.max(1, Math.round(prepared.width * scale)),
          h: Math.max(1, Math.round(prepared.height * scale)),
          z: nextZ(docRef.current.items) + index,
          content: {
            originalKey: `orig-${id}`,
            thumbKey: `thumb-${id}`,
            mime: prepared.mime,
            pixelWidth: prepared.width,
            pixelHeight: prepared.height,
            ...(prepared.palette.length ? { palette: prepared.palette } : {}),
          },
          createdAt: now,
          updatedAt: now,
        };
        persist(
          { ...docRef.current, items: [...docRef.current.items, item] },
          { [item.content.originalKey as string]: prepared.original, [item.content.thumbKey as string]: prepared.thumb },
        );
      } catch (error) {
        setNotice(`Could not add ${file.name}: ${(error as Error).message}`);
      }
    }
  };

  const addNote = (at?: { x: number; y: number }) => {
    const origin = at ?? viewCenter();
    const now = new Date().toISOString();
    const item: MoodItem = { id: makeId(), type: 'note', boardId: activeBoardId, x: Math.round(origin.x), y: Math.round(origin.y), w: NOTE_SIZE.w, h: NOTE_SIZE.h, z: nextZ(docRef.current.items), content: { text: 'Write a note…', color: NOTE_COLOR }, createdAt: now, updatedAt: now };
    persist({ ...docRef.current, items: [...docRef.current.items, item] });
    setSelectedId(item.id);
  };

  const patchItem = (id: string, patch: Partial<MoodItem>) => {
    nudgeRun.current = null;
    const now = new Date().toISOString();
    persist({ ...docRef.current, items: docRef.current.items.map((item) => (item.id === id ? { ...item, ...patch, updatedAt: now } : item)) });
  };

  const removeItem = (id: string) => {
    const item = docRef.current.items.find((candidate) => candidate.id === id);
    if (!item) return;
    // Blobs stay until the next load so that undo can bring the item back.
    setSelectedId(null);
    if (item.type === 'board') {
      persist(removeBoardCard(docRef.current, id));
      return;
    }
    persist({ ...docRef.current, items: docRef.current.items.filter((candidate) => candidate.id !== id) });
  };

  /** Opens a child board. Navigation is not part of undo history; the view resets to the default. */
  const openBoard = (id: string) => {
    setCurrentBoardId(id);
    setSelectedId(null);
    setViewport({ x: 0, y: 0, scale: 1 });
  };

  const addBoardCard = () => {
    if (!isReady) return;
    if (docRef.current.boards.length >= MAX_BOARDS) {
      setNotice(`A moodboard can hold up to ${MAX_BOARDS} boards`);
      return;
    }
    const origin = viewCenter();
    const now = new Date().toISOString();
    const boardId = makeId();
    const card: MoodItem = { id: makeId(), type: 'board', boardId: activeBoardId, x: Math.round(origin.x), y: Math.round(origin.y), w: 260, h: 140, z: nextZ(docRef.current.items), content: { boardId }, createdAt: now, updatedAt: now };
    const board: Board = { id: boardId, title: 'Untitled board', parentId: activeBoardId };
    persist(addChildBoard(docRef.current, activeBoardId, card, board));
    setSelectedId(card.id);
  };

  const renameBoard = (id: string, title: string) => {
    persist({ ...docRef.current, boards: docRef.current.boards.map((board) => (board.id === id ? { ...board, title } : board)) });
  };

  /** Saves source fields and tags for one item. An empty source is removed rather than stored as empty fields. */
  const saveDetails = (item: MoodItem, source: Source | undefined, tags: string[]) => {
    const next: MoodItem = { ...item, updatedAt: new Date().toISOString(), content: { ...item.content, tags } };
    if (source) next.source = source;
    else delete next.source;
    nudgeRun.current = null;
    persist({ ...docRef.current, items: docRef.current.items.map((candidate) => (candidate.id === item.id ? next : candidate)) });
  };

  /** Lays out the items on the current board in masonry columns, ordered by colour. One undo step. */
  const arrange = () => {
    if (!isReady) return;
    const onBoard = itemsOnBoard(docRef.current, activeBoardId);
    if (onBoard.length < 2) return;
    const placed = new Map(arrangeItems(onBoard).map((position) => [position.id, position]));
    const now = new Date().toISOString();
    nudgeRun.current = null;
    persist({
      ...docRef.current,
      items: docRef.current.items.map((item) => {
        const position = placed.get(item.id);
        return position ? { ...item, x: position.x, y: position.y, updatedAt: now } : item;
      }),
    });
    setViewport({ x: 0, y: 0, scale: 1 });
  };

  /** Saves display transforms or a palette for one image. Each change is one undo step. */
  const changeContent = (id: string, patch: Partial<MoodItem['content']>) => {
    const current = docRef.current.items.find((item) => item.id === id);
    if (!current) return;
    patchItem(id, { content: { ...current.content, ...patch } });
  };

  /** Jumps to a search result: opens its board and centres it. */
  const jumpTo = (item: MoodItem) => {
    setCurrentBoardId(item.boardId);
    setSelectedId(item.id);
    setViewport({ x: viewCenterX(item), y: viewCenterY(item), scale: 1 });
  };

  /** Arrow keys move the selected item. A run of nudges on one item within a second is one undo step. */
  const nudge = (item: MoodItem, dx: number, dy: number) => {
    const now = Date.now();
    const continuing = nudgeRun.current?.id === item.id && now - nudgeRun.current.time < NUDGE_GROUP_MS;
    nudgeRun.current = { id: item.id, time: now };
    const stamp = new Date().toISOString();
    persist({ ...docRef.current, items: docRef.current.items.map((candidate) => (candidate.id === item.id ? { ...candidate, x: candidate.x + dx, y: candidate.y + dy, updatedAt: stamp } : candidate)) }, {}, [], !continuing);
  };

  /** Selects the next or previous item in stacking order and pans the view so it is on screen. */
  const cycleSelection = (direction: 1 | -1) => {
    const ordered = itemsOnBoard(docRef.current, activeBoardId).sort((a, b) => a.z - b.z || a.id.localeCompare(b.id));
    if (ordered.length === 0) return;
    const current = ordered.findIndex((item) => item.id === selectedId);
    const next = ordered[(current + direction + ordered.length) % ordered.length];
    setSelectedId(next.id);
    const rect = boardRect(viewportRef.current, size, 0);
    if (!overlaps(next, rect)) {
      const scale = viewportRef.current.scale;
      setViewport({ x: viewCenterX(next, scale), y: viewCenterY(next, scale), scale });
    }
  };

  const undo = () => {
    nudgeRun.current = null;
    const previous = undoStack.current.pop();
    if (!previous) return;
    redoStack.current.push(docRef.current);
    syncHistory();
    setSelectedId(null);
    persist(previous, {}, [], false);
  };

  const redo = () => {
    nudgeRun.current = null;
    const next = redoStack.current.pop();
    if (!next) return;
    undoStack.current.push(docRef.current);
    syncHistory();
    setSelectedId(null);
    persist(next, {}, [], false);
  };

  const exportBackup = async () => {
    try {
      const backup = await encodeBackup(docRef.current, getBlob);
      download(new Blob([JSON.stringify(backup)], { type: 'application/json' }), 'moodboard-backup.json');
      setNotice('');
    } catch (error) {
      setNotice((error as Error).message);
    }
  };

  /** ZIP archive: every original image plus the document. Preferred over JSON for large boards. */
  const exportArchive = async () => {
    if (!isReady) return;
    try {
      const archive = await writeArchive(docRef.current, getBlob);
      download(archive, 'moodboard-archive.zip');
      setNotice('');
    } catch (error) {
      setNotice((error as Error).message);
    }
  };

  /** The current board as one PNG, drawn from the stored originals. */
  const exportPng = async () => {
    if (!isReady) return;
    try {
      const { blob, scale } = await renderBoardPng(docRef.current, activeBoardId, getBlob);
      download(blob, 'moodboard-board.png');
      setNotice(scale < 1 ? `The board was scaled to ${Math.round(scale * 100)}% so the image fits in ${MAX_EXPORT_EDGE} pixels.` : '');
    } catch (error) {
      setNotice((error as Error).message);
    }
  };

  const restoreArchive = async (file: File) => {
    if (loadState !== 'ready') return;
    try {
      const { doc: restored, blobs } = await readArchive(file);
      setSelectedId(null);
      // Like the JSON restore: replaces the board in one transaction, and leaves old blobs for undo.
      persist(restored, blobs, []);
    } catch (error) {
      setNotice(`Could not restore: ${(error as Error).message}. Nothing was changed.`);
    }
  };

  const restoreBackup = async (file: File) => {
    if (loadState !== 'ready') return;
    if (file.size > MAX_BACKUP_CHARS) {
      setNotice('The backup file is too large. Nothing was changed.');
      return;
    }
    try {
      const { doc: restored, blobs } = decodeBackup(await file.text());
      setSelectedId(null);
      // Replaces the whole board. Old blobs are not deleted here, so undo can still reach them.
      persist(restored, blobs, []);
    } catch (error) {
      setNotice(`Could not restore: ${(error as Error).message}. Nothing was changed.`);
    }
  };

  /** Crops one edge (in percent). The visible part keeps its scale, so the item shrinks with the crop. */
  const cropItem = (item: MoodItem, edge: keyof Crop | 'reset', percent: number) => {
    const current = item.content.crop ?? NO_CROP;
    let next: Crop;
    if (edge === 'reset') {
      next = NO_CROP;
    } else {
      if (!Number.isFinite(percent)) return;
      next = { ...current, [edge]: Math.min(90, Math.max(0, percent)) / 100 };
      if (next.left + next.right >= 0.95 || next.top + next.bottom >= 0.95) {
        setNotice('Crop cannot remove the whole image');
        return;
      }
    }
    const fullWidth = item.w / (1 - current.left - current.right);
    const fullHeight = item.h / (1 - current.top - current.bottom);
    const isEmpty = next.left === 0 && next.top === 0 && next.right === 0 && next.bottom === 0;
    const content = { ...item.content };
    if (isEmpty) delete content.crop;
    else content.crop = next;
    patchItem(item.id, {
      content,
      w: Math.max(16, Math.round(fullWidth * (1 - next.left - next.right))),
      h: Math.max(16, Math.round(fullHeight * (1 - next.top - next.bottom))),
    });
  };

  const editNote = (item: MoodItem) => {
    const value = window.prompt('Edit note', item.content.text ?? '');
    if (value !== null) patchItem(item.id, { content: { ...item.content, text: value.slice(0, 10_000) } });
  };

  const zoomBy = (factor: number) => {
    const scale = Math.max(0.25, Math.min(2.5, viewport.scale * factor));
    const cx = size.w / 2;
    const cy = size.h / 2;
    const point = { x: (cx - viewport.x) / viewport.scale, y: (cy - viewport.y) / viewport.scale };
    setViewport({ x: cx - point.x * scale, y: cy - point.y * scale, scale });
  };

  const pointFromClient = (clientX: number, clientY: number) => {
    const rect = boardRef.current?.getBoundingClientRect();
    const left = rect?.left ?? 0;
    const top = rect?.top ?? 0;
    return { x: (clientX - left - viewport.x) / viewport.scale, y: (clientY - top - viewport.y) / viewport.scale };
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (focusId) {
        // The reference view owns the keyboard while it is open.
        if (event.key === 'Escape') {
          event.preventDefault();
          setFocusId(null);
        }
        return;
      }
      if (event.key.toLowerCase() === 'z' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
      } else if (event.key.toLowerCase() === 'y' && event.ctrlKey) {
        event.preventDefault();
        redo();
      } else if ((event.key === 'Delete' || event.key === 'Backspace') && selectedId) {
        event.preventDefault();
        removeItem(selectedId);
      } else if (event.key.toLowerCase() === 'n' && !event.metaKey && !event.ctrlKey) {
        addNote();
      } else if (event.key === 'Escape') {
        setSelectedId(null);
      } else if (event.key.toLowerCase() === 'f' && !event.metaKey && !event.ctrlKey && selectedId) {
        const selected = docRef.current.items.find((candidate) => candidate.id === selectedId);
        if (selected?.type === 'image') {
          event.preventDefault();
          setFocusId(selected.id);
        }
      } else if (event.key === '/' && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        searchInput.current?.focus();
      } else if (event.key === 'Enter' && selectedId) {
        const card = docRef.current.items.find((candidate) => candidate.id === selectedId);
        if (card?.type === 'board' && card.content.boardId) {
          event.preventDefault();
          openBoard(card.content.boardId);
        }
      } else if (ARROW_STEPS[event.key] && selectedId) {
        const item = docRef.current.items.find((candidate) => candidate.id === selectedId);
        if (!item) return;
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        const [dx, dy] = ARROW_STEPS[event.key];
        nudge(item, dx * step, dy * step);
      } else if (event.key === 'Tab' && target === boardRef.current && docRef.current.items.length > 0) {
        // Focus is on the board: Tab moves between items instead of leaving the board, so the toolbar is still reachable with Shift+Tab from the header.
        event.preventDefault();
        cycleSelection(event.shiftKey ? -1 : 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const files = Array.from(event.clipboardData?.files ?? []);
      if (files.length) void addFiles(files);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const files = Array.from(event.dataTransfer.files);
    void addFiles(files, pointFromClient(event.clientX, event.clientY));
  };

  const items = itemsOnBoard(doc, activeBoardId).sort((a, b) => a.z - b.z || a.id.localeCompare(b.id));
  const path = boardPath(doc, activeBoardId);
  const trimmedQuery = query.trim();
  const matches = trimmedQuery ? searchItems(doc, trimmedQuery) : [];
  const matchIds = new Set(matches.map((item) => item.id));
  const cardInfo = (item: MoodItem) => {
    const child = boardById(doc, item.content.boardId ?? '');
    return { title: child?.title ?? 'Board', count: itemsOnBoard(doc, child?.id ?? '').length };
  };
  const dpr = window.devicePixelRatio || 1;
  const drawn = visibleItems(items, viewport, size, selectedId);
  const wantedOriginals = selectOriginals(items, viewport, size, dpr);
  const selectedItem = doc.items.find((item) => item.id === selectedId);
  const focusedItem = focusId ? doc.items.find((item) => item.id === focusId && item.type === 'image') : undefined;
  const isReady = loadState === 'ready';
  let body: ReactNode = null;
  if (loadState === 'ready' && items.length === 0) {
    body = <div className="empty"><p>Drop images here, paste them, or use <strong>Add images</strong>. Press <kbd>N</kbd> for a note.</p></div>;
  }

  return (
    <div className="app">
      <header>
        <strong>Moodboard</strong>
        <div className="actions" role="toolbar" aria-label="Board actions">
          <button onClick={() => fileInput.current?.click()} disabled={!isReady}>Add images</button>
          <button onClick={() => addNote()} disabled={!isReady} aria-keyshortcuts="N">Add note</button>
          <button onClick={addBoardCard} disabled={!isReady}>Add board</button>
          <button onClick={arrange} disabled={!isReady || items.length < 2} aria-label="Arrange items by colour">Arrange</button>
          <button onClick={undo} disabled={history.undo === 0 || !isReady} aria-label="Undo" aria-keyshortcuts="Control+Z">Undo</button>
          <button onClick={redo} disabled={history.redo === 0 || !isReady} aria-label="Redo" aria-keyshortcuts="Control+Shift+Z">Redo</button>
          <button onClick={() => selectedId && removeItem(selectedId)} disabled={!selectedItem} aria-label="Delete selected item">Delete</button>
          <button onClick={() => void exportArchive()} disabled={!isReady} aria-label="Export ZIP archive">Export ZIP</button>
          <button onClick={() => archiveInput.current?.click()} disabled={!isReady} aria-label="Restore from ZIP archive">Restore ZIP</button>
          <input ref={archiveInput} type="file" accept="application/zip,.zip" hidden aria-label="Choose ZIP archive" onChange={(event) => { const file = event.target.files?.[0]; if (file) void restoreArchive(file); event.target.value = ''; }} />
          <button onClick={() => void exportPng()} disabled={!isReady || items.length === 0} aria-label="Export this board as PNG">Export PNG</button>
          <button onClick={() => void exportBackup()} disabled={!isReady} aria-label="Export JSON backup">Export JSON</button>
          <button onClick={() => restoreInput.current?.click()} disabled={!isReady} aria-label="Restore from JSON backup">Restore JSON</button>
          <input ref={restoreInput} type="file" accept="application/json,.json" hidden aria-label="Choose JSON backup" onChange={(event) => { const file = event.target.files?.[0]; if (file) void restoreBackup(file); event.target.value = ''; }} />
          <button onClick={() => zoomBy(0.8)} aria-label="Zoom out">−</button>
          <button onClick={() => zoomBy(1.25)} aria-label="Zoom in">+</button>
          <button onClick={() => setViewport({ x: 0, y: 0, scale: 1 })} aria-label="Reset view">Reset view</button>
          <button onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-pressed={theme === 'dark'} aria-label="Dark theme">Dark</button>
          <input ref={fileInput} type="file" accept={ACCEPTED_IMAGE_TYPES.join(',')} multiple hidden aria-label="Choose images" onChange={(event) => { void addFiles(Array.from(event.target.files ?? [])); event.target.value = ''; }} />
        </div>
        <nav className="crumbs" aria-label="Board path">
          {path.map((board, index) =>
            index === path.length - 1 ? (
              <span key={board.id} aria-current="page">{board.title}</span>
            ) : (
              <span key={board.id}>
                <button onClick={() => openBoard(board.id)}>{board.title}</button>
                <span aria-hidden="true"> / </span>
              </span>
            ),
          )}
        </nav>
        <input
          ref={searchInput}
          type="search"
          className="search"
          aria-label="Search items"
          placeholder="Search (press /)"
          value={query}
          disabled={!isReady}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setQuery('');
              event.currentTarget.blur();
            }
          }}
        />
        <p className="status" role="status" aria-live="polite">{status}{persistent === false ? ' · Browser may clear this data under storage pressure: export a ZIP backup' : ''}</p>
        {notice && <p className="notice" role="alert">{notice}</p>}
      </header>
      <div className="board" ref={boardRef} tabIndex={0} role="region" aria-label="Board. Arrow keys move the selected item; Tab moves between items." data-selected={selectedId ?? ''} data-view={`${Math.round(viewport.x)},${Math.round(viewport.y)}`} data-zoom={viewport.scale.toFixed(2)} data-drawn-items={drawn.length} data-total-items={items.length} onDragOver={(event) => event.preventDefault()} onDrop={onDrop}>
        <Stage
          ref={stageRef}
          width={size.w}
          height={size.h}
          x={viewport.x}
          y={viewport.y}
          scaleX={viewport.scale}
          scaleY={viewport.scale}
          draggable
          onDragEnd={(event) => setViewport({ x: event.target.x(), y: event.target.y(), scale: viewport.scale })}
          onMouseDown={(event) => { if (event.target === event.target.getStage()) setSelectedId(null); }}
          onTouchStart={(event) => {
            if (event.target === event.target.getStage()) setSelectedId(null);
            const touches = event.evt.touches;
            if (touches.length === 2) {
              // Measure the starting spread now so the first move already scales the board.
              pinch.current = { distance: Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY), scale: viewportRef.current.scale };
            }
          }}
          onTouchMove={(event) => {
            const touches = event.evt.touches;
            const board = boardRef.current;
            if (touches.length !== 2 || !board) return;
            event.evt.preventDefault();
            // A one-finger pan that started before the second finger would otherwise keep consuming touch events.
            stageRef.current?.stopDrag();
            const rect = board.getBoundingClientRect();
            const [first, second] = [touches[0], touches[1]];
            const mid = { x: (first.clientX + second.clientX) / 2 - rect.left, y: (first.clientY + second.clientY) / 2 - rect.top };
            const distance = Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY);
            if (!pinch.current || pinch.current.distance === 0) {
              pinch.current = { distance, scale: viewportRef.current.scale };
              return;
            }
            const scale = Math.max(0.25, Math.min(2.5, pinch.current.scale * (distance / pinch.current.distance)));
            const current = viewportRef.current;
            // Keep the point between the two fingers fixed while the scale changes.
            const point = { x: (mid.x - current.x) / current.scale, y: (mid.y - current.y) / current.scale };
            const next = { x: mid.x - point.x * scale, y: mid.y - point.y * scale, scale };
            viewportRef.current = next;
            setViewport(next);
          }}
          onTouchEnd={(event) => {
            if (event.evt.touches.length < 2) pinch.current = null;
          }}
          onWheel={(event) => {
            event.evt.preventDefault();
            const stage = stageRef.current;
            const pointer = stage?.getPointerPosition();
            if (!stage || !pointer) return;
            const oldScale = viewport.scale;
            const scale = Math.max(0.25, Math.min(2.5, oldScale * (event.evt.deltaY > 0 ? 0.94 : 1.06)));
            const point = { x: (pointer.x - viewport.x) / oldScale, y: (pointer.y - viewport.y) / oldScale };
            setViewport({ x: pointer.x - point.x * scale, y: pointer.y - point.y * scale, scale });
          }}
        >
          <Layer>
            {drawn.map((item) => (
              <ItemNode
                key={item.id}
                item={item}
                wantOriginal={wantedOriginals.has(item.id)}
                dimmed={trimmedQuery !== '' && !matchIds.has(item.id)}
                card={item.type === 'board' ? cardInfo(item) : undefined}
                onOpenBoard={() => item.content.boardId && openBoard(item.content.boardId)}
                onSelect={() => setSelectedId(item.id)}
                onChange={(patch) => patchItem(item.id, patch)}
                onEditNote={() => editNote(item)}
              />
            ))}
            <Transformer
              ref={transformerRef}
              rotateEnabled={false}
              keepRatio={selectedItem?.type === 'image'}
              boundBoxFunc={(oldBox, newBox) => (newBox.width < 16 || newBox.height < 16 ? oldBox : newBox)}
            />
          </Layer>
        </Stage>
        {body}
        {selectedItem?.type === 'image' && (
          <aside className="inspector" aria-label="Crop image">
            <strong>Crop</strong>
            {(['left', 'top', 'right', 'bottom'] as const).map((edge) => {
              const percent = Math.round(((selectedItem.content.crop ?? NO_CROP)[edge]) * 100);
              return (
                <label key={`${selectedItem.id}-${edge}-${percent}`}>
                  {edge[0].toUpperCase() + edge.slice(1)} %
                  <input
                    type="number"
                    min={0}
                    max={90}
                    step={1}
                    defaultValue={percent}
                    aria-label={`Crop ${edge} percent`}
                    onBlur={(event) => cropItem(selectedItem, edge, Number(event.target.value))}
                    onKeyDown={(event) => { if (event.key === 'Enter') (event.target as HTMLInputElement).blur(); }}
                  />
                </label>
              );
            })}
            <button onClick={() => cropItem(selectedItem, 'reset', 0)} disabled={!selectedItem.content.crop}>Reset crop</button>
          </aside>
        )}
        {selectedItem && (
          <aside className="details" aria-label="Item details">
            <DetailsPanel
              key={detailsKey(selectedItem, doc)}
              item={selectedItem}
              boardTitle={selectedItem.type === 'board' ? boardById(doc, selectedItem.content.boardId ?? '')?.title : undefined}
              onSaveSource={(source, tags) => saveDetails(selectedItem, source, tags)}
              onRenameBoard={(title) => selectedItem.content.boardId && renameBoard(selectedItem.content.boardId, title)}
              onOpenBoard={() => selectedItem.content.boardId && openBoard(selectedItem.content.boardId)}
              onFocus={() => setFocusId(selectedItem.id)}
            />
          </aside>
        )}
        {trimmedQuery !== '' && (
          <aside className="results" aria-label="Search results">
            <strong>{matches.length === 1 ? '1 match' : `${matches.length} matches`}</strong>
            <ul>
              {matches.slice(0, 30).map((item) => (
                <li key={item.id}>
                  <button onClick={() => jumpTo(item)}>
                    <span>{resultLabel(item, item.type === 'board' ? cardInfo(item).title : undefined)}</span>
                    <small>{boardById(doc, item.boardId)?.title}</small>
                  </button>
                </li>
              ))}
            </ul>
          </aside>
        )}
        {focusedItem && (
          <FocusView key={focusedItem.id} item={focusedItem} onClose={() => setFocusId(null)} onChange={(patch) => changeContent(focusedItem.id, patch)} />
        )}
        <p className="drop-hint">Drag to pan · scroll to zoom · Delete removes the selected item</p>
      </div>
    </div>
  );
}

/** Remounts the details form when the saved values change, so it always shows what is stored. */
function detailsKey(item: MoodItem, doc: MoodDoc): string {
  const title = item.type === 'board' ? boardById(doc, item.content.boardId ?? '')?.title ?? '' : '';
  return [item.id, JSON.stringify(item.source ?? {}), (item.content.tags ?? []).join(','), title].join('|');
}

/** View offsets that put the middle of `item` in the middle of the screen at `scale`. */
function viewCenterX(item: MoodItem, scale = 1): number {
  return (window.innerWidth / 2) - (item.x + item.w / 2) * scale;
}
function viewCenterY(item: MoodItem, scale = 1): number {
  return ((window.innerHeight - HEADER_HEIGHT) / 2) - (item.y + item.h / 2) * scale;
}

/** Next stacking order: one above the highest existing z, so new items sit on top. */
function nextZ(items: MoodItem[]): number {
  return items.reduce((highest, item) => Math.max(highest, item.z), 0) + 1;
}

function summary(doc: MoodDoc): string {
  const count = doc.items.length;
  return `${count} ${count === 1 ? 'item' : 'items'} · saved on this device`;
}

const rootElement = document.getElementById('root');
if (rootElement) createRoot(rootElement).render(<App />);
