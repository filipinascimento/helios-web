# Google-Maps-Style Label System Redesign

Date: 2026-07-10

Last updated: 2026-08-23

Status: runtime architecture implemented; focused unit and default-page interaction verification is recorded below, while comprehensive verification must always be refreshed after label-runtime changes. Optional reducer-quality research items remain explicitly non-blocking.

Compatibility policy: intentionally breaking. The rejected label selection and stability behavior must not constrain the replacement.

Reference snapshot target: `Future/reference/labels-v1-user-rejected-2026-07-10/`

## Decision

Replace the current ranked-label subsystem instead of adding more conditions to it.

The new system continuously recomputes a deterministic canonical target from the current camera and current scene positions, while a separate persistent display-transition layer moves the visible label set toward that target with hysteresis, minimum lifetimes, placement continuity, and per-identity handoff fades. Membership throughput is governed only by elapsed Helios Scheduler time. Quiet state continues the same progressive handoffs toward the newest exact-current target; it never installs the target as one immediate canonical epoch.

There is no persistent camera-to-label-set cache. Returning to the same camera only reproduces the same canonical result when camera, positions, attributes, visibility, and configuration are also the same. The bounded sparse fallback may retain one sampled scene's world positions solely to reproject them for camera-only changes; this is a data-path optimization, not a cached label set.

The old implementation will be preserved only as a reference snapshot. New runtime code will use new contracts and modules rather than wrapping or progressively modifying `SvgLabelController` or `LabelStabilityEngine`.

The work order is deliberate:

1. Establish a clean modular ownership boundary around Helios services and Scheduler integration.
2. Build a minimal new vertical slice through that boundary.
3. Redesign selection, transition, placement, and GPU reduction from first principles.
4. Remove the old implementation and its public stability surface.

“Modularize first” does not mean decomposing the rejected 3,330-line controller and preserving its semantics. It means extracting the host/scheduler/data contracts that the replacement needs, moving runtime ownership out of `Helios`, and then implementing new modules behind those contracts.

The revised design has eight non-negotiable invariants:

1. **Canonical independence:** canonical output cannot depend on displayed membership, prior slots, transition state, interaction history, fades, or evidence.
2. **Permutation independence:** canonical output cannot depend on candidate input order.
3. **Transition liveness:** persistent canonical disagreement must cause target-directed progress within a finite documented bound.
4. **Bounded-lag progress:** continuous camera/layout motion cannot starve asynchronous target updates merely because every completed result is slightly behind the newest frame.
5. **Quiescence:** after the newest relevant input is processed and normal transitions finish, membership remains unchanged until another relevant input changes.
6. **No noisy hard invalidation:** approximate visibility, size, occlusion, and boundary measurements cannot bypass hysteresis after one marginal observation.
7. **Tracking is not membership:** an already displayed label follows its current rendered node position and the newest camera every render frame. It never waits for the next canonical reduction, membership handoff, or sparse position sample merely because selection runs at a lower cadence.
8. **No history replay:** asynchronous reduction, incumbent observation, placement, and transition keep bounded newest-state work only. After motion stops, the system converges directly toward the newest current target; it does not drain intermediate camera targets or animations accumulated during the gesture.

## Implementation Checkpoint

The replacement runtime now exists as the modules described in this plan. This checkpoint records implemented architecture, not final acceptance:

- `LabelsBehavior` owns `HeliosLabelHost` and `LabelSystem`; the rejected `SvgLabelController` and `LabelStabilityEngine` are no longer runtime sources.
- Canonical reduction/selection is state-free and separately testable; displayed state is owned by `LabelTransitionManager`.
- Current label tracking is separate from membership. Cached rendered world positions are projected once as a bounded batch with the newest camera on every render frame, matching the fast-following principle of the previous tracker without its per-label projection overhead.
- Sub-target-cadence camera frames use a true resident-only `O(B)` tracking path: preserve membership/slots, project the current camera, analytically advance only offset springs, and render. Text lookup, active-membership lookup, transition planning, and collision resolution are skipped. Active frames that need transition evidence but propose no membership action also bypass the `O(B^2)` collision solver.
- Tracking reuses bounded typed-array projection scratch. The SVG renderer inherits static paint from one config-dirty group and caches per-node transform/opacity/font/text signatures, so a tracking frame writes only values that changed.
- Canonical entrants are prefetched into the bounded tracking cache before dwell completes. Exact-current canonical geometry can place a target-only challenger directly instead of waiting for a second sparse observation. During continuous layout motion only, a recently completed structurally exact sparse target whose camera/viewport is current may supply short-lived bounded-position-lag geometry for a target-only challenger. This exception is never canonical-current and cannot drive quiet adoption, hard-invalid facts, retained-label relocation, atomic multi-blocker clearing, or blocker-clearing fallback.
- Sparse position work has separate bounded canonical-sampling and display-tracking lanes. The tracking observer keeps one read in flight and one coalesced newest desired resident/entrant set; neither lane stores a camera-target history.
- Replacement hysteresis uses pair age, accepted-only transactional placement, bounded atomic multi-blocker handoff, Scheduler-time token limits, and a second moving-target deadline when challenger identity changes continuously. Proposed-but-rejected challengers cannot move incumbents.
- Target reduction is explicitly GPU-first, followed by the size-guarded exact CPU route, one cached bounded-sparse reprojection, and finally a new bounded sparse readback. Automatic mode skips the synchronous exact scan above 65,536 active nodes, so a large CPU-visible/WebGL scene cannot run an `O(N)` main-thread pass at target cadence. One sparse scene of at most 4,096 sampled nodes is retained by reference and reprojected for camera-only motion; position/structural/explicit-scene/lifecycle or incomplete-interpolation changes invalidate it.
- A generic canonical-current governor proves that the applied target exactly matches the current camera/position/viewport token and no reduction work is pending. Quiet state selects the faster time envelope but keeps the same progressive per-identity handoffs. The transition manager publishes the next temporal deadline, and `LabelSystem` schedules it through Helios Scheduler so release does not require another camera event. No release-specific queue or target history is drained.
- Sparse tracking captures the current rendered-position provider when its Scheduler lane actually starts, normalizes unknown resource versions, and evicts historical/target-only cache entries before residents. These details prevent a queued read or a `NaN` version from starving the default label bootstrap.
- Hover is a forced one-label overlay. An active node hover always renders after ordinary labels without entering the canonical or transition sets. Its rectangle is applied as a transient `O(B)` render mask that suppresses conflicting ordinary labels without mutating their persistent membership or placement. A cold or newly re-entered stale asynchronous GPU position renders immediately at the picking-point anchor while one urgent bounded sparse observation is requested; passive/programmatic camera motion retains the active hover and uses capped repicking. Drag/touch/wheel gestures instead clear and suppress hover until a fresh unpressed pointer move. Silent/programmatic hover clears are forwarded directly to the overlay owner, so restore/reset paths cannot strand a stale label. Hover-pick generations discard old in-flight results after pointer or camera invalidation, and camera-only tracking keeps the overlay on the resident fast path.
- Focused logic/resource/architecture tests and default-page traces cover continuous held rotation, short rotate bursts, wheel coalescing, running-layout motion, hover forcing/isolation, and post-interaction quiescence. Do not copy a historical aggregate test count into this plan; use the latest test command output as the verification record after any subsequent runtime change.

## Rejected Ownership and Modularity (Reference Snapshot)

At plan creation, the rejected label algorithm was not primarily implemented inside `Helios`, but it was not sufficiently modular either. The files below now exist only in the preserved reference snapshot where applicable.

Rejected ownership:

- `src/behaviors/LabelsBehavior.js` owns label configuration, public behavior state, persistence entries, and UI metadata.
- `src/labels/SvgLabelController.js` owns most runtime work. It is approximately 3,330 lines and combines candidate generation, ranking, position access, projection, collision placement, temporal membership, hover handling, SVG rendering, DOM pooling, fading, snapshots, delegate readbacks, and scheduling decisions.
- `src/labels/LabelStabilityEngine.js` is approximately 908 lines and owns the current lifecycle, temporal score, admission budget, cooldown, and debug state.
- `src/Helios.js` imports and constructs the label controller, invokes it from the render loop, forwards camera changes, issues many full-reselection requests from network/layout/state events, delegates figure snapshots, destroys it, and exposes a large set of label accessors.

Original conclusion, now implemented by the replacement boundary:

- Core selection code is already outside `Helios`.
- The main modularity problem is the oversized `SvgLabelController` and the large number of event-specific invalidation calls spread through `Helios`.
- The rewrite should leave only narrow label lifecycle and data-access delegation in `Helios`.
- `LabelsBehavior` can remain the state/UI owner, but its configuration surface should be rewritten rather than preserving the legacy stability knobs.

## Why the Existing System Is Being Rejected

The replacement must be designed around the actual reported failures:

- Labels sometimes disappear until only a small set remains.
- Labels sometimes remain effectively frozen during meaningful pan or rotation.
- Other interactions produce rapid disappearance/reappearance.
- Hover or layout activity can destabilize the base label set.
- Camera release can be followed by visually unrelated label changes.
- Internal membership counters and passing tests have not reliably described what is visible to the user.
- The rejected controller had too many interacting reasons, special cases, transition pools, refill paths, and stability options to make its behavior predictable.

No further incremental patch should be treated as the foundation of the new design.

## Product Goals

1. Small camera or scene changes produce small label changes.
2. Sustained meaningful camera movement produces visible, progressive label updates; labels must not freeze indefinitely.
3. Large scene changes converge gradually without replacing the whole set in one update.
4. Labels that remain valid keep their identity and preferred placement while their anchors follow the current rendered node/camera at render cadence.
5. Hard-invalid labels leave promptly without forcing unrelated labels to reset.
6. A mostly empty visible label field recovers smoothly instead of remaining depleted.
7. An active node hover always shows its forced overlay label. It never consumes the base budget or mutates/re-ranks canonical or transition membership, but its rectangle transiently suppresses conflicting ordinary labels at render time.
8. Identical camera, positions, attributes, visibility, and configuration produce an identical canonical target.
9. Selection remains performant for hundreds of thousands or millions of nodes.
10. No full position-buffer duplication is introduced in JavaScript.
11. Label-off and empty selected-only modes remain cheap specializations.
12. Every visible membership change has a diagnostic reason.
13. Stopping an interaction does not replay intermediate targets or a backlog of slot animations; final convergence is bounded and directed only at the newest scene state.

## Non-Goals

- Preserve the semantics of the current `stability*` options.
- Preserve the internal classes `SvgLabelController` or `LabelStabilityEngine`.
- Preserve exact label membership when the same camera sees a changed scene.
- Perform an exact global combinatorial optimization of all labels.
- Read back or copy all GPU-resident positions every selection tick.
- Use screen tiles as the final label ownership rule. Tiles are candidate reduction only.
- Run a special full-set update when the camera becomes idle.

## Proposed Module Boundary

The new system should be owned by `LabelsBehavior`, not constructed as another large private subsystem inside `Helios`. `LabelsBehavior` creates and destroys `LabelSystem` when the behavior attaches/detaches, owns public state, and subscribes to existing Helios lifecycle/render events through the normal behavior context.

```text
LabelsBehavior
  |
  +-- HeliosLabelHost
  |     Narrow adapter over Helios-only capabilities.
  |
  +-- LabelSystem
        |
        +-- LabelSceneSnapshotProvider
        |     Version/identity snapshot and narrow providers.
        |
        +-- LabelCandidateReducer
        |     +-- CpuLabelCandidateReducer
        |     +-- WebGpuLabelCandidateReducer
        |     +-- WebGL2 CPU-streaming / bounded-sparse policy
        |         (no separate WebGL reducer)
        |     Scene-only bounded canonical candidates.
        |
        +-- TrackedLabelObserver
        |     Sparse world-position cache for residents and bounded canonical
        |     entrants; current-camera projection every render frame. Never
        |     feeds canonical selection.
        |
        +-- LabelCanonicalSelector
        |     Stateless deterministic target from canonical candidates.
        |
        +-- LabelTransitionManager
        |     Persistent membership, dwell, finite stickiness, tokens,
        |     handoff state, and convergence.
        |
        +-- LabelPlacementTracker
        |     Slot feasibility, offset continuity, and overlap hysteresis.
        |
        +-- SvgLabelRenderer
        |     Passive DOM pool, anchor/offset animation, opacity, snapshots.
        |
        +-- HoverLabelOverlay
        |     Separate sparse render-only overlay.
        |
        +-- LabelDiagnostics
              Capped counters, reason events, timing, and probes.
```

Suggested files:

```text
src/labels/
  HeliosLabelHost.js
  LabelSystem.js
  LabelSceneSnapshotProvider.js
  LabelCandidateReducer.js
  CpuLabelCandidateReducer.js
  WebGpuLabelCandidateReducer.js
  TrackedLabelObserver.js
  LabelCanonicalSelector.js
  LabelTransitionManager.js
  LabelPlacementTracker.js
  SvgLabelRenderer.js
  HoverLabelOverlay.js
  LabelDiagnostics.js
  labelTypes.js
```

The exact file count may change, but host access, scene snapshots, canonical reduction, incumbent observation, canonical selection, transition, placement, rendering, hover, and diagnostics must remain separately testable.

### Transactional ownership

Membership and placement need a deliberate transaction even though the modules remain separate:

```js
const proposal = transitionManager.plan({
  target: canonicalTarget,
  observations: trackedObservations,
  tokens,
  now,
});

const resolution = placementTracker.resolve({
  proposal,
  displayedState: transitionManager.displayedState,
});

transitionManager.commit(resolution);
renderer.render(transitionManager.displayedState);
```

The transition manager owns membership. The placement tracker owns slot feasibility and offset continuity. The renderer is passive and cannot choose membership.

## Compatibility With Existing Helios Systems

### Minimal `Helios` responsibility

`Helios` should retain only capabilities that genuinely require internal access:

- A minimal `labels(options)` facade delegating to `behavior.labels`.
- A figure-export call that asks the behavior for an SVG snapshot.
- Existing generic render/lifecycle events used by behaviors.
- Narrow internal provider methods only where public renderer/network/delegate contracts do not yet expose required data safely.

`Helios` should no longer construct `_labels`, call label updates directly after every render, forward camera moves to a label controller, or scatter `requestFullReselect(reason)` calls across layout/filter/network/hover code.

`HeliosLabelHost` lives outside `Helios.js` and adapts current systems into narrow capabilities:

```js
{
  scheduler,
  svgLayer,
  getFrameSnapshot(),
  getIdentityEpoch(),
  getMembershipProvider(),
  getSelectionProvider(),
  getPositionProvider(),
  getRenderedPositionProvider(),
  getAttributeProvider(),
  getVisibilityProvider(),
  getTextProvider(),
  getLabelRenderResources(),
  snapshotDisplayedPositionsById(ids, options),
  requestRender(),
  createSnapshotContext(),
}
```

`HeliosLabelHost` is the only label module allowed to retain a `Helios` reference. Do not pass the broad `Helios` instance or `renderNetwork` object through the selection pipeline. The host adapter may call internal Helios methods, including `_getRenderNetwork()` and `_buildPositionDelegateContext()`, but downstream modules receive only narrow providers.

### Behavior/state compatibility

- `LabelsBehavior` remains registered through the existing behavior manager.
- Behavior state entries remain the persistence/UI mechanism.
- Attach/detach owns `LabelSystem` construction, subscriptions, scheduler handles, and cleanup.
- Selected-only mode should keep using the existing sparse selection behavior path rather than scanning node state.
- Label-off and empty selected-only paths must return before requesting positions or candidates.
- Persist only serializable product configuration. Canonical targets, transition state, placement state, GPU resources, pending requests, diagnostics, and Scheduler handles are runtime-only.
- Public compatibility is not required: old stability entries and accessors may be removed rather than aliased.

Function-valued label sources require an explicit revision contract. A callback alone has no reliable data version and cannot be serialized safely. The replacement API should require either a registered source object with a monotonically increasing `version`, or an explicit `invalidate()`/version update when callback output may have changed. Persistence stores only a serializable source identifier/configuration, never an arbitrary function or its derived label state.

### Scheduler compatibility and policy

All label time and wakeups should be Scheduler-owned:

- Use `scheduler.now()` for every deadline, age, dwell, fade, and diagnostic timestamp.
- Use `scheduler.requestRender()` to continue visual/transition work.
- Use `scheduler.scheduleTimeout()` and `clearScheduledTimeout()` only for coalesced next-due target and exact-canonical-adoption wakeups when no render is otherwise pending.
- Use `scheduler.scheduleFrame()` only if a frame callback cannot be expressed through existing render events; do not create a second independent RAF loop.
- Do not use raw `setTimeout`, `setInterval`, `requestAnimationFrame`, `Date.now`, or `performance.now` inside label modules.
- Never use a recurring refill/settle interval.
- Cancel every Scheduler handle on behavior detach and Helios destruction.

The current Scheduler has a single render pump already used by camera/layout interpolation. The replacement subscribes through the existing `AFTER_RENDER` behavior event and requests Scheduler renders while transitions or placement springs are active. If profiling proves a generic task registry is needed, add a small reusable Scheduler task API rather than replacing the existing pump or embedding label-specific scheduling in `Helios`.

`Scheduler.now()` currently reflects the last Scheduler frame and may not advance while Scheduler is stopped. The label system must schedule no autonomous work while stopped, clear its logical wakeup handle when `stop()` clears Scheduler handles, and rebase/re-arm due deadlines from Scheduler time after restart. Dwell/lifetime tests must cover a network replacement so stopped wall-clock time cannot accidentally create a transition burst.

### Position delegate and renderer compatibility

Use the existing `PositionDelegate` contract:

- `getNodePositionView()` / `getPositionView()` for CPU-visible delegates.
- `getWebGPUPositionBuffer()` for GPU-resident WebGPU positions.
- `getWebGLPositionTexture()` for GPU-resident WebGL2 positions.
- `getGpuPositionResource()` as the backend-neutral resource query.
- `snapshotNodePositionsById()` through the existing Helios/delegate sparse-readback path for displayed IDs.

Never reach into private delegate backend fields such as `_webgpu` or `_webgl`. The WebGPU reducer must consume resources through `PositionDelegate`, `GraphLayerWebGPU.getSharedSparseResources()`, or a new narrow public provider shared with other consumers. The WebGL2 policy uses the public CPU-visible position view when available and otherwise the graph/delegate sparse rendered-position provider; it does not require a separate WebGL reducer to inspect private textures.

For sparse SVG following with GPU layouts:

1. Asynchronously gather rendered world positions for current residents and a bounded set of canonical entrants that may soon be admitted.
2. Use the cached/deferred sparse readback path with `preferCached`, `deferReadback`, and bounded stale-position acceptance where the exact structural generations still match.
3. Keep display tracking on a separate serialized sparse lane from canonical sampling. A large canonical gather must not head-of-line block the small set of visible anchors.
4. Keep at most one display-tracking read in flight and one coalesced newest request. Merge newest residents first with newest canonical entrants under `maxTrackedObservations`; never queue previous target generations.
5. Cache bounded rendered world positions by stable identity and real `positionVersion`.
6. Project all cached tracked positions on the CPU in one reusable typed-array batch every render frame using the newest camera matrix and logical viewport.
7. Refresh world positions at a bounded cadence while layout positions change. Camera-only motion needs no new GPU readback: it reprojects the cached world positions immediately.
8. Never synchronously map or perform an unbounded readback during interaction.

This preserves the fast tracking behavior of the previous implementation while improving its cost shape. The previous useful principle was that camera tracking ran at frame cadence; the replacement keeps that principle but uses one bounded projection batch instead of projecting each label through a separate allocation/call. For a default budget `B = 120`, the current derived tracking cap is `4B + 8`, including residents, current target entrants, and bounded overlays. Camera-only frames between target ticks do not rerun the membership pipeline. Dynamic disagreement is processed at the configured target cadence, while entering/exiting fades remain render-cadence work.

The canonical fallback has a separate single-scene cache. It retains at most the
already-bounded 4,096-node sparse scene returned by the transient provider, with
no second copy of its arrays. When structure and `positionVersion` still match
and rendered-position metadata is current with interpolation complete, a new
camera/viewport target is rebuilt synchronously from those world positions. A
position/structural mismatch, explicit scene invalidation, renderer/network
lifecycle change, stale/lagged rendered metadata, or incomplete interpolation
clears the cache.

### Tracking and membership are separate clocks

Selection answers **which IDs should eventually be displayed**. Tracking answers **where currently relevant IDs are now**. The latter cannot wait for the former:

```text
canonical target (nominally <= 15 Hz, possibly async)
        |
        +-- prefetch target entrants into bounded world cache
        |
transition membership (dwell, hysteresis, churn limits)

current camera/render frame (normally <= 60 Hz)
        |
cached rendered world positions for residents + entrants
        |
one bounded current-camera projection batch
        |
anchor follows immediately; only relative slot offset is spring-smoothed
```

Required tracking behavior:

- A resident label's anchor must use the current frame's camera/viewport version whenever a cached world position exists.
- A new GPU-backed challenger cannot be committed from stale canonical geometry. Target application prefetches it, and placement waits for a current observation before admitting it.
- Placement rectangles are recomputed as `currentAnchor + relativeOffset`; an absolute rectangle captured by an older canonical reduction is never reused as current geometry.
- Missing current entrant geometry may delay that entrant, but it must not move incumbents, spend tokens, clear space, or make a label appear at an old anchor.
- Sparse world-position lag during layout motion is diagnostic and bounded. Camera tracking itself remains current even when the cached world position is one bounded sample behind.
- Diagnostics expose requested/projected/missing/stale counts, projection-batch count, camera/position versions, in-flight count, and newest-pending count.

### Filtered network and identity compatibility

- Candidate membership must match `_getRenderNetwork()` and the renderer's active node set.
- Reuse existing filtered-network sparse membership capabilities and GPU active-index resources rather than building a second full membership copy.
- A node array index is not a stable identity across network replacement or index reuse.
- Every temporal handle is `(identityEpoch, stableId)` or an equivalent generation-tagged handle.
- Network replacement increments `identityEpoch` and invalidates all transition/placement/text state from the prior epoch.
- Any same-network topology operation that can recycle a node index must also advance the epoch conservatively, unless `helios-network` exposes a per-node generation handle that makes reuse unambiguous. A topology version alone rejects stale batches but does not stop a newly reused numeric index from inheriting old temporal state.

### WASM buffer compatibility

- Warm attribute metadata and perform allocation-prone work before entering buffer access.
- Obtain numeric views only inside `network.withBufferAccess(...)`.
- Keep the guarded callback synchronous.
- Never cache WASM-backed views across calls.
- Copy only bounded reducer output into reusable JS-owned typed arrays.
- Do not duplicate full node/position/attribute buffers in JavaScript.
- Resolve label strings and measure text only after leaving the guarded numeric scan and only for bounded IDs.

### Renderer/resource compatibility

The renderer already owns reusable node position resources and visual buffers. The label reducer should request a read-only resource bundle rather than uploading duplicates:

- Position buffer/texture and interpolation source where applicable.
- Active node indices/filter membership.
- Rendered node size/radius inputs.
- Optional visibility/depth resource when a reliable signal exists.
- Stable GPU index-to-identity mapping.
- Optional semantic priority buffer.

The bundle needs a small node-visual revision that changes whenever rendered label eligibility or geometry can change: uniform or buffered node size, size base/scale, outline width, semantic zoom, state-dependent size/discard styling, active/filter membership, or position-interpolation state. This replaces the current label-specific reselection calls made by generic graph-layer property setters with versioned data dependencies.

A compatible backend-neutral shape could be:

```js
{
  backend,
  resourceGeneration,
  activeCount,
  nodeCapacity,
  activeIds: { resource, count, version },
  positions: {
    targetResource,
    targetVersion,
    sourceResource,
    sourceVersion,
    interpolationFactor,
  },
  sizes: { resource, version, uniformValue },
  states: { resource, version },
  visualStyle: {
    nodeSizeBase,
    nodeSizeScale,
    outlineWidthBase,
    outlineWidthScale,
    semanticZoomExponent,
    stateStyleVersion,
  },
}
```

`resource` may be a WebGPU buffer, WebGL texture/buffer, or CPU view-provider token; downstream code cannot assume one backend representation. `activeCount` is not delegate count, and `nodeCapacity` is not active membership.

If semantic priority is not already GPU-resident, add one versioned scalar feature buffer through the renderer resource cache. Do not upload it every selection tick. Label text remains CPU-only and is resolved after reduction.

Any new or repurposed WebGPU storage buffer requires a same-change update to `docs/webgpu-storage-buffers.md`.

### Renderer lifecycle compatibility

Current behavior attachment can occur before renderer initialization, and `replaceNetwork()` may stop Scheduler and destroy/recreate the renderer before `network:replaced` is emitted. A GPU-owning label system therefore needs an explicit lifecycle contract:

- Add or formalize generic `renderer:will-change` before teardown and `renderer:changed` after initial creation/replacement, with monotonically increasing `rendererGeneration` and `deviceGeneration`.
- Destroy label GPU pipelines, bind groups, staging buffers, mapped/readback buffers, and pending-device work before renderer/device teardown.
- Rebind resource providers and recreate backend resources after the new renderer is ready.
- Invalidate all async completions captured under an older renderer/device generation.
- Treat behavior attachment with no renderer as a valid dormant state.
- Because `scheduler.stop()` clears Scheduler timers/frames while behaviors remain attached during network replacement, clear the label's logical scheduled-handle state and re-arm any still-required wakeup after restart/replacement.

Do not infer renderer lifetime from `network:replaced` alone; that event currently occurs after renderer recreation.

### Render-space fidelity

Candidate projection must match what Helios actually renders, not merely raw delegate/network positions:

- Use active target positions plus interpolation source positions and the current interpolation factor when renderer position interpolation is enabled.
- Use the renderer's active node IDs/count/version, not delegate active count, because filter/render membership may differ from layout membership.
- Reproduce rendered radius from the active size buffer or constant uniform, node size base/scale, state-dependent size/discard policy, outline width, and semantic zoom.
- Respect current camera projection, supersampling/logical viewport distinction, overlay insets when applicable, and renderer mode.
- Define a narrow `getLabelRenderResources()` snapshot implemented consistently by WebGPU and WebGL graph layers. Do not assume the existing `getSharedSparseResources()` shapes are equivalent: WebGPU currently exposes active node-index buffers while WebGL2 does not.

The reducer must operate on logical CSS-screen geometry used by the SVG overlay even when GPU resources use physical/supersampled framebuffer dimensions.

Sparse displayed-position following must also use rendered positions. Existing delegate snapshots generally expose target positions, while the graph layer may currently render an interpolation between `positionsFrom` and target positions. The rendered-position provider must either sample that interpolation directly or return both resources plus the exact factor so tests at factors `0`, `0.5`, and `1` match the graph layer.

### Manual rendering compatibility

`performRendering()` currently bypasses the normal `render:before` / `render:after` events. Before labels rely on behavior-owned render subscriptions, manual and scheduled rendering must expose the same generic lifecycle hook or call a generic behavior-frame update service.

Manual mode rules:

- A call to `performRendering()` advances label frame projection and any due transition exactly once.
- It does not create autonomous Scheduler timers/RAF work behind the caller's back.
- Async reducer completion may mark work pending, but DOM/state application waits for the next explicit manual render/update call.
- Figure export may request an explicit synchronized label snapshot without starting recurring work.

### Figure-export compatibility

Figure export must be a pure job, separate from live display transition state. Because the surrounding export APIs are already asynchronous, the label behavior may run or await an export-specific canonical selection for the captured scene and then return SVG output. It must not advance dwell, spend live churn tokens, alter resident membership, reuse a mutable live selector transaction, or start recurring Scheduler work. Define deterministic behavior when a live reduction is already in flight: share only an immutable compatible reduction result, otherwise run or coalesce a separate export request. Export completion must be invalidated by renderer/device or exact structural generation changes just like other asynchronous work.

## Data Contracts

### LabelSceneSnapshot

The snapshot provider copies small mutable inputs and exposes narrow capabilities:

```js
{
  requestId,
  capturedAt,
  frameId,

  rendererGeneration,
  deviceGeneration,
  identityEpoch,
  topologyVersion,
  filterVersion,
  positionVersion,
  cameraVersion,
  viewportVersion,
  visibilityVersion,
  semanticDataVersion,
  labelTextVersion,
  fontMetricsVersion,
  styleVersion,
  selectionModeVersion,
  selectedSetVersion,
  focusSetVersion,
  integratedForcedSetVersion,
  labelSourceVersion,
  configVersion,

  viewport: { width, height, pixelRatio },
  viewProjection: new Float32Array(currentViewProjection),
  interaction: {
    cameraActive,
    layoutActive,
    pointerActive,
  },

  positionProvider,
  membershipProvider,
  attributeProvider,
  visibilityProvider,
  textProvider,
}
```

Copy the small camera matrix and viewport values when capturing a request. Referencing a mutable typed array does not create an immutable snapshot.

Versions determine work and result freshness. Free-form reason strings may appear in diagnostics but cannot control correctness.

### CanonicalReductionResult

Canonical reduction is derived from the scene snapshot only:

```js
{
  canonicalCandidates: {
    count,
    ids,                  // stable or epoch-qualified IDs
    anchorX,
    anchorY,
    depth,
    areaBand,
    visibilityBand,
    densityBand,
    semanticBand,
    validityFlags,
  },
  snapshotToken,
  reductionMetrics,
}
```

The reducer cannot receive current displayed IDs, prior slots, transition state, interaction history, previous camera matrices, fades, or candidate evidence. The candidate count is bounded by `maxReducedCandidates`, not merely viewport tiles times `k`.

### TrackedObservationResult

A separate sparse path observes current incumbents and prefetches bounded canonical entrants without contaminating canonical selection:

```js
{
  displayedObservations, // current observations for requested residents,
                         // entrants, and bounded overlay handles
  snapshotToken,
}
```

Each observation contains current projection, conservative validity, and placement geometry. It allows an incumbent to transition correctly even when it missed tile reduction and allows an entrant to be admitted only after its placement is known for the current frame. The observer's cache and pending sets are transitional observation state only: they cannot alter canonical membership, scores, ordering, or slots.

### CanonicalLabelTarget

The canonical selector emits a deterministic state-free target:

```js
{
  ids,
  packedPriorities,
  slots,
  offsets,
  rectangles,
  snapshotToken,
  targetVersion,
}
```

The canonical target contains no retention bonus, displayed membership, age, fade state, prior slot, or previous-membership bonus.

### DisplayedLabelState

Temporal state belongs only to the transition manager:

```js
{
  handle: { identityEpoch, id },
  state, // entering | visible | exiting
  admittedAt,
  lastValidAt,
  targetEnteredAt,
  targetExitedAt,
  disagreementSince,
  currentUtilityBand,
  slot,
  offset,
  targetOffset,
  offsetVelocity,
  opacity,
  exitReason,
}
```

Begin with target dwell plus a decaying retention margin. Add a bounded raw-utility EWMA only if traces show target/score jitter remains after quantization and dwell.

## Runtime Cadences and Asynchronous Progress

Separate target recomputation, transitions, sparse position sampling, and visual following:

- Render/anchor projection: renderer cadence, normally up to 60 Hz, in one bounded batch with the current frame camera.
- Resident/entrant sparse rendered-world-position sampling: bounded backend cadence (currently targeting about 30 Hz where necessary); camera projection still updates each render frame without waiting for another read.
- Candidate reduction/canonical target: nominal maximum 15 Hz while relevant inputs are dirty.
- Transition evaluations: Scheduler deadlines continue while membership handoffs, fades, or placement springs are not quiescent; elapsed Scheduler time is the only membership-throughput budget.
- Hover overlay: event/sparse-update driven and independent of base selection; cold GPU positions render immediately from the picking-point anchor while an urgent bounded sparse observation is requested.
- Quiet convergence: the exact-current target uses the quiet Scheduler-time envelope and progressive per-identity handoffs; it is never installed as one whole-field epoch.
- Static/quiescent scene: no selection or transition work.

Pointer release never unlocks a stored queue, changes the meaning of token time, or replays gesture history. The newest dirty snapshot is processed, then the exact-current target continues through the same per-identity transition manager under the faster quiet Scheduler-time envelope. Exact-current quiet deadlines may reuse bounded cached positions for label-only work; any changed camera/layout/input token returns to the normal render path. Once quiescent, no membership changes occur without a new relevant input version.

### Exact versus bounded-lag freshness

Reject an asynchronous result when any exact structural version changed:

- Device/renderer generation.
- Identity epoch/topology identity.
- Filter membership.
- Semantic/visibility data used by the reducer.
- Label source/text version.
- Font/style metrics affecting geometry.
- Selection mode or scoring/placement configuration.
- Selected-set membership when `selected-only` is active, focus-overlay membership, and any explicitly integrated forced set.

Camera and position versions use bounded-lag acceptance for active progress instead of exact equality. A result may apply when:

- It is newer than the last applied result.
- Its age is below `maxTargetAgeMs`.
- Exact structural versions still match.
- Sparse current validation confirms target IDs still exist and are not incontrovertibly hard-invalid.
- Optional estimated screen drift is below a configured threshold.

Maintain at most one reduction in flight and one coalesced newest pending snapshot initially. Completion dispatches the newest pending snapshot. Never accumulate an unbounded request queue, and never require an exact current camera version during continuous motion.

Before starting another sparse readback, reproject the one cached bounded sparse
scene when its structural and position tokens remain current. If a completed
sparse result has a lagged position version but its camera/viewport exactly
match the active frame, its canonical screen geometry may be used for at most a
short completed-age window to place a **target-only** challenger. Current
active/text membership is rechecked. This geometry is an admission-liveness aid,
not current truth: it cannot mark a resident hard-invalid, align or relocate a
retained resident, clear multiple blockers, enter quiet/canonical-current
convergence, or survive into the active-to-quiet adoption hold.

The canonical lane and display-tracking lane are deliberately distinct:

```text
canonical sparse lane:       1 in flight + 1 newest pending scene snapshot
display-tracking sparse lane: 1 in flight + 1 newest merged resident/entrant set
```

Each lane is bounded and newest-state-only. The display lane has priority for its small anchor-following reads so an expensive canonical sample cannot delay visible-label tracking. Completion of an old request may refresh compatible cached positions, but cannot enqueue or apply the intervening history of target memberships.

## Candidate Generation and Reduction

At each selection update:

1. Project current element positions.
2. Reject incontrovertibly invalid canonical candidates.
3. Quantize current scene-only features.
4. Bin anchors into coarse screen tiles, initially 32-64 CSS pixels.
5. Keep a small deterministic top-k per tile, initially `k = 2..4`.
6. Add a bounded global top-M priority reservoir so dense important regions retain alternatives.
7. Merge spatial coverage first, global priority second, and subsequent tile ranks third.
8. Deduplicate by epoch-qualified stable identity.
9. Stop at an absolute `maxReducedCandidates` cap tied to the label budget and independently hard-capped.
10. Materialize text and exact label dimensions only for the bounded canonical IDs.

Displayed IDs are **not** inserted into canonical candidates. They are observed through `TrackedLabelObserver` and supplied only to the transition/placement path. This preserves canonical history independence while preventing an incumbent from disappearing merely because it missed tile top-k.

### Tile-boundary robustness

The initial reducer should compare two deterministic approaches:

- Preferred starting approach: union winners from a grid at the normal origin and a second grid shifted by half a tile in both axes.
- Alternative: submit each anchor to its own and neighboring tiles.

The shifted-grid approach has clearer candidate bounds, but the final choice should be based on oracle recall, utility regret, target Jaccard, screen-region coverage, and measured candidate count.

On small fixtures, always compare reduced canonical output against an unreduced oracle. `candidateTilePx`, per-tile `k`, global top-M, and the hard cap must be evidence-based rather than tuned only by appearance.

### CPU path

Use the CPU reducer when the active positions are already accessible as network/WASM views or a delegate CPU view.

Rules:

- Perform allocation-prone preparation before obtaining WASM-backed views.
- Warm attribute metadata before entering the guard.
- Run the scan inside `network.withBufferAccess(...)`.
- Do not retain WASM views after the guarded callback.
- Reuse typed-array scratch buffers.
- Keep only dual-grid per-tile top-k plus the bounded global reservoir.
- Resolve strings and measure text after the scan, only for bounded IDs.
- Use the filtered render-network membership provider and sparse selected IDs; do not rescan node state when the selection behavior already owns the set.

### WebGPU path

For GPU-resident positions, candidate reduction consumes the existing position/visual storage buffers directly.

Implemented deterministic design:

1. Consume active renderer position, source interpolation, membership, size/outline, and state resources directly.
2. Compute projection, conservative validity, quantized feature bands, and normal/half-shifted tile IDs on the GPU in logical CSS geometry.
3. Build an integer packed priority from score/feature bands.
4. Reduce maximum packed priority per slot.
5. Reduce the minimum full 32-bit stable ID among candidates matching the winning packed priority.
6. Emit one winner per normal tile, shifted tile, and deterministic global hash bucket.
7. Merge/deduplicate into a hard-capped compact output buffer and perform a complete deterministic CPU sort.
8. Read back only the compact candidate batch (absolute raw winner cap currently 4,096).

This packed-priority/ID reduction preserves the canonical ordering of score, semantic priority, and stable ID without depending on atomic insertion order or portable 64-bit atomics. GPU compaction order itself need not be deterministic because the CPU canonical selector performs a complete deterministic sort; candidate membership and feature values must be deterministic.

