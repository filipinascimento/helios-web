# Main App

This is the full Helios Web application served by the Vite dev server root and
by `https://heliosweb.io/app/`:

1. Creates a `helios-network` instance.
2. Defines float attributes on nodes and edges.
3. Mutates buffers directly to assign random values.
4. Boots a `Helios` renderer with the GPU force layout.
5. Boots the workspace interface of `helios-web/ui` with the `studio` preset.
6. Enables browser storage for explicitly requested sessions.
7. Enables network file drag/drop on the visualization surface.

The source lives in [`docs/app/main.js`](./main.js). Start the Vite dev server
and visit `http://localhost:5173` to see it in action.

For general runtime debugging, use that default URL. Renderer, layout, dimension,
dataset, and node-count parameters should be added only when the behavior under
test specifically requires that override.

Mapper, appearance, and edge defaults come from Helios internals rather than
app-specific setup.

### The interface

The app shows the workspace interface of `helios-web/ui` with the `studio`
preset: a navigation rail with every panel, docks, the canvas toolbar, and, with
documents, the sample networks of the app in the workspace list. The app gives the preset to
the engine (`new Helios(network, { ui: { preset } })`); `window.__heliosUI` is
`helios.ui`.

- `?interface=<preset>` chooses another preset: `viewer`, `panels` (the 0.12
  panels in the two side docks, no rail), `none`, or one registered by the
  page. A preset nobody registered is reported as a start-up error.
- `?interface=off` builds no interface (`ui: false`).
- `?documents=0` turns the document model off: no workspace list and no save
  state; the Workspace panel shows the engine's session instead. Without a
  session (`?session=0`) there are no documents either.
- `?debugPanel=1` (or `?debugStats=1`) sets the capability `debug`, which shows
  the Diagnostics fold of the Workspace panel also without documents.
- `?editing=1` starts with network editing on.
- `?areaSelection=0` sets `quickControls.areaSelection` to `false`. The engine's
  own canvas toolbar (with `?interface=off`) then has no lasso and rectangle;
  the toolbar of an interface reads only the `autoFit`, `layout` and `zoom`
  parts of that option, so it keeps them.

### Editing and selection

Open **Inspect & select** to inspect a node or edge. Turn on **Editable network** in the Network data panel (or start with `?editing=1`) to change attributes, add elements, move or pin nodes, or delete the selection. For a presentation without the panels and the area selection tools, use `?interface=off&areaSelection=0`. See the [editing guide](../network-editing.md).

### Synthetic Network

- The app defaults to a 10k-node Watts-Strogatz small-world network
  (`?dataset=small-world`).
- Pass `?dataset=grid` to use an exact-node-count generated 2D grid for very
  large startup and rendering experiments.
- Pass `?dataset=grid3d` to generate an exact-node-count 3D grid.
- Large autosave responsiveness coverage starts from the default renderer and
  layout path, for example
  `/?mode=2d&nodes=100000&dataset=grid&session=1&restoreNetwork=0`
  to verify hot controls and camera interaction do not immediately serialize
  the full network, capture thumbnails, or repeatedly snapshot session state.
- Pass `?dataset=ws`, `?dataset=small-world`, or `?dataset=watts-strogatz` to
  request the default Watts-Strogatz demo network explicitly.
- For generated networks above 50k nodes, the app skips expensive string
  category/label population and keeps numeric attributes only.

### Layout controls

- The app defaults to the GPU force layout.
- Pass `?layout=jitter` to switch back to the legacy jitter layout.
- Pass `?layout=d3force3d` only when intentionally testing the d3-force-3d
  worker layout instead of the default.
