1##Build apps/whiteboard. Follow AGENTS.md.
User: a team of 2-15 running a live brainstorm, most of them joining from a link with no account.
Differentiator: facilitation, not drawing.

Base: evaluate Excalidraw (MIT) against a custom Konva canvas. Sync with Yjs, one Y.Map entry per object, self-hostable websocket server.
M1: single-user board: notes, shapes, freehand, connectors, frames.
M2: live rooms, cursors, per-user undo (undoing must not remove another person's work).
M3: facilitator tools: timer, private writing then reveal, dot voting, group notes, follow-presenter, templates.
M4: export PNG, SVG, JSON.

Acceptance
- Two browsers edit offline, reconnect, and converge with no lost notes.
- 1,000 objects pan and zoom at 50 fps or better on a mid-range laptop.
- A late joiner sees the correct timer and vote state.
State honestly what "private" writing hides: hiding in the UI alone does not hide synced data.
---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
2##Build apps/moodboard. Follow AGENTS.md.
User: a designer or student collecting visual references over weeks.
Differentiator: every item remembers where it came from.

Canvas: Konva. Storage: IndexedDB, originals plus generated thumbnails.
M1: drag, drop and paste images; notes; move, resize, crop.
M2: source URL, author and date per item; tags; search; nested boards.
M3: reference mode: focus one item, flip, grayscale, color picker, palette extraction, auto-arrange.
M4: export PNG, and a ZIP with originals and a sources list.

Acceptance
- 200 images of about 4000 px stay smooth; only visible items load at full resolution.
- ZIP export then import restores positions and sources exactly.
- A full storage quota shows a clear error and loses nothing.
Note: link previews are usually blocked by CORS in the browser. Make the preview server optional and keep a plain link card as the fallback. Request persistent storage and remind the user to back up.

---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

3##Build apps/notes. Follow AGENTS.md.
User: a researcher or student whose notes must survive for years.
Differentiator: one card, many boards, plain files.

Stack: React Flow, Tiptap (open-source parts only), pdf.js. Cards are Markdown files with stable IDs; boards are JSON Canvas files that reference them.
M1: cards, boards, the same card on several boards.
M2: [[links]], backlinks, labelled connectors, tags, full-text search.
M3: PDF highlights that become cards linked to file, page and quoted text.
M4: folder access through the File System Access API, with ZIP import/export for browsers without it.

Acceptance
- Editing a card updates every board that shows it.
- Renaming a card breaks no link.
- 2,000 cards search in under 200 ms.
- Markdown survives a load and save round trip unchanged. Test tables, code blocks, footnotes and unknown syntax first: this is the main risk.

---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
4##Build apps/mindmap. Follow AGENTS.md.
User: someone capturing ideas faster than they can arrange them.
Differentiator: the keyboard and the outline are first-class.

Base: evaluate Mind Elixir (MIT) against a custom tree with its own layout.
M1: Tab child, Enter sibling, arrows navigate, type to edit, auto-layout.
M2: collapse, drag to re-parent, cross-links, notes and source per node.
M3: outline view editing the same data, both directions.
M4: Markdown and OPML import/export, PNG, SVG.

Acceptance
- A 500-node map stays responsive and no nodes overlap.
- Map to Markdown to map keeps hierarchy and order.
- A node cannot be dragged into its own descendant.
- Every core action works without a mouse.


---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
5##Build apps/diagram. Follow AGENTS.md.
User: a developer or analyst documenting a process or system.
Differentiator: text and canvas both work.

Stack: React Flow; compare Dagre and elkjs for layout (check the elkjs license).
M1: flowchart shapes, attached connectors, snapping, alignment.
M2: swimlanes, grouping, auto-layout that respects locked nodes.
M3: Mermaid flowchart import as editable shapes. Spike this first and list the unsupported syntax.
M4: Mermaid, SVG, PNG and JSON export.

Acceptance
- A 30-node flowchart auto-arranges and reopens with every connection intact.
- A manually moved and locked node stays put after re-layout.
- Unsupported Mermaid gives a line-numbered message and changes nothing.
- Exported SVG renders correctly outside the app.
