# GPU index/depth candidates for labels: experiment plan

Status: original proposal, November 2, 2026. Implementation and actual results are tracked in the [November 3 experiment report](label-index-depth-experiment-results-2026-11-03.md). No new renderer or label policy is enabled by this document. The first target is native Safari with a naturally cooled, stopped 1M-node/2M-edge network and the existing 120-label budget. Running layout is a separate follow-up workload, starting from a prepared layout rather than random initialization.

## Recommendation and what the evidence establishes

Test the proposed index/depth approach as an alternative **candidate-discovery backend**, initially retaining SVG, current label budgets, membership rules, placement, and interaction. It is a plausible way to obtain spatially distributed, visible candidates on the GPU. It is not yet a demonstrated speedup, and it does not eliminate asynchronous readback while CPU-managed SVG needs node coordinates.

Separate three problems: interaction cadence, freshness of node anchors, and replacement/coverage of the label cohort. A change can improve one while worsening another.

| Question | Current evidence and implication |
| --- | --- |
| Are a million positions being downloaded for labels? | No. The sparse observer requests bounded resident/candidate IDs. With stopped layout, cached world positions are reprojected through the current camera. The fully settled detailed trials made only two sparse position reads per 16-second trajectory, 192 bytes/request in one trial and 72 in the other. Position-transfer volume is not a credible primary explanation for that workload's persistent slowdown. |
| Is readback already batched? | Yes. The GPU-force sparse backend encodes the requested position copies into one submission and maps one staging buffer. The observer allows one request in flight and coalesces newer work. Picking also already batches node/edge IDs and optional depths. |
| Can readback still hurt? | Yes, through latency and scheduling. The few stopped-scene position requests took roughly 195–240 ms to finish; candidate maps averaged about 211 ms with visible labels and 133 ms with hidden SVG. These elapsed times include queued GPU/browser work, not just execution or transfer. Safari exposed no GPU timestamps in that run. |
| Does membership/placement matter? | Yes. Later instrumented stopped-scene label callbacks averaged 3.67–3.99 ms, with P95 8–10 ms. Conflict audits, placement and membership planning were substantial; one placement call reached 31 ms. These scopes are bounded-label work, not a million-label loop. They do not by themselves explain the entire visible-label penalty. |
| Are 100–120 SVG labels intrinsically too expensive? | The isolated experiment did not reproduce the slowdown. At 120 labels, combined motion/turnover/overlap gave 61.34 RAF callbacks/s and P95 19 ms, versus 61.13 and 20 ms for the empty control. This does not prove SVG is free when combined with a busy graph. |
| Will an index/depth image automatically be faster? | No. It adds or reuses a raster pass, still processes node geometry, and can create overdraw. It must beat the existing GPU compute selector in the complete application. |

Sources: [settled-network readback controls](safari-settled-label-costs-2026-11-01.md), [CPU attribution and full-scene comparisons](safari-label-attribution-2026-11-02.md), [SVG-only controls](safari-svg-isolation-2026-11-02.md), and [existing picking batching](picking-optimization-results-2026-10-31.md). These are previous measurements at their documented source hashes, not new timings of this proposed backend. Earlier [running-layout measurements](safari-label-costs-2026-11-01.md) also found long asynchronous delays for tiny transfers, but used an older source and a different layout state; do not merge their numbers with the cooled-scene results.

## Current implementation and reusable parts