- Pass `?layout=gpuforce` to request the default GPU-force layout explicitly.
  - On WebGPU renderer, it uses the WebGPU backend.
  - On WebGL renderer, it uses the WebGL2 backend.
  - Small active sets now switch to exact all-pairs repulsion before the sample budget would otherwise kick in, which makes small lattices and grids much less noisy.
  - Topology sync now reads the live `edgesView` only after position-buffer lookup, so a late WASM allocation cannot stale the endpoint view used to build GPU-force adjacency.
  - Very small exact-repulsion runs now soften repulsion automatically, so tiny lattices do not blow apart as aggressively as large sampled runs.
  - GPU-force recenters active nodes around the configured layout center by default.
  - GPU-force also exposes a `Rotation damping` slider that removes fitted whole-graph spin without increasing global viscosity.
  - GPU-force exposes `Scheduling` and `Chunks` controls. `Auto` keeps the full WebGPU dispatch through 500k active nodes and switches to chunked dispatch above that size to reduce render queue stalls.
  - Pass `?forceNormalizationType=degree`, `strength`, `local-degree`, or `none` to exercise GPU-force normalization variants. The synthetic demo uses the `intensity` edge attribute for `strength`.
  - Missing startup positions are seeded deterministically around the center instead of randomly, which reduces the “spinning knot” startup on small graphs. In 3D, startup seeds use the same extent on X, Y, and Z.
  - Delegate positions are automatic for GPU-force (no manual position-source toggle).
- In DevTools, use `await window.__snapshotDelegatePositions()` for full delegate inspection, `await window.__helios.snapshotNodeCentroid([0, 1, 2])` for narrow readback, and `await window.__syncDelegatePositionsToNetwork()` to copy delegate positions into network buffers.
- The app runs in 3D by default. Pass `?mode=2d` to use the 2D view.
- When you enable sessions, the app opts into browser storage by passing top-level
  `workspaceId`, `session`, `networkPersistence`, and `positionPersistence`
  options. Plain library use keeps durable storage off unless the developer
  enables it. Pass `?workspaceId=...` to isolate browser persistence for a demo
  run.
- Pass `?networkPersistence=0` or `?positionPersistence=0` to disable those
  persistence paths independently.
- Within a session, network and position autosave are enabled by default. Pass
  `?networkAutosave=0` or `?positionAutosave=0` to disable either path.
- Opening the app starts a browser session and adds its `sessionId` to the URL.
  Reopen that URL in the same browser to resume. Opening the app without an ID
  offers previous sessions when available (a notice with "Resume"). Both `?sessionId=<id>` and
  `?session=<id>` accept a saved ID. Use `?session=0` or `?session=false`
  to disable sessions, even when the URL contains an ID.
  Session networks are saved as `zxnet` by default. Use `?networkFormat=xnet`
  to choose another supported format.
- In a session, opening or dropping a network file makes it a new document (a
  new session), so the previously open network stays in the workspace list
  instead of being overwritten. With `?documents=0` the app asks first when the
  current session has work that is not synced.
- The Import tab of the Workspace panel, and a file dropped on the canvas, load
  `.xnet`, `.zxnet`, `.bxnet`, `.gml`, `.gt`, and `.gt.zst` files. GML and GT
  export (Export panel, Network tab) are available with a warning mark because
  they cannot preserve every Helios-private setting or every attribute
  representation.
