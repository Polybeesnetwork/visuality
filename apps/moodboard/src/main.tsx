import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Group, Image as KonvaImage, Layer, Rect, Stage, Text, Transformer } from 'react-konva';
import type Konva from 'konva';
import { ACCEPTED_IMAGE_TYPES, prepareImage, isAcceptedImage } from './images';
import { emptyDoc, MAX_ITEMS, type MoodDoc, type MoodItem } from './model';
import { commit, getBlob, loadDoc, requestPersistence } from './storage';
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
        <KonvaImage image={image} width={item.w} height={item.h} listening={false} />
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

  const docRef = useRef(doc);
  const committedRef = useRef(doc);
  const epoch = useRef(0);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const stageRef = useRef<Konva.Stage>(null);
  const transformerRef = useRef<Konva.Transformer>(null);
  const boardRef = useRef<HTMLDivElement>(null);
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
  const persist = (next: MoodDoc, blobs: Record<string, Blob> = {}, removedKeys: string[] = []) => {
    if (loadState !== 'ready') {
      setNotice('The board is not open, so nothing was changed.');
      return;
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
    const removed = [item.content.thumbKey, item.content.originalKey].filter((key): key is string => typeof key === 'string');
    setSelectedId(null);
    persist({ schemaVersion: 1, items: docRef.current.items.filter((candidate) => candidate.id !== id) }, {}, removed);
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
      if ((event.key === 'Delete' || event.key === 'Backspace') && selectedId) {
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
          <button onClick={() => selectedId && removeItem(selectedId)} disabled={!selectedItem} aria-label="Delete selected item">Delete</button>
          <button onClick={() => zoomBy(0.8)} aria-label="Zoom out">−</button>
          <button onClick={() => zoomBy(1.25)} aria-label="Zoom in">+</button>
          <button onClick={() => setViewport({ x: 0, y: 0, scale: 1 })} aria-label="Reset view">Reset view</button>
          <button onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-pressed={theme === 'dark'} aria-label="Dark theme">Dark</button>
          <input ref={fileInput} type="file" accept={ACCEPTED_IMAGE_TYPES.join(',')} multiple hidden aria-label="Choose images" onChange={(event) => { void addFiles(Array.from(event.target.files ?? [])); event.target.value = ''; }} />
        </div>
        <p className="status" role="status" aria-live="polite">{status}{persistent === false ? ' · Browser may clear this data under storage pressure: export a ZIP backup' : ''}</p>
        {notice && <p className="notice" role="alert">{notice}</p>}
      </header>
      <div className="board" ref={boardRef} onDragOver={(event) => event.preventDefault()} onDrop={onDrop}>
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
          onTouchStart={(event) => { if (event.target === event.target.getStage()) setSelectedId(null); }}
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