- [`TrackedLabelObserver`](../src/labels/TrackedLabelObserver.js) batches sparse observations, coalesces pending IDs, caches world positions and reprojects with the current camera.
- [`HeliosLabelHost`](../src/labels/HeliosLabelHost.js) prefers the graph layer's rendered-position snapshot. [`GraphLayer`](../src/rendering/engine/GraphLayer.js) captures provider metadata, validates structural compatibility and accounts for interpolation. Preserve these contracts rather than reading an arbitrary layout buffer.
- [`GpuForcePositionDelegate`](../src/delegates/GpuForcePositionDelegate.js), in its WebGPU backend, currently records one 12-byte copy per requested valid ID into a shared staging buffer, followed by one map. A GPU gather could reduce encoding calls, but batching maps is already implemented.
- [`WebGpuLabelCandidateReducer`](../src/labels/WebGpuLabelCandidateReducer.js) and its [shader](../src/labels/webgpuLabelCandidateShader.js) already scan GPU resources, resolve score/ID ties deterministically, and emit bounded candidates with world coordinates. Candidate discovery is not currently a CPU scan of 1M nodes. Visibility is projection-based, not depth-tested occlusion. The current record stride is 60 bytes plus a 16-byte header; use the source constants, not the older 48-byte figure in the spike document. Its 4,096-slot hard cap corresponds to 245,776 bytes, not the typical transfer size.
- [`AttributeTracker`](../src/rendering/AttributeTracker.js) already supports configurable-resolution node/edge index targets and optional depth. WebGPU uses an integer index format where supported. This is a starting point for the user's proposed approach, but enabling `trackDepth` can add separate depth-color rendering work. Do not assume the existing picking configuration is a free label visibility pass.
- [`WebGPUReadbackPool`](../src/rendering/resources/WebGPUReadbackPool.js) already batches texture-region copies and reuses small buffers. Its pointer-read allocation policy is not a bounded scheduling policy for continuous candidate discovery; do not reuse it unchanged for unlimited background requests.

## Proposed data flow

```text
Existing GPU node resources + current camera/interpolation/state
                         |
             low-resolution node ID + depth
                         |
          GPU tile reduction / bounded candidate selection
                         |
        compact IDs + scores + sampled world centers + metadata
                         |
            one asynchronous bounded readback
                         |
       existing membership rules and bounded label placement
                         |
                    existing SVG

Resident world-position cache + current camera -> per-frame label attachment
```

The image remains on the GPU. Do not download and scan the whole framebuffer on the CPU in the proposed production path. Do not upload graph-sized position/state buffers or introduce a caller-maintained buffer. Existing small camera uniforms and bounded label-ID lists remain permissible; measure any new CPU overhead rather than promising literally zero CPU work.

### Index and depth representation

Start with two fixed experimental dimensions at the established 1280×720 CSS viewport: 256×144 and 512×288. Decouple these dimensions from DPR; `AttributeTracker.resolutionScale` currently scales physical pixels, so explicitly convert when using that API. Preserve aspect ratio on resize. This changes the selection sampling grid, never the graph's display resolution or rendering quality.

An `r32uint` ID target plus `depth32float` attachment requires a nominal 288 KiB or 1.125 MiB respectively, before alignment, staging, driver storage and any additional targets. Prefer sampling the depth attachment on the GPU where its usage/format permits, rather than rendering another depth-color pass solely for label reduction. Audit allocation and render-pass counts. Preserve full integer IDs and the established invalid-ID convention; never round-trip IDs through floating-point color or silently overflow an ID-plus-one encoding.

The node pass must match effective position interpolation, size, outline, semantic zoom, clipping and discard state. Use existing shader definitions where practical and tests for the rest. A pixel's depth describes a rendered surface, not necessarily its node center. Gather the actual world center from the matching GPU resources for label anchoring; do not reconstruct the node center by unprojecting an arbitrary visible fragment.

Reduce pixels to a bounded spatial candidate pool on the GPU. Use deterministic cell ownership, score ordering and full-ID tie breaks. Retain multiple offers or the existing shifted-grid strategy where needed; a single global top-score list can concentrate labels on one side. Match the baseline's candidate cap and selection cadence in the first comparison. Changing those at the same time would confound the result. Pack world centers in the returned records to avoid a redundant immediate read of newly discovered nodes, as the current reducer already does.

### Visibility is a policy change, not just a storage change

A single nearest ID per pixel cannot represent every potentially labelable node. Tiny nodes may miss low-resolution samples; large foreground nodes can cover many pixels; transparent layers may all contribute visibly. The existing selector can choose projected nodes that do not win a depth test. Consequently, nearest-surface selection is **not mathematically equivalent** to the existing candidate pool.

First visualize the proposed ID/depth targets and quantify these differences. Define and test the intended policy for opaque, smooth/weighted and additive modes before adopting the backend. Do not silently equate nearest depth with visible contribution in transparency. Minimum-size inflation/conservative footprints must be a separately measured option because they also alter which node wins a sample.

Preserve 2D render-order semantics where node depth testing is disabled; a nearest-depth rule cannot be imposed there merely because the experimental target has a depth attachment.

