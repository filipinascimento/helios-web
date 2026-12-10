# Changes

## Unreleased

- The + and − buttons keep the current graph center fixed when zooming a panned 2D view.

- Graph cursors now follow picking, navigation, selection, and editing gestures. Set `interactionCursors` to customize the feedback or turn it off.

- Hovering or selecting nodes keeps the running GPU force layout on the same trajectory. Draw-order changes no longer rebuild its topology.

- Zoom with any editing or selection tool active. Drag empty space with an editing tool to pan in 2D or rotate in 3D.

- Draw an edge by dragging from its source node to its target. A solid ring marks the source, and the preview line snaps to the dashed ring around the current drop target.

- Use **Move nodes** beside **Pointer** to drag a node or a selection in 2D and 3D, including with editing off. Hold Alt (Option on Mac) to see a pushpin beside the pointer, then release to pin the nodes in the running layout.

- Inspect shared and mixed attribute values across selected nodes and apply a field or vector component to the selection.

- Inspect node and edge attributes. Enable editing to add nodes and edges or delete a mixed selection.
- Keep Add node or Add edge active for repeated edits in the new L-shaped toolbar. Hold Shift to remove an individual node or edge. Delete selection appears when editing a nonempty selection.
- Select visible nodes using rectangle and lasso tools in the top row. The active tool has a muted blue fill and a thin outline. Click or tap to clear selected nodes, or Shift-click to keep them.

## 0.12.1

- Set density intensity with `weight` in either `helios.density({ ... })` or the constructor’s `density` options.

- Density and color legends stay at their chosen edge when there is room below the quick controls.

- D3 colormaps accept short names such as `viridis`, `rdbu`, and `tableau10`.

## 0.12.0

- Layout workers resolve relative to the installed library when building a Vite application.

- The Mappers panel keeps the four target icons and the channel selector on one row. Hover or focus an icon for its name.

- Label outlines can switch between black and white to contrast with each label’s text color.

- Text and outlines can inherit the node fill, including its opacity, with the Node color source in Mappers → Labels.

- Map label size, weight, italic style, fill and outline from node attributes in Mappers → Labels or through `helios.labelMapper`.

- The figure preview waits for interaction to finish and refreshes at most every five seconds during an unattended layout.

- Editable 3D SVG sorts complete nodes and edges from back to front. Each edge retains its original editable geometry.

- SVG export defaults to editable geometry for small 2D networks and a rendered graph with vector overlays for larger or 3D views. Choose either mode in Data → Figure or with `svgMode`.

- Moving layouts now sample graph-wide camera bounds at the configured auto-fit interval.

- Picking and depth tracking respect discarded states, including directional selection and virtual hover. WebGPU picking uses sparse GPU storage. The app reports initialization errors and uses WebGL2 when no WebGPU adapter is available.

- Edge color, width, opacity and endpoint size now read inherited node values directly on the GPU. Adding or removing edges with the default color mapper no longer refreshes a WASM copy of every endpoint color.

- Draw and pick self-loops with `helios.edgeSelfLoops(true)`. Repeated loops share the existing endpoint binding and fan out around their node.

- Choose outgoing, incoming, or both directions when styling edges connected to selected nodes.

- Add clockwise directed curves in 2D and 3D with matching picking and target arrowheads. Select **Clockwise (directed)** or use `helios.edgeRouting('clockwise')`.

- Routed views share an incremental WASM endpoint-pair index. Topology edits schedule a redraw even in an idle view. WebGPU and WebGL2 upload changed endpoint and lane pages after sparse edits.

- Separate parallel and reciprocal edges with straight offsets or GPU-drawn curves. Set **Appearance → Edges → Parallel edges** or call `helios.edgeRouting('offset')`. Routing is off by default.

- Keep the first node as the double-click target when a layout moves it between clicks. Camera follow updates use the current target position and finish within the follow interval.

- Dashed edges and dashed arrows scale their dash length and gap with the visible stroke width when zooming in.

- Store attribute-mapped node shapes in the low byte of a 32-bit render style word. WebGPU node draws read one optional storage buffer. WebGL2 reads the same words from an integer texture.

- Map node shapes to categories or numeric ranges in **Mappers → Nodes → Shape**. Stars use 85% of their previous width and height. The other shapes use the area of the reference circle. Edge trimming uses the reference circle radius.

- Edit categorical edge decorations in a scrollable assignment table. Use ranges to assign decorations to numeric attributes.

- Map edge decoration to a relationship category or numeric style code in **Mappers → Edges → Decoration**. The mapper reuses the edge state bits for dashed shafts and arrowheads.

- Export named string constants for API choices, including arrowheads, node shapes, layouts and label modes. Generate and check the TypeScript entry from the public API during development.

- The standalone app opens a browser session by default. Embedded Helios views opt in to sessions. Only an active session with unsaved changes can ask for confirmation when leaving the page.

- Draw solid or dashed straight edges with optional target arrows. Set a global triangle, diamond, or bar head and adjust its scale separately from shaft width. The opt-in state-bit palette mixes all four styles in the same graph and reuses its edge-state resource. Request Safari’s vertex-specific WebGPU limit when the adapter supports ten storage bindings.

- Set node shape in **Mappers → Nodes → Shape**. Choose one contour or assign shapes to the categories of a node attribute.

- Hover follows nodes and edges moving under a stationary pointer. After a mouse drag or trackpad zoom, hover resumes at the resting pointer.

## 0.11.1

- Fresh views show regular labels for selected nodes. Hover labels work independently, and an explicit `auto` setting still labels nearby nodes.
- Selected nodes now grow by 20%, highlighted nodes by 10% and hovered nodes by 5%. Custom styles continue to take precedence.

## 0.11.0

- Mac trackpad pinch zoom works in 2D and 3D. Hover picks stay responsive during continuous pointer motion. Default selection colors adapt to the canvas background.
- GPU force layouts use packed adjacency from Helios Network 0.11.0. Weighted linear layouts fit devices with ten WebGPU storage bindings.
- Large graphs retain and update visible labels during camera motion. The renderer reuses density accumulation, picking resources, and WebGL attribute textures across frames.

