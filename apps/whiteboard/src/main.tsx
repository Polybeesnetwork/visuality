import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Arrow, Ellipse, Layer, Line, Rect, Stage, Text, Transformer } from 'react-konva';
import type Konva from 'konva';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import { IndexeddbPersistence } from 'y-indexeddb';
import { applyItemDelta, getObjectsMap, readValidObjectMap, reconcileObjectMap } from './collaboration';
import type { BoardObjectsMap } from './collaboration';
import { emptyDoc, validateBoard } from './document';
import type { BoardDoc, BoardItem, ItemType } from './document';
import { countVotes, FACILITATION_SCHEMA_VERSION, parseSharedTimer, parseSharedVote, remainingSeconds, splitPrivateDraft } from './facilitation';
import { boardToSvg, drawBoardToCanvas } from './export';
import type { SharedTimer, SharedVote } from './facilitation';
import './style.css';

type Tool = 'select' | 'note' | 'shape' | 'ellipse' | 'frame' | 'connector' | 'draw';
const STORAGE_KEY = 'visuality.whiteboard.v1';
const colors = ['#ffe7a3', '#d9f0e5', '#e4e2ff', '#fce0e4'];
const makeId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;

function App() {
  const stageRef = useRef<Konva.Stage>(null);
  const transformerRef = useRef<Konva.Transformer>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight });
  const [roomId, setRoomId] = useState(() => new URLSearchParams(window.location.search).get('room'));
  const [roomStatus, setRoomStatus] = useState<'local' | 'connecting' | 'connected' | 'offline'>('local');
  const [roomUsers, setRoomUsers] = useState(1);
  const [remoteCursors, setRemoteCursors] = useState<Array<{ id: number; x: number; y: number; name: string; color: string }>>([]);
  const [facilitatorOpen, setFacilitatorOpen] = useState(false);
  const [timerState, setTimerState] = useState<SharedTimer | null>(null);
  const [timerNow, setTimerNow] = useState(Date.now());
  const [timerInput, setTimerInput] = useState('5');
  const [voteState, setVoteState] = useState<SharedVote | null>(null);
  const [voteValues, setVoteValues] = useState<string[]>([]);
  const [votePrompt, setVotePrompt] = useState('Which idea should we explore?');
  const [privateDraft, setPrivateDraft] = useState('');
  const [privateOpen, setPrivateOpen] = useState(false);
  const [localVote, setLocalVote] = useState<string | null>(null);
  const [isPresenting, setIsPresenting] = useState(false);
  const [followingPresenter, setFollowingPresenter] = useState(false);
  const [presenterView, setPresenterView] = useState<{ x: number; y: number; scale: number } | null>(null);
  const facilitationRef = useRef<{ state: Y.Map<unknown>; votes: Y.Map<string> } | null>(null);
  const [voterId] = useState(() => { try { let id = sessionStorage.getItem('visuality-voter-id'); if (!id) { id = makeId(); sessionStorage.setItem('visuality-voter-id', id); } return id; } catch { return makeId(); } });
  const cursorPublisher = useRef<((point: { x: number; y: number } | null) => void) | null>(null);
  const lastCursorAt = useRef(0);
  const collabRef = useRef<{ map: BoardObjectsMap; origin: object; undoManager: Y.UndoManager } | null>(null);
  const [doc, setDoc] = useState<BoardDoc>(() => { try { const room = new URLSearchParams(window.location.search).get('room'); const key = room ? `${STORAGE_KEY}.room.${room}` : STORAGE_KEY; const raw = localStorage.getItem(key); const parsed = raw && JSON.parse(raw); return parsed ? validateBoard(parsed) : emptyDoc(); } catch { return emptyDoc(); } });
  const [selected, setSelected] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>('select');
  const [dark, setDark] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [viewport, setViewport] = useState({ x: 0, y: 0, scale: 1 });
  const [notice, setNotice] = useState('Saved on this device');
  const [benchmark, setBenchmark] = useState<{ fps: number; missed: number } | null>(null);
  const [benchmarking, setBenchmarking] = useState(false);
  const [undoStack, setUndoStack] = useState<BoardItem[][]>([]);
  const [redoStack, setRedoStack] = useState<BoardItem[][]>([]);
  const itemsRef = useRef(doc.items);
  itemsRef.current = doc.items;
  const drawing = useRef(false);
  const dragStart = useRef<number[] | null>(null);
  const pinchDistance = useRef(0);
  const [draftPoints, setDraftPoints] = useState<number[]>([]);
  const selectedItem = doc.items.find((item) => item.id === selected);
  const canUndo = collabRef.current ? collabRef.current.undoManager.undoStack.length > 0 : undoStack.length > 0;
  const canRedo = collabRef.current ? collabRef.current.undoManager.redoStack.length > 0 : redoStack.length > 0;
  const timerRemaining = remainingSeconds(timerState, timerNow);
  const timerLabel = `${String(Math.floor(timerRemaining / 60)).padStart(2, '0')}:${String(timerRemaining % 60).padStart(2, '0')}`;
  const voteCounts = countVotes(voteValues, voteState?.options ?? []);
  const items = useMemo(() => {
    const scale = viewport.scale || 1; const left = -viewport.x / scale - 260; const top = -viewport.y / scale - 260;
    const right = (size.width - viewport.x) / scale + 260; const bottom = (size.height - 66 - viewport.y) / scale + 260;
    return (benchmarking ? [...doc.items] : doc.items.filter((item) => item.x + Math.max(item.w, 1) >= left && item.x <= right && item.y + Math.max(item.h, 1) >= top && item.y <= bottom)).sort((a, b) => a.z - b.z);
  }, [doc.items, viewport, size, benchmarking]);

  useEffect(() => { const resize = () => setSize({ width: window.innerWidth, height: window.innerHeight }); window.addEventListener('resize', resize); return () => window.removeEventListener('resize', resize); }, []);
  useEffect(() => {
    const onPopState = () => {
      const nextRoom = new URLSearchParams(window.location.search).get('room');
      setRoomId(nextRoom);
      setSelected(null);
      const key = nextRoom ? `${STORAGE_KEY}.room.${nextRoom}` : STORAGE_KEY;
      try {
        const raw = localStorage.getItem(key);
        setDoc(raw ? validateBoard(JSON.parse(raw)) : emptyDoc());
      } catch {
        setDoc(emptyDoc());
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);
  useEffect(() => { if (benchmarking) return; const key = roomId ? `${STORAGE_KEY}.room.${roomId}` : STORAGE_KEY; try { localStorage.setItem(key, JSON.stringify(doc)); setNotice(roomId ? 'Room saved on this device' : 'Saved on this device'); } catch { setNotice('Could not save: device storage is full'); } }, [doc, benchmarking, roomId]);
  useEffect(() => { setViewport((current) => ({ ...current, scale: zoom })); }, [zoom]);
  useEffect(() => { if (!timerState?.running) return; const interval = window.setInterval(() => { const now = Date.now(); setTimerNow(now); if (remainingSeconds(timerState, now) === 0) { const ended: SharedTimer = { durationSeconds: 0, endsAt: null, running: false }; setTimerState(ended); const sharedTimer = parseSharedTimer(facilitationRef.current?.state.get('timer')); if (sharedTimer && remainingSeconds(sharedTimer, now) === 0) facilitationRef.current?.state.set('timer', ended); } }, 250); return () => window.clearInterval(interval); }, [timerState]);
  useEffect(() => { if (!followingPresenter || !presenterView || !stageRef.current) return; const stage = stageRef.current; stage.position({ x: presenterView.x, y: presenterView.y }); setZoom(Math.max(.25, Math.min(2.5, presenterView.scale))); setViewport(presenterView); }, [followingPresenter, presenterView]);
  useEffect(() => { const node = selected ? stageRef.current?.findOne(`#${selected}`) : null; if (node && transformerRef.current) { transformerRef.current.nodes([node]); transformerRef.current.getLayer()?.batchDraw(); } else if (transformerRef.current) transformerRef.current.nodes([]); }, [selected, doc.items]);
  useEffect(() => {
    if (!roomId) { collabRef.current = null; facilitationRef.current = null; cursorPublisher.current = null; setRoomStatus('local'); setRoomUsers(1); setRemoteCursors([]); setTimerState(null); setVoteState(null); setVoteValues([]); setPresenterView(null); setFollowingPresenter(false); setIsPresenting(false); return; }
    if (!/^[a-zA-Z0-9-]{1,128}$/.test(roomId)) { setRoomStatus('offline'); setNotice('Invalid room code'); return; }
    setRoomStatus('connecting');
    const ydoc = new Y.Doc(); const map = getObjectsMap(ydoc); const session = ydoc.getMap<unknown>('facilitation'); const votes = ydoc.getMap<string>('votes'); if (session.get('schemaVersion') === undefined) session.set('schemaVersion', FACILITATION_SCHEMA_VERSION); const origin = { client: ydoc.clientID }; const seedOrigin = { seed: true }; const undoManager = new Y.UndoManager(map, { trackedOrigins: new Set([origin]) });
    const observer = () => { const safe = readValidObjectMap(map); if (safe.rejected) setNotice(`Ignored ${safe.rejected} invalid room item${safe.rejected === 1 ? '' : 's'}`); const next: BoardDoc = { schemaVersion: 1, items: safe.items }; setDoc(next); setSelected((current) => current && next.items.some((item) => item.id === current) ? current : null); };
    map.observe(observer);
    const updateFacilitation = () => {
      if (session.get('schemaVersion') !== FACILITATION_SCHEMA_VERSION) {
        setPresenterView(null); setTimerState(null); setVoteState(null); setVoteValues([]); setLocalVote(null); setNotice('Unsupported room state version'); return;
      }
      const view = session.get('presenterView') as { x?: unknown; y?: unknown; scale?: unknown } | undefined;
      setPresenterView(view && typeof view.x === 'number' && Number.isFinite(view.x) && typeof view.y === 'number' && Number.isFinite(view.y) && typeof view.scale === 'number' && Number.isFinite(view.scale) ? { x: view.x, y: view.y, scale: Math.max(.25, Math.min(2.5, view.scale)) } : null);
      const vote = parseSharedVote(session.get('vote'));
      setTimerState(parseSharedTimer(session.get('timer')));
      setVoteState(vote);
      setVoteValues([...votes.values()].filter((entry): entry is string => typeof entry === 'string'));
      const local = votes.get(voterId);
      setLocalVote(vote && typeof local === 'string' && vote.options.includes(local) ? local : null);
    };
    session.observe(updateFacilitation); votes.observe(updateFacilitation); updateFacilitation();
    facilitationRef.current = { state: session, votes };
    const persistence = new IndexeddbPersistence(`visuality-whiteboard-${roomId}`, ydoc);
    collabRef.current = { map, origin, undoManager };
    let provider: WebsocketProvider | null = null; let cancelled = false;
    void persistence.whenSynced.then(() => {
      if (cancelled) return;
      const params = new URLSearchParams(window.location.search);
      if (params.get('seed') === '1' && map.size === 0) reconcileObjectMap(map, itemsRef.current, seedOrigin);
      const configured = (import.meta as ImportMeta & { env?: { VITE_COLLAB_WS_URL?: string } }).env?.VITE_COLLAB_WS_URL;
      const endpoint = configured || `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/collaboration`;
      provider = new WebsocketProvider(endpoint, roomId, ydoc);
      const activeProvider = provider;
      provider.awareness.setLocalStateField('user', { name: `Guest ${String(ydoc.clientID).slice(-3)}`, color: ['#618a70', '#7772b8', '#c37d57', '#5582a0'][ydoc.clientID % 4] });
      provider.on('status', ({ status }) => { if (!cancelled) setRoomStatus(status === 'connected' ? 'connected' : status === 'connecting' ? 'connecting' : 'offline'); });
      provider.on('sync', (synced) => { if (!synced || cancelled) return; setRoomStatus('connected'); if (params.get('seed') === '1') { if (map.size === 0) reconcileObjectMap(map, itemsRef.current, seedOrigin); const url = new URL(window.location.href); url.searchParams.delete('seed'); history.replaceState({}, '', url); } });
      cursorPublisher.current = (point) => activeProvider.awareness.setLocalStateField('cursor', point);
      const updateUsers = () => { if (cancelled) return; const states = [...activeProvider.awareness.getStates().entries()]; setRoomUsers(states.length); setRemoteCursors(states.filter(([clientId, state]) => clientId !== ydoc.clientID && typeof state.cursor === 'object' && state.cursor !== null).map(([id, state]) => { const cursor = state.cursor as { x?: unknown; y?: unknown }; const user = (state.user ?? {}) as { name?: unknown; color?: unknown }; return { id, x: Number(cursor.x) || 0, y: Number(cursor.y) || 0, name: typeof user.name === 'string' ? user.name : 'Guest', color: typeof user.color === 'string' ? user.color : '#617e6b' }; })); };
      activeProvider.awareness.on('change', updateUsers); updateUsers();
    }).catch(() => { if (!cancelled) { setRoomStatus('offline'); setNotice('Room storage unavailable; staying local'); } });
    return () => { cancelled = true; map.unobserve(observer); session.unobserve(updateFacilitation); votes.unobserve(updateFacilitation); provider?.destroy(); undoManager.destroy(); cursorPublisher.current = null; void persistence.destroy(); ydoc.destroy(); if (collabRef.current?.map === map) collabRef.current = null; facilitationRef.current = null; };
  }, [roomId]);

  const mutate = (update: (items: BoardItem[]) => BoardItem[]) => {
    const nextItems = update(doc.items);
    setUndoStack((stack) => [...stack.slice(-49), doc.items]);
    setRedoStack([]);
    if (collabRef.current) {
      applyItemDelta(collabRef.current.map, doc.items, nextItems, collabRef.current.origin);
      // applyItemDelta preserves objects that arrived from another peer after our last render.
      const safe = readValidObjectMap(collabRef.current.map);
      if (safe.rejected) setNotice(`Ignored ${safe.rejected} invalid room item${safe.rejected === 1 ? '' : 's'}`);
      setDoc({ schemaVersion: 1, items: safe.items });
    } else {
      setDoc((current) => ({ ...current, items: nextItems }));
    }
  };
  const addItem = (type: ItemType, x: number, y: number, extra: Partial<BoardItem['content']> = {}) => {
    const now = new Date().toISOString(); const item: BoardItem = { id: makeId(), type, x, y, w: type === 'frame' ? 360 : 180, h: type === 'frame' ? 240 : 92, z: Date.now(), content: { text: type === 'note' ? 'Write an idea…' : type === 'frame' ? 'Group / prompt' : '', color: colors[doc.items.length % colors.length], shape: 'rect', ...extra }, createdAt: now, updatedAt: now };
    mutate((current) => [...current, item]); setSelected(item.id);
  };
  const patchItem = (id: string, patch: Partial<BoardItem>) => mutate((current) => current.map((item) => item.id === id ? { ...item, ...patch, updatedAt: new Date().toISOString() } : item));
  const undo = () => { if (collabRef.current) { collabRef.current.undoManager.undo(); return; } if (!undoStack.length) return; const prior = undoStack[undoStack.length - 1]; setRedoStack((stack) => [...stack, doc.items]); setUndoStack((stack) => stack.slice(0, -1)); setDoc({ schemaVersion: 1, items: prior }); };
  const redo = () => { if (collabRef.current) { collabRef.current.undoManager.redo(); return; } if (!redoStack.length) return; const next = redoStack[redoStack.length - 1]; setUndoStack((stack) => [...stack, doc.items]); setRedoStack((stack) => stack.slice(0, -1)); setDoc({ schemaVersion: 1, items: next }); };
  const removeSelected = () => { if (selected) { mutate((current) => current.filter((item) => item.id !== selected)); setSelected(null); } };
  const publishFacilitation = (key: string, value: unknown) => { if (facilitationRef.current) { if (value === null) facilitationRef.current.state.delete(key); else facilitationRef.current.state.set(key, value); } else if (key === 'timer') setTimerState(value as SharedTimer | null); else if (key === 'vote') setVoteState(value as SharedVote | null); };
  const startTimer = () => { const seconds = Math.max(1, Math.min(120, Number(timerInput) || 5)) * 60; const timer: SharedTimer = { durationSeconds: seconds, endsAt: Date.now() + seconds * 1000, running: true }; setTimerState(timer); publishFacilitation('timer', timer); };
  const pauseTimer = () => { if (!timerState) return; const timer: SharedTimer = { durationSeconds: remainingSeconds(timerState), endsAt: null, running: false }; setTimerState(timer); publishFacilitation('timer', timer); };
  const resumeTimer = () => { if (!timerState) return; const seconds = remainingSeconds(timerState); const timer: SharedTimer = { durationSeconds: seconds, endsAt: Date.now() + seconds * 1000, running: seconds > 0 }; setTimerState(timer); publishFacilitation('timer', timer); };
  const resetTimer = () => { setTimerState(null); publishFacilitation('timer', null); };
  const startVote = () => { const vote: SharedVote = { id: makeId(), prompt: votePrompt.trim() || 'Vote', options: ['Option A', 'Option B', 'Option C'], active: true, startedAt: Date.now() }; setVoteState(vote); setLocalVote(null); setVoteValues([]); if (facilitationRef.current) { const { state, votes } = facilitationRef.current; state.doc?.transact(() => { votes.clear(); state.set('vote', vote); }); } };
  const closeVote = () => { if (!voteState) return; const vote = { ...voteState, active: false }; setVoteState(vote); publishFacilitation('vote', vote); };
  const castVote = (option: string) => { if (!voteState?.active || !voteState.options.includes(option)) return; setLocalVote(option); if (facilitationRef.current) facilitationRef.current.votes.set(voterId, option); else setVoteValues([option]); };
  const visibleWorldCenter = () => { const stage = stageRef.current; const scale = stage?.scaleX() ?? 1; return { x: ((size.width / 2) - (stage?.x() ?? 0)) / scale, y: ((size.height / 2) - (stage?.y() ?? 0)) / scale }; };
  const revealPrivate = () => { const lines = splitPrivateDraft(privateDraft); if (!lines.length) return; const center = visibleWorldCenter(); const now = new Date().toISOString(); const added = lines.map((text, index): BoardItem => ({ id: makeId(), type: 'note', x: center.x - 280 + (index % 3) * 190, y: center.y - 110 + Math.floor(index / 3) * 105, w: 178, h: 86, z: Date.now() + index, content: { text, color: colors[index % colors.length] }, createdAt: now, updatedAt: now })); mutate((current) => [...current, ...added]); setPrivateDraft(''); setPrivateOpen(false); };
  const publishCurrentView = (scale?: number) => { const stage = stageRef.current; if (isPresenting && stage && facilitationRef.current) facilitationRef.current.state.set('presenterView', { x: stage.x(), y: stage.y(), scale: scale ?? stage.scaleX() }); };
  const startPresentation = () => { setIsPresenting(true); const stage = stageRef.current; if (stage && facilitationRef.current) facilitationRef.current.state.set('presenterView', { x: stage.x(), y: stage.y(), scale: stage.scaleX() }); };
  const stopPresentation = () => { setIsPresenting(false); facilitationRef.current?.state.delete('presenterView'); };
  const addBrainstormTemplate = () => { const now = new Date().toISOString(); const center = visibleWorldCenter(); const x = center.x - 345, y = center.y - 180; const frame: BoardItem = { id: makeId(), type: 'frame', x, y, w: 690, h: 360, z: Date.now(), content: { text: 'Brainstorm · What could we try?' }, createdAt: now, updatedAt: now }; const prompts = ['How might we make this simpler?', 'What would delight a first-time user?', 'What can we test this week?', 'What are we assuming?', 'What would we do with no constraints?']; const notes = prompts.map((text, i): BoardItem => ({ id: makeId(), type: 'note', x: x + 32 + (i % 3) * 205, y: y + 65 + Math.floor(i / 3) * 115, w: 178, h: 86, z: Date.now() + i + 1, content: { text, color: colors[i % colors.length] }, createdAt: now, updatedAt: now })); mutate((current) => [...current, frame, ...notes]); setFacilitatorOpen(false); };
  const groupNotes = () => { const notes = doc.items.filter((item) => item.type === 'note'); if (!notes.length) return; const left = Math.min(...notes.map((item) => item.x)) - 24; const top = Math.min(...notes.map((item) => item.y)) - 42; const right = Math.max(...notes.map((item) => item.x + item.w)) + 24; const bottom = Math.max(...notes.map((item) => item.y + item.h)) + 24; const now = new Date().toISOString(); const frame: BoardItem = { id: makeId(), type: 'frame', x: left, y: top, w: right - left, h: bottom - top, z: Math.min(...notes.map((item) => item.z)) - 1, content: { text: 'Grouped ideas' }, createdAt: now, updatedAt: now }; mutate((current) => [...current, frame]); };
  const startRoom = () => { const id = makeId().replaceAll('-', ''); const url = new URL(window.location.href); url.searchParams.set('room', id); url.searchParams.set('seed', '1'); window.history.pushState({}, '', url); setRoomId(id); setNotice('Starting a live room…'); };
  const copyInvite = async () => { const url = new URL(window.location.href); url.searchParams.delete('seed'); try { await navigator.clipboard.writeText(url.toString()); setNotice('Invite link copied'); } catch { window.prompt('Copy this room invite link', url.toString()); } };
  const leaveRoom = () => { const url = new URL(window.location.href); url.searchParams.delete('room'); url.searchParams.delete('seed'); window.history.pushState({}, '', url); setRoomId(null); setSelected(null); try { const raw = localStorage.getItem(STORAGE_KEY); setDoc(raw ? validateBoard(JSON.parse(raw)) : emptyDoc()); } catch { setDoc(emptyDoc()); } };
  const download = (blob: Blob, filename: string) => { const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = filename; link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); };
  const saveJson = () => download(new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }), 'whiteboard.json');
  const saveSvg = () => download(new Blob([boardToSvg(doc.items)], { type: 'image/svg+xml;charset=utf-8' }), 'whiteboard.svg');
  const savePng = () => { try { drawBoardToCanvas(doc.items, 2).toBlob((blob) => { if (blob) download(blob, 'whiteboard.png'); else setNotice('PNG export failed in this browser'); }, 'image/png'); } catch { setNotice('PNG export failed in this browser'); } };
  const loadJson = async (file?: File) => { if (!file) return; try { if (file.size > 25 * 1024 * 1024) throw new Error('Board file exceeds 25 MB'); const parsed: unknown = JSON.parse(await file.text()); const restored = validateBoard(parsed); setUndoStack((stack) => [...stack.slice(-49), doc.items]); setRedoStack([]); if (collabRef.current) reconcileObjectMap(collabRef.current.map, restored.items, collabRef.current.origin); setDoc(restored); setNotice(`Restored ${restored.items.length} items`); } catch (error) { setNotice(error instanceof Error && error.message.includes('25 MB') ? error.message : 'That JSON file is invalid or unsupported'); } };
  const runBenchmark = () => {
    if (benchmarking || roomId) return;
    const original = doc.items;
    const originalPosition = stageRef.current?.position() ?? { x: 0, y: 0 };
    const now = new Date().toISOString();
    const samples: number[] = [];
    const testItems: BoardItem[] = Array.from({ length: 1000 }, (_, i) => ({ id: `bench-${i}`, type: 'note', x: (i % 40) * 205, y: Math.floor(i / 40) * 112, w: 178, h: 86, z: i, content: { text: `Benchmark ${i + 1}`, color: colors[i % colors.length] }, createdAt: now, updatedAt: now }));
    setSelected(null); setDoc({ schemaVersion: 1, items: testItems }); setBenchmark(null); setBenchmarking(true);
    let start = 0; let previous = 0;
    const tick = (time: number) => {
      if (!start) { start = time; previous = time; }
      else { samples.push(time - previous); previous = time; }
      const stage = stageRef.current;
      if (stage) { const elapsed = time - start; stage.position({ x: -((elapsed / 8) % 1) * 1100, y: Math.sin(elapsed / 900) * 100 }); stage.batchDraw(); }
      if (time - start < 8000) requestAnimationFrame(tick);
      else {
        const average = samples.reduce((sum, value) => sum + value, 0) / Math.max(1, samples.length);
        const fps = Math.round(1000 / average);
        const missed = Math.round(samples.filter((sample) => sample > 20).length / Math.max(1, samples.length) * 100);
        setBenchmark({ fps, missed }); setDoc({ schemaVersion: 1, items: original }); setBenchmarking(false);
        if (stageRef.current) stageRef.current.position(originalPosition);
      }
    };
    requestAnimationFrame(tick);
    // The animation intentionally completes in eight seconds; component stays mounted during the run.
  };
  const localPoint = () => stageRef.current?.getPointerPosition();
  const handleStageDown = (event: Konva.KonvaEventObject<MouseEvent | TouchEvent>) => {
    if (event.target !== stageRef.current) { const target = event.target as Konva.Node; if (target.getAttr('name')?.includes('board-item')) setSelected(target.getAttr('itemId')); return; }
    const point = localPoint(); if (!point) return;
    if (tool === 'draw') { const stage = stageRef.current!; drawing.current = true; setDraftPoints([(point.x - stage.x()) / stage.scaleX(), (point.y - stage.y()) / stage.scaleY()]); return; }
    const stage = stageRef.current!; const x = (point.x - stage.x()) / stage.scaleX(); const y = (point.y - stage.y()) / stage.scaleY();
    if (tool === 'note') addItem('note', x, y);
    else if (tool === 'shape') addItem('shape', x, y);
    else if (tool === 'ellipse') addItem('shape', x, y, { shape: 'ellipse' });
    else if (tool === 'frame') addItem('frame', x, y);
    else if (tool === 'connector') { if (!dragStart.current) { dragStart.current = [x, y]; setNotice('Choose a destination for the connector'); } else { const start = dragStart.current; addItem('connector', start[0], start[1], { points: [0, 0, x - start[0], y - start[1]], color: '#617e6b' }); dragStart.current = null; setNotice('Saved on this device'); } }
    else setSelected(null);
  };
  const handleMove = () => { const p = localPoint(); const stage = stageRef.current; if (p && stage && cursorPublisher.current && performance.now() - lastCursorAt.current > 40) { lastCursorAt.current = performance.now(); cursorPublisher.current({ x: (p.x - stage.x()) / stage.scaleX(), y: (p.y - stage.y()) / stage.scaleY() }); } if (!drawing.current || !p || !stage) return; setDraftPoints((points) => [...points, (p.x - stage.x()) / stage.scaleX(), (p.y - stage.y()) / stage.scaleY()]); };
  const handleTouchMove = (event: Konva.KonvaEventObject<TouchEvent>) => {
    const touches = event.evt.touches;
    if (touches.length === 2 && stageRef.current && !followingPresenter) {
      event.evt.preventDefault();
      const [a, b] = [touches[0], touches[1]];
      const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      const stage = stageRef.current; const oldScale = stage.scaleX();
      const center = { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 };
      const rect = stage.container().getBoundingClientRect(); center.x -= rect.left; center.y -= rect.top;
      if (pinchDistance.current > 0) {
        const nextScale = Math.max(.25, Math.min(2.5, oldScale * distance / pinchDistance.current));
        const anchor = { x: (center.x - stage.x()) / oldScale, y: (center.y - stage.y()) / oldScale };
        stage.position({ x: center.x - anchor.x * nextScale, y: center.y - anchor.y * nextScale });
        setZoom(nextScale); setViewport({ x: stage.x(), y: stage.y(), scale: nextScale }); publishCurrentView(nextScale);
      }
      pinchDistance.current = distance;
      return;
    }
    pinchDistance.current = 0;
    handleMove();
  };
  const handleUp = () => { if (!drawing.current) return; drawing.current = false; if (draftPoints.length > 3) { const points = draftPoints; const xs = points.filter((_, i) => i % 2 === 0); const ys = points.filter((_, i) => i % 2 === 1); const now = new Date().toISOString(); const x = Math.min(...xs), y = Math.min(...ys); const normalized = points.map((n, i) => n - (i % 2 === 0 ? x : y)); mutate((current) => [...current, { id: makeId(), type: 'freehand', x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y, z: Date.now(), content: { points: normalized, color: '#4e6f5e' }, createdAt: now, updatedAt: now }]); } setDraftPoints([]); };

  useEffect(() => { const onKey = (event: KeyboardEvent) => { const target = event.target as HTMLElement; if (target.isContentEditable || ['INPUT', 'TEXTAREA'].includes(target.tagName)) return; if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); event.shiftKey ? redo() : undo(); } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'y') { event.preventDefault(); redo(); } else if (event.key === 'Delete' || event.key === 'Backspace') removeSelected(); else if (event.key === 'Escape') { setTool('select'); setSelected(null); } else if (event.key.toLowerCase() === 'n') setTool('note'); else if (event.key.toLowerCase() === 'v') setTool('select'); else if (event.key.toLowerCase() === 'd') setTool('draw'); }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey); });

  return <main className={dark ? 'app dark' : 'app'}>
    <header className="toolbar">
      <div className="brand"><span className="brand-mark">✳</span><div><strong>Whiteboard</strong><small>{notice}</small></div></div>
      <div className="tools" role="toolbar" aria-label="Board tools">{([['select','↖','Select (V)'],['note','▤','Note (N)'],['shape','▱','Shape'],['ellipse','◯','Ellipse'],['draw','⌁','Draw (D)'],['connector','↗','Connector'],['frame','▣','Frame']] as const).map(([key, icon, label]) => <button key={key} className={tool === key ? 'tool active' : 'tool'} onClick={() => setTool(key)} title={label} aria-label={label} aria-pressed={tool === key}>{icon}</button>)}</div>
      <div className="actions">{roomId ? <><span className={`room-status ${roomStatus}`} title={roomStatus === 'offline' ? 'Edits stay local until the room server is available' : 'Room connection status'}><i />{roomStatus === 'connected' ? `${roomUsers} here` : roomStatus === 'connecting' ? 'Connecting…' : 'Offline room'}</span><button onClick={() => void copyInvite()} aria-label="Copy live room invite link">Invite</button><button onClick={leaveRoom} aria-label="Leave live room">Leave</button></> : <button className="room-start" onClick={startRoom} aria-label="Start a shareable live room">Start room</button>}<button className="facilitate-toggle" onClick={() => setFacilitatorOpen((value) => !value)} aria-expanded={facilitatorOpen}>Facilitate</button><button className="bench-button" onClick={runBenchmark} disabled={benchmarking || !!roomId} aria-label="Run one thousand object performance test" title={roomId ? 'Performance test is disabled in live rooms' : 'Run one thousand object performance test'}>{benchmarking ? 'Testing 1,000…' : '1,000 test'}</button><button onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)" aria-label="Undo">↶</button><button onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo">↷</button><span className="divider"/><button onClick={() => setDark((value) => !value)} title="Toggle light/dark" aria-label="Toggle light or dark theme">◐</button><details className="export-menu"><summary className="export">Export</summary><div><button onClick={savePng}>PNG</button><button onClick={saveSvg}>SVG</button><button onClick={saveJson}>JSON</button></div></details><button onClick={() => inputRef.current?.click()} aria-label="Restore board from JSON file">Restore</button><input ref={inputRef} type="file" accept="application/json,.json" hidden onChange={(event) => { void loadJson(event.target.files?.[0]); event.target.value = ''; }} /></div>
    </header>
    <div className="canvas">
      <Stage ref={stageRef} width={size.width} height={size.height - 66} scaleX={zoom} scaleY={zoom} draggable={tool === 'select' && !followingPresenter} onDragEnd={() => { const stage = stageRef.current; if (stage) { setViewport({ x: stage.x(), y: stage.y(), scale: stage.scaleX() }); publishCurrentView(); } }} onMouseDown={handleStageDown} onTouchStart={handleStageDown} onMouseMove={handleMove} onTouchMove={handleTouchMove} onMouseUp={handleUp} onTouchEnd={() => { pinchDistance.current = 0; handleUp(); }} onWheel={(event) => { event.evt.preventDefault(); if (followingPresenter) return; const stage = stageRef.current!; const oldScale = stage.scaleX(); const pointer = stage.getPointerPosition(); if (!pointer) return; const scale = Math.max(0.25, Math.min(2.5, oldScale * (event.evt.deltaY > 0 ? 0.94 : 1.06))); setZoom(scale); const point = { x: (pointer.x - stage.x()) / oldScale, y: (pointer.y - stage.y()) / oldScale }; stage.position({ x: pointer.x - point.x * scale, y: pointer.y - point.y * scale }); setViewport({ x: stage.x(), y: stage.y(), scale }); publishCurrentView(scale); }}>
        <Layer>
          {items.map((item) => <React.Fragment key={item.id}>
            {item.type === 'note' && <><Rect id={item.id} name="board-item" itemId={item.id} x={item.x} y={item.y} width={item.w} height={item.h} fill={item.content.color} cornerRadius={9} stroke={selected === item.id ? '#4e6f5e' : '#deded8'} strokeWidth={selected === item.id ? 2 : 1} draggable onDragEnd={(e) => patchItem(item.id, { x: e.target.x(), y: e.target.y() })} onDblClick={() => { const value = window.prompt('Edit note', item.content.text); if (value !== null) patchItem(item.id, { content: { ...item.content, text: value } }); }} /><Text id={`${item.id}-text`} name="board-item" itemId={item.id} x={item.x + 14} y={item.y + 12} width={item.w - 28} height={item.h - 24} listening={false} text={item.content.text ?? ''} fontFamily="Arial" fontSize={14} fill="#34342f" wrap="word" /></>}
            {item.type === 'shape' && item.content.shape === 'ellipse' && <Ellipse id={item.id} name="board-item" itemId={item.id} x={item.x + item.w / 2} y={item.y + item.h / 2} radiusX={item.w / 2} radiusY={item.h / 2} fill={item.content.color} stroke={selected === item.id ? '#4e6f5e' : '#d8d8d2'} draggable onDragEnd={(e) => patchItem(item.id, { x: e.target.x() - item.w / 2, y: e.target.y() - item.h / 2 })} />}
            {(item.type === 'frame' || (item.type === 'shape' && item.content.shape !== 'ellipse')) && <><Rect id={item.id} name="board-item" itemId={item.id} x={item.x} y={item.y} width={item.w} height={item.h} fill={item.type === 'frame' ? 'rgba(235,238,231,.35)' : item.content.color} cornerRadius={item.type === 'frame' ? 12 : 4} stroke={item.type === 'frame' ? '#839486' : selected === item.id ? '#4e6f5e' : '#d8d8d2'} dash={item.type === 'frame' ? [7, 5] : undefined} draggable onDragEnd={(e) => patchItem(item.id, { x: e.target.x(), y: e.target.y() })} /><Text name="board-item" itemId={item.id} x={item.x + 12} y={item.y + 11} text={item.content.text || (item.type === 'frame' ? 'Group / prompt' : 'Shape')} listening={false} fontSize={13} fill="#45453f" onClick={() => setSelected(item.id)} /></>}
            {item.type === 'connector' && item.content.points && <Arrow name="board-item" itemId={item.id} x={item.x} y={item.y} points={item.content.points} stroke={item.content.color} fill={item.content.color} strokeWidth={3} lineCap="round" lineJoin="round" pointerLength={9} pointerWidth={9} hitStrokeWidth={15} draggable onDragEnd={(e) => patchItem(item.id, { x: e.target.x(), y: e.target.y() })} />}
            {item.type === 'freehand' && item.content.points && <Line name="board-item" itemId={item.id} x={item.x} y={item.y} points={item.content.points} stroke={item.content.color} strokeWidth={3} lineCap="round" lineJoin="round" hitStrokeWidth={12} draggable onDragEnd={(e) => patchItem(item.id, { x: e.target.x(), y: e.target.y() })} />}
          </React.Fragment>)}
          {draftPoints.length > 3 && <Line points={draftPoints} stroke="#4e6f5e" strokeWidth={3} lineCap="round" lineJoin="round" />}
          <Transformer ref={transformerRef} rotateEnabled={false} enabledAnchors={['top-left','top-right','bottom-left','bottom-right']} boundBoxFunc={(oldBox, newBox) => newBox.width < 70 || newBox.height < 50 ? oldBox : newBox} onTransformEnd={() => { if (selectedItem) { const node = stageRef.current?.findOne(`#${selectedItem.id}`); if (node) { const w = node.width() * node.scaleX(); const h = node.height() * node.scaleY(); node.scale({ x: 1, y: 1 }); patchItem(selectedItem.id, { x: node.x(), y: node.y(), w, h }); } } }} />
        </Layer>
      </Stage>
      {remoteCursors.map((cursor) => <div key={cursor.id} className="remote-cursor" style={{ left: viewport.x + cursor.x * zoom, top: viewport.y + cursor.y * zoom, color: cursor.color }}><span>↖</span><b>{cursor.name}</b></div>)}
      <aside className="hint">{tool === 'select' ? 'Drag to pan · Select and move ideas · Scroll to zoom' : `Click canvas to add ${tool} · Esc to return to select`}</aside>
      {benchmarking && <div className="bench-overlay">Rendering 1,000 notes — pan and zoom benchmark in progress</div>}
      {benchmark && <div className="bench-result"><strong>Measured: {benchmark.fps} FPS</strong><span>{benchmark.missed}% of frames exceeded 20 ms · 1,000 notes</span><button aria-label="Dismiss benchmark result" onClick={() => setBenchmark(null)}>×</button></div>}
      <div className="zoom-controls"><button aria-label="Zoom out" onClick={() => { const next = Math.max(.25, zoom / 1.15); setZoom(next); publishCurrentView(next); }}>−</button><span>{Math.round(zoom * 100)}%</span><button aria-label="Zoom in" onClick={() => { const next = Math.min(2.5, zoom * 1.15); setZoom(next); publishCurrentView(next); }}>+</button></div>
      {selected && <div className="selection-actions">{selectedItem?.type === 'note' && <button onClick={() => { const value = window.prompt('Edit note', selectedItem.content.text); if (value !== null) patchItem(selectedItem.id, { content: { ...selectedItem.content, text: value } }); }}>Edit note</button>}<button className="delete-float" onClick={removeSelected} title="Delete selected item">Delete selected</button></div>}
      {facilitatorOpen && <aside className="facilitator-panel" aria-label="Facilitation tools">
        <div className="panel-heading"><strong>Facilitation</strong><button aria-label="Close facilitation panel" onClick={() => setFacilitatorOpen(false)}>×</button></div>
        <section className="fac-section"><h3>Presentation &amp; grouping</h3>{roomId ? <><button onClick={isPresenting ? stopPresentation : startPresentation}>{isPresenting ? 'Stop presenting' : 'Present board'}</button>{presenterView && !isPresenting && !followingPresenter && <button onClick={() => setFollowingPresenter(true)}>Follow presenter</button>}{followingPresenter && <button onClick={() => setFollowingPresenter(false)}>Stop following</button>}</> : <small>Start a live room to share a presenter view.</small>}<button onClick={groupNotes} disabled={!doc.items.some((item) => item.type === 'note')}>Group all notes in a frame</button><button onClick={addBrainstormTemplate}>Add brainstorm template</button></section>
        <section className="fac-section"><h3>Session timer</h3><div className="timer-display" aria-live="polite">{timerLabel}</div><div className="timer-controls"><label>Minutes <input type="number" min="1" max="120" value={timerInput} onChange={(event) => setTimerInput(event.target.value)} /></label>{timerState?.running ? <button onClick={pauseTimer}>Pause</button> : <button onClick={timerState ? resumeTimer : startTimer}>{timerState ? 'Resume' : 'Start'}</button>}<button className="subtle" onClick={resetTimer}>Reset</button></div><small>Room timer uses a shared deadline, so late joiners see the right time.</small></section>
        <section className="fac-section"><h3>Private writing</h3><p>Drafts stay only in this browser until you reveal them.</p>{!privateOpen ? <button onClick={() => setPrivateOpen(true)}>Start private writing</button> : <><textarea value={privateDraft} onChange={(event) => setPrivateDraft(event.target.value)} placeholder="One idea per line. Teammates cannot see this draft yet." aria-label="Private writing draft" /><div className="private-actions"><button onClick={() => { setPrivateOpen(false); setPrivateDraft(''); }}>Discard</button><button onClick={revealPrivate} disabled={!privateDraft.trim()}>Reveal notes</button></div></>}</section>
        <section className="fac-section"><h3>Dot vote</h3>{voteState?.active ? <><strong className="vote-prompt">{voteState.prompt}</strong>{voteState.options.map((option) => <button key={option} className={localVote === option ? 'vote-option chosen' : 'vote-option'} onClick={() => castVote(option)} disabled={localVote !== null}>{option}<span>{voteCounts[option] ?? 0} votes</span></button>)}<button className="subtle" onClick={closeVote}>Close vote</button></> : <><input className="vote-prompt-input" value={votePrompt} onChange={(event) => setVotePrompt(event.target.value)} aria-label="Vote prompt" /><button onClick={startVote}>Open 3-option vote</button>{voteState && <small>Vote closed · {Object.values(voteCounts).reduce((sum, value) => sum + value, 0)} votes recorded</small>}</>}</section>
        {voteState && <section className="fac-section results"><h3>Vote results</h3>{voteState.options.map((option) => <div key={option} className="result-row"><span>{option}</span><b>{voteCounts[option] ?? 0}</b></div>)}</section>}
      </aside>}
    </div>
  </main>;
}

createRoot(document.getElementById('root')!).render(<App />);
