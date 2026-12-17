# Moodboard

A local-first board for visual references. Every item remembers where it came from. Nothing needs an account or a server.

Run it with `npm run dev:moodboard` (port 5175) or build it with `npm run build:moodboard` (output in `dist/moodboard/`).

## Current state (M1)

Working:
- Add images with **Add images**, drag and drop, or paste. PNG, JPEG, WebP and GIF are accepted; SVG and other files are refused with a message. Files over 25 MB are refused.
- Each image is stored as its original plus a generated WebP thumbnail in IndexedDB. Only thumbnails render on the board.
- Add notes (**Add note** or `N`). Double-click a note to edit its text (a browser prompt for now).
- Move items by dragging. Select an item, then resize it with its corner handles.
- Crop a selected image from the **Crop** panel (left, top, right, bottom, in percent). Reset restores the full image.
- Delete the selected item with Delete or Backspace.
- Undo and redo with the buttons or Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, and Ctrl+Y. History holds the last 100 changes and is cleared when a save fails or the page reloads.
- Export a JSON backup (**Export JSON**) and restore it (**Restore**). A backup embeds every image, so one file restores the whole board. Restoring replaces the current board, and an invalid file is refused without changing anything.
- Pan by dragging empty canvas, scroll to zoom, or use the zoom buttons. Light and dark themes.
- Saves are atomic: one IndexedDB transaction writes the document and its image data. If the device is full, the board rolls back and says nothing was changed.
- If the saved board cannot be read, editing is disabled so the stored data is not overwritten.
- The app asks the browser for persistent storage and reminds you to back up when it is not granted.

Known limits:
- Deleting an item keeps its image data until the next page load, so undo can bring it back. Unused data is removed at load.
- Pinch-zoom on touch screens is not implemented; one-finger drag pans.
- Crop changes the stored crop but not the original file.

Not yet built (later milestones):
- Source URL, author, and date fields, tags, search, nested boards (M2).
- Reference mode, palette extraction, auto-arrange (M3).
- PNG and ZIP export and import (M4).

## Data

The document is `{ schemaVersion: 1, items: [...] }` and is validated on every load. Image data is kept in a separate IndexedDB store, not in the JSON. Source URLs are only rendered as links when they are `http:` or `https:`.

## Tests

- `npm run test` runs the unit tests for the model, crop validation, image sizing, storage errors, and backup encoding.
- `npm run test:e2e -- --project=moodboard` runs the browser tests for adding, persisting, rejecting, dragging, resizing, cropping, undo/redo, and JSON backup and restore.
