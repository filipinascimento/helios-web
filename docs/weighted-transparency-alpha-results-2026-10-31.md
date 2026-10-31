# Weighted transparency: reuse accumulation alpha

## Scope and baseline

Step 6 compares the preceding accepted source at `045d443` with the single-attachment implementation on `codex/rendering-optimizations`. That baseline includes the October 30 performance recheck; its renderer is the same production code as `b2e4e24`. Separate source-identical controls estimate run-to-run variation, and a cumulative comparison uses the original `4ea4d49` checkpoint.

**Decision:** retain the change for its equivalent weighted resolve and reduced render-target storage/work. No new CPU buffer-maintenance path is introduced. Application timings do not establish a general frame-rate improvement or regression. All 174 deterministic integration captures are exact; broader screenshot, timing, and inherited browser-suite limitations are documented below. The tested candidate source SHA-256 is `9add717ef1ef21de0ea18b25d33d69d4cea397cab9161dd08b4655b35dea65c6`.

## What changed, and why the result is equivalent

For each contributing edge fragment with RGB color `c` and weight `w`, the old shaders wrote:

```
colorAccum = (c.r * w, c.g * w, c.b * w, w)
weightAccum = (w, 0, 0, 0)
```

Both attachments started at zero and used additive ONE/ONE blending, including alpha. Both weight channels used half-float storage. Consequently, `colorAccum.a` and `weightAccum.r` contained the same sum. They were sampled at the same coordinates with the same linear filtering. Nodes did not alter the accumulated weight: WebGL's node prepass masked all color writes, while WebGPU drew nodes into the main target.

The new shaders retain the first output and read its alpha during resolve. Alpha remains the **unclamped accumulated weight**, which can exceed one, including the forced-visibility weight of 1000. Only the final opacity is clamped. Denominator protection, premultiplication, and the existing backend-specific normalized/tonemapped/bright formulas are preserved. This change does not try to make WebGL and WebGPU's existing tone-mapping formulas identical.

The second texture, fragment output, pipeline target, clear, resolve binding/sample, and resource cleanup were removed together. The incomplete-WebGL-framebuffer error path now releases its local allocations. The logical `render.weighted.webgpu.weight` diagnostic remains as an explicit alias of color alpha; the reference-keyed resource map contains only the physical texture.

## CPU and resource behavior

No CPU weight array, manual buffer maintenance, graph-size loop, data repacking, per-frame readback, or new production invalidation check was added. Filters, color mappers, GPU position delegates, density, labels, AO, and picking use their existing inputs and revision paths. Existing filter/mapper CPU work is not claimed to disappear. The production hot path removes work, including one WebGL clear-array allocation and texture binding sequence, plus WebGPU attachment/view/binding entries.

GPU timing and upload diagnostics are optional code in `scripts/performance`, outside the library. Timer readbacks happen after the measured window. Uninstrumented CPU and completed-window comparisons use neither timer nor diagnostic wrappers.

Nominal attachment storage, excluding unchanged depth and other targets:

| Backend | Before | After | Reduction |
| --- | --- | --- | --- |
| WebGL | two RGBA16F targets, 16 bytes/pixel | one RGBA16F target, 8 bytes/pixel | 50% |
| WebGPU | RGBA16F + R16F, 10 bytes/pixel | one RGBA16F target, 8 bytes/pixel | 20% |

| Target size | WebGL bytes avoided (MiB) | WebGPU bytes avoided (MiB) |
| --- | ---: | ---: |
| 1280 × 720 | 7.03 | 1.76 |
| 1920 × 1080 | 15.82 | 3.96 |
| 3840 × 2160 | 63.28 | 15.82 |

These are format-and-dimension calculations, not measured driver peak memory, compression, or bandwidth. The benchmark records actual owned texture objects and their formats/extents separately. The former WebGPU RGBA16F weight-allocation fallback would have used the same nominal bytes as WebGL; it is no longer needed.

## Correctness checks

