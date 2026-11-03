# Helios rendering optimization implementation plan

## Objective and fixed baseline

Reduce rendering cost while preserving the current visual, interaction, and data contracts. Keep per-node and per-edge processing on the GPU where it already runs there. Remove unnecessary CPU work, GPU work, memory traffic, allocations, and synchronization. A lower GPU utilization percentage can be a success if the same output takes less time; maximizing utilization itself is not the objective.

Checkpoint: `4ea4d49d811ef8ab78b5211b64fd5a223c9ec0bc`, on `main`, includes the existing hover-event and continuous-legend changes, their tests, and the source audit. Development branch: `codex/rendering-optimizations`. The checkpoint passed 921 unit tests, the library build, and the focused real-hover and continuous-legend browser tests before branching.

This plan elaborates the [source-backed review](./rendering-optimization-review-2026-10-19.md). Candidate numbers below refer to that review. Implementation proceeds in separate commits; see the progress record below for completed work and measured evidence.

## Implementation progress

- Step 0: checkpoint and comparison environment committed in `4ea4d49` and `bf9d845`.
- Step 2: backing-buffer identity, WASM growth, subview, empty-transition, unversioned-data, and partial-upload correctness implemented in `16387ea`; 932 unit tests passed at that commit.
- Step 3: bounded binding/view reuse implemented in `6c872b1` for weighted resolve, AO, and both density modes. The harness now counts texture views as well as bind groups. Validation and measured results are recorded in [the first implementation report](./rendering-optimization-results-2026-10-19.md).
- Step 1 remains partially complete. The harness now measures weighted accumulation/resolve GPU time on both backends, records owned weighted attachment formats/extents, and exercises public color/filter mutations. The harness also measures scripted pick request/readback latency, node/main pass time and AO passes. Full scheduler traces, measured memory high-water tracking and dynamic layout throughput benchmarks remain pending. No shader throughput claim is inferred from CPU or allocation measurements.
- Step 4: weight/data revision caching implemented through `f2b1836`, with results committed in `51c09a6`. Splat reuse for style-only renders is implemented through `08e76fd` and accepted against `51c09a6`; [124 benchmark runs and the correctness audit](./density-splat-results-2026-10-22.md) include exact images on 62 pairs. Step 5 retains WebGL graph attribute texture storage through `b2e4e24`, compared against `d9ab43b`; [its measured results and compatibility limits](./webgl-texture-retention-results-2026-10-22.md) include 1M updates and 2M-node/4M-edge integration.
- Step 6: weighted transparency reuses accumulated color alpha on WebGL and WebGPU, compared against the preceding accepted `045d443` source. The [results and compatibility audit](./weighted-transparency-alpha-results-2026-10-31.md) document the single attachment, GPU-only weight calculation, exact output checks, color/filter mutations, and measurements through 2M nodes/4M edges. Steps 7–11 are implemented and evaluated below. Step 12A early discard is now enabled after the [follow-up validation](early-discard-validation-2026-10-31.md); the geometry cache and label atomic guards remain disabled.
- Step 7: picking resource/readback reuse committed in `ed64831`; see [picking results](picking-optimization-results-2026-10-31.md) for exact concurrent picking, allocation reductions, latency measurements and inherited full-suite failures.
- Step 8: depth-only WebGPU AO committed in `0efe1ec`; see [AO results](ao-depth-optimization-results-2026-10-31.md) for 48 exact configurations, storage savings and paired pass timings.
- Step 9: exact 2D specialization committed in `681363b`; see [2D results](node-2d-optimization-results-2026-10-31.md) for 152 runs, million-node gains and inconclusive large WebGL capacity timing.
- Step 10: automatic state ranges and identical WebGL sources committed in `d825c3d`; see [attribute upload results](attribute-upload-optimization-results-2026-10-31.md) for exact images, transfer savings and the corrected dense CPU regression.
- Step 11: needed-only compilation and explicit geometry preparation are implemented; 994 unit tests, build and focused native/WebGL checks pass. [292 benchmark runs](shader-variant-optimization-results-2026-10-31.md) establish startup compilation savings and document first-switch tradeoffs, uncertain warm weighted timings and label-placement variation. [Final full matrices and baseline audits](rendering-optimization-results-steps-7-11-2026-10-31.md) retain the inherited failures; the suite is not entirely green.
- Step 13 gates are exercised for each stage; baseline failures and timing-sensitive tests remain documented. No stage reduces feature settings or moves graph calculations from the GPU to the CPU.

The [November 2 Safari attribution experiment](safari-label-attribution-2026-11-02.md) leaves deferred placement geometry disabled after a failed stopped-1M interaction comparison. Follow-up [SVG-only controls](safari-svg-isolation-2026-11-02.md) complete 30 native Safari trials at 100/120 labels without reproducing the large-network slowdown. Investigate graph/label integration and scheduling before prioritizing a GPU text rewrite; no new application optimization was accepted.

The proposed [GPU index/depth label experiment](label-index-depth-experiment-plan-2026-11-02.md) starts with graph-plus-SVG replay attribution, then tests an opt-in GPU visibility/reduction backend against the existing compute selector. It preserves the 120-label budget, separates current-camera attachment from asynchronous discovery, and requires matched cooled-1M Safari comparisons before acceptance. This is a plan, not an enabled optimization or a demonstrated speedup.