### Support Mac trackpad pinch zoom alongside wheel zoom (2026-12-04)

- Zoom the graph with a two-finger scroll or pinch in Safari and Chrome. Trackpad pinch uses the gesture magnification in 2D and 3D, with the same camera limits as wheel zoom.

### Keep hover responsive during fast pointer motion (2026-12-04)

- Deliver completed node and edge picks while the pointer moves and sample the latest position on the next read. This fixes skipped highlights on Safari when the next pointer event arrives before WebGPU delivers the previous pixel.

### Adapt selection colors to the canvas background (2026-12-03)

- Shade selected nodes and edges on light canvases and tint them on dark canvases. Highlight and hover use subtler shades of the mapped color. Explicit state colors persist across background changes.

### WebGPU label candidate refresh (2026-12-03)

- Reset the candidate slots and output count in the GPU command stream. Tie scores retain the lowest node ID, including node zero. Write each 720-byte uniform block directly into reusable mapped staging and copy it in the same command buffer. Decode compact candidates from the mapped output before unmapping.

### Improve WebGPU picking frame pacing and device teardown (2026-12-03)

- Submit tracking uniform uploads together with their pick draws during camera motion. Preserve the full-resolution picking pipeline and persistent target bindings.
- Pack active flags, neighbor starts, and counts into one WebGPU binding so weighted linear layouts run on ten-slot devices.
- Unconfigure the WebGPU canvas and release its owned GPU device when destroying the renderer.

### Prepare GPU force adjacency in WASM (2026-12-03)

- Upload packed adjacency directly from compatible Helios Network builds for full and filtered layouts. Refresh force inputs when membership, order, or a relevant attribute changes.
- Apply cosmetic render-order changes at the next force step. Paused position publications stay stable during hover and selection promotion.
- Upload WebGL2 topology textures by row and store UMAP node mass and neighbor weights in single-channel textures.

### Reduce WebGPU layout sweep cost (2026-12-03)

- Recenter large active sets with GPU centroid and torque reductions at the end of a full or chunked sweep. Reuse bounded GPU scratch and skip torque passes when rotation damping is disabled.
- Swap the simulation position and velocity buffers after a complete sweep and preserve the buffer used for rendering, interpolation, picking, and sparse reads. Intermediate chunked updates keep publishing each processed range.
- Upload Float32 weights and node strength from their source views. WebGPU sanitizes the scalar buffer when it uploads topology, and WebGL2 uses a single-channel texture for weighted scalars.

### Experiment with GPU index/depth label candidates (2026-11-03)

- Freeze accepted implementation/evidence in `e2870f9`, tagged `label-index-depth-baseline-2026-11-03`; develop on `codex/label-index-depth-experiment`.
- Add an explicitly instantiated GPU raster/reduction backend: low-resolution integer ID and spherical-depth images, GPU spatial reduction and priority scans, then the existing compact asynchronous candidate readback. Keep normal label selection enabled by default; add no graph-sized CPU image scan or manual buffer update.
- Add real GPU fixtures for visibility, state discard, selected/highlighted admission, 2D order, interpolation and resize; add complete-module comparison tooling for the same naturally cooled graph. Add a shared-picking GPU experiment with no extra raster pass. In 54 clean native Safari 1M interaction trials, neither backend establishes smoother interaction; shared picking reduces isolated candidate-request time by 36% in its control but is not enabled. Preserve visibility/freshness limitations and the invalid counter-guard attempt in `docs/label-index-depth-experiment-results-2026-11-03.md`.

### Isolate SVG label interaction cost (2026-11-02)

- Add an interactive standalone example using the real SVG label renderer with fixed 100/120-label workloads, individual movement, identity turnover/fades, crowding, expansion and zoom/rotation. No graph instance or GPU layout is created.
- Complete 30 clean native Safari controls at 100/120 labels: combined visible motion remains near the hidden/empty callback cadence, without reproducing the large-network stutter. Preserve timings, count/geometry checks and earlier focus-interrupted attempts in `docs/safari-svg-isolation-2026-11-02.md`; investigate integration before prioritizing an SVG renderer replacement. Production source remains unchanged.

### Attribute remaining Safari label cost (2026-11-02)

- Add hierarchical synchronous CPU attribution and exact native placement capture/replay tooling on a normally cooled, stopped million-node graph. Preserve the fixed label budget and GPU graph buffers.
- Keep deferred spring/rectangle computation experimental: exact output checks pass, but the ten-trial full-scene comparison does not establish useful gains. Production source remains unchanged.
- Record visible/hidden/off controls, slower trials, validation and reproducible evidence in `docs/safari-label-attribution-2026-11-02.md`.

### Avoid redundant SVG label metadata writes (2026-11-01)

- Update each diagnostic, anchor and offset attribute only when its formatted value changes; preserve all attributes, text, styles, transforms and label policies. Add no graph-buffer upload or caller-managed update.
- Validate exact SVG output and native Safari comparisons on normally cooled 100k/1M graphs. SVG render-call CPU falls about 18–19%; whole-scene cadence differences are small and mixed across pairs, with unchanged 1M P95. This does not resolve the remaining Safari stutter.
- Keep both exact collision-audit search experiments disabled after their whole-scene comparison showed no useful gain. Preserve controls, slower cases, raw evidence and reproduction in `docs/safari-label-motion-experiments-2026-11-01.md`.

### Profile Safari labels on a fully cooled network (2026-11-01)

- Add a stopped-network profiling page that waits for the normal GPU layout cooling cycle, records its history, and verifies unchanged positions through labels-on/off, hidden-text, and component controls.
- Separate lightly instrumented zoom/rotation cadence from detailed CPU/readback diagnostics. Preserve source snapshots, individual trials, error checks, and identical final camera poses.
- Record the visibility-dependent cost on the fully laid-out million-node scene in `docs/safari-settled-label-costs-2026-11-01.md`, then distinguish it from standalone text cost using 16 controls with exactly the same 120 labels in `docs/safari-fixed-label-count-2026-11-01.md`. Layer isolation and removal of backdrop blur do not restore baseline throughput. No production renderer or adaptive policy changes in this investigation.

