# Moodboard — plan (awaiting approval)

Status: **M1 to M4 built.** M2 bumps the document to schema version 2 (boards and tags) with a migration from version 1. M3 adds reference mode; flip is stored as two booleans (`flipH`, `flipV`) rather than one `'h' | 'v'` value, so both axes can be flipped. M4 adds the ZIP archive (`archive.ts`, `fflate`), PNG export of the current board (`export.ts`), and the quota and v1 restore tests. The archive keeps originals and thumbnails as separate files and writes a `sources.csv` for reading. Import uses only the manifest. The four open decisions were proceeded with their recommended defaults (npm, own modules, raster-only, no preview server) on the user's "continue" instruction; the user may still redirect any of them. See `README.md` for what works and what remains.

Source brief: `command.md`, item 2.

## Product

A designer or student collects visual references over weeks. The differentiator is provenance: every item remembers where it came from. Everything runs locally with no account; a server is optional and never required.

## Data model

Follows the shared item model in `AGENTS.md`: `{id, type, x, y, w, h, z, content, source?, createdAt, updatedAt}`.

- `type`: `image` | `note` | `board` (nested board reference).
- `content` for images: `{ originalKey, thumbKey, mime, pixelWidth, pixelHeight, crop?: {x,y,w,h}, flip?: 'h'|'v', grayscale?: boolean, tags: string[] }`. Binary data lives in IndexedDB blob stores, not in the JSON document.
- `source` (optional, per item): `{ url?: string, author?: string, date?: string, note?: string }`. Stored as typed text. Only `http:` and `https:` URLs are rendered as links; anything else is shown as plain text.
- Boards: `{ id, title, parentId | null, schemaVersion }`. Items reference a board ID.
- Document envelope: `{ schemaVersion: 1, boards: [...], items: [...] }`, validated on every load and import, with a migration entry point for future versions.

## Library choices (licenses checked on npm registry, 2026-12-17)

| Area | Choice | License | Rejected alternative |
|---|---|---|---|
| Canvas | `konva` + `react-konva` (already used by the whiteboard) | MIT | **Fabric.js** (MIT): comparable features, but it would be a second canvas stack with different event and serialization conventions. **PixiJS** (MIT): fast for sprites, but editable transforms and text would need more custom code than Konva provides. |
| Storage | `idb` (small Promise wrapper over IndexedDB) | ISC | **Dexie** (Apache-2.0): a capable wrapper, but a larger API surface than this app needs. Raw IndexedDB was rejected for verbosity and error-handling risk. |
| ZIP export/import | `fflate` | MIT | **JSZip** (MIT OR GPL-3.0-or-later): dual license; the GPL option is unnecessary, and the single MIT option is simpler to document. |
| Palette extraction | Small in-house median-cut over a downscaled canvas | none | **colorthief** (MIT): fine license, but palette extraction is about 100 lines and avoids a dependency that touches image pixels. |
| Capture date (EXIF), optional | `exifr` | MIT | Skipping EXIF entirely: rejected because capture date is a useful source field, but it is deferred to M2 and optional. |

No dependency is added until its license is recorded in `DEPENDENCIES.md`.

## Architecture

- Thumbnails are generated on import with `createImageBitmap` and `OffscreenCanvas` (with a `<canvas>` fallback), stored in IndexedDB at a bounded size (e.g. 512 px long edge).
- Only items inside the viewport render; originals are decoded only when zoomed past a threshold and the item is visible. At most a small number of concurrent full-resolution decodes.
- Writes that touch several records (e.g. import, board move) use one IndexedDB transaction so a failure leaves nothing half-written.
- Persistent storage is requested with `navigator.storage.persist()`. The UI reminds the user to back up with ZIP export.

## Risks and mitigations

- **Memory with 200 × ~4000 px images.** Uncompressed, one 4000 × 4000 image is roughly 64 MB of decoded pixels, so naive full-resolution rendering would fail. Mitigation: thumbnails for the overview, full resolution only for visible items past a zoom threshold, bounded decode concurrency. Acceptance is measured in the browser, not assumed.
- **Storage quota.** `QuotaExceededError` must show a clear message and must not lose data. Mitigation: transactional writes, and the error path is tested by simulating a failing write.
- **Untrusted files.** SVG uploads can carry scripts, so they are rejected or rasterized rather than rendered as documents. Imported ZIPs are checked for path traversal (`../`), total size, and entry count before extraction. Pasted HTML is never inserted as markup.
- **Link previews and CORS.** Browsers usually block cross-origin page fetches for previews. Mitigation: no preview in M1–M2; each source URL renders as a plain link card. An optional, self-hostable preview server may be added later and must be off by default.
- **Provenance integrity.** Source fields must survive ZIP export and import exactly. Tested with a round-trip test that compares positions, sources, and tags.
- **Privacy.** No telemetry. Source URLs and notes may contain personal information; the export is a plain, documented format the user owns.

## Milestones

1. **M1 — Board basics.** Drag, drop and paste images; notes; move, resize and crop. Persist to IndexedDB with thumbnails. Undo/redo, keyboard shortcuts, light/dark, touch pan and zoom, accessible controls. Tests: document validation, storage quota error path, thumbnail generation, Playwright drag-drop.
2. **M2 — Provenance.** Source URL, author and date per item; tags; search; nested boards. Tests: source validation (rejects non-http URLs as links), search, nested-board navigation.
3. **M3 — Reference mode.** Focus one item; flip; grayscale; color picker; palette extraction; auto-arrange. Tests: flip/grayscale transforms, palette output for a fixture image, arrange determinism.
4. **M4 — Export.** PNG of the current board (all its items, not only what is visible; scaled to 4096 px at most), and a ZIP containing originals plus a sources list. Import of that ZIP. Tests: ZIP round trip restores positions and sources exactly in a fresh profile; malicious ZIP paths and mismatched images are rejected; PNG export in Chromium (flip and grayscale sampled).

Each milestone runs, is tested, and gets its own commit.

## Acceptance (from `command.md`)

- 200 images of about 4000 px stay smooth; only visible items load at full resolution. Measured in headless Chromium on this sandbox (not target hardware): median 59.9 FPS with all 200 drawn, p95 frame 16.8 ms; off-screen items are not drawn and at most six originals load. Target-hardware measurement is still outstanding.
- ZIP export then import restores positions and sources exactly.
- A full storage quota shows a clear error and loses nothing.
- Persistent storage is requested and the user is reminded to back up.

## Decisions needed before building

1. **Monorepo layout.** The repo's root `package.json` uses npm and already hosts `apps/whiteboard`. `AGENTS.md` describes a pnpm monorepo with `packages/`. Proposal: keep npm workspaces as they are, and extract shared code (item model, export, storage helpers) into `packages/` only once moodboard actually imports it, per the "no speculative abstraction" rule. Confirm, or ask for a switch to pnpm.
2. **Shared code now or later.** Proposal: start moodboard with its own modules, and extract the shared item model into `packages/` only when both apps need the same code.
3. **Image scope for M1.** Proposal: raster formats only (PNG, JPEG, WebP, GIF first frame). SVG import is out of scope unless approved.
4. **Preview server.** Proposal: none in M1–M4; plain link cards only.