The real-GPU numeric oracle uses independent dual-target reference accumulation and the production fragment/resolve shaders. It checks empty accumulation, zero weight, a sub-epsilon weight, overlapping weights below and above one, and the 1000-weight forced-visibility scale. Accumulation and resolved pixels match exactly on WebGL and native WebGPU. WebGPU resolve is checked at sample counts 1 and 4.

The integration oracle captures retained render targets rather than relying on DOM presentation timing. **All 174 final captures are RGBA-exact against baseline: 87 per backend.** Coverage includes:

- All four weighted modes, line/quad geometry, and 2D/3D cameras.
- Node and edge color changes through the public mapper API, including independent node-only and edge-only edits.
- Combined node/edge filters, an empty graph, removing every edge while retaining nodes, clearing filters, and exact restoration.
- Switching through ordinary alpha; selected and forced-visible edges; node blending; shading, AO, and density together.

Additional passing checks cover visible labels, transparent PNG alpha and requested output dimensions with internal supersampling, resize, postprocess binding replacement, and moving GPU-layout positions with native GPU label reduction and stable density-weight revisions. Retained-target captures do not include DOM label pixels; benchmark screenshots and label snapshots provide separate label evidence.

965 unit tests and the library build passed. The final focused browser set passed all 10 tests; the corrected headless candidate checks and baseline parity checks also passed.

### Full-suite results and baseline controls