Each accepted optimization becomes the baseline of the next comparison. Preserve
the original `4ea4d49` checkpoint for periodic cumulative comparisons. A candidate
with unresolved new regressions does not become the next baseline merely because
it is faster.

Measured outcomes include 92.7% fewer bind groups and 88.7% fewer texture views in the combined 10k scene, with identical warm upload bytes. Step 6 removes one weighted color target: nominal weighted color-target storage falls 50% on WebGL and 20% on WebGPU, without a new CPU weight-update path. Its paired application timings do not establish a general frame-rate improvement or regression. Checks through 2M nodes/4M edges passed; the dense advanced case remains slow. Treat each report's validation limits as part of the baseline for subsequent work.

## Invariants for every change

1. Preserve graph membership, full IDs, draw-order semantics, selected/highlighted/hovered priority, discard states, edge endpoints, interpolation, widths, gradients, trim, outlines, and spherical depth.
2. Preserve density weighting, comparison/normalization, state focus, topography, color domains, bandwidth, and export scaling.
3. Preserve label text, budget, priorities, tie-breaking, collision behavior, temporal continuity, and bounded GPU readback. “Fewer labels” or a longer response interval is not a free optimization.
4. Preserve advanced rendering: 2D/3D, projections, shading, supported MSAA modes, all transparency modes, AO contributors/modes/quality, resize, and figure export.
5. Preserve WebGPU and WebGL2. A WebGPU-specific improvement must leave WebGL2 functional; do not require a new CPU per-node pass to emulate it.
6. Do not introduce CPU culling, CPU geometry expansion, per-frame JS copies of graph-sized arrays, or synchronous GPU readback in normal rendering. Existing CPU-backed inputs remain supported.
7. Small CPU revision comparisons, resource lookups, scalar calculations, and uniform writes are allowed. They should replace repeated work and should remain independent of graph size where possible.
8. Keep WASM allocation before view acquisition. Reacquire views inside `withBufferAccess`; do not cache WASM TypedArrays across potential memory growth.
9. Do not count reduced resolution, lower AO quality, edge sampling, simplified transparency, reduced label coverage, reduced layout frequency, or automatic feature disabling as equivalent-output wins.
10. Unknown versions require correct refresh behavior. “Same length” does not establish identical contents; failure or device unavailability does not establish a performance improvement.

## Execution sequence and commit boundaries

| Step | Deliverable | Depends on | Primary success signal |
| --- | --- | --- | --- |
| 0 | Checkpoint, branch, reproducible comparison environment | Existing work | Both revisions execute the same contract |
| 1 | Instrumentation and broader workload coverage | 0 | Timers/counters distinguish CPU, GPU, uploads, and waits |
| 2 | Resource identity correctness and lifetime tests | 0 | No stale resource reuse after memory growth/replacement |
| 3 | Postprocess view/bind-group reuse | 1, 2 | Stable resource identities; fewer warm-frame allocations |
| 4 | Density revision separation | 1, 2 | Camera motion causes zero weight reconstruction/upload |
| 5 | WebGL texture-storage retention | 1, 2 | Updates use subimages; unchanged capacity retains storage |
| 6 | Weighted-transparency attachment reduction | 1 | Equivalent resolve output; one fewer accumulation attachment |
| 7 | Picking uniforms and readback pooling | 1, 2 | Lower latency/allocation count with exact current results |
| 8 | WebGPU AO depth-only prepass | 1, 3 | Equivalent depth/AO; less attachment/shading cost |
| 9 | 2D node specialization and exact arithmetic reuse | 1, 8 | Smaller shader work with unchanged coverage/state/depth |
| 10 | Reliable dirty spans and identical-source sharing | 2, 5 | Upload bytes track changed data |
| 11 | Needed-only compilation and bounded prewarming | 1, 9 | Lower first-use stalls with atomic mode transitions |
| 12 | Optional GPU geometry/label experiments | Evidence from 1–11 | Total frame improvement exceeds added passes/memory |
| 13 | Full compatibility and performance sign-off | Each retained change | Repeatable gains and all required checks passing |

Each step should be a small independent commit or small series of commits with tests. Record a parent revision and candidate revision for each experiment. Compare each candidate both to its immediate parent and periodically to `4ea4d49`; this distinguishes local regressions from cumulative improvements. Do not combine unrelated candidates before establishing their individual effect.

## Step 0 — Establish and validate the environment

The initial runnable environment is in [`scripts/performance`](../scripts/performance/README.md), invoked with `npm run perf:compare`.

1. Resolve baseline/candidate refs to full commits. Snapshot the exact `src/` and package metadata without switching the working tree. For `WORKTREE`, save source content and hashes with the report.
2. Use the same installed dependencies and same harness for both sides. Refuse different dependency declarations. Record direct dependency content hashes and the lockfile hash. If a future change spans the network package, extend installation isolation; use `npm link` for sibling development wiring, never copied package outputs.
3. Create seeded graph data before measurement. Allocate attributes before obtaining WASM views. Use bounded typed edge batches rather than JS arrays of edge objects.
4. Force the requested renderer, record the actual backend and device information, and reject silent backend substitution.
5. Fix node/edge count, viewport, DPR, graph seed, camera trace, label budget, line/quad mode, transparency, shading, AO, and density settings. Disable adaptive fast edges for these equivalence comparisons.
6. Run one GPU workload at a time. Alternate A/B order between repetitions and create a fresh browser for each run. Do not measure the baseline while the candidate is also consuming GPU time.
7. Warm the scene, then execute the same number of camera poses and actual render submissions. Record submission intervals and CPU submission duration separately.
8. Drain the GPU queue outside the measurement window. Save a fixed-pose screenshot and effective settings after the run. Fail a label workload with no visible labels.
9. Store every attempted run, including unsupported, failed, and timed-out runs. Do not put unsuccessful runs into speedup averages.
10. First compare the checkpoint against itself. Use those controls to estimate noise before attributing changes to an optimization.