The current global hash buckets are a bounded spatial/identity reservoir, not a mathematically exact global top-M, and per-tile `k > 1` is not implemented. Keep the original true top-k/top-M exclusion-pass approach as a potential upgrade if oracle recall/regret or headed traces justify its extra GPU work. Do not describe that upgrade as complete until 100k/1M measurements and quality comparisons exist.

The feasibility spike must identify each GPU feature source:

- Position buffer from `PositionDelegate` or shared graph resources.
- Active/filter membership and index mapping from the renderer's active-node resources.
- Rendered radius/size inputs from existing graph visual resources.
- Stable ID or epoch-local index mapping.
- Semantic priority from an existing attribute resource or one versioned scalar feature buffer.
- Density from a dedicated reduction/count pass when enabled.
- Visibility only when a reliable resource exists; it is optional for the first vertical slice.

Do not create full JS mirrors of those inputs. Any unavoidable new GPU feature buffer must be versioned, cached by the renderer/device resource system, and updated only when its source attribute changes.

The GPU reducer must be documented in `docs/webgpu-storage-buffers.md` if it adds or changes WebGPU storage buffers.

### WebGL2/GPU-layout path

The chosen policy is a CPU reducer with two explicit input routes, not a separate WebGL2 transform-feedback or reduction-texture reducer:

1. If rendered positions are CPU-visible and automatic mode has at most 65,536 active nodes, stream the full active scene through function-valued columns inside `withBufferAccess(...)`. Projection and quantization happen during the guarded scan without materializing a duplicate full candidate/position array. Selected-only mode remains exact because its input IDs are separately capped.
2. Above that automatic-mode threshold—or if positions exist only in a WebGL2 layout texture—sample at most 4,096 IDs deterministically and evenly across the ordered active-ID list, copy only those IDs and visual scalars, and gather only their rendered positions through the graph/delegate sparse provider. The built-in GPU-force delegate groups requested IDs by texture row and reads each occupied row's minimum-to-maximum X span once. Reusable float scratch is bounded by one texture row rather than node capacity.

Only one async reduction may be in flight; camera/layout changes replace one newest-pending snapshot rather than building a queue. Structurally stale completions are rejected, while recent bounded camera/position lag may apply so continuous motion makes progress. Recurring full-position readback is forbidden.

This chooses the bounded large-scene fallback product option. It is exact for CPU-visible automatic inputs through 65,536 active nodes and for the separately bounded selected-only input. Larger automatic inputs deliberately trade canonical quality for bounded work: the result is deterministic for the evenly sampled subset, but high-value or spatially useful unsampled nodes may be missed. The row-span scheme reduces synchronization calls but may read intervening texels and may still stall WebGL2, so the 4,096 ID/scratch cap is not a fixed transfer-byte or latency guarantee. Large graphs requiring all-active-node candidate quality should prefer WebGPU.

### Reducer backend choice

The implemented order is:

```text
renderer-owned WebGPU reducer
  -> size-guarded exact CPU/WASM scene (automatic mode <= 65,536 active nodes)
  -> current one-scene bounded sparse cache reprojection
  -> new bounded sparse readback
```

WebGPU is probed first even when the network also exposes CPU-visible positions.
Otherwise a million-node WebGPU-rendered scene would rescan the full active
network on the main thread and make the compact GPU reducer unreachable. The
same bound prevents WebGL/CPU fallback from rescanning a million-node graph at
10–20 Hz even when a CPU position view exists.
The exact CPU route remains the next choice when WebGPU resources are unavailable
and the input is within that bound.
The cached/re-read sparse routes are the bounded fallback, not competitors to a
ready exact route. Backend/device generations are structural: incompatible
in-flight work is discarded, while canonical quantization/conformance remains
the same across implementations.

## Canonical Utility and Determinism

Compute a current, non-temporal utility from quantized scene features:

```text
utility =
  semanticWeight * semanticPriority
  + areaWeight * areaBand
  + visibilityWeight * visibleFraction
  - densityWeight * localDensity
```

Historical screen velocity is excluded from canonical utility because it depends on how the current scene was reached. Motion may affect transition dwell, placement damping, or rendering. It can enter canonical utility only if an instantaneous velocity vector is explicitly declared as a current, versioned scene attribute.

Quantize features before combining them so CPU and GPU reducers can conform:

```text
areaBand
visibilityBand
densityBand
semanticBand
packedPriority = combineIntegerBands(...)
```

Use integer arithmetic in the canonical selector. A small lookup table may replace device-dependent `log1p` behavior for projected-area bands.

Deterministic ordering:

1. Packed/score band descending.
2. Semantic-priority band descending when not already packed.
3. Stable node ID ascending.

Determinism contract:

> Identical quantized reducer output, identity epoch, loaded font metrics, viewport, configuration, and canonical-selector implementation produce identical target output independent of candidate ordering and previous display history.

Test repeated execution, permutation invariance, CPU/GPU conformance after quantization, and identical canonical output from different displayed histories. Do not promise bit-identical cross-device output from unquantized WebGPU floating point or browser font measurements.

## Canonical Placement

Membership and placement are separate decisions.

Each label receives a small deterministic list of placement slots:

```text
upper-right
upper-left
lower-right
lower-left
right
left
```

Canonical placement evaluates slots in deterministic order with score-aware local alternatives. It uses the canonical candidate order and no prior display state.

The canonical target must be recomputed from current positions. It is not a cached label set for a camera cell.

Canonical placement geometry is a target proposal, not permission to move live labels. For an asynchronous GPU target, its anchor/rectangle may already be behind the newest camera. Before a challenger affects live placement, the transitional placement stage must have a current tracked observation and rebase the proposed slot/offset around that observation's anchor.

## Transitional Placement and Overlap Hysteresis

The display transition layer prefers the previous slot and offset while they remain acceptable.

Use separate clearances:

- New-label clearance: initially 6 CSS pixels.
- Retained-label clearance: initially 2 CSS pixels.

This overlap dead band prevents one-pixel boundary crossings from repeatedly exchanging labels.

When the previous slot becomes poor:

1. Try the same slot with a corrected offset.
2. Try nearby slots.
3. Keep the incumbent briefly if the conflict is soft.
4. Replace it only through the membership transition rules.

Track and smooth the offset from the current anchor, not absolute screen position:

```text
labelPosition = currentAnchor + smoothedOffset
```

Use a critically damped spring for `smoothedOffset`. The anchor follows the node immediately; only the relative label placement is smoothed.

### Accepted-only placement transactions

Do not reserve geometry for every target-only ID merely because it appears in the latest canonical target. A canonical challenger may still be inside entry dwell, lack a current observation, or lack elapsed-time tokens. Letting such a non-actionable challenger reserve space causes visible incumbents to change slots long before any membership handoff can occur, which looks like labels moving all over the screen.

The placement tracker may evaluate challenger geometry while resolving the
current bounded transition transaction, but it must not publish any resident
slot/offset change until the corresponding membership action is accepted:

```text
canonical target-only ID
  + enter dwell satisfied
  + exact-current geometry available
    (or the active-only bounded-lag exception below)
  + elapsed Scheduler-time token available
  + action fits current collision geometry
  + membership action commits
  = accepted placement transaction
```

If a challenger is merely proposed and then rejected, it cannot move a
retained label, clear a blocker, spend a token, or start an offset spring.
Accepted replacements may atomically relocate a bounded blocker group. This
couples slot motion to actual membership progress rather than speculative
future targets.

The sole placement-freshness exception is for continuous moving layouts. A
recently completed structurally exact sparse target may trail the latest
`positionVersion` while already using the current camera/viewport. For a short
active-only completed-age window, its finite geometry may place a target-only
challenger after current active/text membership checks. It never becomes
canonical-current and cannot:

- relocate or align a retained resident;
- provide behind-camera/outside-view or other hard-invalid facts;
- clear more than one blocker;
- use retained-relocation, atomic multi-blocker, or blocker-clearing fallback;
- participate in quiet exact-current placement.

When the generic quiet canonical-current proof succeeds, the newest target is
the only transition destination. Per-identity handoffs continue at the quiet
elapsed-time rate, while retained labels keep viable slots. This is not a replay
of slot proposals or intermediate targets considered during motion.

## Membership Hysteresis and Formal Liveness

Start with the smallest state machine that can satisfy stability and progress:

1. Current conservative validity.
2. Time continuously inside/outside the canonical target.
3. Displayed lifetime since admission.
4. A finite retention margin that decays with continuous disagreement age.
5. Token-bucket permission to commit a replacement.

Initial target-presence policy:

```text
Candidate must remain in the canonical target for enterDwellMs.
Incumbent must remain outside the canonical target for exitDwellMs.
Minimum display lifetime protects a new label from ordinary competition.
Retention margin decays to zero by maxStickMs.
```

One explicit decay model is:

```text
margin(t) = margin0 * max(0, 1 - t / maxStickMs)
```

Track disagreement by ID membership, not target version. A regenerated target that continues to exclude the same incumbent must not reset its disagreement age.

For a replacement, eligibility and retention decay use the disagreement age of the **pair**:

```text
pairDisagreementAge = min(
  time incumbent has been continuously outside the canonical target,
  time challenger has been continuously inside the canonical target,
)
```

This prevents a brand-new challenger from inheriting an incumbent's old `maxStickMs` age. Without pair age, a long drag turns into a conveyor belt: once an incumbent has been non-target long enough, each transient new challenger can immediately force it out, visually replaying the gesture's history. Standalone surplus exits with no challenger still use the incumbent's own continuous outside age.

A continuously moving target creates a second liveness case: challenger IDs may
change before any one challenger reaches `maxStickMs`, even though the same
incumbent remains excluded. The implemented moving-target deadline therefore
allows a fresh, placeable target challenger after the incumbent has remained
continuously excluded for `2 * maxStickMs`. This does not transfer incumbent age
into ordinary pair scoring: entry geometry, active/text checks, elapsed-time
tokens, collision policy, and re-entry cooldown still apply.

Formal liveness guarantee:

> When a target member remains continuously canonical, its placement remains feasible, and a non-target incumbent remains continuously excluded, the pair becomes eligible after at most `maxStickMs` regardless of its original margin. If continuously moving inputs replace challenger identities faster than that dwell, a current eligible challenger may make progress after the incumbent-only `2 * maxStickMs` deadline. Subject to available elapsed-time tokens, each Scheduler deadline or scene evaluation must advance an existing handoff or schedule the next exact deadline until convergence.

This guarantee must have an end-to-end bound derived from `maxStickMs`, token rates, burst limits, and maximum target size. Raw utility EWMA is deferred until traces prove dwell plus finite stickiness is insufficient. If added later, utility must have a documented normalized range or integer-band meaning, and non-displayed evidence needs a strict cap and expiry after several half-lives.

### Hard invalidity

Hard-invalid labels bypass normal hysteresis only for reliable facts:

- Deleted or identity epoch no longer valid.
- Filtered out of the active render network.
- Missing/empty label source.
- Non-finite projection.
- Clearly behind the camera.
- Well outside an overscanned viewport.

Hard-invalid labels begin a short exit immediately.

### Soft invalidity

These conditions do not immediately remove a label:

- Minor score loss.
- Projected size near the threshold.
- Viewport/clip position near a boundary.
- Approximate or stale occlusion.
- Small screen movement.
- Soft collision resolvable by another placement slot.
- Short-lived candidate-pool absence.

Use separate entry/retention thresholds for size and overscanned viewport boundaries, for example enter at 2.0 px and retain until below 1.5 px. Occlusion is optional because Helios does not currently expose a universal reliable occlusion signal. If added, require consecutive confident observations or separate enter/retain occlusion fractions. No noisy measurement can bypass hysteresis after one sample.

## Lifetimes, Churn, and Occupancy

Current balanced preset to validate in browser traces:

```text
Maximum target rate:             15 Hz
Minimum visible lifetime:       500 ms
Enter/exit dwell:          250 / 350 ms
Maximum stickiness:              350 ms
Canonical-current re-entry:     1000 ms
Active-motion re-entry:         1600 ms
Retention margin:                  4 integer bands
Active replacement rate:           3 / second
Active replacement burst:          3
Canonical-current replacement:    12 / second
Canonical-current burst:          12
Active vacancy-fill rate:          48 / second
Active vacancy burst:              48
Canonical-current vacancy fill:    48 / second
Canonical-current vacancy burst:   48
Initial tokens for a new backlog:   1
Maximum blockers/replacement:       3
Canonical-current stability dwell: 180 ms
Fade duration:                    220 ms
```

The active and canonical-current envelopes are selected by a generic freshness governor:

- Use the low active envelope while the applied target does not exactly match the current camera/position/viewport token, while target work is dirty, or while a reduction is in flight/pending.
- Use the bounded fast envelope only after the applied dynamic token is current, all target work is clear, and the current state remains stable for `convergenceStabilityDwellMs`.
- Any new camera, position, or viewport version immediately returns to the low envelope.
- Free-form event reasons do not change transition rates or drain stored work.

