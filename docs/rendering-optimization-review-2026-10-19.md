# Helios Web optimization opportunities

The current renderer has several opportunities to reduce work while retaining its visual and interaction features. The strongest starting points are removing a redundant weighted-transparency attachment, updating WebGL textures without redefining their storage, caching density weights, and reusing picking resources. These target identifiable repeated work before more invasive geometry changes.

Reviewed on October 19, 2026: the active `helios-web` 0.10.9 working tree, based on commit `15e331cf3533710f4e1a5984193fbd60bca50bce`, including existing local modifications. Scope: graph shaders, geometry submission, resource uploads, picking, ambient occlusion, density, and label candidate reduction. This is a source audit with a passing unit-test baseline, not a GPU benchmark. Priorities are engineering judgments; no frame-rate improvement has been measured. No runtime implementation was changed.

## Priorities

“First” identifies concrete redundant operations in current paths. “Next” indicates narrower workloads or more involved equivalence work. Risk refers to preserving behavior during implementation.

| Order | Opportunity | Relevant workload | Expected benefit | Effort and risk |
| --- | --- | --- | --- | --- |
| First | 1. Use accumulated color alpha as transparency weight | Dense edges with weighted modes | Less attachment memory, blending traffic, and resolve sampling | Medium effort, medium risk |
| First | 2. Retain WebGL texture storage | Moving CPU positions or changing attributes | Less texture setup and CPU copying | Medium effort, medium risk |
| First | 3. Cache density weights by their inputs | Density during pan, zoom, or layout | Avoid repeated CPU scans and weight uploads | Medium effort, medium risk |
| First | 4. Reuse picking buffers and batch readback | Hover during camera or layout movement | Less allocation and fewer sequential GPU waits | Medium effort, medium risk |
| First | 5. Cache postprocess views and bind groups | Weighted transparency, density, or AO | Less CPU and driver object creation | Small effort, low risk |
| Next | 6. Use a depth-only WebGPU AO prepass | 3D scenes with AO and shading | Remove unused color work and storage | Medium effort, medium risk |
| Next | 7. Specialize 2D node shaders | Large 2D graphs | Smaller shader interfaces and less geometry work | Medium effort, medium risk |
| Next | 8. Move invariant shader calculations | Large or heavily shaded graphs | Less repeated arithmetic | Small to medium effort, medium risk |
| Next | 9. Extend partial updates and share identical sources | Sparse edits in large graphs | Less upload bandwidth and duplicate storage | Medium to large effort, medium risk |
| Next | 10. Prepare only needed pipelines | Startup and mode or mapper switches | Fewer interaction stalls | Medium effort, medium risk |

## Existing optimizations to preserve

- Nodes and thick edges already use four-vertex instanced triangle strips. There is no general triangle-mesh sphere representation to replace. WebGPU reads sparse storage buffers; WebGL combines instance IDs with texture-backed sparse attributes. See [WebGPU draw calls](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/GraphLayerWebGPU.js:1736) and [WebGL geometry setup](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/GraphLayerWebGL.js:1266).
- Shader specialization already covers uniform versus buffer channels, shading, interpolation, and several edge geometry/state options. Graph WebGPU bind groups are retained when bound buffers are unchanged. See [node variants](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/GraphLayerWebGPU.js:101) and [bind-group reuse](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/GraphLayerWebGPU.js:913).
- Versioned uploads and partial active-index updates already exist. GPU position delegates and shared sparse resources avoid some duplicate uploads. Extend those mechanisms instead of introducing a parallel graph copy. See [resource cache](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/resources/WebGPUResourceCache.js:31) and [shared resources](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/GraphLayerWebGPU.js:1194).
- The scheduler gates rendering on requested work; picking caches targets by signature. Labels borrow render resources, use bounded candidate output, and limit reduction to one in-flight request. See [scheduler](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/scheduler/Scheduler.js:495), [tracker signature check](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/AttributeTracker.js:5348), and [label reducer](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/labels/WebGpuLabelCandidateReducer.js:425).

The older [performance note](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/Future/performance_webgpu_improvements.md:1) mixes still-useful ideas with historical descriptions of the WebGL path. The active code should govern implementation decisions.

## Concrete changes

### 1. Remove the duplicate transparency weight attachment

**Evidence.** The active WGSL weighted fragment writes `vec4(rgb * weight, weight)` to `colorAccum` and the same `weight` to a second attachment. GLSL does the same. Resolve shaders read RGB from the first texture and weight from the second. See [WGSL accumulation](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/shaders/graphWebGPU.js:824), [WGSL resolve](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/shaders/graphWebGPUBase.js:905), and [GLSL accumulation and resolves](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/shaders/graphWebGL.js:1120).