### Initial implemented workloads

The initial harness provided six cases: 2D nodes, 2D alpha quad edges, 3D shaded weighted edges, density, labels, and combined 3D density/labels/shading/weighted edges/AO. It now also includes density property/focus edits, difference/log-ratio/advanced style edits, node-only/advanced CPU-backed position updates, unshaded 2D weighted edges, and public weighted color/filter edits (16 cases total). The default smoke size is 10k. The scale suite contains 100k, 1M, and 2M nodes. The explicit capacity tier contains 5M nodes. Edge cases use 2N edges, so the 2M-node edge case has 4M edges.

Camera cases use static positions and a fixed camera trace. Style and position-update cases hold the camera still and vary their declared inputs. They cover the integrated renderer and scheduler, including enabled density and label work. Performance coverage still excludes dynamic GPU layout, picking latency, exports, and a full cross-product of visual settings; browser correctness checks cover some of these separately.

### Initial commands

```sh
# Control/noise calibration.
npm run perf:compare -- --baseline 4ea4d49 --candidate 4ea4d49 --repetitions 5

# Current source against the fixed checkpoint.
npm run perf:compare -- --baseline 4ea4d49 --candidate WORKTREE

# Large node/edge rendering; do not run concurrently with other GPU tests.
npm run perf:compare -- --suite scale --cases nodes2d,edges2d --repetitions 5

# Integrated feature cases at one million nodes.
npm run perf:compare -- --nodes 1000000 --cases density2d,labels2d,advanced3d --repetitions 5

# Same comparison on WebGL2.
npm run perf:compare -- --renderer webgl --suite smoke
```

For development, use short runs to validate the harness. For conclusions, use at least five paired repetitions and repeat the experiment in a separate session. Increase frame counts when the measured window is too short to characterize p95 reliably.

## Step 1 — Complete measurement coverage before optimizing each subsystem

### 1A. Distinguish measurement scopes

The initial harness measures actual render-submission intervals, CPU time inside `renderer.render`, startup-plus-warm-up, end-of-window queue drain, and optional API counts. It also reports completed-window time/frame, including the final queue drain, to expose GPU backlog. The renderer CPU timer excludes scheduler preparation and work in other callbacks. Queue drain is not GPU execution time. RAF or render cadence can be capped by display refresh and hide improvements.

1. Add optional full-frame tracing around scheduler geometry preparation, mapper/state processing, label planning, graph submission, density, AO, and tracking. Keep this diagnostic mode separate from uninstrumented throughput runs.
2. Add WebGPU pass timestamps only when `timestamp-query` is supported. Request the feature explicitly. Record availability, timing granularity, and how many passes were sampled.
3. Use a bounded asynchronous query/readback ring. Resolve queries after their passes, map only completed results, and recycle only after unmapping. If the ring is full, skip that diagnostic sample and report coverage; never block rendering to obtain a sample.
4. For WebGL2, use supported disjoint timer queries. Discard disjoint results explicitly. Do not fall back to calling CPU submission duration “GPU time.”
5. Label pass categories: main nodes, edges, weighted resolve, AO prepass/AO/filter/composite, density splat/composite, label candidates, picking, GPU layout, and presentation. Preserve pass overlap information; summed overlapping pass times are not total frame latency.
6. Add allocation instrumentation for requested bytes and live/high-water bytes per buffer/texture role. Distinguish requested resource size from actual driver memory, which the API may not expose. Account for sample count, formats, mip levels, and double-buffered resources.
7. Count upload bytes by channel and mutation cause. The initial diagnostic mode records WebGPU `writeBuffer` bytes and WebGL update call counts; extend it to texture upload byte ranges.
8. Measure pointer-to-result p50/p95 and outstanding pick requests. Include exact result IDs and scene revisions so stale results cannot appear fast.
9. Add first-render and first-mode-switch latency experiments distinct from warm steady-state throughput. The current startup number includes data creation, initialization, and warm-up and must retain that label.

**Acceptance:** Instrumentation reports its own availability and overhead. No per-frame queue waits enter the production path. An uninstrumented comparison confirms a measured improvement after diagnostic runs identify its cause.

### 1B. Expand workloads deliberately