Quiet settlement keeps the ordinary per-identity planner but selects its faster
Scheduler-time envelope only when the target is structurally and dynamically
exact-current, no target work is pending, and that proof has remained stable
for `canonicalAdoptionDwellMs`. It never performs a whole-field keyed
supersession. No gesture history is replayed; new input invalidates the cached
quiet context and immediately returns to the active envelope.

Active-motion rules:

- Ordinary replacements are paired and ranked by utility improvement.
- Use Scheduler-time token buckets so changing target frequency does not change visual churn rates.
- Apply only the best target-directed replacement deltas allowed by elapsed-time tokens.
- Hard-invalid removals may exceed the ordinary removal budget.
- Subsequent vacancy filling remains token-limited.
- If visible count drops below 85% of the current canonical target count, use the higher bounded vacancy-fill bucket, still with fades.
- Never admit the entire deficit merely because one render callback occurred; a delayed callback may spend only the Scheduler time actually accumulated for an actionable backlog.
- A new label receives minimum-lifetime protection unless it becomes hard-invalid or remains below a documented emergency quality threshold for the required confirmation/dwell period. One noisy quality sample cannot bypass hysteresis.
- A replacement is one logical operation, not an unrelated removal and addition.

### Paired crossfade handoff during active transition

An exiting incumbent must not reserve space so long that its challenger cannot enter:

- The incumbent reserves space while opacity is above a handoff threshold.
- Its paired challenger may begin entering as the threshold is crossed.
- Combined opacity is bounded during overlap.
- The pair consumes one replacement token.
- Unrelated labels cannot consume the temporary handoff gap.
- Hard-invalid bursts may create many exiting residents, but DOM/resource caps still apply.

### Bounded atomic multi-blocker handoff

A placeable challenger can overlap more than one display-only incumbent. Clearing those blockers in separate ticks creates an empty wave and can leave the challenger waiting behind fades. For a challenger whose conflicts consist only of a small eligible set, resolve the handoff atomically:

```text
one challenger
  conflicts only with <= 3 eligible display-only blockers
  -> begin every blocker exit and challenger entry in one commit
  -> one logical replacement action/token
  -> record every membership edge and flip deterministically
```

The blocker exits for each logical replacement are defensively bounded by `maxReplacementBlockersPerAction`. Multiple independent replacement groups may commit together only when elapsed Scheduler time provides multiple tokens. If a group is larger, includes an ineligible/hard reservation, or cannot fit current geometry, fall back to the normal bounded path; never clear an unbounded region speculatively.

The occupancy rule addresses the disappearing-label failure; target-disagreement convergence addresses the frozen-label failure.

## Moving Layouts and Camera Release

The target function is:

```text
canonicalTarget = F(camera, positions, attributes, visibility, config)
```

Camera motion and layout motion are just versioned input changes. They do not select different algorithms.

After pointer release:

- Do not drain a release-specific settle/refill queue or replay active handoffs.
- Enter the generic quiet exact-current envelope; keep progressive ordinary handoffs and reliable hard-invalid exits.
- Finish or replace the newest dirty target request until one target exactly matches current camera, positions, viewport, and structural versions. Active-only position-lagged challenger geometry is not eligible here.
- Replace any pending intermediate camera snapshot with the newest snapshot; never drain all targets generated during the drag.
- Schedule the exact next dwell, lifetime, token, fade, or placement-retry deadline; the static final view must progress without another pointer event.
- Continue only per-identity crossfades toward the newest target; never install a full-field epoch or play changes from intermediate gesture targets.
- If the layout continues moving, normal bounded targets may continue because positions genuinely changed.
- Once quiescent, stop membership work until another input version changes.
- Diagnostics distinguish active/quiet time envelopes, hard-invalid exits, and pending Scheduler deadlines; a chain of delayed gesture-history reasons is forbidden.

The post-stop contract allows progressive exact-final work rather than requiring
zero work after release. A final orientation can legitimately differ from the
displayed set by many IDs, so Scheduler-owned handoffs continue until the field
converges or reaches a collision-stable mismatch, with
no enter/exit/re-enter cycles, target-version regression, or completion time
proportional to the duration/history of the preceding drag.

## Hover, Selection, and Forced Labels

Hover is a forced one-label overlay with an event-owned active identity:

- It does not count against the base budget.
- It does not modify base candidate scores, temporal evidence, canonical membership, or transition membership.
- It does not trigger base canonical recomputation unless the underlying data changed.
- While a node hover is active, it always renders after the ordinary labels; it is not subject to base admission or collision rejection.
- Its screen rectangle is a transient render-composition reservation. A bounded `O(B)` pass suppresses the ordinary label for the same node and any conflicting ordinary label for that render only.
- The render mask never removes a persistent resident, spends a transition token, changes a canonical/transition set, or commits a base placement update. Clearing hover restores the ordinary render directly from the unchanged persistent state.
- Use the current projected observation when available. If an asynchronous GPU-backed node is cold, render immediately from the picking-point anchor and request an urgent bounded sparse observation; do not wait for the global tracking cadence before showing the label.
- Passive or programmatic camera motion retains the active hover and schedules capped repicking.
- Drag, touch, and wheel gestures clear hover and invalidate in-flight picks. Pointer release is not a hover sample; suppression remains until a fresh pointer move with no pressed button, preventing delayed camera-idle results from resurrecting an overlay.
- An explicit hover-out, deletion, disabled hover policy, or gesture suppression clears it.

Explicit modes:

- `auto`: base canonical target derives only from normal scene candidates.
- `selected-only`: the selected set is the canonical input set; it remains sparse and bounded by collision/budget policy rather than becoming an unbounded overlay.
- `hover`: one forced render-only overlay label with a transient ordinary-label collision mask.
- `focus` for pinned/searched items: a separate capped overlay budget by default. An integrated mode may be added only as an explicit versioned canonical input that intentionally consumes base budget/collision space and is diagnosed as such.

No forced overlay may be unbounded; selecting or pinning 100,000 nodes must not create 100,000 label records or DOM nodes.

## Text and Dimension Caching

Cache static or slowly changing data only:

- Stable ID.
- Identity epoch.
- Resolved text by label-source version.
- Text dimensions by text/font/style version.
- Semantic importance metadata.
- Optional hierarchy metadata.

Do not cache a fixed label set by camera cell.

Do not resolve text for every node on every selection tick. Resolve it only for reduced candidates and forced/displayed IDs.

Text/dimension caches require explicit entry/byte caps and versioned eviction. Network identity changes clear identity-bound entries.

## Public Configuration Reset

Replace the large legacy stability surface with a product-level API. Proposed public shape:

```js
helios.labels({
  mode: 'auto',
  source: null,
  maxVisible: 120,
  minScreenRadiusPx: 0,
  stability: 'balanced',
  responsiveness: 'balanced',
});
```

Only product-level controls should be shown in the default UI. Target rate, tile size, top-k, global cap, token rates, bursts, dwell, score bands, clearances, GPU bounds, and fade calibration remain internal or under an explicitly experimental diagnostics configuration until validated.

Legacy options such as transition-pool refill timing, preserved-layout membership, retained-priority multipliers, and multiple overlapping hysteresis controls should be removed rather than mapped onto the new engine.

## Explicit Resource Bounds

Every persistent or asynchronous structure must have a configured or derived cap:

- `maxReducedCandidates` for canonical candidates.
- `maxTrackedObservations`, normally resident base labels plus bounded overlays.
- `focusOverlayCap` and `hoverOverlayCap`.
- `maxEvidenceEntries` if optional evidence is later enabled.
- `maxEntering` and `maxExiting` residents.
- DOM pool entries.
- GPU reductions in flight: initially 1.
- Coalesced pending reductions: initially 1 newest snapshot.
- Compact readback bytes.
- Sparse displayed-position staging/readback buffers.
- Text/dimension cache entries and bytes.
- Diagnostic tick/change events.

The DOM relationship must be explicit:

```text
domPoolCap >= baseBudget + maxEntering + maxExiting + focusOverlayCap + hoverOverlayCap
```

Hard-invalid bursts must be tested because every resident base label may briefly be exiting. Caps cannot assume ordinary three-at-a-time replacement behavior.

## Diagnostics Contract

Diagnostics are part of correctness, not optional debug decoration.

Per selection tick record:

```js
{
  now,
  requestId,
  capturedAt,
  completedAt,
  appliedAt,
  inputVersions,
  reductionMs,
  candidateCount,
  maxReducedCandidates,
  canonicalMs,
  canonicalCount,
  transitionMs,
  residentCount,
  displayedCount,
  visibleCount,
  fullyVisibleCount,
  additions,
  removals,
  replacements,
  targetDirectedReplacements,
  retained,
  hardInvalid,
  targetOnlyCount,
  displayOnlyCount,
  oldestDisagreementAgeMs,
  occupancy,
  targetCoverage,
  targetAgeMs,
  inFlightReductionCount,
  pendingReductionCount,
  staleDropReason,
  reasons,
}
```

Per label change record:

```js
{
  id,
  action: 'enter' | 'exit' | 'replace' | 'move-slot',
  reason,
  priorScore,
  nextScore,
  ageMs,
  disagreementAgeMs,
  targetVersion,
}
```

Definitions must be fixed:

```text
residentCount     = entering + visible + exiting DOM residents
visibleCount      = opacity at or above the documented visibility threshold
fullyVisibleCount = opacity at or above the fully-visible threshold
occupancy         = |visible display| / |canonical target|
targetCoverage    = |visible display intersect canonical target| / |canonical target|
```

Also retain capped per-ID flip counts and target-directed replacements per second. Nearly transparent exiting labels must not inflate occupancy. Debug arrays and histories are capped; production memory cannot grow with interaction duration or historical churn.

Tracking/convergence diagnostics must additionally expose:

```text
tracking.requestedCount
tracking.projectedCount
tracking.missingWorldCount
tracking.staleWorldCount
tracking.projectionBatchCount
tracking.cameraVersion
tracking.positionVersion
tracking.inFlightReadCount
tracking.pendingReadCount
convergence.dynamicCurrent
convergence.targetWorkClear
convergence.stableForMs
convergence.fastConvergence
placementMovingCount
```

Forced-hover diagnostics must expose the requested/rendered ID, whether the overlay rendered, anchor source (`projected` or picking-point fallback), transient reservation rectangle, number of masked ordinary labels, and whether viewport clamping was required. Urgent tracking diagnostics separately report requested/projected/missing urgent IDs so a cold-hover miss cannot hide behind aggregate resident counts.

Frequent interaction probes use a lightweight summary that omits capped tick/change histories and large maps. Full histories are read only at scenario boundaries. Instrumentation must not slow a supposedly continuous drag enough to invalidate the experiment.

## Performance Requirements

For the default budget of 120 labels:

- Per-frame label following, placement interpolation, and SVG updates are `O(displayed labels)`.
- Hover composition adds only one overlay record plus an `O(displayed labels)` transient collision mask; it does not expand the canonical pool or persistent transition/placement state.
- Current-camera anchor projection is one reusable bounded batch per render frame, not one allocation/call per label.
- Canonical selection is `O(bounded candidate pool)` after reduction.
- Exact CPU candidate reduction is `O(active nodes)` only at the selection cadence, only when positions are CPU-visible, and only through the 65,536-active-node automatic-mode guard; larger scenes use the bounded sparse route.
- WebGPU-resident large scenes use GPU reduction and bounded readback.
- No recurring full GPU position snapshot is allowed for large GPU layouts.
- JavaScript candidate/state storage remains bounded by `maxReducedCandidates`, resident labels, capped overlays, and capped diagnostics—not only by viewport tile count.
- Text nodes and dimension caches have explicit caps/eviction.
- Category dictionaries are cached by network/schema/attribute version rather than rebuilt at target cadence.
- Labels disabled: no candidate scan, readback, placement, or DOM update.
- Selected-only with no selected IDs and no hover label: no candidate scan or position readback. A cold hover may issue only its urgent bounded one-ID sparse observation.
- No independent label RAF, interval, or unsupervised timer exists outside Scheduler.
- Async completion never mutates DOM directly; it stores a bounded result and requests a Scheduler render.
- Manual-rendering mode advances labels only through explicit render/update calls and never creates a hidden autonomous loop.

Initial performance gates to measure, not assume:

- Base per-frame CPU overhead with labels enabled and stable: p95 under 0.5 ms for 120 displayed labels.
- CPU canonical/transition work after reduction: p95 under 2 ms.
- GPU candidate compact readback remains bounded to a few thousand candidates.
- No frame-long synchronous readback during pointer interaction.
- No memory growth proportional to interaction duration.
- No unbounded GPU request queue during continuous camera/layout movement.
- Sparse displayed-position readback remains proportional to resident labels.
- Display tracking is not serialized behind canonical sparse sampling; each bounded lane has at most one in-flight and one newest pending request.

## Acceptance Criteria

### Correctness

- Identical quantized canonical inputs yield identical canonical IDs, ordering, slots, and bands independent of input ordering and displayed history.
- Displayed labels are observed separately and never inserted into canonical reduction.
- Resident anchors reproject with the current frame camera independently of canonical-target cadence.
- A GPU entrant cannot affect live placement or be admitted until exact-current geometry is available, except for the documented short active-only current-camera/bounded-position-lag target-only admission path.
- A fresh challenger cannot inherit an incumbent's older disagreement age.
- Continuously changing challenger identities still make progress after the incumbent-only `2 * maxStickMs` moving-target deadline.
- Non-actionable canonical challengers cannot reserve space or move retained slots.
- Bounded-lag challenger geometry cannot provide hard-invalid facts, move retained labels, clear multiple blockers, or participate in quiet adoption.
- A bounded multi-blocker handoff commits all eligible blocker exits and the challenger entry atomically without an empty clearing wave.
- Hard-invalid labels never remain indefinitely because of hysteresis.
- A stale resident position generation cannot supply projection-derived behind-camera or well-outside-viewport hard-invalid evidence.
- An active hover always produces its forced overlay label, including before a cold asynchronous GPU position arrives by using the picking-point anchor immediately.
- Hover changes do not alter or re-rank canonical/transition membership, spend churn tokens, or commit persistent placement changes; only conflicting ordinary SVG entries are transiently masked.
- Passive/programmatic camera motion does not clear the active hover and repicking remains capped.
- Drag/touch/wheel hover is cleared and remains suppressed until a fresh unpressed pointer move; release and delayed in-flight picks cannot resurrect it.
- Silent/programmatic hover clears and configuration restore clear the forced overlay independently of the public hover event stream.
- A persistent feasible target disagreement causes target-directed progress by the finite liveness bound.
- Continuous camera/position changes cannot starve bounded-lag async target application.
- Node index reuse across identity epochs cannot inherit label state.
- No queued release-triggered refill or animated settle sequence exists.
- No target/readback/animation history queue is drained after release; only newest coalesced work survives.
- Quiet state uses the newest exact-current target and continues progressive, time-budgeted per-identity crossfades without replaying gesture history.
- All persistent/asynchronous resource caps hold under ordinary and hard-invalid bursts.

### Visible behavior

On `http://localhost:5173/` using only `?session=0` when isolation is needed:

- A slow six-second pan and a slow six-second 3D rotation produce progressive visible changes **when measured target coverage shows material canonical disagreement**.
- While target coverage remains below the calibrated threshold, target-directed progress occurs in both early and late motion intervals.
- When the canonical target remains constant, display converges, reaches quiescence, and then produces zero membership churn.
- Ordinary replacements stay within configured per-second token rates and time-based burst windows, independent of render frequency.
- Small camera oscillations inside the hysteresis dead band do not exchange labels repeatedly.
- Occupancy and target coverage recover within documented finite bounds unless the canonical target itself is small or placement is infeasible.
- No ID enters, exits, and re-enters inside the hysteresis window unless it became hard-invalid between transitions.
- With a static scene after release, Scheduler-owned deadlines continue progressive convergence without another camera or pointer event; after quiescence there are no changes.
- With a moving layout after release, any continued changes are bounded and tagged as layout-driven.
- Hovering repeatedly always shows the active hovered-node label and does not remove, rerank, reset, or reposition persistent base labels. Conflicting ordinary labels may be absent only while covered by the hover rectangle's transient render mask.
- A cold GPU-backed hover is visible at the picking point on the first hover render, then follows its projected node observation when available without duplicating the overlay.
- Passive/programmatic camera motion keeps the hover live; hover-out or a drag/touch/wheel gesture clears it, and neither release nor a delayed sparse/pick result may resurrect it before a fresh unpressed pointer move.
- During a long held drag, retained label anchors visibly track the moving rendered nodes rather than lagging at canonical-target cadence. Tracking reports at most one projection batch per sampled frame and the projection camera version matches the current frame.
- During continuous motion, the canonical-current fast governor remains disabled. Membership still changes progressively through the bounded active envelope.
- Slot changes are bounded in rolling windows; proposed-but-rejected challengers cannot move residents, and active target churn remains inside placement hysteresis.
- After release, target versions never regress, ordinary IDs do not exit and re-enter inside cooldown, and progressive work is directed only toward the newest exact-current target.
- The final membership is reached through per-identity crossfades; repeated probes after quiescence show identical visible IDs and counters.

### Long continuous-drag acceptance

The primary regression is a held 3D rotate drag lasting at least 12 seconds on the exact default app URL. Mouse motion should be emitted at approximately frame cadence (target 16 ms) while lightweight probes run separately (target 100 ms), so diagnostic overhead does not turn it into a sequence of isolated jumps.

Record and assert:

- At least four active intervals contain visible membership progress across the gesture; updates cannot occur only at the beginning or after release.
- The canonical-current fast governor is sampled zero times while dynamic tokens keep changing.
- Tracking uses at most one current-camera projection batch per frame sample, has at most one newest-pending tracking read, and reports no camera projection-version mismatch.
- Per-ID slot changes and membership flips remain bounded in rolling two-second windows (initial regression bound: at most two).
- No ordinary exit-to-reentry occurs within the applicable balanced dead band: 1,600 ms while the target is dynamic, 1,000 ms once canonical-current convergence is proven.
- Replacement and vacancy counts remain inside the allowance earned from elapsed Scheduler milliseconds, independent of the number of render callbacks.
- Reduction and tracking each remain at one in-flight plus one newest pending request.
- Release reaches quiescence within the calibrated outer bound while membership changes span multiple elapsed-time epochs when work remains.
- The final target/display symmetric difference is zero, no async request remains, and subsequent probes show no membership or counter changes.

Repeat complementary regressions for three short rotate bursts, a genuinely
continuous wheel-event burst, running-layout then `stopLayout`, and hover
movement. During a moving layout, verify that short-lived current-camera
bounded-position-lag geometry produces target-directed active membership
progress without appearing in quiet adoption, hard-invalid decisions, retained
relocation, or multi-blocker clearing. These traces distinguish true final
convergence from target-history replay and verify that moving layouts, rather
than camera release, explain continued changes.

### Performance

- Verify the default 10k small-world page without renderer/layout/dataset overrides.
- Verify feature-specific 100k and 1M cases with intentional parameters and record selection timings, readback sizes, candidate counts, DOM pool size, and memory.
- Verify tracking latency separately from membership convergence: frame-to-frame SVG anchors must follow current camera projection even when target membership is intentionally rate-limited.
- Verify WebGPU GPU-layout positions do not cause full CPU position duplication.
- Verify WebGL2 fallback behavior separately.

## Test Strategy

### Pure unit tests

- Quantized deterministic ranking and ID tie-breaking.
- Dual/overlapping-grid top-k, global reservoir, deduplication, hard cap, and spatial coverage.
- Reduced-target recall, utility regret, target Jaccard, and screen coverage versus an unreduced oracle.
- Canonical selection independent of previous displayed state.
- Candidate permutation independence and different-history canonical equality.
- Entry clearance versus retained clearance.
- Placement slot determinism.
- Target enter/exit dwell and decaying retention margin.
- Finite `maxStickMs` liveness under target versions that keep changing.
- Pair-aged liveness: a new challenger cannot inherit an old incumbent disagreement age.
- Incumbent-only `2 * maxStickMs` liveness when continuously changing target IDs prevent any one challenger from completing pair dwell.
- Minimum lifetime and emergency invalidation.
- Scheduler-time token buckets, burst limits, and paired replacement handoffs.
- Crossfade handoff cannot deadlock challenger placement or occupancy.
- One challenger blocked only by up to three eligible display-only incumbents commits an atomic multi-blocker handoff; larger/ineligible groups retain the bounded fallback.
- Retained placement moves only for a challenger actionable in the current transaction.
- Placement rebases candidate rectangles to exact-current anchors and waits when geometry is missing/stale; the active-only bounded-lag target-only exception is age/structure/camera constrained and cannot exercise retained-relocation or multi-blocker paths.
- Vacancy recovery without full bursts.
- Persistent target disagreement converges instead of freezing.
- Static target produces zero churn.
- Forced hover-overlay visibility, transient collision masking, and persistent base-state independence.
- Cold asynchronous hover uses immediate pointer-anchor fallback and a bounded urgent sparse observation.
- Passive camera motion preserves active hover with capped repicking; hover-out and drag/touch/wheel suppression reject late observations/picks until a fresh unpressed pointer move.
- Quiet exact-current convergence schedules its own deadlines, makes progressive per-identity handoffs, and never requires a new camera event to resume.
- Tile-edge movement by less than two pixels does not collapse reduction or churn unrelated labels.
- Identity reuse does not inherit membership, placement, fade, text, or diagnostic state.
- Function/registered text-source version changes invalidate exactly the affected text/geometry inputs.
- Serialized behavior state excludes canonical, transition, placement, timer, diagnostic, readback, and GPU runtime state.
- Export selection is stateless and leaves live membership, dwell, placement, tokens, and pending work unchanged.
- Capped diagnostic/history storage.

### Buffer/data-path tests

- Allocation first, view second.
- All WASM reads inside `withBufferAccess(...)`.
- No cached WASM-backed views across allocation-prone calls.
- GPU reducer consumes the renderer/delegate position buffer directly.
- GPU reducer also obtains active membership, size/radius, stable identity, and optional semantic features through versioned shared resources.
- Compact readback sizes remain bounded.
- Sparse displayed-label position updates do not snapshot the full graph.
- GPU-resident residents reproject in one bounded batch per render frame with the newest camera.
- Canonical entrant prefetch and resident refresh coalesce into one newest bounded tracking set without overwriting one another or creating a history queue.
- Display-tracking sparse reads use a separate bounded lane and are not blocked by a pending canonical sparse sample.
- CPU/GPU reducer feature-band conformance.
- One-in-flight/one-pending coalescing under continuous dirty inputs.
- Async results one or two target intervals behind still apply under bounded-lag rules.
- A compatible one-scene sparse cache reprojects for camera-only changes without another readback, and invalidates on position/structure/explicit-scene/lifecycle or incomplete-interpolation changes.
- Current-camera/bounded-position-lag geometry is admitted only for recent active target-only challengers and is rejected from quiet, hard-invalid, retained-relocation, and multi-blocker paths.
- Structural version changes reject incompatible results exactly.
- Render-resource conformance covers active render membership that differs from layout/delegate membership.
- Rendered-position parity holds at interpolation factors `0`, `0.5`, and `1`.
- Uniform and buffered node sizes, outline/semantic zoom, and state-style discard produce the same eligibility and geometry as graph rendering.
- Renderer teardown rejects old-generation async work and safely rebuilds backend resources.
- Scheduler stop/restart clears and correctly re-arms target/adoption wakeups without a dwell/token burst.
- Manual `performRendering()` advances one label frame through the same generic lifecycle and creates no autonomous work.
- All buffer/readback/cache caps survive hard-invalid bursts and long pans.
- Exact canonical adoption never occurs while camera/position/viewport tokens keep changing; it occurs only after current static target work clears and the short Scheduler dwell completes.

### Browser acceptance tests

Tests must read labels that are actually visible in the SVG, including computed opacity. Internal controller IDs alone are insufficient.

Each motion probe records:

- Visible base IDs at fixed intervals.
- Canonical target IDs.
- Added/removed IDs per interval.
- Change reasons.
- Resident, visible, fully-visible, and canonical counts.
- Occupancy and target coverage.
- Target-only/display-only counts and oldest disagreement age.
- Replacement rate/bursts and per-ID flip counts.
- Target age, in-flight/pending requests, and stale-drop reasons.
- Post-release quiet-hold duration, single canonical-epoch time, absence of later ordinary/fade changes, and quiescence.
- Tracking requested/projected/missing/stale counts, projection-batch count, camera/position versions, and readback in-flight/pending counts.
- Per-ID displayed slot/offset/target-offset/velocity so rolling placement churn and animation completion are measurable.
- Canonical-current governor state and target dynamic token.

Required scenarios:

1. Default 10k page, Auto Labels, slow pan.
2. Default 10k page, Auto Labels, slow 3D rotation.
3. Same gestures with layout paused.
4. Same gestures with layout running.
5. Hover repeatedly during passive camera motion and while static, including cold GPU-backed nodes and ordinary-label collisions.
6. Filter removes currently labeled nodes.
7. Selected-only empty and non-empty paths.
8. Large WebGPU GPU-layout graph.
9. WebGL2 fallback.
10. Continuous camera changes with every GPU result completing one or two intervals late.
11. Candidate motion across a tile boundary.
12. Network replacement followed by node-index reuse.
13. Hard-invalid burst with maximum entering/exiting residents.
14. Renderer teardown/rebuild and Scheduler stop/restart during pending label work.
15. Manual rendering with an asynchronous result becoming ready between explicit frames.
16. Render-only filtering while the layout delegate still addresses the base network.
17. Interpolation, uniform/buffered sizing, and state-discard parity.
18. Callback-source invalidation, persistence round-trip, and pure asynchronous figure export.
19. Twelve-second continuously held 3D rotate drag with mouse movement decoupled from lightweight probes.
20. Three short rotate bursts with a separate release/quiescence trace for each burst.
21. Wheel-zoom burst followed by newest-target-only convergence.
22. Running layout followed by `stopLayout`, distinguishing real position changes from target backlog.

The browser regression must assert both sides:

- enough retention to prevent thrash;
- enough convergence to prevent freezing.

## Implementation Tasks

### Phase 0: preserve the rejected implementation

- [x] Save this plan before changing runtime code.
- [x] Copy current label modules and relevant tests to `Future/reference/labels-v1-user-rejected-2026-07-10/`.
- [x] Add a reference manifest with original paths, file sizes, checksums, current ownership, and Helios integration points.
- [x] Mark the snapshot as reference-only and excluded from runtime imports/tests.

### Phase 1: modularize ownership and Helios/Scheduler contracts

- [x] Add `HeliosLabelHost.js` as the only label module allowed to retain a `Helios` reference, with only the narrow capabilities listed in this plan.
- [x] Add an initially minimal `LabelSystem`; move its construction, configuration, and destruction into `LabelsBehavior.attach/detach`.
- [x] Subscribe through generic Helios behavior/render events instead of direct calls scattered through `Helios`.
- [x] Add `renderer:will-change` before teardown and make the existing `renderer:changed` lifecycle real after initial creation and replacement; carry renderer/device generations through the host.
- [x] Make scheduled rendering and `performRendering()` expose equivalent generic frame lifecycle semantics.
- [x] Route every label time/deadline/wakeup through Scheduler APIs.
- [x] Remove label-specific raw timer/RAF ownership.
- [x] Reset/re-arm the one logical label wakeup across `Scheduler.stop()` and network replacement, with monotonic Scheduler-time semantics.
- [x] Define identity-epoch and composite snapshot-token semantics.
- [x] Advance identity epoch on replacement and topology-node version changes that may recycle node indices.
- [x] Define exact structural freshness and bounded camera/position lag.
- [x] Define `getLabelRenderResources()` and rendered-position provider interfaces without private backend access, including active render membership, source/target interpolation, visual size/state/style revisions, and logical viewport conversion.
- [x] Define versions for text/source callbacks, selected/focus sets, font metrics, node visual style, and configuration; persist only serializable product configuration.
- [x] Remove the hidden `context.helios?._labels` coupling in `GpuForcePositionDelegate`; sparse readback continuation uses generic Scheduler rendering.
- [x] Keep the rejected runtime out of production instead of adding an internal compatibility switch.
- [x] Prove label-off and empty selected-only modes request no position/candidate work in focused orchestration tests.

### Phase 2: early GPU/data feasibility spike

- [x] Access the real active WebGPU position buffer through `PositionDelegate`/shared graph resources.
- [x] Inventory active/filter membership, rendered size, stable identity mapping, semantic priority, visibility, and density feature availability; unavailable optional features are recorded explicitly.
- [x] Verify render-resource parity for filtered active IDs, target/source positions, interpolation factor, uniform/buffered size, state discard/style, outline, semantic zoom, and logical CSS geometry in focused tests.
- [x] Add parity probes at interpolation factors `0`, `0.5`, and `1`, including bounded rendered-position paths.
- [x] Identify and close the WebGL2 active-ID/count/version resource-contract gap.
- [x] Implement quantized packed-priority winner reduction with deterministic full-ID tie resolution.
- [ ] Measure whether per-tile top-k greater than one is required; the current WebGPU implementation emits one deterministic winner per normal/shifted tile and deterministic global hash bucket.
- [x] Implement dual-grid/global-hash compaction under an absolute `maxReducedCandidates` cap.
- [x] Measure the default 10k production path plus compact WebGPU readback latency and bytes at 100k and 1M nodes. The final calibrated large-scene path used a constant 111,376-byte readback; 100k measured p50/p95 2.8/3.0 ms and 1M measured 5.1/5.8 ms.
- [x] Implement bounded sparse rendered-world-position gathering through the graph/delegate provider.
- [ ] Add a label-owned WebGPU staging-buffer ring only if profiling proves the existing cached/deferred provider is insufficient; do not duplicate it speculatively.
- [x] Test one-in-flight/one-newest-pending coalescing while the camera changes continuously.
- [x] Verify bounded-lag results make progress even when no completion exactly matches the newest camera version.
- [x] Define a cost-based backend policy: always prefer renderer WebGPU resources; in automatic WebGL/CPU mode use the exact guarded scan only through 65,536 active nodes, then use the deterministic 4,096-ID sparse path instead of an `O(N)` target-cadence scan.
- [x] Choose and document the WebGL2 product policy before proceeding to final integration: CPU streaming for CPU-visible positions, otherwise a deterministic 4,096-ID sparse rendered-position sample with batched WebGL2 row-span readback and one-in-flight/one-newest-pending coalescing.

This spike is an architectural gate. Revise contracts before building the full system if real Helios resources cannot support the proposed path efficiently.

### Phase 3: deterministic contracts and reference fixtures

- [x] Add `labelTypes.js` contracts and resource bounds.
- [x] Add deterministic camera/scene fixtures covering identity epochs, motion, boundaries, and index reuse across the focused suites.
- [x] Add an unreduced oracle selector for small fixtures.
- [x] Add a pure scene-only candidate reducer with dual-grid/global reservoir options.
- [x] Add a stateless canonical selector with quantized integer ranking and deterministic placement slots.
- [x] Prove repeated execution, permutation independence, history independence, and CPU/GPU feature-band conformance in focused tests.
- [x] Prove displayed observations never enter canonical selection.

### Phase 4: early CPU vertical slice on the real app

Integrate the smallest end-to-end new path before implementing every advanced feature:

```text
CPU/WASM reduction
→ canonical selection
→ basic dwell + finite-stickiness transition
→ token-bounded handoff
→ SVG renderer
```

- [x] Integrate this vertical slice as the production modular path.
- [x] Run the vertical slice on the default 10k page using only optional `?session=0`.
- [x] Confirm the host/behavior/Scheduler boundaries work in real interactions.
- [x] Add diagnostics/browser probes for canonical target, visible SVG membership, target coverage, target age, and transition progress.
- [x] Add and calibrate slow pan/rotation assertions that fail if behavior is frozen or bursty.
- [x] Confirm architecturally and in focused tests that no queued release-history/refill task exists; quiet convergence uses Scheduler-owned progressive exact-target handoffs.
- [x] Confirm through browser traces that newest-target adoption reaches the latency/quiescence bounds without a follow-on fade/history wave.

### Phase 5: complete transition and placement state

- [x] Implement `TrackedLabelObserver` separately from canonical reduction.
- [x] Implement render-cadence current-camera projection in one bounded batch, plus bounded resident/entrant world-position refresh.
- [x] Implement a resident-only camera tracking path between target ticks plus a no-action transition path that bypasses collision solving; expose cumulative pipeline counters and assert both paths during a twelve-second held drag.
- [x] Prefetch canonical entrants, use exact-current canonical geometry without a duplicate read, and constrain recent current-camera/bounded-position-lag geometry to active target-only challenger placement.
- [x] Keep display tracking on a separate bounded sparse lane from canonical sampling, with one in-flight and one newest coalesced desired set.
- [x] Implement `LabelTransitionManager` without DOM or broad Helios dependencies.
- [x] Implement enter/exit dwell, minimum lifetime, decaying retention margin, and `maxStickMs` liveness.
- [x] Use pair-aged disagreement for replacements so a fresh challenger cannot inherit an old incumbent's stickiness age.
- [x] Add the incumbent-only `2 * maxStickMs` moving-target deadline so continuously changing challenger IDs cannot freeze active membership indefinitely.
- [x] Implement replacement and vacancy-fill token buckets whose throughput depends only on elapsed Scheduler time, with no render-callback action cap.
- [x] Implement quiet convergence as progressive per-identity handoffs and schedule the exact next dwell, lifetime, token, or retry deadline so release cannot freeze until another pointer nudge.
- [x] Implement conservative hard invalidity and threshold hysteresis for noisy boundaries.
- [x] Implement `LabelPlacementTracker` with entry/retention clearances.
- [x] Rebase placement against current observed anchors and apply resident relocation only when its membership action commits; rejected proposals cannot create slot motion.
- [x] Implement placement-slot continuity and critically damped offset motion.
- [x] Implement paired crossfade handoff without collision deadlock.
- [x] Implement bounded atomic multi-blocker handoff for one challenger versus up to three eligible display-only blockers.
- [x] Collapse final shared/entrant placement directly to the exact canonical collision-free geometry during the single quiet supersession.
- [x] Add focused convergence, quiescence, flip-count, tile-edge, current-geometry, governor, coalescing, and hard-invalid-burst tests.

### Phase 6: complete rendering, hover, modes, and diagnostics

- [x] Implement `SvgLabelRenderer` with the explicit DOM bound and cached text/tspan content so unchanged labels are not rebuilt every render frame.
- [x] Render current-anchor projection separately from smoothed offset motion.
- [x] Treat nonzero offset error/velocity as active placement animation so Scheduler rendering continues until the spring is actually quiescent.
- [x] Implement enter/exit/paired opacity handoff.
- [x] Implement figure export as a separate asynchronous, stateless canonical job that cannot mutate live transition, token, placement, or Scheduler state.
- [x] Implement hover as an always-visible forced render-only overlay that transiently masks conflicting ordinary labels without consuming budget or mutating canonical, transition, or persistent placement state.
- [x] Render cold GPU-backed hover immediately from its picking-point anchor, request an urgent bounded sparse observation, and keep passive-camera hover repicking capped and live.
- [x] Clear/suppress hover throughout drag, touch, and wheel gestures and until a fresh unpressed pointer move; reject delayed picks after release.
- [x] Implement `selected-only` as a sparse canonical mode.
- [ ] Implement a capped focus overlay for pinned/searched labels if required.
- [x] Implement capped tick/change diagnostics with occupancy, target coverage, disagreement, async freshness, tracking, convergence-governor, and resource counts.
- [x] Implement lightweight diagnostics without histories/maps for high-frequency interaction probes.

### Phase 7: production CPU/WASM and WebGPU reducers

- [x] Implement the optimized CPU/WASM reducer inside `withBufferAccess(...)`.
- [x] Reuse scratch/columnar access and avoid persistent full-node JS copies.
- [x] Resolve text/dimensions only for bounded canonical/resident/overlay IDs.
- [x] Implement production WebGPU quantized feature reduction, deterministic score/ID winners, bounded compaction, and compact readback.
- [x] Integrate existing renderer/delegate position and feature resources without duplication.
- [x] Implement sparse resident/entrant rendered-position sampling through existing graph/delegate APIs.
- [x] Retain one bounded sparse scene by reference for camera-only reprojection and invalidate it on position/structural/explicit-scene/lifecycle or incomplete-interpolation changes.
- [x] Update `docs/webgpu-storage-buffers.md` for the WebGPU label reducer scratch/output bindings.
- [x] Implement the chosen explicit WebGL2 policy.

### Phase 8: public integration and removal of the rejected runtime

- [x] Rewrite `LabelsBehavior` state entries around product-level presets.
- [x] Keep `Helios.labels()` as a small behavior facade and remove legacy convenience accessors as allowed.
- [x] Remove `_labels` controller construction and direct update/invalidation plumbing from `Helios`.
- [x] Search all `src/` code, including layout delegates, and remove every hidden `_labels` reference or reason-based reselection call.
- [x] Route figure export through the behavior/system snapshot contract.
- [x] Delete runtime imports and construction of `SvgLabelController`.
- [x] Delete `LabelStabilityEngine` after new invariants are covered.
- [x] Delete obsolete stability knobs, reason strings, timers, branches, UI rows, and legacy tests.
- [x] Do not add a compatibility adapter unless a concrete downstream requirement is identified.
- [x] Update source JSDoc/public behavior facade for the intentionally breaking product-level API.
- [x] Do not hand-edit generated `src/index.d.ts`; the absent declaration-generation workflow is recorded explicitly in `docs/README.md` as a tooling gap.
- [x] Add an architecture test confirming no old source file is reachable from production imports and only `HeliosLabelHost` retains broad Helios access.

