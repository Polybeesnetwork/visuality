import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Group, Image as KonvaImage, Layer, Rect, Stage, Text, Transformer } from 'react-konva';
import type Konva from 'konva';
import { ACCEPTED_IMAGE_TYPES, prepareImage, isAcceptedImage } from './images';

const HISTORY_LIMIT = 100;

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
import { emptyDoc, MAX_ITEMS, NO_CROP, type Crop, type MoodDoc, type MoodItem } from './model';
import { commit, getBlob, loadDoc, removeOrphanBlobs, requestPersistence } from './storage';
import { decodeBackup, encodeBackup, MAX_BACKUP_CHARS } from './backup';
import './style.css';

const NOTE_SIZE = { w: 240, h: 140 };
const IMAGE_MAX_EDGE = 320;
const HEADER_HEIGHT = 56;
const NOTE_COLOR = '#ffe7a3';

const makeId = (): string => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

/** Decoded thumbnails, shared across renders so panning does not reload blobs. */
const thumbCache = new Map<string, HTMLImageElement>();

function useThumbnail(key: string | undefined): HTMLImageElement | undefined {
  const [image, setImage] = useState<HTMLImageElement | undefined>(() => (key ? thumbCache.get(key) : undefined));
  useEffect(() => {
    if (!key) return undefined;
    const cached = thumbCache.get(key);
    if (cached) {
      setImage(cached);
      return undefined;
    }
    let cancelled = false;
    void getBlob(key).then((blob) => {
      if (!blob || cancelled) return;
      const url = URL.createObjectURL(blob);
      const element = new window.Image();
      element.onload = () => {
        URL.revokeObjectURL(url);
        if (cancelled) return;
        thumbCache.set(key, element);
        setImage(element);
      };
      element.onerror = () => URL.revokeObjectURL(url);
      element.src = url;
    });
    return () => {
      cancelled = true;
    };
  }, [key]);
  return image;
}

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

function ItemNode({ item, onSelect, onChange, onEditNote }: { item: MoodItem; onSelect: () => void; onChange: (patch: Partial<MoodItem>, node?: Konva.Node) => void; onEditNote: () => void }) {
  const image = useThumbnail(item.type === 'image' ? item.content.thumbKey : undefined);
  const common = {
    id: item.id,
    name: 'mood-item',
    x: item.x,
    y: item.y,
    width: item.w,
    height: item.h,
    draggable: true,
    onClick: onSelect,
    onTap: onSelect,
    onDragEnd: (event: Konva.KonvaEventObject<Event>) => onChange({ x: Math.round(event.target.x()), y: Math.round(event.target.y()) }),
    onTransformEnd: (event: Konva.KonvaEventObject<Event>) => onChange(transformPatch(event.target)),
  };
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
        <KonvaImage image={image} width={item.w} height={item.h} crop={visibleRect(image, item.content.crop)} />
      ) : (
        <Rect width={item.w} height={item.h} fill="#9aa0a6" cornerRadius={4} listening={false} />
      )}
    </Group>
  );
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
          },
          createdAt: now,
          updatedAt: now,
        };
        persist(
          { schemaVersion: 1, items: [...docRef.current.items, item] },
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
    const item: MoodItem = { id: makeId(), type: 'note', x: Math.round(origin.x), y: Math.round(origin.y), w: NOTE_SIZE.w, h: NOTE_SIZE.h, z: nextZ(docRef.current.items), content: { text: 'Write a note…', color: NOTE_COLOR }, createdAt: now, updatedAt: now };
    persist({ schemaVersion: 1, items: [...docRef.current.items, item] });
    setSelectedId(item.id);
  };

  const patchItem = (id: string, patch: Partial<MoodItem>) => {
    const now = new Date().toISOString();
    persist({ schemaVersion: 1, items: docRef.current.items.map((item) => (item.id === id ? { ...item, ...patch, updatedAt: now } : item)) });
  };

  const removeItem = (id: string) => {
    const item = docRef.current.items.find((candidate) => candidate.id === id);
    if (!item) return;
    // Blobs stay until the next load so that undo can bring the item back.
    setSelectedId(null);
    persist({ schemaVersion: 1, items: docRef.current.items.filter((candidate) => candidate.id !== id) });
  };

  const undo = () => {
    const previous = undoStack.current.pop();
    if (!previous) return;
    redoStack.current.push(docRef.current);
    syncHistory();
    setSelectedId(null);
    persist(previous, {}, [], false);
  };

  const redo = () => {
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

  const items = [...doc.items].sort((a, b) => a.z - b.z || a.id.localeCompare(b.id));
  const selectedItem = doc.items.find((item) => item.id === selectedId);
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
          <button onClick={undo} disabled={history.undo === 0 || !isReady} aria-label="Undo" aria-keyshortcuts="Control+Z">Undo</button>
          <button onClick={redo} disabled={history.redo === 0 || !isReady} aria-label="Redo" aria-keyshortcuts="Control+Shift+Z">Redo</button>
          <button onClick={() => selectedId && removeItem(selectedId)} disabled={!selectedItem} aria-label="Delete selected item">Delete</button>
          <button onClick={() => void exportBackup()} disabled={!isReady} aria-label="Export JSON backup">Export JSON</button>
          <button onClick={() => restoreInput.current?.click()} disabled={!isReady} aria-label="Restore from JSON backup">Restore</button>
          <input ref={restoreInput} type="file" accept="application/json,.json" hidden aria-label="Choose JSON backup" onChange={(event) => { const file = event.target.files?.[0]; if (file) void restoreBackup(file); event.target.value = ''; }} />
          <button onClick={() => zoomBy(0.8)} aria-label="Zoom out">−</button>
          <button onClick={() => zoomBy(1.25)} aria-label="Zoom in">+</button>
          <button onClick={() => setViewport({ x: 0, y: 0, scale: 1 })} aria-label="Reset view">Reset view</button>
          <button onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-pressed={theme === 'dark'} aria-label="Dark theme">Dark</button>
          <input ref={fileInput} type="file" accept={ACCEPTED_IMAGE_TYPES.join(',')} multiple hidden aria-label="Choose images" onChange={(event) => { void addFiles(Array.from(event.target.files ?? [])); event.target.value = ''; }} />
        </div>
        <p className="status" role="status" aria-live="polite">{status}{persistent === false ? ' · Browser may clear this data under storage pressure: export a ZIP backup' : ''}</p>
        {notice && <p className="notice" role="alert">{notice}</p>}
      </header>
      <div className="board" ref={boardRef} data-zoom={viewport.scale.toFixed(2)} onDragOver={(event) => event.preventDefault()} onDrop={onDrop}>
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
            {items.map((item) => (
              <ItemNode
                key={item.id}
                item={item}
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
        <p className="drop-hint">Drag to pan · scroll to zoom · Delete removes the selected item</p>
      </div>
    </div>
  );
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