**Proposal.** Accumulate only into RGBA16F, sample it once, and use alpha as the denominator and accumulated opacity input. Update every normalized/tonemapped resolve, attachment layout, clear, and capability check together. Keep the current transparency formulas and edge ordering.

**Benefit.** Remove one attachment, its blend writes, and one resolve texture sample. WebGL currently allocates two RGBA16F textures; preferred WebGPU uses RGBA16F plus R16F. Removing weight removes 8 or 2 nominal bytes per physical pixel respectively, excluding depth, alignment, and driver overhead. At 3840 × 2160, that is approximately 63.3 MiB for WebGL or 15.8 MiB for preferred WebGPU. These are storage calculations, not frame-time estimates. See [WebGL allocations](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/GraphLayerWebGL.js:1166) and [WebGPU allocations](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/GraphLayerWebGPUBase.js:834).

**Preserve and verify.** Check all weighted/normalized/tonemapped modes, force-visible states, node blending, depth writes, dense overlap, zero/large weights, MSAA, resize, and transparent export. Compare pixels on both backends; identical algebra alone does not establish identical half-float blending on every driver.

### 2. Update WebGL textures without redefining storage

**Evidence.** Float/integer upload helpers skip unchanged inputs, but changed inputs reach `texImage2D`. If a view does not exactly fill its tiled texture, `_packTextureUpload` clears and copies a full padded scratch array. `getTextureLayout` queries `MAX_TEXTURE_SIZE` each time. See [upload helpers](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/GraphLayerWebGL.js:1634).

