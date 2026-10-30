# WebGL attribute texture retention

A [fresh performance recheck on October 30](./rendering-performance-recheck-2026-10-30.md) revisits the slower cases and documents CPU tradeoffs alongside the confirmed gains.

This stage retains compatible WebGL graph attribute texture storage, then uploads
new content with subimages. Full rows use the current input view directly; only
the tail row and any missing-input zero block use bounded reusable scratch.
The graph keeps its existing texture dimensions, formats, indexing, and shaders.
GPU layout continues to provide GPU position textures directly.

The immediate accepted baseline is `d9ab43b`, which includes the preceding density
weight and splat caches. The final candidate is `b2e4e24`, following the initial
`3cae801` implementation. A separate tuning comparison uses `3cae801` as its
baseline; the original checkpoint comparison uses `4ea4d49`. Each experiment
records its exact source manifests and shared harness contract.

## Storage and invalidation contract

A weak map keyed by the actual texture tracks its context, width/height,
internal/external format, and scalar type. A compatible content revision uses
`texSubImage2D`; resizing or changing format redefines storage. Capability limits
are cached for the context lifetime. Initialization and destruction reset these
records; destruction also releases padding scratch.

Content reuse requires a known revision, the same texture, component layout and
scalar type, and matching source backing storage, offset, length, and logical
count. New textures, replacement buffers, WASM heap growth, shifted views, and
unknown revisions refresh content. Inputs are accessed through the existing
buffer-access contract; no graph geometry, layout, or culling moves to JavaScript.

Uploads preserve complete-texture flipped row order and zero padding, including
shorter views overwriting previously populated storage. Alignment, row length,
and pixel/row skips are saved and restored, with no redundant state writes when
already canonical. The graph's normal tiling stays `min(count, MAX_TEXTURE_SIZE)`
by `ceil(count / width)`. No tracker texture format, shader binding, label budget,
density quality, transparency mode, or rendering feature changes.

## Workloads and measurement scope

`positionUpdates2d` edits one existing CPU-backed position per measured frame,
publishes its ordinary geometry revision, and holds the camera fixed.
`advancedPositionUpdates3d` adds weighted edges, shading, AO, density, and 120
automatic labels. Both restore the original coordinate before image comparison.
These workloads exercise existing CPU-backed inputs; they are not CPU layout
implementations. Data and upload payloads remain equivalent between revisions.

Timing and diagnostic experiments are separate. CPU submission is time inside
`renderer.render`, not the full scheduler; mutation API time is recorded
separately and included in completed-window wall time. Completed-window rates
include the final GPU drain and are not GPU timestamps or displayed FPS.
Diagnostic counters distinguish graph-owned texture redefinitions from other
layers, supplied upload bytes, padding-helper source/zeroed bytes, and retained
scratch capacity. Scratch capacity is not total process or GPU memory.

## Measured upload and frame-time changes

The uninstrumented timing series uses five alternating A/B pairs at each size,
24 measured frames and four warm-up steps, on the same Apple M4 / Metal-backed
WebGL renderer at 1280 × 720, DPR 1.

| CPU-backed position updates | CPU submission p50 before → after | Completed frames/s before → after | Median paired completed-window change | Paired range |
| --- | --- | --- | --- | --- |
| 100k nodes | 4.8 → 4.5 ms | 117.936 → 116.335 | +0.44% | +0.19% to +5.32% |
| 1M nodes | 18.7 → 17.6 ms | 47.771 → 50.719 | −6.19% | −6.29% to −4.77% |

A separate longer-window series uses 120 measured frames and 20 warm-up steps,
five alternating pairs, and the same final production source. At 1M nodes,
CPU p50 is **18.5 → 17.3 ms**, completed rates **49.456 → 52.770 frames/s**, and
median paired time **−5.93%** (range **−6.28% to −5.47%**). Its five identical-source
control pairs have median change **0.00%**, range **−0.60% to +2.50%**. All ten
long-window image pairs are exact. This confirms the target-workload benefit in
a separate measurement session with a larger window.

The 1M workload improves consistently across its five short-window pairs. The 100k case is
near display cadence and establishes no speed benefit; its completed-window
results are slightly slower. CPU time is limited to renderer submission and may
include browser/driver waits. These short windows on one host do not establish
sustained performance on other devices.

Three diagnostic pairs at 1M nodes cover 16 measured edits each. Per-run counts
are identical across repetitions:

| Graph upload metric | Baseline | Candidate |
| --- | ---: | ---: |
| Texture storage redefinitions | 80 | 0 |
| Bytes copied by padding helper | 469,768,768 | 6,720 |
| Bytes zeroed by padding helper | 477,102,080 | 7,340,032 |
| Retained graph padding scratch | 21,299,200 bytes | 327,680 bytes |
| All supplied texture-upload bytes | 553,779,200 | 553,779,200 |

Thus the change avoids graph texture redefinitions and almost all padding copies,
while retaining exactly the same upload payload volume. The candidate still has
six non-graph `texImage2D` calls in these windows; tracker-owned uploads have not
been optimized. These are API-level counts, not physical GPU allocation or total
memory measurements.

The integrated 100k-node/200k-edge position-update case retains 120 labels in
all three pairs. Completed rates are 17.862 → 17.918 frames/s, median paired time
+0.21% (range −0.31% to +9.74%). CPU p50 is 54.3 → 54.7 ms. This establishes no
combined-scene speedup despite the eliminated graph padding/redefinition work.
The slow candidate repetition remains included.

Single-pair capacity checks at 2M nodes yield 23.155 → 23.873 completed frames/s
for nodes alone (−3.01% time). The 2M-node/4M-edge advanced case yields
0.830 → 0.810 (+2.47% time), with 113 visible labels on both sides and an unchanged
budget of 120. All these images are exact. The advanced case is still slow; this
optimization does not solve density accumulation or overdraw under position motion.

