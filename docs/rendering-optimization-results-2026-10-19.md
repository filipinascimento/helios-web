# First rendering optimization implementation

Branch: `codex/rendering-optimizations`. Original renderer checkpoint: `4ea4d49d811ef8ab78b5211b64fd5a223c9ec0bc`. The implementation covers plan steps 2 and 3, with the allocation instrumentation needed to evaluate step 3.

The confirmed improvement is fewer native WebGPU allocations. In the combined 10k-node scene, median bind-group creation fell from 302 to 22 and texture views from 812 to 92 over 40 frames. The uninstrumented runs did **not** establish a CPU or frame-rate improvement. Scale checks passed through two million nodes and four million edges with density, labels, shading, weighted edges, and AO enabled.

## Changes and feature contract

`16387ea` corrects backing-buffer identity in WebGPU and WebGL upload caches. Previously, interpolating an ArrayBuffer into a string could treat two different equal-sized buffers as identical. The cache now uses weak numeric identities plus byte offsets; existing length, version, topology, and count checks still apply. Empty transitions invalidate uploaded length, and unknown content versions cause refreshes. A new backing buffer requires a full upload even when a dirty span is supplied. GPU allocations remain reusable while their capacity and usage permit.

`6c872b1` reuses WebGPU bind groups and default texture views in weighted-edge resolve, AO, and density. Each fixed pass role has at most two entries, supporting alternating GPU layout position buffers. Lookups compare the actual device, layout, and resource identities. Updating a uniform or weight buffer in place leaves its binding valid. Resize, texture replacement, colormap replacement, layout changes, and new GPU buffers cause appropriate reconstruction.

| Pipeline | Reused setup | Preserved work |
| --- | --- | --- |
| Weighted edges | Resolve group; accumulation texture views | Both accumulation attachments, all transparency calculations and resolve modes |
| AO | AO, horizontal blur, vertical blur, composite groups; owned texture views | Prepass, compute passes, contributor settings, quality, resolution, intensity and blur |
| Density | Splat and composite groups for ordinary and log-ratio modes; owned texture views | Weight computation/uploads, projection, splats, comparison, colormaps and topography |
| Labels and tracking | No algorithm change | Existing GPU selection/reduction, label budgets and interaction behavior |
| WebGL2 | Correct backing-buffer upload identity | Existing rendering passes and feature paths |

The cache does constant-sized identity checks; it adds no per-node/per-edge CPU processing, geometry copies, synchronous GPU readback, or quality reductions. It retains no WASM TypedArray views. Existing owners still destroy their resources, and layer teardown clears cached references. The cache excludes presentation surface textures.

## Verification

Unit coverage includes distinct equal-sized buffers, subviews, version/topology/count changes, real WebAssembly memory growth, empty transitions, partial-upload safety, bounded entries, device/layout/resource replacement, alternating layout buffers, AO quality changes, density colormap and log-ratio switches, and teardown.

The native WebGPU regression enables shading, weighted edges, AO, density, and labels together. It checks zero new postprocess groups across ten stable frames, then changes viewport size, AO mode/quality, density colormap/comparison mode, and exports a figure before verifying steady reuse again.

| Check on the implementation | Result |
| --- | --- |
| `npm test` | 936 passed, zero failed |
| `npm run build` | Passed |
| New combined WebGPU cache regression | Passed; zero new groups during stable frames |
| `npm run test:e2e -- --workers=4 --reporter=line` | 400 passed, 45 failed, 7 skipped |
| `npm run test:e2e:headed -- --workers=4 --reporter=line` | 407 passed, 38 failed, 7 skipped |
| `npm run test:e2e:webgpu -- --workers=1 --reporter=line` | 31 passed, 2 failed, 3 skipped |

The full regression matrix is **not green**. In the serial native WebGPU run, the two remaining failures are `tests/states.spec.js:159` and `:170`. Picking and random-position tests that failed in concurrent runs passed serially. Logs and control-run configuration are retained under `artifacts/optimization-validation/` locally. These artifacts are ignored by Git.

### Checkpoint controls, completed October 20

Failed test locations were replayed with checkpoint renderer source (`4ea4d49`) and the same installed dependencies, browser configurations, and headed/headless modes. A temporary Vite loader supplied the checkpoint versions of changed source modules; untouched modules were identical, and new cache helpers were not imported by checkpoint code. The control configuration selected browser specs explicitly, avoiding unrelated Node-test discovery side effects. No source files in the working checkout were replaced.