**Proposal.** Allocate storage when dimensions or format change; use `texSubImage2D` for content updates. Cache the device limit. Upload complete rows directly from fresh WASM views and handle the final partial row separately, avoiding a full padded copy. With immutable `texStorage2D`, replace the texture when its shape changes and invalidate borrowers. The [WebGL 2 specification](https://registry.khronos.org/webgl/specs/latest/2.0/#TEXSTORAGE2D) supports this storage/update separation and identifies `texStorage2D` as a preferred allocation alternative.

**Preserve and verify.** Keep RGB32F positions and exact integer IDs/states. Test multirow textures, odd widths, partial final rows, growth/shrink, empty graphs, context recreation, and WASM growth. Restore pixel-store settings needed by other layers. GPU-delegated positions already bypass this CPU upload path, so benchmark CPU-backed positions separately.

### 3. Cache density inputs independently of camera movement

**Evidence.** Every enabled density render calls `computeWeightsUnsafe`, which rewrites active IDs, scans interaction states when applicable, and builds/normalizes weights. WebGPU increments `weightUploadVersion` for each upload, forcing changed cache keys even if only the camera moved. WebGL advances a weight-upload tick. See [density render](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/DensityLayer.js:844), [weight construction](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/DensityLayer.js:958), [WebGL upload](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/DensityLayer.js:1794), and [WebGPU upload](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/DensityLayer.js:2454).

**Proposal.** Separate revisions for active membership/order, property values, interaction focus, normalized weights, projected splats, and composite style. Camera/position changes rerun splatting but reuse weights; a colormap-only edit reuses splats and reruns compositing. Retain existing owned weight scratch arrays. Cache revisions and owned resources, and reacquire WASM views inside buffer-access scopes.

**Preserve and verify.** Include active edge/filter revisions for degree weighting, selection/highlight revisions for interaction focus, both properties for differences/ratios, and normalization settings. Preserve sign handling, zero baselines, support correction, z-scores, topography, runtime domain reporting, and export bandwidth scaling. Unknown data versions cannot prove unchanged inputs.

**Acceptance target.** Camera-only motion with fixed density inputs performs zero weight rebuilds/uploads after warm-up, while the density follows the camera exactly.

### 4. Reuse picking resources and batch small readbacks

**Evidence.** Each executed sparse WebGPU tracker render creates camera, globals, and tracking uniform buffers, creates node/edge bind groups, submits, and destroys those uniforms. `pick` awaits node and edge reads sequentially, plus depth reads when enabled. Each `WebGPUDevice.readPixels` allocates staging storage, submits a copy, and maps it. A node-plus-edge pick with depth can therefore perform four sequential readbacks. Signature reuse already avoids some tracker renders. See [tracker allocation](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/AttributeTracker.js:4452), [configuration and bindings](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/AttributeTracker.js:4770), [cleanup](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/AttributeTracker.js:4997), [pick](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/AttributeTracker.js:5408), and [readback](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/WebGPUDevice.js:326).

**Proposal.** Retain tracker uniforms and bind groups using the same identity discipline as graph rendering. Copy requested IDs/depths into aligned regions of one reusable staging buffer and perform one submission/map per pick. Use a bounded pool for overlapping requests, retaining ownership until mapping completes and the buffer is unmapped. WebGL pixel-pack buffers plus fences are a separate asynchronous-readback experiment.

**Preserve and verify.** Keep integer/category values, no-hit sentinels, occlusion, depth, coordinate orientation, DPR, resize, and hover transitions. Tag results with scene/target/request revisions so stale completions cannot overwrite newer hits. Do not silently drop click requests or add pointer lag to improve throughput.

### 5. Cache postprocess texture views and bind groups

**Evidence.** Graph bind groups are cached, but `ensureWeightedResolveBindGroup` recreates its group and views each preparation. AO creates four groups per render; density recreates splat/composite bindings per render. See [weighted bindings](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/GraphLayerWebGPUBase.js:992), [AO bindings](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/AmbientOcclusionWebGPU.js:649), and [density bindings](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/DensityLayer.js:2484).

**Proposal.** Store views with textures and cache bindings by actual buffer/texture identity, layout, and sampler. New uniform/storage contents do not themselves require a new group. Refresh on texture replacement, position-buffer swaps, colormap replacement, layout changes, and device recreation. Apply small uniform revision checks where profiling shows value; graph camera/globals/hover/shading currently have separate writes on each graph render.

**Preserve and verify.** Exercise resize, export, alternating GPU layout buffers, mode switches, and destruction. Never cache the presentation surface's current texture across frames. Count allocations before/after; this targets CPU overhead and may have little impact on a fragment-bound scene.

### 6. Make the WebGPU AO geometry prepass depth-only

**Evidence.** AO allocates prepass color storage and renders through ordinary graph pipelines, including shading when enabled, while AO compute samples prepass depth. Graph AO callbacks use regular node/edge shader modules. See [AO prepass](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/AmbientOcclusionWebGPU.js:702) and [graph AO pipelines](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/GraphLayerWebGPU.js:1723). WebGL AO already requests depth-only graph draws, so this opportunity is specifically stronger in WebGPU.

**Proposal.** Add WebGPU AO depth-only variants, retaining the fragment stage for circular coverage and sphere depth, and remove the unused color attachment. Exclude color mapping/lighting that cannot affect coverage/depth. Reuse prepass/AO results only when every geometry, camera, state, selection, viewport, and AO input is unchanged.

**Preserve and verify.** Keep nodes/edges/both as selectable AO contributors. Outlines affect coverage; state/trim/width affect geometry. Reusing main scene depth requires proof that contributors, depth-write rules, and sample configuration match. Depth-only specialization is the safer first implementation. Compare AO modes and quality presets with shading, weighted edges, transparency, resize, and export.

### 7. Add a smaller 2D node shader variant

**Evidence.** Edge variants include camera mode; node keys do not. Node vertex outputs carry world center, right/up/view directions, and radius for spherical depth; the WebGPU fragment returns `frag_depth` even in 2D. The 2D node pipeline already disables depth testing/writes for render ordering. See [node variant and pipeline](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/GraphLayerWebGPU.js:101), [WGSL interface and geometry](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/shaders/graphWebGPUBase.js:257), and [GLSL fragment](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/shaders/graphWebGL.js:740).

**Proposal.** Include camera mode in node specialization. Generate a 2D color shader without sphere-depth reconstruction or its world-space varyings. Retain circular coverage, outlines, optional visual shading, states, interpolation, and semantic zoom. Keep the 3D sphere-depth shader and tracking depth outputs where required.

**Preserve and verify.** Compare 2D overlaps, selected/hovered render-order promotion, outlines, tiny nodes, camera transitions, and exports. Do not claim early-depth gains: depth is already disabled in this 2D pipeline. The intended gain is a smaller shader interface and less redundant work.

### 8. Reduce repeated arithmetic without changing shapes

**Evidence.** Semantic zoom is computed from frame-wide values inside shaders. Node fragments use `length(local)` for circle/outline tests; shading derives a hemisphere normal, and 3D depth derives the same radial term again. Lighting normalizes a uniform direction per fragment. GLSL calculates shaded fill before an outline can replace it. See [node shading](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/shaders/graphWebGPUBase.js:92), [semantic scale](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/shaders/graphWebGPUBase.js:235), [WGSL fragment](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/shaders/graphWebGPUBase.js:402), and [GLSL fragment](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/shaders/graphWebGL.js:762).

**Proposal.** Compute semantic scale and normalized light direction when inputs change, upload them, and reuse a per-fragment squared-radius/hemisphere term. Compare squared distances where thresholds permit it. Test outline membership before expensive fill shading. Consider flat interpolation for values proven identical across each instance's vertices.

**Preserve and verify.** Retain clamp, zero-length, NaN, and negative-threshold behavior; squaring a negative outline threshold is not equivalent. Preserve precision near circle edges, extreme radii, depth intersections, and semantic zoom. Align visible, picking, and label geometry calculations. Compilers may already eliminate some arithmetic: measure GPU time instead of counting source expressions. Avoid approximate roots, lower precision, or altered lighting as default optimizations.

### 9. Extend partial uploads and alias identical sources

**Evidence.** The WebGPU cache accepts dirty subranges, but graph callers supply them for active indices while position/color/size/state channels generally provide whole-buffer versions. WebGL uploads node colors/sizes and separate edge-node source textures even when they originate from the same attribute. See [dirty ranges](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/resources/WebGPUResourceCache.js:59), [node uploads](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/GraphLayerWebGPU.js:793), and [node-derived edge uploads](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/GraphLayerWebGL.js:2369).

**Proposal.** Carry reliable changed spans from attribute producers through mappers/state updates to rendering. Coalesce nearby spans; use whole-buffer updates when most values changed. Alias WebGL node-derived edge sources only when source identity, format, and logical mapping match; multiple sampler units can reference one texture. Respect existing WebGPU sharing.

**Correctness prerequisite.** `trackViewIdentity` in the WebGPU cache constructs a string containing `typedArray.buffer`; stringifying different ArrayBuffers does not uniquely identify them. Use actual identity or a generation token before relying more heavily on this cache. This is an invalidation concern, not proof that current versioned callers render stale data. Keep allocate-first, view-second and reacquire views after WASM growth.

**Preserve and verify.** Cover sparse ID holes, nonadjacent edits, relocation, count changes, filter reorder, selected render-order promotion, custom node-derived channels, and all public mutation paths. Retain explicit whole-buffer refreshes for producers without changed ranges; unchanged length does not mean unchanged content.

### 10. Reduce pipeline work on startup and mode changes

**Evidence.** WebGL requests eight node/edge color, depth, and weighted program entries before selecting the draw path. They are cached afterward, but a new variant can compile unnecessary combinations immediately. WebGPU creates pipelines synchronously on cache misses. See [WebGL requests](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/GraphLayerWebGL.js:2068), [program cache miss](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/GraphLayerWebGL.js:986), and [WebGPU pipeline creation](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/GraphLayerWebGPU.js:193).

**Proposal.** Request only programs needed for the active line/quad, transparency, and AO path. Prepare likely next variants outside the interaction-critical render using asynchronous WebGPU pipeline creation where appropriate; [Chrome's documentation](https://developer.chrome.com/blog/new-in-webgpu-117) describes its completion promises. Bound prewarming to avoid the full combinatorial variant set.

**Preserve and verify.** Define when a requested visual change becomes active so partially prepared settings cannot mix incompatible shaders/bindings. Preserve every mode and report compilation errors. Measure startup and first mode-switch latency separately from steady-state rendering. Test repeated toggles, shader failures, sample counts, and device recreation.

## Geometry and label experiments requiring stronger evidence

These may preserve features, but their added work and complexity justify doing the concrete changes first.

| Experiment | Source observation and possible change | Equivalence condition and cost |
| --- | --- | --- |
| Reject discarded or provably offscreen instances earlier | [Node](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/shaders/graphWebGPUBase.js:402) and [edge](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/shaders/graphWebGPU.js:801) fragments discard state-hidden primitives after vertex processing. First test vertex rejection for explicit discard states, then conservative visibility lists. | Preserve state semantics and initialize outputs. Both endpoints being outside the view does not prove an edge is invisible. Include width, outlines, interpolation, near-plane crossings, AO contribution, and export viewport. Stable compaction must preserve draw order and selection promotion. A compute scan can cost more than the saved drawing. |
| Precompute repeated endpoint or node geometry | Each [edge quad vertex](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/shaders/graphWebGPU.js:714) resolves endpoints, interpolation, state, trimming, and direction. Compute could prepare reusable quantities for graph, picking, and AO. | Extra buffers/passes add bandwidth and binding pressure. Preserve endpoint-dependent perspective width directions, gradients, trim, state precedence, and position versions. Avoid persistent expanded JS geometry. Measure total frame cost and memory, not vertex ALU alone. |
| Reduce duplicate label projection work | [Score and ID passes](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/labels/webgpuLabelCandidateShader.js:255) evaluate every active candidate twice before bounded emission. Investigate workgroup-local reduction or compact intermediate results only if this dominates. | Keep full 32-bit IDs, selected/highlighted tiers, stable ties, dual-grid/global coverage, and bounded readback. Do not merge score/ID atomics naively: separate passes establish the winning score before its smallest ID. Per-node intermediates can negate the bounded-memory advantage. Preserve label timing and stability. |

Mesh spheres, automatic edge sampling, lower resolution, fewer labels, simpler transparency, reduced AO quality, lossy coordinate/color packing, and less frequent layout updates are not counted as feature-preserving wins here. They alter output, coverage, fidelity, or timing. Existing explicit quality controls can remain available without becoming prerequisites for these improvements.

## Measurement and acceptance plan

Start with an instrumented baseline and implement one candidate at a time. [LayeredRenderer timing](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/src/rendering/engine/LayeredRenderer.js:217) wraps JavaScript layer execution; it does not measure GPU completion. The existing [performance-history harness](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/tests/performance-history.spec.js:1) and [million-node profiler](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/scripts/profile-1m-webgpu.mjs:1) are starting points, not measured results for this review.

Record CPU preparation/submission time, p50/p95 frame intervals, pick latency, uploaded bytes, resource creation counts, pass counts, and allocated GPU bytes. Where supported, request `timestamp-query` and measure GPU passes with asynchronous query readback; record availability and timing resolution. [Chrome's timestamp-query documentation](https://developer.chrome.com/blog/new-in-webgpu-121#timestamp_queries_in_compute_and_render_passes) describes pass timestamps and quantization. Do not insert GPU completion waits into every production frame for profiling.

| Dimension | Required comparisons |
| --- | --- |
| Graph workload | Fixed seeded small graph; approximately 100k and 1M nodes where limits permit; sparse/edge-heavy graphs; sparse IDs and filtered subsets. Record actual node/edge counts. |
| Motion | Idle; camera-only pan/zoom/rotation; CPU position updates; delegated GPU layout; interpolation; sparse attribute/state edits. Hold layout workload fixed. |
| Rendering | 2D/3D; line/quad edges; uniform/buffer/node-derived channels; shading/outlines; alpha and every weighted mode; AO/density separately and together. |
| Interaction | Hover, selection, highlighting, state discard, endpoint propagation, label priority, and render-order promotion. |
| Targets | DPR 1/2; small/large viewport; resize; supported MSAA modes; transparent export and alternate framebuffer sizes. |
| Platforms | Native WebGPU/WebGL2 on target browsers, including Safari if deployed there. Record adapter/browser and separate software rendering from native GPU results. |

Use idle scenes to detect unnecessary work, but drive repeated frames for steady-state rendering measurements. Separate cold compilation from warm runs, repeat identical camera traces, and distinguish fewer allocations from an actual latency improvement.

Existing tests cover texture tiling, variants, shader depth, shading, state styling, edge width, density, and attribute shaders, alongside rendering/transparency/picking/AO/density/export browser suites. Extend them with assertions specific to each change: upload counts, stable resource identity, invalidation, exact IDs, and tolerant pixel comparisons. Shader-string assertions alone do not establish visual equivalence.

For implemented renderer changes, run the repository-required unit and browser matrix:

```sh
cd /Users/filipinascimentosilva/Downloads/helios-new/helios-web
npm test
npm run test:e2e
npm run test:e2e:headed
npm run test:e2e:webgpu
```

Update the [storage inventory](/Users/filipinascimentosilva/Downloads/helios-new/helios-web/docs/webgpu-storage-buffers.md:1) whenever storage buffers or texture-backed data resources change, and document changed render attachments too. Preserve package metadata and use `npm link` if a fresh sibling network build becomes necessary.

**Baseline validation for this review:** `npm test` passed all 921 tests, with zero failures or skips. Browser equivalence tests and GPU benchmarks remain implementation acceptance work; this document does not establish that any proposed change is faster or visually equivalent yet.
