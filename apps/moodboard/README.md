# Moodboard

A local-first board for visual references. Every item remembers where it came from. Nothing needs an account or a server.

Run it with `npm run dev:moodboard` (port 5175) or build it with `npm run build:moodboard` (output in `dist/moodboard/`).

## Current state (M1 in progress)

Working:
- Add images by the **Add images** button, drag and drop, or paste. PNG, JPEG, WebP and GIF are accepted; SVG and other files are refused with a message. Files over 25 MB are refused.
- Each image is stored as its original plus a generated WebP thumbnail in IndexedDB. Only thumbnails render on the board.
- Add notes (**Add note** or press `N`). Double-click a note to edit its text (uses a browser prompt for now).
- Drag items to move them; select an item to resize it with its handles. Delete removes the selected item (or press Delete/Backspace).
- Drag the empty canvas to pan, scroll to zoom, and use the zoom buttons. Light and dark themes.
- Saves are atomic: one IndexedDB transaction writes the document and its image blobs. If the device is full, the board rolls back to its last saved state and shows a message that says nothing was changed.
- If the saved board cannot be read, editing is disabled so the stored data is not overwritten.
- The app asks the browser for persistent storage and reminds you to back up when it is not granted.

Not yet built (remaining M1 items and later milestones):
- Undo and redo.
- Crop, flip, and grayscale.
- JSON backup and restore.
- Touch pinch-zoom (touch drag pans).
- Source URL, author, and date fields, tags, search, nested boards (M2).
- Reference mode, palette extraction, auto-arrange (M3).
- PNG and ZIP export and import (M4).

Resizing is wired through the Konva transformer but is not yet covered by a browser test.

## Data

The document is `{ schemaVersion: 1, items: [...] }` and is validated on every load. Image data is kept in a separate IndexedDB store, not in the JSON. Source URLs are only rendered as links when they are `http:` or `https:`.

## Tests

- `npm run test` runs the unit tests for the model, image sizing, and storage error handling.
- `npm run test:e2e -- --project=moodboard` runs the browser tests for adding, persisting, rejecting, and dragging items.