The audit extends the repository's Playwright configuration with `testMatch: '**/*.spec.js'` so Node unit files are not collected as browser tests, and uses a bounded JSON reporter. The two full matrices use four workers; the dedicated native WebGPU run and baseline controls use one. The default matrix includes the configured headed WebGPU project. Commands, individual statuses, and failure messages are retained in the evidence.

| Run | Passed | Failed, including timeouts | Skipped |
| --- | ---: | ---: | ---: |
| Full headless matrix | 416 | 44 | 7 |
| Full headed matrix | 425 | 35 | 7 |
| Dedicated native WebGPU | 36 | 2 | 3 |

The full matrix remains nonzero. Three headless failures came from the new test initially expecting supersampling to double the final PNG dimensions. Export renders at the larger internal size and resamples to the requested dimensions. That test expectation was corrected; the final test passes on both sources. Four newly observed headed UI/label failures passed in isolated baseline and candidate rechecks. The remaining failures match earlier audits; selected picking/export failures were also rechecked. Across 15 isolated checks per source, both had the same 9 passes and 6 failures. Full-suite failure details and rechecks are retained in the evidence rather than reclassified as a green matrix.

A separate public-option audit found a **pre-existing WebGPU limitation**: weighted rendering with 4× canvas MSAA (`antialias: true`) fails on both baseline and candidate because its single-sample accumulation target is paired with a four-sample depth attachment. Default single-sample rendering passes on both. The 4× resolve shader variant itself passes the numeric oracle. Supersampling is a separate path and passes the integration/export checks. No fallback or workaround was added for this existing MSAA issue.

## Performance method

Measurements run sequentially on Apple M4/32 GiB, macOS Darwin 25.6.0, Chrome 156.0.8078.80, Node 24.10.0. WebGL uses ANGLE Metal on M4; WebGPU reports the native Apple Metal adapter. Backend, geometry counts, weighted support, quality settings, and label reduction are asserted. No browser tests run concurrently with benchmarks.

Main comparisons use five paired repetitions in alternating A/B order. CPU submission is wall time inside `renderer.render`, including any driver waiting; it is not a complete CPU profile. Completed-window time includes the final GPU drain and any frame-loop mutations, but is not presentation latency. GPU pass queries are reported separately. WebGL accumulation includes its depth-only node pass; WebGPU resolve may include nodes. Compare a pass within one backend, not directly between APIs.

Color workloads change constant node/edge mapper colors every frame. Filter workloads change a numeric node filter every eight frames and record the resulting active node/edge counts. Both restore their starting state before the final image. Capacity runs at 2M nodes/4M edges use shorter windows; their timing is less stable than the longer main runs.

## Measured results

### Uninstrumented application measurements

Each row has five paired repetitions. Times are medians of the per-run measurements; the percentage is the median of the five paired percentage changes, so it need not equal the percentage change between the displayed medians. Negative means less time. The 100k cases use 120 measured frames; the 1M cases use 60.

| Backend / workload | Nodes / edges before filtering | Completed ms/frame, before → after | Median paired change | Paired range | CPU submission p50 ms, before → after |
| --- | --- | ---: | ---: | ---: | ---: |
| WebGL weighted 3D | 100k / 200k | 9.382 → 9.240 | −1.11% | −2.18% to +0.28% | 8.7 → 8.5 |
| WebGL colors each frame | 100k / 200k | 13.677 → 13.469 | −1.74% | −4.79% to +1.26% | 5.9 → 5.8 |
| WebGL filters every 8 frames | 100k / 200k | 8.305 → 8.298 | +0.12% | −0.61% to +0.49% | 1.0 → 0.9 |
| WebGPU weighted 3D | 100k / 200k | 8.356 → 8.344 | +0.03% | −0.65% to +0.41% | 0.3 → 0.3 |
| WebGPU colors each frame | 100k / 200k | 10.248 → 10.299 | −0.39% | −2.78% to +0.76% | 2.0 → 2.0 |
| WebGPU filters every 8 frames | 100k / 200k | 8.347 → 8.333 | −0.21% | −0.30% to +0.09% | 0.2 → 0.2 |
| WebGL weighted 3D | 1M / 2M | 74.010 → 73.473 | +0.99% | −12.34% to +4.20% | 72.3 → 70.0 |
| WebGPU weighted 3D | 1M / 2M | 56.530 → 56.677 | +0.69% | −3.59% to +1.94% | 0.5 → 0.6 |

The identical-source `045d443` controls produced paired completed-time changes of:

| Backend / size | Median | Range |
| --- | ---: | ---: |
| WebGL 100k | +0.69% | −1.99% to +4.02% |
| WebGL 1M | +0.64% | −3.44% to +6.98% |
| WebGPU 100k | +0.08% | −1.64% to +0.52% |
| WebGPU 1M | +0.34% | −12.04% to +14.46% |

These application measurements do **not establish an overall frame-rate improvement or regression** beyond the observed variation. The 0.1 ms change in native WebGPU's 1M CPU median is one observed timer tick; source-identical per-run CPU medians also range from 0.2 to 0.6 ms. The evidence for no added CPU buffer-maintenance work is the production data path and upload checks, not a claim that every measured CPU duration must decrease.

Synchronous public color-update API p50/p95 remained 0.2/0.3 ms on both backends. Filter API p50/p95 was 6.1/8.9 → 6.0/8.8 ms on WebGL and 4.2/7.1 → 4.0/7.5 ms on WebGPU. These are the existing filter/mapper calls, outside `renderer.render` and included in the completed window; this optimization does not move their work or add a separate CPU weight update.

### Capacity and combined features

Both revisions complete five pairs at **2M nodes / 4M edges**. Eight measured frames and four warm-up steps per run keep these capacity checks bounded; their short timing windows are noisy.

| Backend / workload | Completed ms/frame, before → after | Median paired change | Paired range |
| --- | ---: | ---: | ---: |
| WebGL weighted 3D | 156.712 → 161.188 | −0.30% | −3.52% to +8.79% |
| WebGL advanced 3D | 1155.287 → 1153.387 | −3.24% | −12.89% to +25.19% |
| WebGPU weighted 3D | 120.713 → 126.012 | −0.48% | −9.24% to +12.22% |
| WebGPU advanced 3D | 1271.113 → 1281.188 | −0.03% | −8.87% to +20.73% |

Advanced 3D retains density, labels, shading, AO, weighted edges, and the moving camera. Native WebGPU retains its GPU label reducer and 120 visible labels; WebGL's visible counts vary with temporal label selection. Neither backend has a demonstrated advanced-scene speedup from this change. Label/image controls are consolidated below.

### GPU queries and image/upload audit

The following are medians of each run's queried pass p50, in milliseconds. All rows have five pairs. They are instrumented measurements and are not used for the CPU table above.

| Backend / scene / resolution | Accumulation before → after | Median paired change | Resolve before → after | Median paired change |
| --- | ---: | ---: | ---: | ---: |
| WebGL 100k 3D, 720p | 17.7003 → 17.3818 | −1.80% | 5.8165 → 5.6262 | −1.63% |
| WebGL 100k 3D, 1080p | 28.3221 → 27.6915 | −2.13% | 9.1362 → 9.1303 | −0.07% |
| WebGL 100k 3D, 4K | 66.9700 → 63.8466 | −4.68% | 20.6048 → 18.8643 | −8.95% |
| WebGPU 100k 3D, 720p | 7.0352 → 6.8744 | −3.06% | 4.9180 → 4.7966 | −2.47% |
| WebGPU 100k 3D, 1080p | 11.4802 → 11.4998 | −0.09% | 7.9620 → 7.8671 | −1.45% |
| WebGPU 100k 3D, 4K | 29.2338 → 28.6348 | −2.26% | 17.4501 → 17.0049 | −2.55% |
| WebGL 100k unshaded 2D, 720p | 23.1610 → 22.6602 | −1.69% | 7.0493 → 6.8030 | −2.21% |
| WebGPU 100k unshaded 2D, 720p | 11.5082 → 11.4089 | −0.55% | 7.1906 → 7.2065 | +0.16% |

At 100k/720p, source-identical query controls show −2.87% accumulation / −3.70% resolve on WebGL and −2.89% / −1.80% on WebGPU. Their respective per-pair ranges are −13.43% to −0.94% / −7.78% to −1.46%, and −7.21% to +3.94% / −3.73% to +1.32%. The small main-pass changes at that size therefore do not establish a causal speedup.

Sparse 1k-node/2k-edge query changes are more resolution-dependent:

| Backend / resolution | Accumulation paired median | Resolve paired median |
| --- | ---: | ---: |
| WebGL 720p | −21.53% | −28.72% |
| WebGL 1080p | −57.65% | −39.57% |
| WebGL 4K | −18.82% | −30.99% |
| WebGPU 720p | −9.62% | −11.29% |
| WebGPU 1080p | +4.52% | +5.90% |
| WebGPU 4K | +1.98% | −1.65% |

These are observed query deltas, not universal performance claims. The sparse WebGL profiles do not have size-and-resolution-matched same-source controls. The mixed higher-resolution native WebGPU profiles receive additional matched controls below.

The pass queries must not be added together and presented as exclusive GPU frame time. At 100k nodes/720p, their sums are approximately 2.0–2.4 times the completed window on WebGL and 1.35–1.46 times on WebGPU. These observed query intervals do not partition the application's wall-clock window. Raw intervals are retained; only like-for-like pass comparisons are considered, and uninstrumented application timing remains the separate end-to-end measure.

Timer-enabled diagnostic counters include the benchmark's own query-buffer setup; they are compared only with equally instrumented runs. Mutation upload checks use diagnostics without GPU timers. Actual weighted texture ownership and nominal bytes are recorded independently of these API counters.

### Cumulative checkpoint comparison

The original `4ea4d49` versus current source comparison uses the same uninstrumented 100k weighted 3D case, 60 measured frames, and five pairs. Completed-time paired changes are −1.86% on WebGL (range −4.29% to +0.16%) and +0.42% on WebGPU (−1.34% to +4.87%). This static-position, moving-camera workload is not the density-style or position-upload workload that benefited from earlier optimizations. It does not establish a cumulative weighted-scene speedup; the immediate-parent comparisons above isolate the present change.

### Final controls and image/upload evidence

Matched native 1k-node query controls confirm considerable variability at the two resolutions with mixed before/after signs:

| Same-source control | Accumulation median change (range) | Resolve median change (range) |
| --- | ---: | ---: |
| WebGPU 1080p | +28.87% (−17.53% to +54.33%) | +34.28% (−24.26% to +45.81%) |
| WebGPU 4K | +5.48% (−16.97% to +27.74%) | +1.42% (−22.52% to +20.41%) |

The small apparent native slowdowns in the candidate profiles are within these observed control ranges. This is evidence against treating their signs as established regressions, not a guarantee about every device or workload.

The complete final harness batch contains **194 pairs / 388 successful runs**, including mutation probes and additional controls, with no failed or unsupported runs. Four earlier exploratory timer-smoke runs are retained separately. The shared executable harness is identical for all 388 final runs; the README was clarified afterward. Exact decoded RGBA comparison finds:

- 167 of the 174 main benchmark pairs are exact. This includes every 1M weighted pair, every 2M weighted-only pair, all color/filter pairs, and both original-checkpoint comparisons.
- Two 100k/1080p weighted pairs differ by at most **one 8-bit channel level**: 343 changed channels on WebGL and 41 on WebGPU, out of 8,294,400 RGBA channels each. The other four pairs of each case are exact. These differences are below the harness's existing threshold of eight levels; no universal bitwise-parity claim is made.
- The other five non-exact main pairs are the 2M advanced scene: three WebGL and two WebGPU pairs. Source-identical advanced controls also differ in two WebGL and four WebGPU pairs. Their visible WebGL label counts span 102–113; native WebGPU retains 120. Label snapshots vary as well. These asynchronously settled screenshots do not establish universal advanced-scene pixel parity or an optimization-induced visual regression.
- Fourteen of the 20 additional control pairs are exact; the six exceptions are the advanced controls above. All sparse controls are exact. The separate retained-target integration oracle remains **174/174 exact**.

Advanced same-source completed-time controls have median paired changes of −1.61% on WebGL (range −5.16% to +7.18%) and −7.33% on WebGPU (−10.13% to +3.46%). The candidate's short advanced windows are also variable; they are capacity/compatibility evidence, not an established speedup.

Mutation diagnostic probes show identical active filter counts on both sources. WebGPU color/filter counters and WebGL filter counters are identical. The WebGL color probe retains all 128 subimage calls and 1,024,000 subimage bytes, with no graph scratch allocation; auxiliary full-image uploads are lower in that candidate run (24,000 versus 36,000 bytes). It does not show an added upload. Across the timed camera profiles, whole-window draw/allocation counts can vary with asynchronous subsystems; those counters are not treated as isolated weighted-pass allocation counts. The directly inspected weighted resources consistently change from two owned color textures to one, with the formats/extents and nominal savings reported above.

## Reproduction and evidence

The [committed evidence JSON](./weighted-transparency-alpha-evidence-2026-10-31.json) contains source/harness/dependency hashes, commands, per-run summaries, paired image hashes/differences, full test statuses, baseline controls, and the MSAA audit. Full raw frame arrays, archived source trees/harness, PNGs, and logs remain locally under `artifacts/performance-comparison/weighted-alpha-*` and `artifacts/optimization-validation/weighted-*`. Use a unique output directory for each invocation:

```sh
npm run perf:compare -- --baseline 045d443 --candidate WORKTREE \
  --renderer webgl --nodes 1000000 --cases weighted3d \
  --frames 60 --warmup 12 --repetitions 5 \
  --output artifacts/performance-comparison/weighted-alpha-example

npm run perf:compare -- --baseline 045d443 --candidate WORKTREE \
  --renderer webgpu --nodes 1000,100000 --cases weighted3d \
  --width 3840 --height 2160 --frames 60 --warmup 12 --repetitions 5 \
  --gpuTiming true --diagnostics true \
  --output artifacts/performance-comparison/weighted-alpha-gpu-example
```

Use the same baseline for both sides for noise controls. See the [harness instructions](../scripts/performance/README.md) and [resource inventory](./webgpu-storage-buffers.md) for scope and interpretation.
