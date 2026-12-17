# Moodboard

A local-first board for visual references. Every item remembers where it came from. Nothing needs an account or a server.

Run it with `npm run dev:moodboard` (port 5175) or build it with `npm run build:moodboard` (output in `dist/moodboard/`).

## Current state (M1 to M4)

Working:
- Add images with **Add images**, drag and drop, or paste. PNG, JPEG, WebP and GIF are accepted; SVG and other files are refused with a message. Files over 25 MB are refused.
- Each image is stored as its original plus a generated WebP thumbnail in IndexedDB. Thumbnails render on the board. A full-resolution original is decoded only for an item that is on screen and zoomed in far enough to need it, at most six at a time, with two decodes running at once. Originals are released when the item leaves that set.
- Add notes (**Add note** or `N`). Double-click a note to edit its text (a browser prompt for now).
- Move items by dragging. Select an item, then resize it with its corner handles.
- Crop a selected image from the **Crop** panel (left, top, right, bottom, in percent). Reset restores the full image.
- Delete the selected item with Delete or Backspace.
- Keyboard: click the board (or Tab to it) so it has focus. Tab and Shift+Tab move the selection between items and pan to bring the selected item on screen. Arrow keys nudge the selected item by 1 unit, or 10 with Shift. A run of nudges within a second is one undo step. Escape clears the selection.
- Undo and redo with the buttons or Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, and Ctrl+Y. History holds the last 100 changes and is cleared when a save fails or the page reloads.
- **Export ZIP** writes `moodboard-archive.zip`: `manifest.json` (the whole document, every board, positions, sources and tags), `originals/` and `thumbs/` (every image as its own file), and `sources.csv` (one row per item with its board, label, URL, author, date and note). **Restore ZIP** replaces the current board from that archive. Positions, sources, nested boards and image bytes come back exactly.
- **Export JSON** and **Restore JSON** do the same with one JSON file that embeds the images as base64. It is about a third larger than the ZIP. JSON backups from version 1 still restore; their items move to the main board.
- A restore replaces the current board, and an invalid file is refused without changing anything. Both restores check that each original's bytes match its declared type (PNG, JPEG, WebP or GIF signature).
- **Export PNG** draws the current board (all of its items, not only what is on screen) at full resolution, with flips and grayscale applied. Crops use the same settings but are not yet covered by a test. The longest side is capped at 4096 pixels; a larger board is scaled down and the message says so.
- Items off screen are not drawn. Only the selected item is kept, so its handles stay available.
- Pan by dragging empty canvas, scroll to zoom, pinch with two fingers on touch screens, or use the zoom buttons. Light and dark themes (the Dark button reports its state to assistive technology).
- Saves are atomic: one IndexedDB transaction writes the document and its image data. If the device is full, the board rolls back and says nothing was changed.
- If the saved board cannot be read, editing is disabled so the stored data is not overwritten.
- The app asks the browser for persistent storage and reminds you to back up when it is not granted.

Known limits:
- Deleting an item keeps its image data until the next page load, so undo can bring it back. Unused data is removed at load.
- Crop changes the stored crop but not the original file.
- New images are placed on a diagonal from the view centre, so a large import may not fit on one screen. Auto-arrange (M3) will fix the layout.
- Thumbnails are kept in a cache of 150 entries; the cache is not sized to memory.

Not yet verified: the persistent-storage prompt in a real browser, and frame rate on target hardware.

M2 (provenance):
- Select an item to edit its **Source**: URL, author, date, a note, and tags (comma separated, up to 20 tags of 40 characters). Save applies the values; nothing is saved while you type.
- A source URL shows as a link card only when it is `http:` or `https:`. Any other value (for example `javascript:`) stays plain text.
- **Search** (press `/`) matches every word across source fields, tags, note text, and the names of boards. Matches stay bright and everything else dims. The results list jumps to an item on any board.
- **Nested boards:** **Add board** places a board card on the current board. Double-click the card, press Enter on it, or use **Open board** to go in. The breadcrumb goes back up. Rename a board from its details panel. Deleting a board card deletes the board and everything inside it (undo restores it).
- Version 1 boards saved by the earlier release open on the main board and are upgraded to schema version 2 on the next save. Version 1 JSON backups still restore.