- The app requests weighted blended transparency for edges by default. Pass `?edgeTransparency=alpha` to compare against classic alpha blending, or use another supported mode explicitly. Weighted mode still falls back to alpha if unsupported.
- Pass `?interpolationDurationMode=adaptive` (default) to average recent layout update intervals for interpolation timing.
- Pass `?interpolationDurationMode=fixed&interpolationFixedDurationMs=160` to force a fixed interpolation interval.
- The Camera tab of the Scene & effects panel (also the section `camera`, which opens as a panel of its own) has the zoom (2D) or distance (3D) and the 3D orbit fold.
- The Inspect & select panel holds the selection (its Selection tab: the current selection, rules that select, saved selections) and the hover and selection styles (its Interaction styles tab). The label engine it configures with the Labels tab of Mapping & style works as follows:
  - Regular labels are configured separately in the Labels tab as `Off`, `Auto Labels`, or `Selected Only`; fresh views use `Selected Only`; `Auto Labels` has a 120-label budget. Both enabled modes use the new modular `LabelSystem` owned by `LabelsBehavior`.
  - Canonical candidates are recomputed deterministically from the current camera, rendered positions, filtering, and visual state. Canonical selection is independent of displayed membership and input order. A separate transition manager applies finite hysteresis and bounded churn, while a placement tracker preserves viable slots and uses different entry/retention clearances. The SVG renderer is passive and cannot choose membership.
  - Target reduction is GPU-first: WebGPU borrows the graph renderer's backend-neutral active-ID, position/interpolation, size, outline, and state resources and reads back only a compact bounded candidate set. If that route is unavailable, `LabelSystem` tries a size-guarded exact CPU/WASM scan and then a deterministic sparse fallback; automatic mode bypasses the synchronous full scan above 65,536 active nodes. The sparse route keeps one capped scene for current-camera reprojection and displayed labels use a separate bounded position observer, so the label path does not duplicate the full position buffer in JavaScript. Category dictionaries are version-cached instead of rebuilt at target cadence.
  - Every target, dwell, handoff, and convergence deadline uses the Helios Scheduler. Render/layout ticks update projected positions, reset stale spatial-conflict evidence after real geometry motion, or report reliable hard disappearance; they never grant membership eligibility or hysteresis progress. Candidate absence starts only when an evaluated target omits the identity, and brief omissions retain bounded elapsed-time evidence. Production uses fixed material-only retention rather than time-decaying max-stick or a per-second action service. Every independently eligible spatial handoff may commit in the current evaluation, while an exact Scheduler timeout wakes finite pending deadlines after interaction stops. Soft target-count dips do not remove viable incumbents, and persistent conflicts request identity-preserving slot reflow only. A proven material endpoint waits for the youngest target-only admission deadline, then applies the exact collision-solved canonical delta as one transaction. Blocked leading candidates use a short keyed retry backoff so later viable candidates can fill the field. If all remaining canonical challengers are collision-blocked or fail the material-improvement margin, the valid displayed field settles completely and waits for new scene geometry or scoring before retrying. Identity turnover crossfades at the old and new nodes on distinct SVG elements. Retained labels keep viable slots, and slot changes snap discretely instead of gliding when motion stops. There is no raw timer, interval, or independent RAF loop.
  - A recent sparse target whose camera is current but positions lag a continuously moving layout can supply active-only geometry for a target-only challenger. This bounded exception never participates in quiet convergence, hard-invalid decisions, retained-label relocation, or multi-blocker clearing. Stale resident projections likewise cannot produce behind-camera or offscreen hard exits.
  - Click-only picking is specialized: if node hover, hover labels, and hover-connected-edges are all disabled, the demo keeps click picking enabled without running node-hover updates.
  - Hover labels use a dedicated sparse overlay instead of the canonical base-label path. They render above regular labels, always win visibility, and transiently mask conflicting ordinary labels for that render without consuming the regular budget or mutating persistent base membership/placement. Hold the pointer still while the graph moves to see the label change as nodes pass underneath. Hover pauses during drag and zoom gestures and resumes after they settle. Touch gestures and programmatic clears remove the overlay.
  - For a bounded runtime trace, inspect `window.__helios.getBehavior('labels').getDiagnostics()` and the numeric `data-label-*` fields on `.helios-label-layer`. Diagnostics include reducer backend/candidate counts, target coverage, occupancy, transition state, placement decisions, asynchronous freshness, and capped resource counts.
- The Layout panel reads the parameter bindings of the active layout (`layout.descriptor()`), so each layout shows only the controls it supports.
- Its monitor shows whether the layout runs, with run and reheat buttons and a trace of the layout's energy.
- Force magnitude controls such as repulsion, attraction, and gravity now use log sliders with scientific-notation inputs, and the old `Damping` label is exposed as `Velocity retention` to match the solver semantics.

### Performance history

Run the main app performance history benchmark with:

```bash
npm run perf:history
```

The benchmark loads the default main app at 10k, 100k, and 1M nodes in the headed `chromium-webgpu-headed` Playwright project, requests the WebGPU renderer, samples rendering with the GPU layout running and stopped, times user-like pan/zoom/frame actions, records machine/build/date/browser/GPU metadata, and appends JSONL history to `artifacts/performance-history/helios-main-example.jsonl`.

Useful overrides:

```bash
HELIOS_PERF_NODE_COUNTS=10000,100000 npm run perf:history
HELIOS_PERF_HISTORY_FILE=/tmp/helios-perf.jsonl npm run perf:history
HELIOS_PERF_SAMPLE_MS=10000 npm run perf:history
```

### Storage autosave performance

Run the optional headed WebGPU storage/autosave correlation check with:

```bash
HELIOS_PERF_NODE_COUNTS=100000,1000000 npm run perf:storage
```

This loads `dataset=grid` and `dataset=grid3d`, instruments
`helios.storage` autosave/session methods and portable network serialization,
and writes JSONL results to
`artifacts/performance-history/helios-storage-autosave.jsonl`.