### Phase 9: browser calibration

- [x] Instrument visible SVG IDs, canonical IDs, target coverage, reasons, counts, timings, tracking versions/batches, placement motion, and governor state.
- [x] Add lightweight active probes plus full before/after diagnostics so tracing does not dominate mouse cadence.
- [x] Run the default URL with only optional `?session=0`.
- [x] Calibrate slow pan, slow rotation, small oscillation, and large camera moves.
- [x] Calibrate the 12-second continuously held rotation and verify progressive active updates, current-camera tracking, bounded rolling slot churn, and no fast-governor samples during motion.
- [x] Add three short-drag and continuous wheel-burst traces that distinguish separate interactions and reject post-interaction target-history replay.
- [x] Calibrate layout running versus paused.
- [x] Calibrate forced hover visibility, cold-position fallback, collision masking, and passive-camera liveness during motion and static scenes.
- [x] Add bounded-lag async, sparse-camera-reprojection, and post-interaction progressive/quiescence coverage.
- [x] Confirm post-release handoffs reach quiescence and no later membership/fade/spring history remains.
- [x] Confirm membership-edge budget and monotonic target versions after release; reject ordinary exit/re-entry inside cooldown.
- [x] Tune active rates, bursts, dwell, margins, caps, clearances, and the short responsiveness-preset canonical-adoption dwell from traces rather than visual guesses alone.
- [x] Preserve representative final traces/metrics under ignored `output/playwright/` artifacts.

### Phase 10: full verification and documentation

- [x] Run focused label unit and buffer-path tests.
- [x] Refresh the full unit suite after the latest continuity/adoption changes; use command output as the count instead of preserving an aggregate in this plan.
- [ ] Refresh the complete Chromium and headed WebGPU label browser suites after the latest changes. Focused default-page rotation/hover traces are recorded separately.
- [x] Run feature-specific 100k and 1M performance probes.
- [x] Refresh the production build after the latest changes.
- [x] Refresh `git diff --check` plus trailing-whitespace/conflict-marker checks after the latest changes.
- [x] Update `CHANGES.md`, UI/API documentation, reducer notes, and this plan. The latest cache/transition/hover work changes no WebGPU storage-buffer contract, so it requires no `docs/webgpu-storage-buffers.md` edit.
- [x] Retain instrumented default-URL interaction evidence rather than screenshots alone; use only optional `?session=0` unless a feature-specific override is under test.

## Reference Snapshot Manifest Scope

Copy these current files before the rewrite:

```text
src/labels/SvgLabelController.js
src/labels/LabelStabilityEngine.js
src/behaviors/LabelsBehavior.js
tests/svgLabelPositionSource.test.js
tests/labelsBehavior.test.js
tests/labels-overlay.spec.js
Future/labels_stability_handoff.md
```

The manifest should also record, without copying the entire `Helios.js`, these current integration categories:

- Controller import and construction.
- Renderer/network/filter/layout invalidation calls.
- Render-loop update.
- Figure-export snapshot delegation.
- Public `labels(...)` and convenience accessors.
- Camera-move notification.
- Hover reset/change invalidation.
- Destruction.

Search all `src/` files for `_labels`, `requestFullReselect`, direct label-controller imports, and label-specific render requests. Record hidden integration points such as the current GPU-force sparse-readback callback before removing them; the manifest must not assume all coupling lives in `Helios.js`.

## Risks and Mitigations

### GPU determinism

Risk: atomic winner insertion can vary by execution order.

Mitigation: quantized integer packed-priority reduction followed by deterministic epoch-local stable-ID reduction; canonical CPU sort is complete and permutation-independent. Verify repeatability and CPU/GPU feature-band conformance.

### Asynchronous GPU readback lag

Risk: a candidate batch can arrive for an older camera/position snapshot.

Mitigation: probe GPU first, keep one request in flight plus one newest pending
snapshot, and retain one bounded sparse scene for exact-position camera
reprojection. Reject structural mismatches. A recent completed sparse target with
current camera/viewport but bounded position lag may place only an active
target-only challenger after current active/text checks; it cannot supply quiet
adoption, hard-invalid facts, retained relocation, or multi-blocker clearing.
Record target age/drop/reprojection diagnostics and prove continuous motion
cannot starve application.

### Visible anchor tracking lags membership selection

Risk: if anchor updates use canonical geometry or wait for the next sparse/canonical update, labels trail the nodes during rotation even when membership is stable.

Mitigation: keep tracking independent of selection, prefetch entrants, cache only bounded rendered world positions, project residents/entrants once per render frame with the current camera, rebase rectangles from current observations, and smooth only the relative slot offset. Display tracking has its own bounded sparse lane so canonical sampling cannot head-of-line block it.

### Gesture-history replay after release

Risk: an old incumbent age, queued target snapshots, speculative placement reservations, or sequential blocker clearing makes labels continue changing long after the user stops.

Mitigation: pair-age replacement eligibility, the incumbent-only moving-target
deadline, one newest pending target, one newest merged tracking set, and
accepted-only placement transactions keep active progress bounded. When inputs
become quiet, hold ordinary actions until an exact-current target completes its
Scheduler dwell, then supersede membership/geometry once at full opacity.
Proposed-but-rejected challengers cannot move residents, and prior
enter/exit/placement history is discarded rather than replayed. Measure the
single final epoch, direct keyed-diff edge budget, monotonic target versions,
absence of later ordinary/fade changes, and stable quiescence after long/short
continuous gestures.

### Layout motion after camera release

Risk: valid in-flight/transition/layout-driven changes may look like a release-triggered refill.

Mitigation: a genuinely active layout keeps the system in bounded active mode
and may use the documented short-lived position-lagged challenger geometry.
Only a fully quiet exact-current snapshot enters the faster transition envelope. Diagnostics record
layout activity, target tokens, and progressive epochs so layout-driven
progress is distinguishable from post-gesture history replay.

### Temporary occupancy collapse

Risk: many hard-invalid labels exit faster than ordinary additions.

Mitigation: bounded vacancy-recovery budget and paired fade transitions based on canonical target count.

### Infinite stickiness

Risk: hysteresis prevents meaningful updates.

Mitigation: membership-based disagreement age, decaying margin, explicit
`maxStickMs`, the incumbent-only `2 * maxStickMs` moving-target deadline,
token-progress invariant, and a finite worst-case convergence bound.

For paired replacements, use the minimum of incumbent-outside and challenger-inside ages. This preserves liveness for a persistent pair without letting transient fresh challengers inherit old force eligibility.

### Thrash near collisions

Risk: tiny geometry changes exchange labels.

Mitigation: separate entry/retention clearances, placement-slot continuity, minimum lifetime, score quantization, and churn budgets.

### Buffer duplication

Risk: a clean architecture accidentally snapshots all positions into JS.

Mitigation: explicit data-source contract, guarded WASM views, direct WebGPU buffer reduction, sparse displayed-ID readback, and memory/performance tests.

### Renderer replacement and Scheduler restart

Risk: network replacement destroys device resources and clears Scheduler handles while the behavior remains attached, leaving dangling GPU objects or a permanently armed logical timer.

Mitigation: explicit renderer generations and will/did-change hooks, pre-teardown label resource disposal, async generation checks, scheduled-handle reset, and deterministic rebind/re-arm after replacement.

### Render/resource mismatch

Risk: labels reduce raw layout positions or sizes that differ from interpolated/filter/state-adjusted positions actually rendered by the graph layer.

Mitigation: one backend-neutral label render-resource snapshot containing active render IDs, source/target positions, interpolation factor, visual size/state inputs, versions, and logical viewport conversion. Add WebGL2 parity instead of relying on unequal existing shared-resource bundles.

### Identity reuse

Risk: a reused node index inherits an old label's dwell, slot, fade, cache, or diagnostics.

Mitigation: epoch-qualified handles, exact identity-epoch rejection for async results, and complete identity-bound state reset on network replacement/reuse.

### Candidate reduction regret

Risk: tiling/caps discard the only placeable or semantically important candidates.

Mitigation: dual-grid coverage, bounded global priority reservoir, unreduced oracle comparisons, and measured recall/utility regret/target Jaccard/coverage gates.

## Definition of Done

The redesign is complete only when all of the following are true:

- The old controller and stability engine are no longer in the runtime bundle.
- `LabelsBehavior` owns the runtime; `Helios` retains only the minimal public facade, export delegation, generic lifecycle events, and unavoidable narrow provider access.
- No label-specific update/reselect reason plumbing remains scattered through `Helios`.
- All label time, wakeups, and render continuation are Scheduler-owned; there is no independent raw timer/interval/RAF loop.
- Scheduled and manual rendering advance labels through equivalent lifecycle semantics.
- Candidate reduction, incumbent observation, canonical target, transition, placement, rendering, hover, and diagnostics are separately testable.
- Membership selection and screen-space tracking are separate: retained anchors follow the current camera at render cadence, while only relative placement offsets are spring-smoothed.
- Canonical entrants are prefetched and cannot reserve geometry or enter until exact-current geometry exists, except for the narrowly constrained recent active target-only bounded-position-lag placement path.
- Canonical and display-tracking sparse work use separate bounded lanes with newest-state coalescing and no history queue.
- Production reduction is GPU-first, then guarded exact CPU, then a single compatible bounded-sparse camera reprojection, then a new bounded sparse readback.
- At most one bounded sparse scene is retained; position/structure/explicit-scene/lifecycle, stale rendered metadata, or incomplete interpolation invalidates it.
- `HeliosLabelHost` is the only label module retaining a broad `Helios` reference; downstream modules consume narrow immutable/versioned providers.
- Canonical output is history- and permutation-independent under the documented quantized input contract.
- Slow pan and rotation make bounded target-directed progress whenever target coverage shows real disagreement, without full-set thrash.
- The finite liveness bound prevents permanent stickiness.
- Pair-aged disagreement prevents a fresh challenger from inheriting old forced-replacement eligibility.
- The incumbent-only moving-target deadline prevents continuously changing challenger IDs from freezing active membership.
- Proposed challengers cannot move residents; placement updates commit only with accepted membership actions, and bounded multi-blocker handoffs do not create empty clearing waves.
- Active-only bounded-lag challenger geometry cannot provide hard-invalid facts, move retained labels, clear multiple blockers, or participate in quiet settlement.
- Exact-current quiet convergence uses progressive per-identity handoffs without pointer-history replay.
- Bounded-lag active application prevents continuous-motion starvation.
- Occupancy and target coverage recover without an unbounded refill burst.
- Static post-release scenes progress only toward the newest exact target, reach bounded quiescence, and then stop changing.
- Post-release target versions do not regress and intermediate gesture targets are not replayed.
- Moving layouts produce only bounded, correctly attributed changes.
- An active hover always renders its forced label. It does not consume base budget or mutate/re-rank canonical, transition, or persistent placement state; its rectangle only transiently masks conflicting ordinary labels during rendering.
- Cold asynchronous GPU hovers render immediately from the picking-point anchor while one urgent bounded sparse observation is requested, and passive camera motion keeps the overlay live with capped repicking.
- Drag/touch/wheel gestures clear and suppress hover until a fresh unpressed pointer move; release and delayed pick/readback work cannot resurrect it.
- Function/registered label sources have explicit invalidation versions, and persistence contains only serializable product configuration.
- Figure export runs a stateless asynchronous canonical job and cannot mutate the live display transition.
- Renderer/device replacement safely disposes and recreates label GPU resources.
- Rendered interpolation, filtering, state sizing/discard, and logical viewport geometry match graph rendering.
- Index reuse across identity epochs cannot inherit label state.
- The chosen WebGL2 large-graph policy is implemented and documented: CPU streaming when positions are CPU-visible, otherwise a deterministic 4,096-ID sparse rendered-position sample with batched row-span readback and one-in-flight/one-newest-pending coalescing.
- The default 10k page passes a real headed-browser UX check.
- A twelve-second continuously held rotate drag plus short-drag, continuous-wheel, moving-layout/layout-stop, and hover traces pass tracking, rolling churn, direct-final-epoch, no-replay, and quiescence bounds on the unmodified default URL (optional `?session=0` only).
- Large WebGPU scenes use bounded GPU candidate reduction without full position duplication.
- All candidate, observation, overlay, transition, DOM, cache, diagnostic, request, and readback bounds are enforced.
- Focused and full unit/browser, performance, build, and whitespace checks are refreshed after the final runtime change rather than inferred from an older aggregate count.