### Repair large-network label coverage and reduce placement stalls (2026-11-01)

- Let persistently clipped residents release occupied label slots through the existing soft replacement rules. Missing geometry remains unknown; stale samples cannot force hard exits or become current placement evidence. Preserve dwell, priority, collision checks, fades, and hover behavior.
- Consume bounded label-position readbacks directly at every automatic graph-size tier. Keep one request in flight and coalesce the next resident/canonical cohort; avoid the large-graph cache/retry round trip without CPU position uploads or graph-sized copies.
- Allow an exact stable endpoint to finish persistent local collision repair after rotation; preserve dwell, Scheduler authorization, current-position requirements and small-motion hysteresis.
- Preserve material zoom-excursion evidence until a quiet current-field adoption, so returning to the starting zoom cannot retain a narrow-view cohort indefinitely. Small zooms and rotations retain local hysteresis.
- Cache invariant slot/blocker intersections within a placement transaction and rescan appended blockers, preserving exact incumbent/slot choices. Replay captured slow Safari cases and seeded parity fixtures before whole-scene comparisons.
- Reuse the pre-commit conflict audit when membership and placement did not change, and avoid constructing unused placement targets.
- Compare native Safari before/after at 1M and 100k nodes with running/stopped layouts, wheel-handler sweeps, recovery windows, and separate native-input checks. Preserve the rejected four-frame queue experiment and measurement limits in `docs/safari-label-freshness-and-coverage-2026-11-01.md`.

### Reduce label membership work (2026-11-01)

- Replace the fixed-band replacement deadline all-pairs scan with an equivalent sorted-prefix lookup; retain legacy scoring and max-stick behavior.
- Avoid building and sorting replacement metadata before Scheduler authorization; preserve eligibility, hysteresis, and exact action/commit results.
- Preserve the existing GPU selection/tracking pipeline, label count, text, selected/highlighted priority, and update rules. Add no graph scan, position copy, upload, or application-managed buffer update.
- Add same-input CPU benchmarks, a reproducible native Safari comparison harness, and filter/color regression tests. Keep delayed-candidate reprojection, membership-state reuse, and GPU queue caps experimental: their tests exposed costs or insufficient benefit. See `docs/safari-label-optimizations-2026-11-01.md`.

### Repair labels during large running layouts (2026-10-31)

- Refresh soft retention from displayed geometry only after the existing tracking freshness window expires; preserve ordinary short-lag stability.
- Track persistent overlap and offscreen display independently of placement freshness, preserving Scheduler dwell, collision checks, crossfades, and strict hard-invalid checks.
- Reuse GPU candidate world positions to warm the bounded label tracking cache and prevent older asynchronous reads from rolling that cache backward.
- Distinguish position-source generations so switching layouts or restarting their revision counters cannot preserve an obsolete tracking cache or selection.
- Reject impossible placement groups before recursive search, reuse invariant slot/collision calculations, and avoid temporary rectangle allocations, preserving the exact feasible handoff order.
- Add deterministic regression tests, a native WebGPU million-node interaction test, and a repeatable placement benchmark. See `docs/labels-million-node-repair-2026-10-31.md` for measurements and limits.

### Reject discarded geometry in vertex shaders (2026-10-31)

- Return a clipped vertex immediately after the existing explicit discard decision for nodes and line/quad edges on WebGPU and WebGL. Preserve fragment checks, formats, bindings and APIs; add no CPU scan, buffer upload, cached geometry or caller-managed update.
- Enable only early discard. Keep the GPU geometry cache and label atomic guards disabled because their experiments did not demonstrate reliable benefits.
- Add optional idle-label capture and a same-input original/candidate shader oracle, including exact GPU label candidates, weighted rendering, density and AO. These validation tools run outside timing and are absent from production rendering.
- Record the visible-scene timing controls, two-million-node parity investigation and full browser audit in the [follow-up report](docs/early-discard-validation-2026-10-31.md). Performance gains depend on discarded geometry; the results do not establish universal speedups or behavior on other GPU families.

### Evaluate optional GPU rendering experiments (2026-10-31)

- Add isolated early-discard, GPU edge-geometry cache and label atomic-guard prototypes to the performance harness; production rendering and public API remain unchanged.
- Compare seeded workloads from 1k to 5M nodes, WebGPU/WebGL, line/quad, transparency/AO, density/labels, color/filter/position mutations and picking. Retain alternating paired runs, identical-source controls, exact source archives, invalid runs and slower cases.
- Add component label timings and exact candidate traces, optional synchronous CPU/allocation diagnostics, independent discard/color restoration and label-winner oracles, and focused browser comparisons.
- Record conditional discard gains, unresolved parity/timing limits, cache memory/binding costs and noisy label results in the [experiment report](docs/gpu-experiment-results-2026-10-31.md). Keep all three candidates experimental until their acceptance gates are met.

### Compile demanded shader variants and allow explicit prewarming (2026-10-31)

- Complete the requested steps 7–11 with sequential checkpoint comparisons; [the final report](docs/rendering-optimization-results-steps-7-11-2026-10-31.md) records the full browser audit, million-node results and remaining measurement limits.

- Select WebGL programs in the actual draw branch. Compile only the required WebGPU edge geometry, omit unused normal pipelines during weighted rendering, and request AO pipelines only for enabled contributors with geometry.
- Extend `Helios.prewarm` with explicit `edgeGeometries` for the current rendered configuration. WebGPU compiles asynchronously; WebGL compiles during the call. No speculative work runs by default, and required draws retain their full requested settings.
- Bound pending work to one coalesced, sequential job; reject invalidated jobs and compiler failures, preserve synchronous winners, and clear GPU shader caches on disposal. Keep existing storage layouts and demanded-variant retention policy.
- Test exact pixels, actual compile counts, cache reuse, rapid geometry/mode changes, async races, failures and device loss; measure first use separately from warm throughput in the [shader variant results](docs/shader-variant-optimization-results-2026-10-31.md).