| Dimension | Required cases beyond the initial six | What it exposes |
| --- | --- | --- |
| Size | Small oracle graph; 100k; 1M; 2M; optional 5M | Correctness, bandwidth scaling, capacity limits |
| Edges | No edges; ~2N; ~8N where supported; long crossing edges; local edges | Node cost vs vertex cost vs fill/blend cost |
| Distribution | Uniform; clustered; overlapping; mostly offscreen; sparse ID holes | Culling assumptions, fill, mapping/order mistakes |
| Motion | Idle; fixed camera trace; CPU position edits; GPU-delegated layout; interpolation | Invalidations, transfers, GPU residency |
| Attribute edits | One node; scattered nodes; 1%; all; filter reorder; deletion/reinsertion | Dirty spans, stale identities, active-index mapping |
| Appearance | 2D/3D; perspective/orthographic; lines/quads; all transparency modes; outlines/shading | Variant coverage and shape/depth equivalence |
| Features | Density alone; labels alone; AO alone; pairwise combinations; all together | Shared-buffer and pass interaction |
| Interaction | Hover/click; selected/highlighted ties; discard; endpoint propagation | IDs, latency, state priority and promotion |
| Targets | DPR 1/2; 720p/1080p/4K; resize; supported MSAA; transparent export | Attachment traffic, stale targets, sample incompatibility |

For GPU layout, hold algorithm/settings, seed, graph, tick count, and camera trace fixed. Report layout ticks/s alongside render submissions/s. Do not claim a rendering gain by doing fewer layout updates. If simulation trajectories differ from floating-point order, use a stored position replay for strict image comparison and a separate live-layout throughput run.

For CPU position input tests, mutate in a preallocated WASM buffer and report the update workload separately. That test exercises an existing supported input path; it is not a proposal to move GPU layout to the CPU.

### 1C. Capacity and millions of nodes

1. Record adapter/device binding and allocation limits before graph construction. Check each planned allocation, not merely N.
2. Build a resource ledger from `docs/webgpu-storage-buffers.md`, with bytes per node/edge, active indices, state buffers, layout duplication, tracker data, and render targets. Track actual capacity, which can exceed active count.
3. One million float3 positions alone use 12 MB; one million float4 colors use 16 MB; two million edges with eight float color components use 64 MB. These are illustrative decimal buffer sizes, not the complete memory requirement.
4. Include WASM memory, temporary construction buffers, GPU copies, attachments, layout buffers, and readback pools. The initial harness's known-buffer preflight is only a lower bound.
5. Run 100k first, then 1M, then 2M. Run 5M explicitly after inspecting the ledger and actual limits. Keep exact requested counts in failed/unsupported reports.
6. If one resource exceeds a binding limit, record unsupported. Any future chunking implementation needs its own feature-equivalence work; silently reducing N is forbidden.
7. Add repeated resize/recreate and repeated graph-replacement tests at large sizes. Verify resources return to a stable live set after teardown; JavaScript GC and device resource destruction are distinct.

## Step 2 — Correct resource identity and invalidation

**Files:** `src/rendering/resources/WebGPUResourceCache.js`, its callers in `GraphLayerWebGPU.js`, and associated cache tests.

1. Reproduce the cache identity hazard with two different ArrayBuffers of equal shape and version. String interpolation of `typedArray.buffer` does not uniquely identify the buffer.
2. Replace that identity component with actual object identity or a stable generation token. Include byte offset, logical length/format, resource role, and device generation where relevant.
3. Distinguish content version, buffer identity, active mapping, and allocated capacity. A content update should not force allocation when capacity/format remain compatible.
4. Preserve allocate-first/view-second semantics. Retain GPU resources and stable metadata, not stale WASM views.
5. Test equal-sized different buffers, subviews with different offsets, version changes, WASM growth, reallocation, count changes, and resource destruction/recreation.
6. Run normal graph/density/tracker/label paths to check shared resources still invalidate correctly.

**Acceptance:** Correct uploads after identity changes, no stale frames, no extra steady-state graph copies. This is a correctness prerequisite, not an assumed speedup.

## Step 3 — Reuse postprocess bindings and texture views

**Review candidate 5. Files:** `GraphLayerWebGPUBase.js`, `AmbientOcclusionWebGPU.js`, `DensityLayer.js`.

1. Inventory texture views, samplers, buffer bindings, and bind groups created per rendered frame.
2. Associate a view with each owned texture's lifetime. Cache groups using actual resources plus layout/sampler identity.
3. Reuse groups when only buffer contents change. Do not invalidate on every uniform write.
4. Invalidate on resize, attachment replacement, colormap texture replacement, layout changes, GPU position-buffer swaps, export targets, and device generation.
5. Keep presentation surface textures outside long-lived caches; the current presentation texture changes with acquisition.
6. Add tests for steady frames, every invalidation trigger, and alternating GPU layout buffers. Add allocation-counter assertions after warm-up.
7. Measure basic, weighted, AO, density, and combined cases; compare CPU submission and allocation counts, not just FPS.

**Acceptance:** Zero avoidable warm-frame bind-group/view allocations for stable resources. Pixel output and all feature combinations remain unchanged. Retain the change only if allocation or CPU improvements justify its complexity.

## Step 4 — Separate density data revisions from camera and style revisions

**Implementation status, October 22:** Weight revision caching and upload reuse
are implemented for both backends, including direct reuse of stable WASM active
indices. Numeric and browser regressions cover property/focus edits, filtered
membership, render order, degree topology, unknown revisions, heap growth,
CPU-position edits, running GPU layout, and exports. The accepted implementation through `08e76fd` retains
accumulation textures when only composite settings change. Its dependency record
includes projection values, position storage/revisions, effective bandwidth,
logical viewport, target dimensions/resources, and weight revisions. Unknown
position revisions and active interpolation continue to redraw. No shader
calculation or render quality is changed.