| Checkpoint control | Passed | Failed |
| --- | ---: | ---: |
| Chromium headless | 2 | 26 |
| Chromium headed | 7 | 11 |
| Chrome headless | 1 | 13 |
| Chrome headed | 4 | 11 |
| Native WebGPU, serial | 5 | 3 |

These controls select failed **locations**, which can expand to multiple parameterized cases; their totals are not a one-to-one count of original failures. Both persistent native WebGPU state-rendering failures reproduced on the checkpoint. The native deterministic-picking failure also reproduced there.

Seven cases initially passed a checkpoint replay but failed a candidate recheck. Additional serial controls covered picking, metrics-worker cancellation, hover-label styles, layout/rotation label continuity, pointer-hover events, and label-state priority. Every remaining candidate failure in those serial controls also failed on the checkpoint; the other differing cases passed on the candidate. No consistent new regression was identified by this audit. This does not make the full suite green: existing failures and timing-sensitive behavior remain visible validation debt.

The strengthened new cache regression passed again after adding explicit render-call counters and uncaptured WebGPU-error checks. It verified at least ten actual render calls with zero new postprocess bind groups, both before mutations and after export.

## Measurement scope

The comparison harness records texture-view creation in addition to existing bind-group/allocation/upload counters. Baseline and candidate use the same harness, dependencies, graph seed, quality, camera trace, and requested features. GPU workloads run sequentially.

API counts identify the allocation reduction directly. CPU time inside `renderer.render` excludes scheduler preparation and GPU execution. Completed-window time includes queue drain but is not a GPU timestamp measurement. No shader execution or general frame-rate speedup should be inferred from reduced allocations alone.

## Measured results, October 20

Environment: Apple M4, 32 GiB RAM, Darwin 25.6.0, Chrome 155.0.8059.85, Node 24.10.0. WebGPU used the native Apple Metal adapter (`isFallbackAdapter: false`). Resolution was 1280 × 720, DPR and supersampling 1. Positions were static, with the same seeded data and camera trace on both revisions. These results cover one machine and one session.

All 94 benchmark/control runs completed with `ok` status. The [committed evidence JSON](./rendering-optimization-evidence-2026-10-20.json) retains run metrics, allocation counters, feature contracts, hardware, source/dependency/harness hashes, regression-control outcomes, and image hashes. Full raw samples, PNGs, and source snapshots remain locally under `artifacts/performance-comparison/binding-stage1-*`.

| Experiment | Runs | Repetitions per case/size | Measured / warm-up frames |
| --- | ---: | ---: | ---: |
| 10k weighted, density, advanced; diagnostic counters | 30 | 5 paired | 40 / 10 |
| Same 10k cases; instrumentation disabled | 30 | 5 paired | 40 / 10 |
| Same three cases at 100k; diagnostic counters | 6 | 1 paired | 16 / 6 |
| Nodes and advanced at 1M and 2M | 8 | 1 paired | 12 / 4 |
| All six WebGL2 cases at 10k | 12 | 1 paired | 16 / 6 |
| Identical-checkpoint advanced controls at 100k | 4 | 2 paired | 16 / 6 |
| Identical-checkpoint advanced controls at 1M | 4 | 2 paired | 12 / 4 |

### Allocation reduction

Medians over the five 10k diagnostic pairs:

| Case | Bind groups: before → after | Reduction | Texture views: before → after | Reduction |
| --- | ---: | ---: | ---: | ---: |
| Weighted 3D | 52 → 12 | 76.9% | 252 → 92 | 63.5% |
| Density 2D | 92 → 12 | 87.0% | 212 → 92 | 56.6% |
| Combined advanced 3D | 302 → 22 | 92.7% | 812 → 92 | 88.7% |

These are whole-window API counts, including tracking and label work outside the optimized passes. The optimized passes themselves create no new bind groups in the stable-resource browser regression. Remaining allocations are not hidden by the counter. Small count differences between repetitions come from other scheduled work; individual values are retained in the evidence.

`writeBuffer` bytes were identical in every paired 10k diagnostic run: 38,720 bytes for weighted rendering, 1,643,840 for density, and 1,710,000 for the combined scene. This stage does not eliminate density weight uploads.

### Timing result: no established throughput gain

