# Moodboard

A local-first board for visual references. Every item remembers where it came from. Nothing needs an account or a server.

Run it with `npm run dev:moodboard` (port 5175) or build it with `npm run build:moodboard` (output in `dist/moodboard/`).

## Current state (M1 complete)

Working:
- Add images with **Add images**, drag and drop, or paste. PNG, JPEG, WebP and GIF are accepted; SVG and other files are refused with a message. Files over 25 MB are refused.
- Each image is stored as its original plus a generated WebP thumbnail in IndexedDB. Thumbnails render on the board. A full-resolution original is decoded only for an item that is on screen and zoomed in far enough to need it, at most six at a time, with two decodes running at once. Originals are released when the item leaves that set.
- Add notes (**Add note** or `N`). Double-click a note to edit its text (a browser prompt for now).
- Move items by dragging. Select an item, then resize it with its corner handles.
- Crop a selected image from the **Crop** panel (left, top, right, bottom, in percent). Reset restores the full image.
- Delete the selected item with Delete or Backspace.
- Keyboard: click the board (or Tab to it) so it has focus. Tab and Shift+Tab move the selection between items and pan to bring the selected item on screen. Arrow keys nudge the selected item by 1 unit, or 10 with Shift. A run of nudges within a second is one undo step. Escape clears the selection.
- Undo and redo with the buttons or Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, and Ctrl+Y. History holds the last 100 changes and is cleared when a save fails or the page reloads.
- Export a JSON backup (**Export JSON**) and restore it (**Restore**). A backup embeds every image, so one file restores the whole board. Restoring replaces the current board, and an invalid file is refused without changing anything.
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

Not yet built (later milestones):
- Source URL, author, and date fields, tags, search, nested boards (M2).
- Reference mode, palette extraction, auto-arrange (M3).
- PNG and ZIP export and import (M4).

## Data

The document is `{ schemaVersion: 1, items: [...] }` and is validated on every load. Image data is kept in a separate IndexedDB store, not in the JSON. Source URLs are only rendered as links when they are `http:` or `https:`.

## Tests

- `npm run test` runs the unit tests for the model, crop validation, image sizing, storage errors, and backup encoding.
- `npm run test:e2e -- --project=moodboard` runs the browser tests for adding, persisting, rejecting, dragging, resizing, cropping, undo/redo, JSON backup and restore, pinch-zoom, keyboard moving and selection, and the theme toggle.
- The storage-full test makes the next IndexedDB write fail with `QuotaExceededError`, then checks the message, the unchanged board, and the board after reload.
- The large-board tests add 200 synthetic 4000 × 3000 JPEGs (drawn in the page, nothing committed). They check that only visible items are drawn, that originals load only when zoomed in and are released on reset, and they report frame times while panning.

Frame times, headless Chromium in this sandbox (2 CPUs, software rendering, not target hardware; the display caps rAF at about 60 Hz):
- 200 items, default zoom (40 drawn): median 59.9 FPS, p95 frame 16.8 ms.
- 200 items, zoomed out to 0.25 (all 200 drawn): median 59.9 FPS, p95 frame 16.8 ms, worst single frame 33 ms.

These numbers show no jank at this size on this machine. They do not show target-hardware performance, and the test does not assert a frame-rate threshold.