The [density implementation report](./density-optimization-results-2026-10-20.md)
records the dependency contract, mutation checks, million-node comparisons, and
limits of the measured CPU and frame-time results. The [splat reuse report](./density-splat-results-2026-10-22.md) records the next sequential comparison, style-update throughput, and inherited browser failures.

**Review candidate 3. File:** `src/rendering/engine/DensityLayer.js`.

1. Write down dependencies for active membership/order, property values, degree-based weights, interaction focus, normalization/comparison settings, projected splats, and final compositing.
2. Introduce separate revision records for weights, projection/splat inputs, and composite style. Avoid a single “something changed” version that rebuilds everything.
3. Reuse existing owned weight arrays and GPU resources when only camera or position changes. Recompute splats for the changed projection.
4. For colormap/opacity/domain-display edits, reuse splats when their mathematical inputs are unchanged and rerun composite work.
5. Invalidate weights on property edits, membership/filter changes, topology for degree weighting, selection/highlight focus changes, comparison-property edits, normalization changes, and unknown input versions.
6. Preserve negative/zero inputs, ratio/difference/log-ratio semantics, support correction, z-scores, topography, runtime domains, and export bandwidth scaling.
7. Add small numeric-oracle tests and browser comparisons for each invalidation edge. Test camera motion with both CPU and GPU position sources.
8. Benchmark `density2d` and `advanced3d` at 100k/1M/2M; add property-edit and focus-edit cases separately from camera-only motion.

**Acceptance:** Fixed density data plus camera motion causes zero weight rebuilds/uploads after warm-up. Changed inputs update immediately. This removes an existing CPU scan; it does not move density accumulation off the GPU.

## Step 5 — Retain WebGL attribute texture storage

**Review candidate 2. File:** `src/rendering/engine/GraphLayerWebGL.js`, texture helpers and tiling tests.

1. Separate texture allocation metadata from upload metadata: internal format, external format/type, dimensions, capacity, source version, and mapping.
2. Allocate only when format/capacity requires it. Use `texSubImage2D` for updates that fit existing storage.
3. Keep current tiling and address mapping. For a partial final row, upload valid data and keep unused texels deterministic where sampling can reach them.
4. Reuse bounded scratch storage only when row packing requires it. Avoid clearing/copying the complete padded texture for every small update.
5. Cache stable device capabilities such as maximum texture size for that context lifetime.
6. Preserve and restore relevant pixel-store state so density, labels, and other layers cannot inherit incompatible upload settings.
7. Test empty arrays, odd row lengths, multiple rows, growth/shrink, sparse IDs, integer/state channels, context recreation, and WASM memory growth.
8. Benchmark CPU position updates and attribute edits at increasing sizes, separately from delegated GPU positions that avoid this upload path already.

**Acceptance:** Stable-capacity updates perform zero texture redefinitions after warm-up, output is equivalent, and CPU copying/upload bytes do not grow unnecessarily. Update the storage inventory if resource roles/formats change.

## Step 6 — Remove the redundant weighted-transparency weight attachment

**Review candidate 1. Files:** `GraphLayerWebGPUBase.js`, `GraphLayerWebGPU.js`, `GraphLayerWebGL.js`, graph and resolve shader modules.

**Implemented:** see the [weighted-alpha report](./weighted-transparency-alpha-results-2026-10-31.md) for the algebraic equivalence, exact numeric/integration checks, measurements, and inherited test failures. Canvas 4× MSAA with weighted rendering already fails on the baseline; this optimization neither fixes nor adds a workaround for that separate sample-count mismatch. The 4× resolve variant and supersampled exports are tested separately.

1. Enumerate all weighted modes and prove their color alpha already accumulates the same weight used by the separate weight target. Check clear values, blend equations, write masks, clamping, and resolve denominator.
2. First add small reference tests for overlapping edges with controlled RGBA/weights, empty accumulation, extreme weights, and nodes composited with edges.
3. Change the resolve shader to read the equivalent accumulated weight from color alpha.
4. Remove the second attachment, shader output, target layout, blending state, texture/sampler binding, clear, resize, and destruction paths together.
5. Update every affected pipeline and bind-group layout atomically. Include MSAA-compatible variants and both backends.
6. Preserve alpha/export semantics and mode switching. A partially updated pipeline must never be used with an old attachment layout.
7. Compare edge images and numeric resolve outputs with existing tolerances. Exercise alpha and all weighted modes even though ordinary alpha is not the optimization target.
8. Measure attachment allocation bytes, resolve texture reads, GPU pass time, and total frame time at 720p/1080p/4K, with sparse and overdraw-heavy edges.

**Acceptance:** One redundant accumulation attachment disappears, weighted output matches, and no new CPU graph work is added. Nominal attachment memory savings from the audit are arithmetic estimates; report actual measured allocations and timings separately.

## Step 7 — Retain picking uniforms and batch bounded readbacks

**Review candidate 4. Files:** `src/rendering/AttributeTracker.js`, `src/rendering/engine/WebGPUDevice.js`.

Implemented with bounded retained staging storage, atomic batched snapshots, retained uniforms/bindings, and exact-ID/depth tests. See [results and validation limits](picking-optimization-results-2026-10-31.md). Timings measure scripted request latency; physical pointer-event latency remains unmeasured.