Known limits (M2):
- Link previews are not fetched. Each source URL is a plain link card, as planned.
- The view resets to the default when you open a board. Navigation is not in undo history.
- Search matches text and metadata only, not image content.

M3 (reference mode):
- Select an image and press **F** (or **Reference view** in the details panel) to open it large. Escape or **Close** returns to the board.
- **Flip horizontally**, **Flip vertically**, and **Grayscale** apply to the image on the board too. They are saved with the item and each change is one undo step.
- **Colour picker:** click the image to read the colour under the pointer. A flipped image is sampled as you see it. Recent picks are listed; click a palette swatch to pick it.
- **Palette:** six colours (or fewer, when the image has fewer). Extracted from the thumbnail at import, and for items saved before this release the first time they are opened in reference view. Colours that cover most of an image come first.
- **Arrange** lays out the items on the current board in masonry columns, ordered by the dominant colour of each palette, then by creation time. The same items always get the same positions. The view resets to the origin. One undo step.

Known limits (M3):
- Palettes are approximate for photographs (median cut). Images with only a few colours are exact.
- Arrange packs by estimated height and does not resize items.
- Flip and grayscale are display settings. The original file is not changed.

Limits (M4):
- The ZIP is read into memory on import, so archives are capped at 1 GB, and unpacked image data at 2 GB. Each image is capped at 25 MB, as on the board.
- The archive is written as a stream of chunks, one image at a time. The browser may still hold the finished file in memory or on disk.
- `sources.csv` is for reading and sorting only. Import uses `manifest.json` alone, so editing the CSV has no effect.
- Import refuses files whose paths are not in the manifest, so a crafted archive cannot write outside the board. Thumbnails are not checked for signatures; they are generated by this app and browsers decode them as images only.
- PNG export of a large board with many full-size originals has not been measured. It decodes one image at a time, but it can take a while.
- Link previews are not built. Source URLs are plain links only (see PLAN.md).

## Data

The document is `{ schemaVersion: 2, boards: [...], items: [...] }` and is validated on every load. Version 1 documents are migrated to the main board. Image data is kept in a separate IndexedDB store, not in the JSON. Source URLs are only rendered as links when they are `http:` or `https:`.

## Tests

- `npm run test` runs the unit tests for the model (including the version 1 to 2 migration and the board tree rules), boards, search and tag parsing, crop validation, image sizing, viewport culling, the decode limiter, storage errors, backup encoding, reference-mode palettes, sampling and arrange, and the archive. The archive tests round-trip a board (positions, sources, nesting, image bytes) and refuse hostile archives: path traversal, an image list that does not match the board, a missing file, a renamed file, and a declared type that does not match the signature.
- `npm run test:e2e -- --project=moodboard` runs the browser tests for adding, persisting, rejecting, dragging, resizing, cropping, undo/redo, JSON backup and restore, pinch-zoom, keyboard moving and selection, the theme toggle, source fields and link safety, tags, search, nested boards, shortcuts for boards and search, upgrading a version 1 board, and reference mode (flip, grayscale, colour picker with flip, palette, arrange).
- The storage-full test makes the next IndexedDB write fail with `QuotaExceededError`, then checks the message, the unchanged board, a refused restore while full, and the board after reload.
- The archive test exports a ZIP, opens a fresh browser profile, restores it, and compares the whole stored document with the original. A version 1 JSON backup is restored as well. The PNG tests decode the exported files in the browser and sample pixels to check the flip and grayscale.
- The large-board tests add 200 synthetic 4000 × 3000 JPEGs (drawn in the page, nothing committed). They check that only visible items are drawn, that originals load only when zoomed in and are released on reset, and they report frame times while panning.

Frame times, headless Chromium in this sandbox (2 CPUs, software rendering, not target hardware; the display caps rAF at about 60 Hz):
- 200 items, default zoom (40 drawn): median 59.9 FPS, p95 frame 16.8 ms.
- 200 items, zoomed out to 0.25 (all 200 drawn): median 59.9 FPS, p95 frame 16.8 ms, worst single frame 33 ms.

These numbers show no jank at this size on this machine. They do not show target-hardware performance, and the test does not assert a frame-rate threshold.