### Upload sparse state ranges and share identical WebGL sources (2026-10-31)

- Record bounded logical-row metadata during existing sparse state mutations and transfer compatible ranges directly from WASM views. Keep dense mutation loops free of per-row range bookkeeping and refresh completely when version, storage, count or topology evidence is insufficient.
- Share identical node-derived edge textures by physical source/layout/version; detach independent sources safely and delete shared/owned handles once. Preserve integer formats, padding, flipped rows and pixel-store isolation.
- Require no caller dirty-range updates, graph-sized shadow arrays or additional value scans. Preserve bulk color/filter updates, selection promotion, GPU layout, picking, density, labels and advanced rendering.
- Add forced-full-refresh pixel oracles, memory-growth/range/ownership tests, sparse/dense million-node comparisons and upload counters. Preserve the rejected dense CPU regression and all timing exclusions in the [attribute upload results](docs/attribute-upload-optimization-results-2026-10-31.md).

### Specialize visible 2D node shaders (2026-10-31)

- Key node programs/pipelines by camera mode and remove unused sphere-depth calculations and world-space varyings from the 2D path. Retain 3D depth, circular coverage, outlines, shading, semantic scaling, and GPU state handling.
- Evaluate WebGL outline membership before fill lighting. Keep exact formulas and precision; add no CPU geometry, frame-wide light calculation, or approximate arithmetic.
- Compare retained pixels against the original dynamic shaders across sizes, outlines, shading, selection, zoom, and repeated 2D/3D transitions; add node-only GPU timers and shaded/integrated 2D workloads.

- Record 152 benchmark runs and the inconclusive large WebGL capacity recheck in the [2D shader results](docs/node-2d-optimization-results-2026-10-31.md).

### Make the WebGPU AO prepass depth-only (2026-10-31)

- Remove its unused full-resolution color target and color writes. Dedicated fragments retain exact circular coverage, spherical node depth, edge discard behavior, and existing GPU geometry/state inputs.
- Preserve both AO modes, quality levels, contributor selection, filtering, weighted transparency, labels/density, and export paths; add no CPU geometry, scan, or buffer-maintenance work.
- Add exact depth/final-pixel comparison against the previous color-writing path across 48 configurations, allocation/lifecycle tests, and separate benchmark-only AO pass timers.
- Record baseline comparisons, source-identical controls, 2M-node capacity coverage, and memory calculations in the [AO depth results](docs/ao-depth-optimization-results-2026-10-31.md).

### Retain WebGPU picking resources and batch pixel readbacks (2026-10-31)

- Retain tracker uniform buffers/staging arrays and cache bindings by actual device, layout, and storage identity. Preserve the existing uniform contents and GPU tracking geometry.
- Copy requested node/edge IDs and depths together before awaiting, then map once. Reuse up to four small idle staging buffers; concurrent overflow and larger image reads use transient storage without dropping requests.
- Capture decoding metadata at request time and reject results from replaced trackers. Preserve pointer/camera freshness checks and continuous-layout hover behavior. Keep click completion independent of hover coalescing.
- Add exact native-GPU picking comparisons for integer attributes, filters, resize/DPR, 2D/3D and overlapping requests, plus lifecycle and stale-hover tests. Extend the paired performance environment with scripted picking latency and allocation/upload counters.
- Record paired measurements through 2M nodes/4M edges, source-identical controls, and inherited full-suite failures in the [picking results](docs/picking-optimization-results-2026-10-31.md).

### Reuse accumulated color alpha for weighted transparency (2026-10-31)

- Remove the duplicate weighted-edge attachment on WebGPU and WebGL; keep the unclamped weight in RGBA16F alpha and sample it with accumulated RGB during resolve. Preserve blend, shading, tonemap, depth, and final-alpha formulas.
- Delete the associated allocation, attachment write, clear, binding, sampler lookup, and cleanup. Add no CPU pixel buffers, graph loops, readbacks, or per-frame data updates. Preserve the logical weight diagnostic as an explicitly marked alias of color alpha.
- Add real-GPU numeric comparisons with independent dual-target accumulation, public filter/color mutation and restoration checks, all weighted modes with line/quad geometry in 2D/3D, lifecycle tests, and resize/export integration.
- Extend the benchmark harness with optional GPU pass timers and dynamic color/filter cases; instrumentation is outside the library.
- Record exact retained-target image comparisons, paired measurements, and existing full-suite/MSAA limitations in the [weighted-alpha results](docs/weighted-transparency-alpha-results-2026-10-31.md).

### Retain WebGL graph attribute texture storage (2026-10-22)

- Reuse compatible graph attribute texture storage across data revisions and upload complete rows directly from the current source view. Padding uses bounded row scratch rather than copying the whole graph.
- Preserve texture dimensions/formats, integer channels, zero padding, flipped row order, and pixel-store state; refresh unknown revisions and replaced textures/views. Cache device limits for each context lifetime.
- Add numeric and real-WebGL upload oracles, plus CPU-backed position-update benchmarks compared with the preceding accepted density stage. GPU layout continues to supply its existing GPU resources.
- Record short and longer-window 1M timing comparisons, 2M-node/4M-edge capacity checks, label-image controls, and baseline failure audits in [the measured results](docs/webgl-texture-retention-results-2026-10-22.md). The full browser matrix remains nonzero; no universal image-parity or GPU-time claim is made.

### Reuse density accumulation for style changes (2026-10-22)