1. Allocate tracker camera/global/tracking uniforms once per compatible tracker/device lifetime. Update contents as revisions change.
2. Cache node/edge bindings using the resource identity rules from step 2. Rebuild on target/buffer/layout changes.
3. Design one aligned staging layout for requested node ID/depth and edge ID/depth. Respect row alignment and requested formats.
4. Encode the requested copies together, submit once, and map once where their dependencies permit it.
5. Bound retained staging storage for overlapping requests. Keep a slot owned until mapping/readout/unmap finishes; never overwrite an in-flight result. Excess concurrent clicks use transient buffers and still complete.
6. Capture target/format/coordinate metadata with each atomic snapshot. Keep pointer/camera request freshness checks and reject replaced trackers. Do not reject every changing layout signature: that can starve hover indefinitely during continuous GPU layout. Define click completion independently of hover coalescing.
7. Handle resize, disposal, device loss, failed mapping, and request cancellation without leaks or unresolved promises.
8. Test exact IDs, no-hit sentinels, category/integer values, node/edge priority, depth, DPR, coordinate orientation, hover transitions, rapid motion, and overlapping clicks.
9. Benchmark pointer-to-result p50/p95 and staging/uniform allocations at small/large graph sizes. Report tracking render frequency and outstanding requests.

**Acceptance:** Correct current results with fewer allocations and serial readback waits. Do not accept a throughput gain caused by dropped clicks, stale hover, slower tracking, or reduced depth accuracy. A WebGL asynchronous pixel-pack experiment is separate work, not a required fallback for this change.

## Step 8 — Make the WebGPU AO prepass depth-only

**Review candidate 6. Files:** `AmbientOcclusionWebGPU.js`, `GraphLayerWebGPU.js`, node/edge shaders.

Implemented with exact depth/final-color parity across 48 configurations and separate AO pass measurements. See [results](ao-depth-optimization-results-2026-10-31.md) for performance controls, storage savings, MSAA coverage, and broader-suite limits.

1. Enumerate geometry and state inputs that affect AO depth/coverage: circle boundaries, sphere depth, outlines, edge width/trim, interpolation, discard states, and contributor selection.
2. Add dedicated depth-only WebGPU variants. Keep the fragment stage when needed for circle discard and spherical depth.
3. Remove color/lighting calculations that cannot affect coverage/depth. Remove the unused color attachment and update target layouts.
4. Keep nodes-only, edges-only, and combined AO contributors. Do not substitute main-scene depth unless contributor/depth-write/sample equivalence is proved separately.
5. Test both AO modes and quality presets with shaded geometry, transparent/weighted edges, overlaps, resize, sample counts, and export.
6. Compare depth and final AO images; small changes at boundaries need explicit numerical review, not a broad visual tolerance increase.
7. Measure prepass GPU time and attachment memory separately from AO compute/filter/composite.

**Acceptance:** Same AO contribution and final appearance with reduced prepass work. WebGL's existing depth-only behavior remains covered.

## Step 9 — Specialize 2D nodes and reuse exact arithmetic

**Implemented October 31:** Exact 2D specialization accepted against `0efe1ec`. CPU normalization and additional arithmetic rewrites were omitted. See [152 runs, controls and capacity rechecks](node-2d-optimization-results-2026-10-31.md).

**Review candidates 7 and 8. Files:** node pipeline keys and `shaders/graphWebGPUBase.js`, `shaders/graphWebGL.js`, shared geometry helpers.

1. Add camera mode to node shader/pipeline specialization keys.
2. Generate a 2D color path without unused sphere-depth reconstruction and its world-space varyings. Retain circular coverage, outlines, state styles, semantic scaling, and optional visual shading.
3. Keep 3D sphere depth and tracking depth outputs where required. A visible-color specialization must not accidentally change picking or label radius calculations.
4. Move frame-wide semantic-scale and light-direction normalization to small scalar/uniform updates when inputs change.
5. Reuse squared radius/hemisphere intermediates. Apply squared threshold comparisons only where sign/clamp semantics remain equivalent.
6. Evaluate outline membership before fill lighting where doing so preserves antialias/coverage behavior.
7. Preserve zero-length, negative-threshold, NaN/clamp, precision, and extreme-radius cases. Do not add approximate roots or reduced precision by default.
8. Test selected/hovered promotion and overlapping nodes in 2D, 2D↔3D transitions, 3D intersections, tiny nodes, large outlines, shaded outlines, and export.
9. Benchmark node-only and integrated cases. Inspect GPU timing; source expression counts do not establish a compiler-level improvement.

**Acceptance:** Equivalent visible/tracked/label geometry and smaller measured shader cost. Do not claim early-depth gains for a 2D path that already disables depth testing.

## Step 10 — Carry trustworthy dirty spans and share identical sources

**Implemented October 31:** Automatic state ranges and identical WebGL node sources accepted against `681363b`. Unknown/bulk producers keep full refreshes. See [253 recorded runs, CPU rechecks and byte counts](attribute-upload-optimization-results-2026-10-31.md).

**Review candidate 9. Files:** attribute producers/mappers, state management, `WebGPUResourceCache.js`, `GraphLayerWebGPU.js`, `GraphLayerWebGL.js`.