Preserve the existing selected/highlighted admission and budget rules through a GPU priority path or established bounded priority inputs. A priority node must not become ineligible solely because it lost a coarse pixel. Preserve virtual hover separately from canonical membership. If finding all priority nodes requires another GPU scan, include it in the cost. Do not substitute a CPU graph scan or silently truncate an arbitrarily large selected set to an upload list.

ID/depth candidate discovery does not solve text-rectangle collisions, font measurement, or temporal placement. Keep those rules unchanged initially. If the experiment cannot preserve an existing label feature, retain it as an opt-in research backend and document the semantic difference; do not call it an equivalent-output optimization.

### Smooth updates and bounded latency

Treat anchor tracking, candidate discovery, and membership replacement as separate activities:

1. **Every rendered camera frame:** reproject the bounded resident world-position cache with the current camera, apply existing clipping, and update attachment. A stopped graph needs no fresh GPU positions merely because the user zooms or rotates. Never reuse old screen coordinates from an asynchronous candidate result as current anchors.
2. **Asynchronous discovery:** begin with one in-flight reduction plus one newest pending request, as today. Capture camera, viewport, topology, filter/style, device/resource generation and sampled position/interpolation metadata. Discard structurally invalid results. Camera-old results may supply compatible world centers, but their old visibility/ranking must not be mistaken for a current view; revalidate bounded offers and request a fresh selection.
3. **Membership:** apply current priorities, replacement budgets and hysteresis. Do not rebuild the entire resident cohort on every completed map. Do not let hysteresis keep an offscreen cohort indefinitely; measure recovery after motion ends and spatial coverage, not just total count.
4. **Running layout:** measure age from the actual GPU sample, not callback time. Keep resident tracking independent of a slow discovery job. Do not reject every result merely because the layout advanced while it was in flight: that can starve updates. Preserve structural validation and record position lag explicitly.

A two-slot staging experiment is reasonable only after measuring the one-slot path. Slots cannot be reused while mapped/in flight; no queue of historical camera requests. Mapping asynchronously avoids blocking JavaScript but still waits for the buffer's GPU use. It cannot remove an already busy GPU queue. See the [WebGPU buffer-mapping contract](https://www.w3.org/TR/webgpu/#buffer-mapping). Avoid per-frame global queue-completion waits. Reuse/free slots on success, failure, device loss and disposal.

Combining candidate results and resident positions into one map is a separate transport experiment. Both must refer to coherent sources; do not delay urgent resident tracking or pointer picks merely to fill a larger batch. Compare a GPU gather with the existing tiny copy list before replacing it. With stopped layout, neither is likely to address a cost that occurs on almost every camera frame.

With running GPU layout and CPU-managed SVG, delayed position samples cannot provide perfectly current anchors by themselves. Camera reprojection fixes camera lag, not node-motion lag. Do not hide that limitation with unvalidated extrapolation or long smoothing. A GPU-attached text renderer could address that different requirement, but it is not the first experiment and would require a separate font/export/feature-parity plan.

Adaptive discovery rate or resolution comes **after** a useful fixed-setting optimization. It must have explicit minimum coverage, freshness and recovery gates. Reducing selection frequency is not an equal-work speedup. Hiding ordinary labels while rotating remains a last resort and is not part of this experiment.

## Execution sequence and decisions

### 0. Preserve an exact parent and create the experiment branch

The current checkout is `codex/rendering-optimizations`, HEAD `25057feccef191cc45d125684f9582255ee1c85c`, with uncommitted accepted fixes and profiling artifacts. HEAD alone is not the current measured implementation. Preserve/review those changes and create a named baseline checkpoint before branching; do not reset them or sweep unrelated/untracked files into a commit.

Proposed branch: `codex/label-index-depth-experiment`. Record baseline commit, complete source hash, dependency versions, harness hash and dirty-file manifest. The latest SVG/attribution source snapshot hashes to `22b83e7d48d69216b8d9ad2a561f8a6e2cd2f15f859f709d9f1296c3af64c662`; verify again at implementation time. Keep rejected experiments in artifacts, outside the active production source.

Deliverable: immutable baseline and a branch/worktree whose starting source matches it. No baseline update until a candidate passes its gates.

### 1. Resolve the integration attribution before building a replacement