- Retain existing GPU density accumulation textures across colormap, topography, display-range, and other composite-only edits on WebGPU and WebGL. Composite passes still run with current settings.
- Invalidate by weight revision, projection values, position revision/storage, bandwidth, logical viewport, target dimensions/resources, and shader bindings. Same-buffer GPU delegate updates redraw; unknown revisions and active interpolation do not reuse splats.
- Add forced-redraw image comparisons, invalidation regressions, and fixed-camera style benchmarks for difference, log-ratio, and integrated advanced rendering. The comparison baseline is the previously accepted optimization (`51c09a6`).

### Reuse density weights across camera and position updates (2026-10-20)

- Cache normalized difference/log-ratio weights by network, active-index order/storage, property and state revisions, comparison settings, and degree topology. Unknown revisions recompute; fresh WASM views are acquired per frame without retaining old heaps.
- Use existing stable active-index buffers instead of copying them to density scratch storage each frame. Keep accumulation and compositing on the GPU; camera/layout changes still redraw splats. Degree buffers address sparse IDs using base capacity and refresh for unknown topology revisions.
- Upload weights only when their data revision or GPU storage changes, on both WebGPU and WebGL. Reuse WebGL weight texture storage for same-sized updates.
- Add numeric/cache regression tests, browser checks for mutations/filtering/order/export and running GPU layout, and benchmark counters plus separate property/focus mutation workloads.

### Reuse WebGPU postprocess bindings (2026-10-19)

- Reuse owned texture views and bind groups in weighted-edge resolve, ambient occlusion, and both density modes. Cache by actual GPU resources, layout, and device, with at most two entries per pass role to support alternating GPU layout buffers.
- Preserve uniform and weight uploads, rendering passes, shader calculations, label behavior, and quality settings. Rebuild bindings when resources change and release cache references on teardown.
- Add native WebGPU resize/mode/quality/export regression coverage and texture-view counts to the comparison harness.
- Record [measured allocation savings and validation](docs/rendering-optimization-results-2026-10-19.md), including 2M-node/4M-edge checks, image controls, and baseline test failures. Small-scene timing did not establish a CPU or frame-rate gain.

### Rendering resource identity correctness (2026-10-19)

- Track backing-buffer identity weakly in WebGPU and WebGL upload caches, so equal-sized buffer replacements and WASM memory growth refresh GPU data without retaining old heaps.
- Refresh unversioned uploads and empty-to-nonempty transitions; use partial WebGPU writes only when the backing storage and mapping remain unchanged.

### Rendering optimization plan and comparison environment (2026-10-19)

- Add a detailed implementation sequence and feature-preservation gates covering shaders, uploads, density, picking, AO, labels, and GPU geometry.
- Add `npm run perf:compare` for sequential, seeded baseline/candidate comparisons with source snapshots, hardware/configuration evidence, raw timings, screenshots, and explicit failure reporting. Include 10k smoke, 100k/1M/2M scale, and optional 5M capacity workloads. Production rendering is unchanged.

### Rendering optimization review (2026-10-19)

- Document ten optimization candidates and three geometry/label experiments with current source locations, feature-preservation constraints, and a benchmark and validation plan. No runtime behavior changes.

### Continuous legend colormap fidelity (2026-09-30)

- Sample the complete colormap for native SVG legends instead of interpolating only three diverging or six sequential colors. Preserve the exact neutral midpoint, including black-centered dark-theme ramps.
- Add a browser regression that rasterizes the actual legend gradients and checks intermediate colors against the native interpolator for Prinsenvlag, Iceburn, and NeonBurst.

### Split hover transition events (2026-09-10)

- Add `node:hover:in`, `node:hover:out`, `edge:hover:in`, and `edge:hover:out`, exposed through matching `EVENTS` constants. Preserve the existing combined hover events and their `detail.state` payloads for backward compatibility.
- Emit split exit events for ordinary pointer transitions and programmatic hover resets, with the same index, coordinates, depth, and reset reason as the combined event.

### Multiline label wrapping repair (2026-09-08)

- Enforce the per-row character limit for long words and identifiers, preserve explicit newlines, and ellipsize only when the row budget is exceeded. Keep emoji and combining sequences intact, with a fast path for short labels that already fit.
- Re-measure retained labels from their original source text when limits change, so expanding the limit restores previously shortened text. Verify actual 2D/3D WS UI controls at two characters per row and live hover updates, plus word/newline/Unicode unit cases.

### Independent label state styles (2026-09-08)

- Add inheritable `hoverStyle`, `selectedStyle` and `highlightedStyle` label overrides. The library defaults hovered and selected labels to bold and +2pt, and highlighted labels to bold at the original size. Hover, selected and highlighted styles are independent and do not stack.
- Support live customization, per-attribute removal with null, whole-style clearing, and serialized restoration. Measure the resolved size/weight for placement, include weight in text-metric cache keys, and clear obsolete per-label SVG paint when returning to the original style.

### Selected and highlighted label priority (2026-09-08)

- Prefer selected nodes over highlighted nodes over ordinary nodes, independently of state size styling, in CPU and WebGPU candidate ranking. Reuse existing node-state buffers and packed priority bands; keep projection, collision, budget and elapsed Scheduler transition rules.
- Track persistent node-state revisions and refresh resident priorities so selection/highlight changes take effect in a stationary view. Add real 2D/3D WS budget-contention tests covering promotion, demotion and nodes with both state bits.

### Selected-only label eligibility (2026-09-08)

- Apply the selection restriction to existing residents as well as new candidates, so switching to Selected Only and deselecting nodes cannot preserve ordinary labels through stability hysteresis. Check tracked IDs against the authoritative selection set without scanning or copying the full selection.
- Add 2D/3D real Watts–Strogatz dropdown, selection and running-layout interaction regressions, plus tests for hard exclusions without a Scheduler deadline and selected residents beyond the candidate prefix. Document the existing priority behavior and independent hover overlay.

### Hover follows the node center (2026-09-08)