1. Specify changed-span semantics in logical IDs versus packed active order. Identify every producer and mutation API.
2. Propagate ranges with content versions. Merge adjacent/nearby ranges and cap range bookkeeping. Select whole-buffer upload when fragmented or dense changes make it cheaper.
3. Convert spans correctly through sparse IDs, active-index packing, filter reorder, and selected render-order promotion. Relocation/count changes invalidate mapping, not only contents.
4. Preserve whole-buffer updates for producers that cannot supply trustworthy ranges. This is a correctness path, not a feature-reducing fallback.
5. Share WebGL node-derived edge textures only when source identity, component layout, mapping, precision, and format are identical.
6. Reference-count or otherwise clarify shared ownership. Releasing an edge binding must not destroy a node texture still in use.
7. Test single/scattered edits, dense updates, buffer replacement, memory growth, custom channels, sparse holes, topology/filter changes, and repeated destruction.
8. Benchmark uploaded bytes and CPU range-management cost at 1, 1%, and 100% changed data, including million-node workloads.

**Acceptance:** Sparse updates transfer proportional data without missing changes. Full updates remain efficient. No graph-sized JS shadow copy is introduced.

## Step 11 — Compile only needed variants and prewarm selectively

Implemented with one bounded pending job and at most two explicit edge geometries. Existing demanded-variant cache retention is unchanged; a global LRU is not introduced. See [measured results and scope](shader-variant-optimization-results-2026-10-31.md).

**Review candidate 10. Files:** WebGL program selection/cache and WebGPU pipeline creation in graph layers.

1. List the exact variants needed by the current color/depth/weighted/AO path. Avoid requesting unused WebGL program combinations before draw selection.
2. Measure first-use stalls independently from steady state; warm comparisons alone cannot validate this step.
3. Add bounded asynchronous WebGPU prewarming for likely next variants where appropriate.
4. Define a coherent visual transition: a requested setting becomes active only when its required pipeline set is ready. Preserve user-requested state and avoid mixed old/new layouts.
5. Surface compilation failures; do not silently replace requested shading/transparency/geometry with a cheaper mode.
6. Bound cache/prewarm growth across mode combinations. Invalidate by device generation and layout changes.
7. Test rapid toggles, repeated toggles, failures, resize/sample count changes, exports, and device recreation.

**Acceptance:** Lower startup/mode-change stalls without missing variants, unbounded cache growth, or changed eventual settings.

## Step 12 — Optional GPU experiments after profiling

These are conditional investigations, not promised optimizations.

**Experiment status (2026-10-31):** all three investigations have runnable isolated
prototypes against the accepted `d8cdf21` checkpoint. The
[protocol](gpu-experiment-protocol-2026-10-31.md) and
[results](gpu-experiment-results-2026-10-31.md) cover sizes from 1k to 5M nodes,
both backends where applicable, line/quad geometry, transparency, AO, labels,
density, mutations and picking. Explicit-discard rejection has large conditional
gains and is now enabled following the
[visible-workload and same-input parity follow-up](early-discard-validation-2026-10-31.md).
The geometry cache adds memory, binding pressure and CPU submission without a
reliable benefit; label guard timings overlap controls. Both remain disabled.
Offscreen compaction and workgroup label reduction remain unimplemented.

### 12A. Conservative visibility rejection

The explicit-state early vertex return is implemented for nodes and line/quad edges
on both backends. The original fragment discard remains. No CPU scan, resource,
upload or invalidation mechanism is added. Gains are workload-dependent; visible
scene repeats overlap noise, and only one GPU family has been measured.

Start with vertex rejection for explicitly discarded states. If profiling justifies further work, build GPU visibility lists with stable compaction. Preserve draw order and state promotion. Expand bounds for size, outlines, interpolation, perspective, near-plane crossings, AO contribution, and export viewport. Two offscreen endpoints do not prove an edge is invisible.

Measure compute/scan cost, extra storage, and saved rendering together. Avoid CPU per-node culling. Keep this experiment out if dense visible graphs become slower without a measurable benefit in target workloads.

### 12B. Reusable GPU geometry intermediates

Profile repeated endpoint fetch/transform/trim/direction work across main rendering, picking, and AO. Try compact GPU intermediates only for work common to those passes. Include positions/camera/state/mapping revisions and position-buffer swaps in invalidation.

Measure extra storage, writes/reads, binding pressure, and dispatch overhead. Do not persist expanded geometry in JS. Preserve endpoint perspective widths, gradients, trims, states, and interpolation.

### 12C. Label candidate reduction

Profile the existing score and ID passes before changing them. Preserve full IDs, winning score followed by deterministic smallest-ID ties, selected/highlighted tiers, dual-grid/global coverage, budget, and timing.

Investigate bounded workgroup reduction or compact intermediates. Do not merge score/ID atomics without proving race-free equivalence. Avoid graph-sized readback or an added CPU scan. Compare candidate sets on small oracle cases and visible label stability during interaction at large scale.

## Step 13 — Compatibility and performance gates

### Required correctness matrix

For each step, extend focused tests for the changed invariant, then run the required repository checks for renderer changes:

```sh
npm test
npm run build
npm run test:e2e
npm run test:e2e:headed
npm run test:e2e:webgpu
```

Use the existing transparency, ambient-occlusion runtime, density map, labels, picking/hover, state-style, layout/interpolation, and figure-export suites as coverage foundations. Add exact ID checks for picking; shader-source assertions alone do not prove behavior. Headed WebGPU skips must be reported as unverified, not passing compatibility.