Reuse the cooled-network harness and extend it to replay the **same bounded label-entry stream over the same graph**. Compare normal labels, labels off, replayed visible SVG without membership/placement/discovery, and the identical replay hidden. Include turnover/cluster/expand behavior captured from the live pipeline. The existing fixed-count test changed only transforms and retained identities; the newer SVG-only test removed the graph. This proposed replay connects those two controls.

Measure lightly instrumented frame intervals separately from detailed scopes. Track selection finalization, membership, conflict audits, placement, SVG updates, readback request/submission/completion, pending age and accepted/rejected result counts. Correlate slow frames with these events without treating correlation as proof. Record browser focus, errors and actual label count, including fading entries.

Decision: if graph-plus-replay has essentially the same penalty without candidate discovery, index/depth replacement is unlikely to fix that penalty alone. Preserve the result and prioritize integration/scheduling investigation. If decision bursts dominate, investigate avoiding redundant planning using current revision/dirty information before moving that bounded logic to WASM. Existing rank-prefix/deadline optimizations and rejected placement experiments are not new candidates.

### 2. Measure current transport independently

On the same prepared graph, collect copy counts, CPU encoding cost, bytes, map delay and position-sample age. Use the exact baseline requests. Only if command encoding is material, compare one GPU gather against the existing per-ID copies. Only if lane coupling is material, compare bounded scheduling changes. Preserve exact outputs and all priorities. A transport candidate must pass the full-scene gate, not merely reduce map count.

Deliverable: report distinguishing transfer volume, CPU encoding, queue/completion delay and displayed-anchor age. This stage may conclude that no transport change is warranted.

### 3. Add an opt-in ID/depth backend with inspectable output

Introduce a separate label-candidate backend behind a development-only switch. Share renderer resources through an explicit borrowed-resource contract; do not mutate the picker's user-facing configuration to serve labels. Render nodes only for label discovery, unless a proven visibility rule requires edges. Measure existing tracker reuse versus a purpose-specific pass; include every depth/priority pass.

Add debug views of ID, depth, eligible cells and chosen centers; make these inspection-only. Unit tests and small GPU oracle fixtures must establish deterministic IDs/ties, depth correspondence, invalid/background handling, clipping, filtering, interpolation and resource lifetime before million-node timings.

Deliverable: inspectable candidate output at both fixed resolutions, with a documented eligibility policy and cost counters. Do not yet change membership/adaptivity.

### 4. Integrate GPU compaction, then compare complete interaction

Consume the map in compute, compact bounded records, and feed the existing label selector/transition/placement interfaces. Keep caps, text, style, labels and rendered graph unchanged. Integrate world-center reuse and generation metadata. Verify priority nodes, offscreen rejection and final recovery before performance trials.

The current Safari harness only swaps four label-system prototypes. **It cannot benchmark a changed reducer, tracker or shader as written.** Extend it to create/switch complete backend instances on the same settled graph, outside timing, with teardown and pipeline warmup. Alternatively use independently frozen complete builds with a verified identical prepared-position input; independent randomly initialized/cooled scenes are not a matched substitute. Restore/reset label state and pending work between trials. Never hot-swap shader code through a stale pipeline cache.

Run identical-source controls, then at least five alternating/reversed matched pairs per primary condition. Resolve noise or contradictory results with more pairs. Compare backend cost and complete application cadence/quality separately.

### 5. Test stability changes individually if still needed

First address any coarse-grid aliasing, repeated winners and stale admissions in the fixed backend. Then, in separate comparisons, test bounded double buffering, visibility hysteresis, or adaptive discovery. Reset from the last accepted parent for each. Keep camera tracking current throughout. Reject a speedup achieved by fewer usable labels, slower convergence or stopping the layout during interaction.

### 6. Consider shared picking only after a label benefit

Reuse ID/depth resources only when their camera, scene revision, resolution and visibility semantics satisfy the consumer. A coarse map can guide a precise local picking pass; it must not replace exact node/edge hit behavior with low-resolution guesses. Keep clicks complete and independent from coalesced hover/background label work. Existing batching already combines ID/depth readbacks; count additional passes/maps rather than claiming that as a new optimization.

Deliverable: optional separate picking experiment. Label performance does not depend on completing this extension.

## Workloads, measurements and acceptance