Identical-source `d9ab43b` controls at 1M nodes have median paired time +0.32%,
range −1.19% to +6.96%. They demonstrate non-negligible timing noise. The separate
`3cae801` → `b2e4e24` tuning comparison at 100k has CPU medians 6.3 → 6.2 ms and
time change +0.05% (range −0.34% to +4.69%); removing redundant state writes has
no independently established throughput gain. The cumulative single pair from
`4ea4d49` at 1M is 47.976 → 51.530 completed frames/s (−6.90% time).

The smoke set covers all 13 workloads on WebGL. Native WebGPU checks exercise
both new position-update cases at 100k, retain 120 labels in the advanced case,
and produce exact paired images. The native WebGPU implementation is unchanged;
its timing variation is not a gain attributable to this WebGL optimization.

The final evidence contains **128 runs / 64 pairs** across performance, diagnostic,
control, tuning, integration, and cumulative-checkpoint batches. All runs finish
successfully on the requested backend; **61 image pairs are exact and three
are unequal**. The original smoke comparison has one unequal image: the advanced 10k position
case has 119 labels before and 120 after, changing 0.589% of pixels above the
8-channel diagnostic threshold. Five identical-source label-control pairs are
exact; five fresh baseline/candidate pairs have three exact images and two with
the same difference. Final label IDs, text, coordinates, and transforms were
added to the harness outside the measurement window for this investigation.

Across the smoke and follow-up runs, only two decoded image hashes occur. Every
119-label frame is identical, and every 120-label frame is identical; both
variants occur on both `d9ab43b` and `b2e4e24`. Label snapshots also match within
each variant. This supports existing temporal label-selection variability, not
a new rendering result unique to this change. It does not establish deterministic
label parity, and all three unequal pairs remain in the evidence. The label
budget and quality settings are unchanged.

## Correctness and suite status

The final production code passes 961 unit tests, the library build, and all ten
focused browser tests. Seven retention-specific unit cases cover storage reuse,
zero padding, flipped rows, integer/float formats, texture replacement, backing
buffer identity and subviews, WASM growth, growth/shrink, unknown revisions,
context limits, error cleanup, and redundant state writes.

The real-WebGL oracle compares retained uploads to a full padded upload for 16
combinations per browser: float/integer data, flipped/unflipped rows, changing
sizes, and short views. Both Chromium and Chrome produce exact pixels with no GL
error and restore pixel-store state. The integrated tests exercise density modes,
style/position/focus changes, AO, shading, weighted edges, GPU layout, labels,
resize, and export. The density image oracle reads a retained target directly;
its preceding screenshot-timing investigation is documented in the
[density stage report](./density-splat-results-2026-10-22.md).

The required browser matrix remains nonzero; it is not a green compatibility
certification:

| Suite | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| Headless | 410 | 44 | 7 |
| Headed | 423 | 31 | 7 |
| Dedicated native WebGPU | 34 | 2 | 3 |

The headed JSON reporter failed with `RangeError: Invalid string length` after
all 461 tests completed. Its line reporter preserved all counts and failure
records. The evidence identifies those recovered records and the original log
hash; per-test pass records and structured attachments are unavailable for that
run. This reporting failure is separate from the 31 test failures.

Failures were compared by project and test identity with the preceding stage.
Five mode-specific failures were not present in that stage's matching full-suite
run: metrics cancellation, label continuity during layout/rotation, random
positions, pointer hover events, and native WebGPU deterministic picking. Serial
controls against the preceding `d9ab43b` source produced **7 passes and 1 failure
on each revision**, including additional tests selected by shared source
locations. The picking failure reproduced on both; the others passed on both.
No repeatable candidate-only failure was found in those controls. Existing
picking, state, export, interaction, and UI failures remain in the full results;
they have not been silently treated as passes.

## Reproduction and limits

```sh
npm run perf:compare -- --baseline d9ab43b --candidate b2e4e24 --renderer webgl --nodes 100000,1000000 --cases positionUpdates2d --frames 24 --warmup 4 --repetitions 5
npm run perf:compare -- --baseline d9ab43b --candidate b2e4e24 --renderer webgl --nodes 1000000 --cases positionUpdates2d --frames 120 --warmup 20 --repetitions 5
npm run perf:compare -- --baseline d9ab43b --candidate d9ab43b --renderer webgl --nodes 1000000 --cases positionUpdates2d --frames 120 --warmup 20 --repetitions 5
npm run perf:compare -- --baseline d9ab43b --candidate b2e4e24 --renderer webgl --nodes 1000000 --cases positionUpdates2d --frames 16 --warmup 4 --repetitions 3 --diagnostics true
npm run perf:compare -- --baseline d9ab43b --candidate b2e4e24 --renderer webgl --nodes 2000000 --cases positionUpdates2d,advancedPositionUpdates3d --frames 8 --warmup 4 --repetitions 1 --diagnostics true
```

The initial `retention-initial-*` series informed the removal of redundant
pixel-store writes; its smoke batch was deliberately stopped. It is excluded
from final performance conclusions. The explicit tuning experiment preserves a
comparison to that implementation. All raw final data, commands, source identities,
contracts, failures, and decoded image hashes are in
[the machine-readable evidence](./webgl-texture-retention-evidence-2026-10-22.json).

No GPU execution-time, peak GPU-memory, pick-latency, live GPU-layout throughput,
or 5M-node capacity claim is made. The 2M-node checks are single-pair capacity and
behavior checks, not sustained performance estimates. This stage does not optimize
tracker-owned texture uploads, weighted attachments, shader variants, clipping,
or the remaining label/layout work in steps 6–12 of the plan.
