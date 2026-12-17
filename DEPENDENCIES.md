# Dependencies

Direct runtime and development dependencies. Licenses checked against npm registry package metadata on 2026-12-17. Recheck package manifests and transitive dependencies before release.

| Package | Version range | License | Use |
|---|---:|---|---|
| `konva` | `^10.14.0` | MIT | Canvas scene graph spike |
| `react-konva` | `^19.3.2` | MIT | React bindings for Konva |
| `react` | `^19.3.1` | MIT | UI |
| `react-dom` | `^19.3.1` | MIT | Browser renderer |
| `vite` | `^6.4.0` | MIT | Dev server and build |
| `@vitejs/plugin-react` | `^5.0.0` | MIT | Vite React support |
| `typescript` | `^5.9.0` | Apache-2.0 | Type checking |
| `@types/react` | `^19.0.0` | MIT | React type definitions |
| `@types/react-dom` | `^19.0.0` | MIT | React DOM type definitions |
| `vitest` | installed by npm | MIT | Whiteboard document and collaboration tests |
| `@playwright/test` | `1.66.0` | Apache-2.0 | Browser smoke tests for board controls, facilitation and export |
| `yjs` | installed by npm | MIT | Offline-first CRDT document synchronization |
| `y-websocket` | installed by npm | MIT | Optional WebSocket room provider |
| `y-indexeddb` | installed by npm | MIT | Local persistence of collaborative updates |
| `@y/websocket-server` | `0.1.0` (pinned) | MIT | Optional self-hosted development relay; pinned to the Yjs 13-compatible release (newer releases depend on Yjs 14 prereleases) |
| `idb` | `^8.0.4` | ISC | Promise wrapper over IndexedDB for the moodboard (documents and image blobs, single-transaction saves) |
| `fflate` | `^0.8.4` | MIT | Streaming ZIP writer and reader for the moodboard archive (no dependencies, no native code; checked for advisories with `npm audit`, none reported) |

Evaluated but not yet added: Excalidraw / `@excalidraw/excalidraw` (MIT), Yjs (MIT), `y-websocket` (MIT), `@playwright/test` (Apache-2.0). These are not yet selected for implementation; registry metadata was checked on 2026-12-17. No server dependency selected.

Evaluated and rejected: `jszip` (MIT OR GPL-3.0-or-later). Its dual licence would need a choice recorded for every release, and `fflate` covers the streaming need under a single MIT licence. Also rejected for the moodboard: `colorthief` (MIT) and `exifr` (MIT), because the palette and metadata work is done in-house with small code, and no production key or paid service is involved in either.
