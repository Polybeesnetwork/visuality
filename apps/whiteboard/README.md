# Whiteboard

Run the Vite app from the repository root with `npm run dev:whiteboard`. To enable the optional local live-room relay, start a second process with `npm run dev:sync` (default `0.0.0.0:1234`). Vite proxies `/collaboration` WebSockets to that server for the live preview. Deployments can set `VITE_COLLAB_WS_URL` to a self-hosted Yjs-compatible WebSocket endpoint.

## Local-first use

Without a room, the board is saved in this browser's `localStorage`. In a room, Yjs document updates are also persisted locally in IndexedDB. **Export JSON regularly for backup.** JSON restore accepts validated version-1 documents, which is the only schema the whiteboard has ever written. A migration path is needed only when a version 2 exists.

## Live rooms (early M2)

Choose **Start room** to seed the current board into a newly generated room and copy **Invite** to share the link. Other guests open that URL; the live board stores one Y.Map entry per object, persists updates in local IndexedDB, shows presence count and remote cursors, and uses per-client Yjs undo/redo origins. Facilitation state is stored separately with room schema version 1, so unsupported future state is ignored instead of rendered unsafely. Share links are capabilities: **anyone with the link can edit**. There is no authentication, role control, link revocation, or end-to-end encryption yet. Do not use this prototype for confidential content. The bundled development relay is in-memory and is not a durable production service; self-hosting alone does not add auth or persistence. Offline edits are retained in the local browser and can synchronize after reconnect while that room backend remains available. Concurrent edits to separate objects converge; simultaneous edits to the same object currently replace the object as one Y.Map value (last-writer-wins), so fine-grained text/geometry conflict merging is not implemented.

## Controls

- Toolbar: select/pan, note, shape, freehand, connector, frame.
- Select tool: drag empty canvas to pan; drag objects to move; scroll or pinch to zoom.
- Connector: click start point, then endpoint.
- Double-click a note or select it and choose **Edit note**.
- `N`: note; `V`: select; `D`: draw; `Delete` / `Backspace`: delete; `Ctrl/Cmd+Z`: undo; `Ctrl/Cmd+Shift+Z` or `Ctrl/Cmd+Y`: redo; `Esc`: select.
- **1,000 test** runs an 8-second pan/render test and restores the current board. The result is device/browser/refresh-rate dependent, not a certified benchmark.
- **Export** downloads full-board PNG, SVG, or JSON. SVG text is escaped; PNG output is capped to an 8,192 px maximum side.
- Browser smoke tests live in `apps/whiteboard/e2e`; run them with `npm run test:e2e` after installing a Playwright browser with `npx playwright install chromium`. If the Playwright CDN is unreachable, set `VISUALITY_CHROMIUM_PATH` to any Chromium executable (the config then launches it with sandbox-friendly flags).

## Current limitations

This is still a prototype. Live rooms have no authentication or durable server persistence; presence is anonymous; remote cursors are shared but there are no named profiles. The timer, dot-vote, private-write/reveal, presenter-follow, group-frame, and brainstorm-template facilitation controls are early prototypes. PNG/SVG export is implemented; a sandbox Chromium check visually confirmed PNG rendering of notes, shapes, and a dashed frame with escaped text, and confirmed the SVG markup structure. The JSON export/import round trip passes in the browser suite. The Ellipse tool creates `shape: 'ellipse'` items, which the editor, PNG and SVG export draw as ellipses. The 1,000-object target has not been certified across mid-range hardware. A headless software-rendered sandbox Chromium run (no GPU) measured 48 FPS; this is a sanity check, not a target-device result. Automated tests cover document validation, Yjs offline merge/late-join hydration, scoped undo behavior and facilitation parsing. Playwright smoke coverage is checked into `apps/whiteboard/e2e`, and all eight pass in a real Chromium browser (run in this sandbox via `VISUALITY_CHROMIUM_PATH`), including two-context offline/reconnect convergence. Export file contents and the 1,000-object frame-rate target still need visual and target-device verification.