- Prefer the projected node center over the initial pointer-entry pixel, including during asynchronous moving-layout tracking. Remove the 64-pixel pointer-distance veto that could pin hover labels on large nodes. Keep the picking point only while no projected position is available, and reject camera-clipped centers.
- Add real 2D/3D Watts–Strogatz tests entering and crossing a large node from opposite sides, plus regressions for lagged layout samples, cold readback completion and missing coordinates.

### Centered label placement (2026-09-08)

- Prefer horizontally centered labels above/below nodes before side or diagonal collision-avoidance positions. The previous default placement list began at upper-right and had no centered slots, even though SVG text used middle alignment.
- Verify variable-width centered placement and actual SVG text centering in the 2D/3D WS browser margin tests.

### Hover label margins after resize (2026-09-08)

- Keep the live camera viewport while replaying animated camera and auto-fit/follow poses. Replaying captured dimensions after a window/panel resize could clamp hover labels hundreds of pixels away from correctly picked nodes.
- Add six 2D/3D camera regressions and real 10k-node Watts–Strogatz browser checks for resize during running layout followed by exact hover hits at all four margins. Preserve explicit camera-pose application and label membership policy.

### Running-layout label region and overlap repair (2026-09-08)

- Preserve continuous overlap evidence while a label pair moves across the screen. After local slot repair and sustained significant overlap, make an obsolete resident eligible for a Scheduler-authorized, collision-checked replacement. Cancel that additional eligibility when layout/manual interaction ends; programmatic fit keeps its canonical adoption path.
- Add a real 10k-node Watts–Strogatz rotation regression measuring visible text intersections and current-target coverage while layout stays running, including the held-pointer interval. Preserve reappearance, spatial continuity, elapsed authorization and post-release checks while removing the former blanket ban on collision-driven replacements.

### Adaptive label geometry tracking (2026-09-08)

- Refresh sparse moving-layout positions at 8 ms for up to 4,096 active nodes, 16 ms for up to 32,768, and 33 ms above that. Small and medium WebGPU scenes use fresh asynchronous reads; the bounded large-graph path and elapsed Scheduler membership policy remain intact.
- Preserve completed resident position reads when another read finishes before the next render, with structural-token validation and bounded cache storage. Add cadence, scene-replacement, completion-order, and native 2D/3D Watts–Strogatz regression tests.

### Label interaction audit (2026-09-08)

- Distinguish on-screen label reappearances from offscreen SVG safety culling in the tiny-rotation browser audit, retaining both measurements in its trace. Attach before/after membership diagnostics to the 2D hover check. Record remaining dense-region overlap and an intermittent hover membership change in `docs/labels-interaction-audit-2026-09-08.md`.

### Random-position menu repair (2026-09-08)

- Preserve the requested position source across synchronous layout-panel refreshes. Selecting random positions while layout is running previously applied the old current-position buffer instead. Add real Watts–Strogatz menu tests for repeated random seeds in 2D/3D, running/stopped, on native WebGPU and WebGL, including GPU coordinate readback.

### Label resize and layout tracking repair (2026-09-08)

- Keep resident display anchors on the newest sampled world position projected through the current camera when placement evidence ages out. Cache the actual last displayed anchor instead of falling back to an old placement rectangle. Placement and membership freshness rules remain unchanged.
- Reject camera-plane and near/far clipping violations in base SVG tracking and CPU/GPU candidate selection. Preserve explicit invalid camera-plane observations, and prevent an old hover hit from overriding clip rejection after camera/layout changes.
- Fade visually suppressed residents back in after Scheduler authorization instead of restoring full opacity abruptly. Add real Watts–Strogatz 2D/3D window/panel resize and running-layout audits against actual SVG anchors, with failing-before evidence and native WebGPU/WebGL verification.

### Label interaction review (2026-09-07)

- Allow Scheduler-authorized label handoffs during camera gestures and running layout. Remove the pointer lock and automatic age-based weakening of priority hysteresis; balanced labels require a sustained improvement of more than two feature bands. Large scale changes may adopt a new field during input, while rotation uses local handoffs without a release-triggered population wave.
- Release fully offscreen label slots beyond a 64 CSS-pixel buffer around label bounds, using only exact-current projections. Large 2D pans fill newly visible areas while the pointer remains held; stale layout samples cannot remove residents.
- Size bounded cooldown history from the candidate-evidence pool and elapsed admission/cooldown durations, preventing rapid layout sweeps from evicting still-live cooldowns. Prune chronological expiry prefixes without rescanning the whole history per exit.
- Require an exact-current scene snapshot before adopting a complete label field, preventing a fit transition from consuming an intermediate camera target.
- Enable the existing identity-preserving conflict-slot repair in the default fixed-margin path.
- Retire already-exiting labels immediately on hard disappearance without recording a duplicate membership exit or restarting their cooldown.
- Preserve the current picker and hit when toggling only hover-label options; update picking only if the hover-tracking requirement actually changes.
- Schedule the finite recent-camera deadline even when the final render occurs just before it, and preserve stable-mismatch classification on geometry-only frames and for young immaterial candidates. Static endpoints settle without another pointer nudge.
- Reuse owned immutable priority weights and reject uncompetitive tile offers before allocating candidate heaps. Numeric tile lookup avoids per-node string keys while preserving deterministic reduction output.
- Extend real Watts–Strogatz interaction coverage to 2D fine zoom, pan, active layout, hover isolation, and mode switching. Require actual changes during continuous rotation and measure node movement when assessing a rapidly rearranging layout.


## Unreleased

- Export named string constants for API choices, including arrowheads, node shapes, layouts and label modes. Generate and check the TypeScript entry from the public API during development.

- Choose a circle, square, diamond, triangle, cross, star or Y for nodes in the appearance panel or with `helios.nodeShape()`. Choose **Mixed (by node ID)** to use all seven shapes in one network. Picking, depth and figure export use the same contours.