| Axis | Required comparison |
| --- | --- |
| Primary | Native Safari, 1M nodes/2M edges, fully cooled and stopped; 120-label budget, same viewport/DPR, full original rendering. |
| Motion | Four zoom legs, rotation out/back, dense concentration/expansion, quiet recovery; separate native-input correctness checks. |
| Running layout | Start from the same prepared layout/checkpoint, explicitly reheat identically and keep layout running during input. Restore dynamic GPU state between trials; record epochs/alpha/progress. Do not compare independently evolved geometry as equal work. |
| Scale | 100k, 1M and 2M nodes with recorded edges; a small scene for overhead. Expand only after the primary case passes. |
| Rendering | 2D/3D, perspective/orthographic, supported blend/MSAA combinations, default and density/AO/advanced configurations. Test node-only diagnosis separately from full-graph acceptance. |
| Interaction and state | Selected/highlighted/virtual hover, color/opacity changes, filters apply/clear, size/outline changes, interpolation, topology edits, resize/DPR, pause/resume, device loss, exports. |
| Browser/backend | Native Safari WebGPU is the performance target. Chrome WebGPU is a control. WebGL2 retains its existing supported path and must pass regression checks. A WebGPU-only experiment does not authorize a CPU framebuffer-scan fallback for WebGL. |

Record per-phase and whole-trial submission/RAF interval P50/P95/P99, long-frame counts, submissions/s, CPU scopes, readback latency/bytes, sample age, occupancy, identity churn, admissions, clipping/anchor error and recovery time. Report GPU execution timings only when actual timestamp queries are available; map completion time is not shader time. Instrumented and lightly instrumented runs are separate.

Coverage needs a denominator: measure occupied label cells against eligible network cells, or compare a deterministic reference at the same camera. A graph itself concentrated on the right should not be penalized for right-sided labels. Include deliberately balanced left/right clusters and the user's zoom-out/rotate scenario. One hundred and twenty entries alone is not proof of good coverage.

Before candidate timing, freeze gates from identical-source variation. A suggested practical target is at least 10% lower motion P95 interval, beyond control variation, with no material throughput regression; report a smaller proven result honestly rather than moving the threshold afterward. Require no reproducible regression beyond the measured control envelope in other required workloads. A coverage-only improvement is reported separately and does not establish a stutter fix.

Require exact contract parity for IDs, priorities, filters, clipping and unchanged main-graph output. Stopped-scene anchor projection should agree within one CSS pixel with the current-camera oracle (separate anchor from intentional text offset). Running-layout sample age and anchor error must not regress. Freeze maximum recovery/churn/coverage bounds from the baseline and small-scene oracle before comparing candidates; do not invent a latency guarantee that the measured queue cannot meet. No permanently stranded cohort after input stops. Candidate identities may differ because eligibility changes, so any changed visibility policy must be explicit and reviewed rather than hidden behind a screenshot comparison.

Run `npm test`, `npm run build`, `npm run test:e2e`, `npm run test:e2e:headed`, and `npm run test:e2e:webgpu` for a renderer/backend implementation. Extend reducer/orchestration/host/placement tests and real GPU oracle tests. Replay failures on the matched baseline; report inherited failures and skips rather than claiming a fully green matrix. Update `docs/webgpu-storage-buffers.md` with every new/re-specialized GPU buffer or texture, and `CHANGES.md` for accepted behavior. Update source annotations for any public API; do not hand-edit generated declarations.

## Stop conditions and expected outcome

Reject or keep research-only a variant that improves its microbenchmark but worsens full-scene interaction, needs graph-sized CPU work, starves priorities/small nodes, corrupts transparent visibility or picking, grows a backlog, or achieves speed by weakening label coverage/freshness. If the extra raster and priority passes outweigh compute savings, keep the current reducer. If only adaptation helps, report its responsiveness tradeoff separately.

The most promising version of the user's idea is **GPU ID/depth generation followed by GPU reduction and a compact asynchronous result**, with independent current-camera tracking. A full image download plus CPU scan is not the proposed route. The experiment's purpose is to determine whether this changes the actual Safari bottleneck, not assume that an architectural rewrite must be faster.

## Validation of this planning change

The production source hash still matches the latest attribution/SVG baseline above. All 1,026 unit tests pass, and all 13 local links in this plan resolve. This turn adds documentation only: the experiment branch/backend is not yet created, and no new browser-performance or feature-parity result is claimed.
