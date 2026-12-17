# PLAN.md — `apps/whiteboard`

## Scope
Build the first app in the suite: a facilitation-first whiteboard for teams of 2–15, including link-based participants without accounts. This plan covers the whiteboard only; work on later apps is out of scope until requested.

Per `AGENTS.md`, implementation will not begin until this plan is reviewed and approved.

## Product and architecture

### Facilitation-first experience
The board should make it easy for a facilitator to run a session, not just draw. The information architecture will keep the canvas central while putting room presence and facilitation actions in a discoverable, keyboard-accessible toolbar/panel. Facilitation state (timer, reveal phase, voting phase, presenter-follow state, and template/session metadata) must be explicit room state, not inferred from objects.

### Data model
Use the suite's canonical item shape for all persisted canvas objects:

```ts
type WhiteboardItem = {
  id: string;
  type: 'note' | 'shape' | 'freehand' | 'connector' | 'frame';
  x: number; y: number; w: number; h: number; z: number;
  content: unknown;
  source?: unknown;
  createdAt: string;
  updatedAt: string;
};
```

Define validated, versioned JSON document and room-state schemas (`schemaVersion`, migrations). Keep connections as `{ id, from, to, label? }` where applicable. Yjs will hold one top-level `Y.Map` entry per object, keyed by stable object ID; room facilitation state will be separate from canvas objects. Persist a local-first snapshot/updates locally so the board remains usable offline. The network provider is optional and self-hostable. Link guests use unguessable room links; authorization/role boundaries and link revocation need explicit design before deploying a server.

For per-user undo, use Yjs `UndoManager` with transaction origins and tracked origins scoped to the local user's edits. Verify that undo never removes other participants' edits, including concurrent edits to the same object.

**Private writing limitation:** a UI-hidden or unrevealed note that is already synchronized to shared Yjs data is not private from participants able to inspect the synced state or network. A genuinely private phase requires keeping drafts local (or in separately access-controlled server state) until reveal; this plan assumes local-only drafts and a deliberate publish operation. This does not protect against a compromised client or server operator.

## Library choices to validate

- **Canvas: Konva + React-Konva (selected for the prototype).** Its scene graph and React integration fit selectable objects, transforms, and the current primitives. **Rejected alternative: Excalidraw** because its opinionated drawing/editor model is less direct for custom facilitation state. Both are MIT according to npm registry metadata. The prototype includes a 1,000-object browser benchmark, but no target-device measurement has yet been collected, so performance suitability is still unverified.
- **Collaboration: Yjs with one `Y.Map` entry per object (selected).** This matches object-level sync and supports offline editing/reconciliation. **Rejected alternative: a custom CRDT** because it would add substantial correctness risk. Yjs is MIT.
- **Transport: `y-websocket` + self-hostable `@y/websocket-server` 0.1.0 (selected for the prototype).** **Rejected alternative: hosted-only collaboration** because it conflicts with self-hosting/local-first requirements. The server is in-memory and has no auth; it is not production-ready. Version 0.1.0 is pinned because newer server releases depend on Yjs 14 prereleases while this app uses Yjs 13. The provider/server licenses are MIT.
- **Local persistence: browser `localStorage` for the base board plus `y-indexeddb` for room Yjs updates (selected).** **Rejected alternative: server-only persistence** because offline use and user ownership are baseline requirements. All are permissively licensed and listed in `DEPENDENCIES.md`.
- **Testing: Vitest and Playwright** as required by `AGENTS.md`, subject to checking whether the repo already has these dependencies/configurations. **Rejected alternative: relying only on manual testing**, which cannot reliably validate convergence, late joins, or regressions.

No dependencies will be added until their licenses are checked and recorded in `DEPENDENCIES.md`. No proprietary code, branding, icons, or copied UI layouts will be used.

## Milestones

1. **Repository and architecture spike (after approval):** inspect existing repo conventions; verify selected library licenses; build the smallest canvas spike with representative items and measure pan/zoom/render performance at 1,000 objects on the available environment. Report the environment and measurements; revise the plan if the target is not met.
2. **M1 — Single-user board:** establish app/package structure; validated versioned document format and migration entry point; notes, shapes, freehand, connectors, frames; selection and manipulation; local autosave; undo/redo; keyboard shortcuts; light/dark; touch pan/zoom; accessible controls; JSON backup/restore. Run the app and tests.
3. **M2 — Live rooms:** optional self-hostable WebSocket sync; guest join by link; presence and cursors; local persistence/offline editing; reconnect and convergence; per-user undo. Add automated two-client tests for simultaneous offline edits/reconnect and ensure no lost notes. Run the app and tests.
4. **M3 — Facilitation:** synchronized timer and vote state with late-join correctness; local-only private writing drafts and explicit reveal; group notes; follow-presenter; templates. Add tests for timer/vote hydration and draft secrecy boundaries.
5. **M4 — Export:** PNG, SVG, and JSON export. Validate representative content and safe handling of imported/untrusted content; test JSON export/import as a round trip.