- Remove the remaining motion/render-driven membership shortcuts from the label system. A fresh challenger can no longer inherit an incumbent's age, no action may commit before its own elapsed eligibility deadline, and every replacement must satisfy challenger dwell plus incumbent minimum lifetime. Render/layout frames only update positions, invalidate/reset stale spatial evidence, or report hard disappearance; they cannot authorize soft target-shortfall exits, bypass dwell during a large gesture, or make a different identity visible to repair overlap. Persistent conflicts now request identity-preserving one-shot reflow only. Finite material deadlines remain scheduled even when a challenger is recorded as hysteresis-held, while a genuinely immaterial fixed-margin mismatch becomes explicitly stable; Scheduler time—not a later pointer or frame—resumes real pending work. Balanced ordinary handoffs use the same six-band material margin as Stable. A proven material endpoint waits for its youngest challenger deadline, then uses the already collision-solved exact target as geometry authority and commits replacements plus true-surplus exits in one transaction. Strengthen the real-WS gates with premature-eligibility and time-cohort audits plus exact continuous-rotation/layout-rotation flicker bounds. The reproduced 12-second WebGPU failure fell from 1,029 membership changes and 301 flicker cycles to seven vacancy fills, zero replacements, and zero flicker cycles; active layout-plus-rotation membership churn fell to zero, and the 94-edge double-click-fit endpoint now commits at one Scheduler timestamp.
- Keep a native 72 CSS-pixel whole-WS wheel zoom inside ordinary per-identity spatial hysteresis instead of treating roughly 10% apparent-scale movement as a full-field endpoint transaction. Material canonical adoption now requires 180 CSS pixels of accumulated scale displacement; a settled sub-material endpoint rebases its spatial anchor so repeated fine adjustments cannot accumulate toward a surprise release swap. A no-deadline target/display mismatch is explicitly quiescent until new spatial evidence arrives. All timing remains on the Helios Scheduler, with no tick count, FIFO, or global action rate. Add the exact WebGPU/fallback release regression and retain large zoom/double-click endpoint convergence.
- Validate the complete real-WS label interaction matrix on an explicitly enforced headed WebGPU renderer/reducer as well as the ordinary Chromium path. Ordinary conflict reflow no longer forces retained labels onto every freshly selected canonical slot, so faster exact GPU target delivery cannot bypass per-identity slot dwell/cooldown. Camera motion, material gestures, running layout, and transient canonical-count dips never authorize a soft target-shortfall removal; a still-viable resident leaves only through a properly eligible challenger handoff or hard invalidity. Add direct regressions for both policies and an opt-in full-matrix WebGPU project switch.
- Treat a large perspective zoom or programmatic fit as one accumulated spatial view change after the camera becomes quiet. Camera-transition generations prevent intermediate animation poses from consuming the final endpoint decision; camera-stability and wheel-idle adoption use exact Helios Scheduler deadlines. Small view changes remain inside the existing per-identity hysteresis dead band, while a material endpoint adopts its newest independently placeable canonical delta as one cohort, without a target queue, per-frame quota, or product rate. Running layout advances its material anchor progressively so stopping cannot release a field-sized backlog. Preserve the configured re-entry cooldown after reliable behind-camera and well-outside-viewport exits except for a proven final-pose canonical adoption. The real-WS regressions keep rotation progressive, hold running-layout zoom membership stable, and prove that stopped-layout zoom-out and native empty-background double-click fit both settle without another camera nudge.
- Add an internal, non-persisted label experiment harness with immutable source/result snapshots, same-build A/B execution, raw bounded interaction traces, comparison reports, seeded fixtures, optional host-clock stage timings, Scheduler-time temporal metrics, per-action deadline telemetry, and 30/60/144/irregular fake-Scheduler replay. Experimental CPU and eligibility variants remain off by default until their promotion gates pass.
- Normalize ordinary and hover label placement around one finite 0-32 CSS-pixel gap contract and preserve the effective gap through alternative placement. Production slot changes are discrete rather than spring-animated, removing inconsistent fallback gaps, unbounded programmatic offsets, and label-only residual drift after quiescence.

