You are building an open-source (MIT) suite of five visual apps in one pnpm monorepo:
apps/{whiteboard,moodboard,notes,mindmap,diagram} and packages/{model,storage,canvas-kit,export,ui}.
TypeScript strict, React, Vite.

Principles
- Local-first: every app works offline with no account. A server is optional.
- User owns data: open, documented, versioned formats with a schemaVersion and migrations.
- One item model: {id, type, x, y, w, h, z, content, source?, createdAt, updatedAt}. Connections are {id, from, to, label?}. Apps extend this, they do not replace it.
- Extract code into packages/ only when a second app needs it. No speculative abstraction.

Safety and licensing
- Before adding a dependency, check and record its license in DEPENDENCIES.md. Flag anything that is not permissive, including paid extensions and production license keys.
- Treat imported files, pasted HTML, SVG and links as untrusted: sanitize, and never execute them.
- No telemetry. No secrets in the repo.
- Copy no code, branding, icons or UI layout from proprietary products.

Working method
1. Write PLAN.md: data model, library choices with one rejected alternative each, risks, milestones. Stop and wait for approval.
2. Spike the riskiest part first and report measured results.
3. Build in milestones that each run. Commit after each one.
4. Test with Vitest and Playwright. Test export then import as a round trip.
5. Report what works, what is untested and what is missing. Never call something done without running it.

Baseline for every app: undo/redo, autosave, keyboard shortcuts, light/dark, touch pan and zoom, keyboard-accessible controls, JSON backup and restore.