| Uninstrumented 10k case | Median CPU submission p50: before → after | Median paired completed-window time/frame change |
| --- | ---: | ---: |
| Weighted 3D | 0.20 → 0.20 ms | +1.03% |
| Density 2D | 0.30 → 0.30 ms | +0.12% |
| Combined advanced 3D | 0.40 → 0.40 ms | −0.12% |

Negative time change means less time. These short scenes were largely display-limited near 120 submissions/s, and CPU values are small and quantized. The mixed timing changes do not establish a speedup. Reduced native-object creation is the measured reason to retain this change; GC pressure, peak driver memory, and GPU execution time were not measured.

### Scale and current limits

Completed-window frames/s from the short capacity checks:

| Case | Nodes | Edges | Checkpoint | Candidate |
| --- | ---: | ---: | ---: | ---: |
| Nodes 2D | 1,000,000 | 0 | 65.57 | 67.30 |
| Advanced 3D | 1,000,000 | 2,000,000 | 1.195 | 1.157 |
| Nodes 2D | 2,000,000 | 0 | 32.98 | 34.37 |
| Advanced 3D | 2,000,000 | 4,000,000 | 0.606 | 0.589 |

Each row is one paired run with 12 measured frames, so these are capacity/compatibility checks, not statistically established performance changes. Both advanced sizes retained 120 visible labels with the WebGPU reducer, plus density, weighted edges, shading, and AO. No counts, quality settings, or feature budgets were reduced.

The advanced case deliberately has many long crossing edges and substantial overdraw. At roughly 0.6 completed frames/s for two million nodes, it remains unsuitable for smooth interaction on this machine. Reusing setup objects does not solve that rendering workload.

### Image controls

41 of 43 before/after PNG pairs had identical decoded pixels. The advanced 100k and 1M pairs differed at 0.072% and 0.142% of pixels, respectively, using the harness's channel-difference threshold of 8.

The identical-source controls reproduced **both exact images** from each differing comparison, verified by SHA-256 of decoded RGBA bytes:

- At 100k, each control pair matched internally, but the two repetitions produced the two different comparison images.
- At 1M, both control pairs reproduced the same two comparison images in opposite orders.

Thus neither differing candidate image was unique to the optimization: the unchanged checkpoint produced it too. All WebGL2 comparison images and the two-million-node images matched exactly. This establishes the observed capture variability without treating screenshots as a substitute for interaction, label-priority, or state tests.

### Reproduce

Run these from the repository. Omitting `--output` creates a fresh timestamped directory. Keep GPU workloads sequential.

```sh
npm run perf:compare -- --baseline 4ea4d49 --candidate 6c872b1 --cases weighted3d,density2d,advanced3d --nodes 10000 --repetitions 5 --frames 40 --warmup 10 --diagnostics true
npm run perf:compare -- --baseline 4ea4d49 --candidate 6c872b1 --cases weighted3d,density2d,advanced3d --nodes 10000 --repetitions 5 --frames 40 --warmup 10
npm run perf:compare -- --baseline 4ea4d49 --candidate 6c872b1 --cases weighted3d,density2d,advanced3d --nodes 100000 --repetitions 1 --frames 16 --warmup 6 --diagnostics true
npm run perf:compare -- --baseline 4ea4d49 --candidate 6c872b1 --cases nodes2d,advanced3d --nodes 1000000,2000000 --repetitions 1 --frames 12 --warmup 4
npm run perf:compare -- --baseline 4ea4d49 --candidate 6c872b1 --renderer webgl --nodes 10000 --repetitions 1 --frames 16 --warmup 6
npm run perf:compare -- --baseline 4ea4d49 --candidate 4ea4d49 --cases advanced3d --nodes 100000 --repetitions 2 --frames 16 --warmup 6 --diagnostics true
npm run perf:compare -- --baseline 4ea4d49 --candidate 4ea4d49 --cases advanced3d --nodes 1000000 --repetitions 2 --frames 12 --warmup 4
```

## Remaining work

Density revision separation, WebGL texture storage retention, weighted attachment reduction, picking readbacks, depth-only AO, shader specialization, dirty spans, and pipeline prewarming remain separate planned changes. GPU timestamps, full-frame traces, memory high-water tracking, dynamic-layout throughput, and pick latency remain measurement gaps. Million-node static scenes exercise scale and feature integration, but do not certify every mutation, layout, hardware, or feature combination.