- Replace the rejected `SvgLabelController` / `LabelStabilityEngine` runtime with a behavior-owned modular `LabelSystem`. `HeliosLabelHost` provides the only broad Helios adapter; scene snapshots, candidate reduction, tracked incumbent observation, canonical selection, transition, placement, passive SVG rendering, hover, and diagnostics are separately testable.
- Recompute a history-independent canonical target from current rendered scene state using quantized deterministic ranking, stable-ID tie breaking, overlapping screen grids, and a bounded global reservoir. Active membership transitions apply finite per-identity hysteresis, dwell/lifetime policy, and paired handoffs independently from canonical selection. The production path has no global actions-per-tick, replacements-per-second, or FIFO-drain governor: change volume follows the evaluated spatial/priority delta, so large movement can change many labels while small movement remains stable. Larger/closer persistent candidates use current rendered feature bands and can win without coupling the decision to render or layout tick counts.
- Add a backend-neutral graph label-resource contract for active IDs, target/source positions and interpolation, size/outline/state visuals, camera geometry, and resource generations. Target selection probes WebGPU first, then a size-guarded exact CPU/WASM scan, then one reusable bounded sparse scene before starting a new sparse readback. Automatic mode skips the synchronous full CPU scan above 65,536 active nodes and uses the deterministic 4,096-ID sparse route, so million-node WebGL/CPU fallback cannot rescan the full graph at target cadence. The sparse scene is reprojected for camera-only changes and invalidated by position/structural/explicit-scene/lifecycle or incomplete-interpolation changes; no full JavaScript position copy is retained. Category dictionaries are cached by network, schema, and attribute version rather than rebuilt on every target refresh.
- Allow recently completed, structurally exact sparse geometry with a current camera/viewport and bounded position lag to admit target-only challengers during continuous active layout motion. This liveness exception is age-bounded and cannot drive quiet convergence, hard-invalid facts, retained-label relocation, atomic multi-blocker handoff, or blocker-clearing fallback. Projection-derived hard-invalid exits now require a current resident position generation, preventing stale layout samples from making valid labels disappear.
- Move all label time and wakeups to the Helios Scheduler. Render/camera/layout frames refresh positions, invalidate stale evidence, reset spatial clocks after movement, and may report hard disappearance, but they do not mature or authorize membership. Candidate absence starts only when an evaluated canonical target omits the identity: a long gap between evaluations cannot fabricate an omission, and brief real omissions retain a bounded elapsed-time grace window. The production spatial-delta service admits every independently ready spatially justified action in the current evaluation; it does not accumulate tokens, enqueue targets, or drain a fixed number of labels after interaction stops. Persistent-pair liveness is independent of whether an asynchronous target happened to match the latest layout generation, preventing active progress from freezing and then releasing a backlog on stop. The transition manager publishes every finite dwell, lifetime, fade, re-entry, conflict, or placement deadline—even for a currently held material challenger—and `LabelSystem` schedules it so a released static 3D view settles without another pointer nudge. Exact-current quiet wakes reuse bounded cached positions and update only the label layer; changed camera/layout/input versions invalidate that cache and request the normal render path. Persistent conflicts request identity-preserving reflow rather than membership exits, and placement-rejected challengers do not create a vacancy-retry drain. No raw timer, interval, independent RAF, or queued gesture-history drain remains.
- Separate membership transition from placement feasibility and preserve prior slots while valid with distinct entry/retention collision clearances. Hover labels are a forced sparse overlay: an active node hover always renders one label after the ordinary labels, never consumes the base budget or mutates/re-ranks canonical or transition membership, and transiently reserves its screen rectangle by suppressing conflicting ordinary labels only for that render. A cold or newly re-entered stale asynchronous GPU position uses the picking-point anchor immediately while one urgent bounded sparse observation is requested, and passive camera motion keeps the hovered label live. SVG text elements are identity-owned and are never recycled across graph nodes, so even external CSS/SVG transitions cannot carry an old label transform to a different node; a replacement still renders in the same frame with a fresh element. Generation checks discard stale in-flight picks after pointer or camera invalidation so an old result cannot resurrect a cleared hover; silent/programmatic hover clears are forwarded directly to the overlay owner so restore/reset cannot strand it.
- Rank labels from current rendered node radius and perspective depth, so larger projected nodes and otherwise-equal closer nodes win deterministically. Reject stale remote anchors at SVG reconciliation, hold only the last bounded resident rectangle when a current projection is unavailable, and suppress coordinates beyond one viewport excursion.
- Add a real default-WS browser interaction matrix covering twelve-second rotation, large held/reversed drags with pauses, intermittent bursts, shift-pan, wheel zoom, zoom reversals, running-layout stop, rendered size/depth priority, and hover isolation. The matrix asserts autonomous post-release convergence, time-progressive epochs, consecutive-set Jaccard continuity with explicit A-to-B-to-A population-alternation detection, zero cross-identity DOM reuse, zero slot-offset animation, finite/bounded anchors and offsets, exact transform contracts, and no frozen retained-label tracking intervals.
- Separate visible-label tracking from membership cadence: bounded cached world positions are projected once with the newest camera on every render frame, residents have cache priority over canonical warmups, canonical and display reads use independent newest-only sparse lanes, and no gesture-target history can delay anchor following or replay after release. Camera-only frames use a resident-only tracking fast path even while the forced hover overlay is active, paying only for its one text lookup and the bounded render mask; no-action transition frames bypass collision solving, projection scratch and static SVG paint/text state are reused, and rejected challengers cannot move incumbents speculatively. Drag/touch/wheel gestures clear and suppress hover until a fresh unpressed pointer move, while passive/programmatic camera motion preserves the active overlay and uses capped repicking.
- Add capped diagnostics for reduction counts, target coverage, occupancy, churn, transition/placement decisions, asynchronous freshness, stale drops, and resource bounds. A bounded subset is mirrored to `.helios-label-layer` `data-label-*` fields for headed-browser traces.
- Keep material-only hysteresis materially bounded for its full lifetime: elapsed time no longer erodes the feature-band margin, and canonical absence immediately breaks challenger dwell continuity. Persistent overlap evidence is per pair and resets whenever its rectangles materially move, with no gesture-size exception. A persistent conflict gets at most one local retained-slot reflow of the same identities and cannot start an identity-replacement cascade. A blocked challenger retains its incumbent instead of creating an exit-then-vacancy-fill sequence. Conflict persistence deadlines are published through the Helios Scheduler and participate in quiescence, so reflow happens during motion or autonomously at the endpoint instead of waiting for another input event. Active placement honors conflict-specific retained-slot reflow and retains bounded geometry for display-only residents.
- Read bounded incumbent positions synchronously from the current WebGL rendered-position resource when it is already available. The exact same-frame result supersedes obsolete asynchronous sparse work, reducing active-layout anchor lag without copying the graph-scale position buffer.
- Make quiescence diagnostics enumerate their concrete blockers and count a target-only identity inside elapsed re-entry cooldown as a stable mismatch when no action is pending. This removes an intermittent false-unsettled state after reversal/burst interactions without inventing a render tick or membership action.
- Publish conflict persistence and reflow deadlines through the Helios Scheduler so identity-preserving repair happens during motion or autonomously at the endpoint instead of waiting for another input event. Active placement honors conflict-specific retained-slot reflow and bounded display-only resident geometry without converting transient canonical-count shortfalls into membership exits.
- Read bounded incumbent positions synchronously from the current WebGL rendered-position resource when it is already available. The exact same-frame result supersedes obsolete asynchronous sparse work, reducing active-layout anchor lag without copying the graph-scale position buffer.
- Route figure export through an asynchronous stateless canonical render job so export cannot mutate the live transition, placement, token, or Scheduler state.
- Make the public migration intentionally breaking: `helios.labels()` accepts product-level `mode`, `maxVisible`, `minScreenRadiusPx`, `stability`, and `responsiveness` options; `helios.setLabels()` and obsolete fine-grained controller/reason-based reselection knobs are removed without a compatibility adapter.
