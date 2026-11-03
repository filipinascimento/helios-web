# Safari label optimization experiments

Later work is recorded in [the freshness and clipping follow-up](safari-label-freshness-and-coverage-2026-11-01.md). The retained-source statements below describe this earlier experiment checkpoint.

This follows the [one-million-node cost investigation](safari-label-costs-2026-11-01.md). The baseline already includes the earlier label coverage, placement, and position-cache repairs. Work remains on `codex/rendering-optimizations`.

**Only the two membership CPU optimizations are retained.** GPU candidate reprojection, an adaptive recovery gate, membership-state reuse, and GPU queue caps were tested and rejected for production. They either increased cost, missed the coverage test, or offered insufficient practical benefit. No label hiding, reduced label budget, additional position copy/readback/upload, graph-sized CPU scan, or application-managed update is introduced.

This is not a claim that the large-network Safari label problem is fully solved, or that every workload is faster. The remaining queue latency and coverage failures are documented below.

## Retained changes

1. **Exact replacement deadlines without an all-pairs scan.** Integer semantic/area/visibility/density bands permit an exact rank. Sort incumbent ranks, build prefix-minimum eligibility deadlines, and binary-search the eligible prefix for each challenger. The normal fixed-margin path changes from pairwise work to sorting plus bounded lookups. Legacy numeric scores, noninteger bands/margins, and max-stick behavior retain their original calculation. Dwell, cooldowns, forced conflicts, and strict priority boundaries are preserved.
2. **Avoid constructing unused replacement proposals.** Before Scheduler authorization, the planner only needs to know whether an eligible pair exists. It stops at the first eligible pair instead of allocating and sorting all pair metadata. A weakest-rank lookup also avoids repeated fixed-margin scans for hysteresis classification. Authorized placement still receives the complete eligible incumbent list in the original order. This reduces work without changing update rates or caching membership state.

Only `src/labels/LabelTransitionManager.js` differs from this task's source baseline. Earlier uncommitted repairs in other label files remain intact. The graph-wide selection stays on the GPU. SVG text/outline styles, multiline labels, selected/highlighted priorities, hover handling, and existing label/tracking policies are unchanged.

## Same-input CPU measurements

Node 24.10.0, alternating measurement order after warmup. These are isolated JavaScript benchmarks, **not Safari frame speedups**.

| Work | Before | After | Speedup |
| --- | ---: | ---: | ---: |
| Deadline, 30 residents / 30 challengers | 0.0193 ms | 0.00450 ms | 4.29× |
| Deadline, 120 / 120 | 0.2471 ms | 0.0215 ms | 11.49× |
| Deadline, 480 / 480 | 3.7249 ms | 0.1005 ms | 37.05× |
| Planner without replacement authorization, mixed 30/120 cohorts | 0.4562 ms | 0.0728 ms | 6.27× |

The planner benchmark compares 640 complete proposals and commits against the previous implementation before timing. Unit tests additionally compare 400 seeded deadline fields to exhaustive pair eligibility and 320 band-ranked decisions to the equivalent scalar-score reference across Scheduler authorization boundaries. Checks include forced replacements, cooldowns, rejected placements, and priority ties.

## Native Safari protocol

Safari 26.6.2, Apple M4, 32 GiB RAM, macOS 26.7; WebGPU. The 1M-node demo has 2M edges. The 100k-node demo uses its own default layout sampling settings. Viewport: 1280×720 CSS, DPR 2. Default label budget: 120. Layout pause-on-input is disabled for the running condition.

Each comparison uses two baseline and two candidate trials in ABBA order with layout running, then repeats with layout stopped. A GPU-to-GPU checkpoint restores five dynamic layout buffers before each trial; setup and warmup are outside timing. Four three-second distance sweeps follow base → base/4 → base → base/8 → base. These exercise the **camera API**, not native wheel-event dispatch or rotation. Browser regressions separately exercise pointer/wheel input, rotation, resizing, and label attachment.

Render submissions/s are not presentation FPS. CPU scope timings overlap; the accepted-run profiler records a nested, nonduplicating `label.cpu` scope covering the label callback and candidate finalization. The per-callback figure divides that total by callback count. Safari did not expose GPU timestamps. Readback elapsed times include queue/browser delays, not just copy time.

Visible-label samples count approximate viewport-intersecting SVG entries above 0.5 opacity, excluding the first uninitialized sample. Their average is not time-weighted. Live layout evolves after the shared starting checkpoint; equal initial buffers do not make later running-layout geometry identical.

## Accepted-source Safari results

All 16 accepted-source trials completed without captured JavaScript/GPU errors or pending asynchronous work. Archived source matches current `src/` byte-for-byte and differs from this task's baseline only in `LabelTransitionManager.js`.

| Nodes / layout | Render submissions/s, before → after | Inclusive label CPU per callback | RAF p95 | Sampled visible labels |
| --- | ---: | ---: | ---: | ---: |
| 1M / running | 24.54 → 24.57 | 6.19 → 5.74 ms | 73 → 69 ms | 42.5 → 41.8 |
| 1M / stopped | 21.02 → 21.29 | 2.27 → 1.98 ms | 89.5 → 92 ms | 16.2 → 16.5 |
| 100k / running | 60.40 → 60.33 | 4.39 → 4.16 ms | 18 → 18 ms | 51.5 → 52.5 |
| 100k / stopped | 60.05 → 60.28 | 2.42 → 2.54 ms | 18 → 18 ms | 18.1 → 18.0 |

The running-layout label CPU reduction is roughly 7% at 1M and 5% at 100k in these trials. Render cadence is effectively flat; the measurements do not establish a large frame-rate improvement. CPU/coverage differences with layout stopped vary substantially because the existing API-driven dropouts produce different amounts of label work. The same-input microbenchmarks establish the algorithmic work reduction more directly.