Each milestone should be runnable and tested before proceeding, with a commit after each milestone as requested by `AGENTS.md` and the branch workflow.

## Risks and validation

- **Performance:** 1,000 objects at 50 fps on a mid-range laptop is a measurable target, not an assumption. Record hardware/browser, object mix, and frame sampling method. If needed, profile hit testing, React render churn, and viewport culling before optimizing.
- **Offline convergence:** concurrent edits to the same object and reconnect ordering can expose data-loss or undo-isolation bugs. Test separate-object and same-object edits across two browser contexts.
- **Room security:** an unguessable URL is a capability, not identity. Document access semantics and avoid claiming strong identity, confidentiality, or authorization without server-enforced controls.
- **Private writing:** shared-but-hidden data is inspectable. Keep unrevealed drafts out of shared state and test that they do not appear in another client's document before reveal.
- **Late join state:** timer timing should be represented by authoritative start/deadline state rather than a periodically changing display counter; vote/reveal phase must be included in synchronized state.
- **Untrusted inputs and exports:** validate imported JSON, sanitize/avoid executing pasted or imported HTML/SVG, and ensure exported SVG does not contain executable content.
- **Scope/repo uncertainty:** the repository currently contains only `AGENTS.md`, `README.md`, and `command.md`; there is no existing app scaffold or package configuration to extend. Confirm the intended monorepo setup in the spike.
- **License/dependency risk:** verify package and transitive license information before adoption and list dependencies and licenses in `DEPENDENCIES.md`.

## Progress

- **M1 prototype:** local board tools, browser autosave, keyboard controls, JSON restore/export, touch/pan/zoom, light/dark, viewport culling and benchmark harness are implemented. FPS target is not yet certified on target hardware.
- **M2 prototype:** share links, Yjs object map, IndexedDB updates, websocket rooms, presence/cursors, offline CRDT merge path and scoped undo are implemented. A local two-client WebSocket proxy smoke test passed; real two-browser offline/reconnect testing passes in the Playwright suite. The included server is unauthenticated and in-memory.
- **M3 prototype:** shared deadline timer, shared voting state, private local-only drafts with explicit reveal, presenter view following, group frames and brainstorm template are implemented. Facilitation state now carries room schema version 1 and ignores unsupported state. Browser facilitation tests pass in Chromium.
- **M4 prototype:** full-board PNG, SVG and JSON exports are implemented. SVG labels are escaped; PNG dimensions are bounded. A sandbox Chromium check visually confirmed PNG output and SVG structure; a browser JSON export/import round trip now passes in the Playwright suite. The `shape: 'ellipse'` option is validated but unused by the editor and exports.
- **Hardening follow-up:** private multiline drafts now split into local notes correctly; synced timer/vote state and imported polyline coordinates are bounded before rendering; collaborative local mutations preserve objects that arrived from another peer between renders. A Playwright smoke suite now covers controls, facilitation, private reveal, SVG download, late-join timer/vote hydration and two-context offline/reconnect convergence, and all seven tests now pass in a real Chromium browser (sandbox build supplied via `VISUALITY_CHROMIUM_PATH`). The target-device performance measurement remains outstanding; a headless, software-rendered sandbox Chromium run (no GPU, not target hardware) measured 48 FPS with 23–24% of frames over 20 ms across two 1,000-note runs, which is below the 50 FPS target and is not a certification. A CPU profile of that run attributed most frame time to Konva per-node work (canvas save/restore, text measurement, attribute updates) across all 1,000 nodes. With normal viewport culling and 1,000 notes loaded, mouse-drag panning measured about 60 FPS with no frames over 20 ms in the same sandbox. The benchmark disables culling by design, so it measures the worst case where all 1,000 notes are drawn every frame. Deciding which case the 50 FPS target applies to is still open. The render list now avoids mutating board state during the 1,000-object benchmark, remote deletion clears stale selection, and malformed remote object values are filtered individually so they cannot hide valid room content.

## Approval gate
The plan was approved. Continue milestones in order; validate and report outstanding measured/browser acceptance criteria honestly. Do not claim performance or browser behavior as verified until actually tested.