Pair pixel comparisons with functional checks. Use small deterministic graphs to verify overlap order, endpoint trimming, node/edge hit IDs/depth, selected/highlighted promotion, density numeric outputs, and label ties. Large-scale screenshots alone can hide missing instances and incorrect IDs.

### Decision rule for retaining a change

1. All required functional cases pass on both backends, with unchanged requested quality/features.
2. The specific mechanism improves: allocations, upload bytes, attachment count, rebuild count, or measured pass time.
3. At least five valid paired repetitions show a stable benefit in the intended workload. Inspect p50 and p95, raw distributions, and order effects; repeat another session.
4. Compare the gain to checkpoint-versus-checkpoint noise. Do not treat a 2% movement as a win if the controls vary by 5%.
5. Investigate repeatable regressions exceeding 5% in primary workloads or interaction p95. This is a triage threshold, not permission to regress features. Agree on any unavoidable tradeoff before retaining it.
6. Check memory at 1M/2M and capacity at 5M where supported. A smaller GPU buffer can still increase WASM/JS memory, and total memory matters.
7. Re-run the integrated density/labels/advanced case after each individually successful change. Re-run the fixed original checkpoint comparison after stacking changes.
8. Update the storage inventory whenever storage buffers or texture-backed data resources change, and document attachment changes. Update public documentation if user-visible behavior/API changes; feature-preserving optimizations normally should not require API changes.
9. Include benchmark commands, revision hashes, hardware, unsupported cases, and report paths in the implementation commit/PR description. State measured results precisely and retain raw artifacts.

### Initial scope and remaining validation

The environment introduced with this plan is a runnable comparison foundation, not the complete acceptance matrix. It intentionally exposes timing limitations and records failures. Per-pass GPU timers, peak-memory accounting, picking latency, dynamic layout replay, mutation workloads, and detailed image/ID oracles are scheduled before the corresponding production changes.

Steps 2–11 are implemented with per-stage evidence at checkpoint `d8cdf21`.
Step 12A early discard is the next accepted production change, compared against
renderer-equivalent `eb691fa`; its [report](early-discard-validation-2026-10-31.md)
identifies the exact measured source hash. Other Step 12 prototypes remain disabled.
Step 1 measurement coverage remains partial: requested GPU allocations
and synchronous diagnostic scopes are now available, but driver VRAM, exclusive
GPU timings for these prototypes and controlled moving-layout throughput remain
unmeasured. Each accepted optimization must use the preceding accepted stage as
its primary baseline, retain an identical-source noise control, and also compare
the accumulated result with original checkpoint `4ea4d49`. Independent rejected or
unaccepted experiments do not become each other's baselines. Add the missing
subsystem-specific measurements before making corresponding GPU-time, memory or
interaction-latency claims.

## Local validation record

The environment was exercised on an Apple M4 with 32 GiB RAM, macOS/Darwin 25.6.0, Node 24.10.0, and Chrome 155.0.8059.85. WebGPU reported the Apple Metal adapter. These runs compare identical renderer source snapshots, so they establish fixture execution and expose noise; they are not measured optimization gains.

- Unit tests: 925 passed, no failures or skips, including deterministic generation, input validation, statistics, and rejection of failed/mismatched comparisons.
- Library build: passed.
- WebGPU smoke: all six cases passed for baseline and candidate at 10k nodes (12 runs); fixed-pose comparisons matched within the documented pixel threshold.
- WebGPU node scaling: both revisions passed at 1M and 2M nodes. Source snapshots and raw samples are retained in the local artifact directories.
- WebGPU integrated scaling: both revisions passed the combined density/labels/shading/weighted-transparency/AO case at 1M nodes / 2M edges and at 2M nodes / 4M edges, with 120 labels visible at the fixed final pose.
- WebGL2 smoke: all six cases passed for baseline and candidate at 10k nodes (12 runs). The combined case had approximately 1.28% differing pixels above the 8-channel-level threshold in a source-identical control; the other five matched within that threshold. Treat this as observed control variability requiring investigation before using that case as a strict image oracle.
- WebGPU diagnostics: density and combined advanced cases passed with two paired repetitions (8 runs), exercising both A/B and B/A order and recording upload/resource counters. Enabled label reduction reported the WebGPU backend.

The validation uses short sampling windows and one paired repetition per case. It does not replace five-repetition performance studies or the full compatibility matrix required when production rendering changes.

During fixture development, explicit checks caught missing edge-color initialization and a label warm-up check that ran before queued GPU work completed. The fixture now initializes visible edge attributes, keeps the settling camera revision stable, drains warm-up work, and waits for enabled labels before measuring. Failed development runs remain recorded as failures in their own artifact directories; they are not included in successful comparison summaries.

Local evidence is under `artifacts/performance-comparison/`: `webgpu-validation-final` for the six WebGPU smoke cases, `million-validation-v2` for successful node-only scaling and the earlier warm-up failures, `advanced-million-ready` for successful integrated million-scale runs, `webgl-validation-final` for WebGL2, and `diagnostics-validation-final` for API counters and alternating order. Each directory retains the exact harness used, source archives, browser/device metadata, raw samples, screenshots, and its own summary. Artifacts are intentionally ignored by Git; the plan and reproducible harness are committed.