## Rejected experiments

| Experiment | Benefit observed | Why it was not retained |
| --- | --- | --- |
| Unconditional current-camera reprojection of bounded GPU candidates | At 1M with layout stopped, sampled visible labels increased from 16.5 to 61.4 in an API zoom batch | CPU callback rose 2.23→4.81 ms and RAF p95 rose 88→105.5 ms; render submissions fell 21.42→20.51/s. Running-layout million-node coverage checks also failed. |
| Reprojection only after 160 ms and only for current world positions | Activated only in delayed 1M stopped-layout trials; sampled visibility increased 14.6→60.2 | Inclusive label CPU rose 2.23→4.99 ms, RAF p95 76→93 ms, render submissions 23.23→22.14/s. It still missed the million-node coverage check. |
| Reuse unchanged membership state between decisions | Some full membership passes were skipped | Little practical benefit, with additional state-invalidation complexity. Removed. |
| Cap GPU queue to two frames | Running position-map latency fell roughly 291→55 ms; candidate-map latency 314→78 ms | Render submissions fell 24.56→22.39/s running and 20.66→18.30/s stopped. Three frames reduced the loss but also reduced the latency benefit. Not enabled. |

These costs are not all equivalent workloads: reprojection restored labels that the baseline repeatedly failed to display. In the stopped-layout API driver, `interactionIsQuiet` can be true despite repeated immediate camera changes, causing old-camera GPU results to be rejected. The apparent recovery gain must not be generalized to native wheel input. Temporary deep-zoom dropouts remained in these experiments.

The original reprojection experiment missed the 60-visible-label regression threshold with 52 and 47 labels; the matched baseline audit also missed it with 58. The gated experiment reported 46. None of those outcomes was called a pass, and the experimental label-system changes were removed.

Early comparison batches restored inherited profiler methods as own properties, so prototype switching did not exercise every intended change. Those batches are excluded. The corrected harness restores property descriptors. A batch interrupted by Safari closure is also excluded. One intermediate export test was invalidated by a source-triggered page reload; it passed when rerun against stable final source.

## SVG drawing control

Eight additional baseline-only ABBA trials kept selection, tracking, placement, and SVG DOM updates enabled while toggling only test-layer CSS visibility. With layout running, visible → hidden render submissions were **24.56 → 25.10/s**; RAF p95 was **68 → 68.5 ms**. With layout stopped, they were **22.42 → 22.51/s**, with p95 **86 → 86.5 ms**. No runtime/GPU errors were captured.

This is a small throughput difference, not evidence of a large SVG paint/compositing bottleneck in this particular workload. Hidden runs retain the computed cohort, but their coverage samples are would-be entries, not visible text. The control does not establish pure GPU-pass or paint durations and is never used in the application.

## Validation

| Check | Result |
| --- | --- |
| Final accepted source, all unit tests | 1,014 passed |
| Final library build | Passed |
| Final focused browser tests, including WebGL/WebGPU filters/colors, weighted alpha, render modes, export, and tiny rotation | 9 passed; million-node coverage test failed |
| Million-node accepted-source trace | 50 visible labels, 14 occupied cells, 35% canonical coverage, 509 autonomous changes; minimum visible count was 60 |
| Matched baseline million-node audit | Also failed: 58 visible labels, 14 cells, 31.7% coverage, 482 autonomous changes |
| Headed WebGL label checks earlier in the investigation | 8 passed |
| Headless WebGL label checks | 7 passed; 3D selected-only clearing failed on both baseline and candidate |
| Intermediate extended GPU checks | 30 passed; million coverage failed; one export check was invalidated by a source-triggered reload and passed in the stable final rerun |

The earlier extended checks covered 2D/3D text, selected/highlighted priority, multiline labels, hover and large nodes, resize attachment, AO, density, filtering, color changes, and exports. They are distinguished from final-source reruns in the evidence. The entire unrelated browser matrix was not rerun or declared green. The retained source changes preserve decisions in the same-input oracles, but the persistent capacity-test failure remains unresolved; it is not waived or redefined to pass.

## Remaining work

The large-network limitation includes GPU/browser queue latency, expensive dense graph rendering, and label selection/placement churn as the camera crosses the cloud. A tiny readback can still arrive hundreds of milliseconds late. Moving the bounded membership calculations to WebAssembly would not remove that delay. The isolated JavaScript improvements are worthwhile, but they do not remove the main rendering bottleneck.

The strongest architectural next experiment is GPU-anchored label rendering: retain bounded text/glyph data on the GPU and use the same position/interpolation/camera resources as the nodes. That could remove tracking readback from drawn-anchor updates. It needs explicit parity for fonts, outlines, multiline text, selected/highlighted/hover labels, WebGL, and vector export. It is not implemented or a proven speedup in this change.

Before enabling an adaptive render or label budget, compare presented latency and throughput under actual wheel/rotation input, large point sizes, AO, density, and transparency combinations. The tested queue cap is a latency/throughput tradeoff. Reducing ordinary-label counts or hiding them during motion remains a later option; neither is enabled here.

## Reproduction

Use [the native Safari harness](../scripts/performance/safari-labels/README.md) and the two CPU benchmark scripts. The harness freezes both source trees, disables HMR, verifies completion/errors, and preserves raw reports. [Machine-readable evidence](safari-label-optimizations-2026-11-01.json) includes scope summaries, readback times, coverage samples, metadata, and rejected-run explanations. Raw reports and frozen sources remain in local `artifacts/labels-adaptive-2026-11-01/`, `artifacts/safari-labels-final-100k/`, `artifacts/safari-labels-final-adaptive/`, and `artifacts/safari-labels-accepted-cpu/`.
