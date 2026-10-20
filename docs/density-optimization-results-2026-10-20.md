# Density weight reuse: implementation and validation

This stage removes repeated density weight preparation and transfer during
camera motion and layout updates. Splat accumulation and compositing still run on
the GPU. Shader calculations, quality, node/edge counts, label budgets, and
advanced-rendering settings are unchanged.

Baseline: `395ab05` (the previous binding/view cache stage). Candidate: `f2b1836`,
including implementation commit `768095c`, a correction for primary attributes
literally named `None`, and preparation of native index storage before acquiring
WASM views. The original checkpoint remains `4ea4d49`. All work is on
`codex/rendering-optimizations`.

## Dependency contract

| Input | Effect |
| --- | --- |
| Network identity, node count/capacity, active-index revision/order, backing storage/offset/length | Rebuild weights |
| Primary/comparison attribute revision, dimension, backing storage/offset/length | Rebuild weights |
| Selected/highlighted state revision and focus mode | Rebuild weights unless focus is off |
| Degree topology, active edge indices/order/storage, endpoint storage, node capacity | Refresh degree values and weights |
| Comparison mode and normalization | Rebuild weights |
| Unknown/missing revision | Recompute on each call; never assume unchanged data |
| Camera, CPU/GPU positions, bandwidth, quality scale, zoom scaling | Reuse weights; redraw splats |
| Colormap, weight scale, topography, range, epsilon, mask, z-score/support correction | Reuse weights; apply current composite settings |
| New/replaced GPU buffer or WebGL weight texture | Upload into the new resource |

The network already exposes its stable active-node/edge index buffers. Density
now reads these directly inside buffer access instead of copying them to separate
WASM scratch buffers. The native writer and direct accessor use the same active
index storage and order. Fresh views are acquired every frame; cache records
retain scalar storage identities rather than WASM views or old heaps.
Degree preparation primes edge-index storage before reading node indices and
reacquires edge indices afterward, so either native buffer can grow without
invalidating a view used by the weight calculation.

The cache reuses the existing owned weight arrays and optional focused index
subset. No extra graph-sized JS copy or GPU readback was added. Degree storage
uses base-network capacity so sparse filtered node IDs remain addressable. The
old degree-cache behavior could reuse unknown versions or size storage by filtered
count; numeric regressions now cover these cases.

As with the other versioned rendering channels, direct writes through a WASM
attribute view must bump that attribute's revision afterward (for example,
`network.bumpNodeAttributeVersion(name)`). Ordinary attribute/state setters
already do this. Unversioned adapters continue to recompute; a known revision
that is not bumped cannot signal an in-place edit without rescanning the data.
Invalidation is conservative: even an order-only change to a degree input can
rebuild its cached values.

Both backends use the weight revision for uploads. WebGL also passes the previous
weight texture dimensions when an update fits existing storage. Switching
difference/log-ratio modes, replacing resources, and returning from export still
refresh the relevant contents.

## Scope and remaining work

This completes the weight/data portion of plan step 4. It does not retain splat
accumulation textures across style-only renders; projection, live delegate
position changes, and export-target lifetime need their own dependency record
before that part is enabled. No FPS gain is inferred solely from skipped CPU
scans or uploads.

The benchmark now has distinct camera-only, property-edit, and focus-edit density
cases. Property/focus mutations occur every eight measured frames. Diagnostic runs
count actual density builds and weight transfers and time weight preparation.
That timing is nested inside `renderer.render`, not an additional CPU cost.
Mutation API time is recorded separately. Diagnostic counters cover the measured
window and final queue drain, during which asynchronous label work can request
additional renders.

## Validation and measurements

Only `artifacts/performance-comparison/density-accepted-*` runs contribute to the
final measurement tables. Earlier `density-stage2-*`, `density-final-*`, and
`density-verified-*` runs are development artifacts, excluded because they used
earlier source revisions or overlapped another benchmark process. The accepted
runner executes every browser experiment and then each test command sequentially;
no benchmark overlaps a browser test.

### CPU submission and weight transfers

Hardware: Apple M4, 32 GiB RAM, macOS/Darwin 25.6, Node 24.10.0, Chrome
155.0.8059.85, native Metal WebGPU adapter. The camera trace uses
1280 × 720, DPR/supersampling 1, static
positions, density quality 1, and the same seed/data/quality on both revisions.
Five paired repetitions alternate A/B and B/A order in fresh browsers.

The table below uses the uninstrumented experiment (`density-accepted-timing`).
Each run has 4 warm-up camera steps, fixed-pose settling and GPU drain, then 12
measured camera steps. CPU values are medians of per-run p50 values.

| Density nodes | CPU render submission before | After | Reduction | Median paired completed-window time change |
| ---: | ---: | ---: | ---: | ---: |
| 100,000 | 1.0 ms | 0.4 ms | 60% | +0.17% |
| 1,000,000 | 6.7 ms | 0.3 ms | 95.5% | −2.43% |

Completed-window changes vary from −1.88% to +4.90% at 100k and from −5.03% to
+7.30% at 1M. Positive means slower. These short sampling windows establish the
CPU-work reduction but do not establish a general FPS gain. Full-resolution
overlapping splats remain expensive on the GPU.

Separate diagnostic runs measured:

| Workload | Weight builds / uploads before | After | Weight bytes before | After |
| --- | ---: | ---: | ---: | ---: |
| Density, 100k nodes, 12 measured frames | 12 / 12 | 0 / 0 | 4,800,000 | 0 |
| Density, 1M nodes, 12 measured frames | 12 / 12 | 0 / 0 | 48,000,000 | 0 |
| Advanced scene, 100k nodes, 12 measured frames plus final drain | median 15 / 15 | 0 / 0 | median 6,000,000 | 0 |

All five runs per row skipped every steady-state weight build/upload on the
candidate. The advanced scene keeps density, 120 automatic labels, shading,
weighted edges, and AO enabled. Diagnostic CPU p50 for that scene fell from
1.1 ms to 0.3 ms; median paired completed-window time changed by +0.35%.
Diagnostic density preparation often rounds to 0 ms after caching because the
browser timer is coarse; this means below timer resolution, not zero CPU cost.

### Million-scale integration

The scale experiment uses one pair per case/size, 12 measured frames and 4
warm-up steps. It is a capacity/feature check, not a statistically established
throughput comparison.

| Workload | Nodes / edges | CPU p50 before → after | Completed frames/s before → after | Candidate density weight uploads |
| --- | --- | --- | --- | ---: |
| Density | 1M / 0 | 6.5 → 0.3 ms | 1.634 → 1.681 | 0 |
| Advanced | 1M / 2M | 7.5 → 0.3 ms | 1.044 → 1.184 | 0 |
| Density | 2M / 0 | 12.3 → 0.3 ms | 0.864 → 0.840 | 0 |
| Advanced | 2M / 4M | 12.1 → 0.4 ms | 0.721 → 0.676 | 0 |

Both advanced cases rendered 120 labels on both revisions with the WebGPU label
reducer, density, shading, weighted edges, and AO active. No size/quality reduction,
CPU fallback, or WebGPU validation error was recorded. The 2M density run avoided
96 MB of weight transfers over its 12 measured frames. The 2M advanced run avoided
120 MB over its measured window plus additional renders during final drain.

The dense synthetic splats and crossing edges produce substantial overdraw;
these frame rates are not estimates for every real graph. Peak GPU/WASM memory
and a 5M-node capacity experiment were not measured in this stage.

### Reproduction

From the repository, with the installed dependency tree recorded in the evidence:

```sh
# Uninstrumented CPU/submission comparison.
npm run perf:compare -- --baseline 395ab05 --candidate f2b1836 --nodes 100000,1000000 --cases density2d --frames 12 --warmup 4 --repetitions 5

# Million-scale weight build/upload diagnostics.
npm run perf:compare -- --baseline 395ab05 --candidate f2b1836 --nodes 1000000 --cases density2d --frames 12 --warmup 4 --repetitions 5 --diagnostics true

# Mutations remain live; two edits per measured run.
npm run perf:compare -- --baseline 395ab05 --candidate f2b1836 --nodes 1000000 --cases densityProperty2d,densityFocus2d --frames 16 --warmup 4 --repetitions 5 --diagnostics true

# Integrated scale, preserving all advanced features.
npm run perf:compare -- --baseline 395ab05 --candidate f2b1836 --nodes 1000000,2000000 --cases density2d,advanced3d --frames 12 --warmup 4 --repetitions 1 --diagnostics true

# Identical-code timing control.
npm run perf:compare -- --baseline 395ab05 --candidate 395ab05 --nodes 100000,1000000 --cases density2d --frames 12 --warmup 4 --repetitions 3
```

### Property/focus mutations and timing controls

Five pairs per mutation case, 1M nodes, 16 measured frames, two edits per run:

| Mutation | Weight builds/uploads before → after | Weight bytes before → after | Median CPU p50 before → after |
| --- | --- | --- | --- |
| One scalar property changes every 8 frames | 16 → 2 | 64,000,000 → 8,000,000 | 6.4 → 0.3 ms |
| Selection switches between two single-node focuses | 16 → 2 | 64 → 8 | 1.9 → 0.3 ms |

Every edit caused a rebuild/upload; the remaining frames reused the result.
For focus edits, the main saving is avoiding the repeated million-node state
scan, since the focused weight buffer contains only one float. All final
mutation images matched above the harness's 8-channel-level threshold.

These are short mutation windows, not a sustained interaction-latency study.
The first baseline focus run had a large throughput outlier (3.8 completed
frames/s versus approximately 59–68 in the other baseline focus runs). It is
retained in the evidence; no focus FPS speedup is claimed.

Identical-code controls use `395ab05` on both sides, three pairs at each size.
Completed-window differences span −2.06% to +1.04% at 100k and −11.20% to −1.74%
at 1M, despite identical source. Their CPU p50 medians are 1.7/1.7 ms at 100k
and 6.2/6.3 ms at 1M. This variability reinforces the distinction between the
large CPU/cache savings and the unresolved GPU/overall-throughput result.

### Correctness and browser regression matrix

The final source passes **947 unit tests** and the library build. The focused
numeric/cache tests cover normalized difference/log-ratio results, same-count
membership/order changes, state priority and focus switching, property storage
and dimension changes, unknown revisions, sparse degree IDs, native index
initialization that grows WASM memory, subsequent heap growth, and new GPU/WebGL
resource identities.

The new browser tests pass in every applicable project of the full matrix:
Chromium WebGL, Chrome WebGL, and native WebGPU. They exercise live property,
focus, filter, order and topology changes; current composite settings; resize and
exports; and running GPU force layout with advancing position revisions, a
constant density weight revision, and the GPU label reducer. The earlier
postprocess binding regression also passes, covering AO/weighted rendering
alongside density and labels.

| Command | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| `npm run test:e2e -- --workers=4` | 401 | 48 | 7 |
| `npm run test:e2e:headed -- --workers=4` | 418 | 31 | 7 |
| `npm run test:e2e:webgpu -- --workers=1` | 32 | 3 | 3 |

The default/headed suites include the configured tagged WebGPU
project as well as their WebGL browser projects. The full suite is **not green**.
44 of 48 failures in the first run and 28 of 31 in the headed run match the
previous full-run failures by project and title. Two of three failures in the
dedicated WebGPU run match the previous serial run.

The remaining eight project/mode/title outcomes were selected for serial
before/after replays, together with the two known native WebGPU state failures.
The control server loads `DensityLayer.js` from `395ab05`; every other production
source module is identical to the candidate. It uses the same browser flags,
installed dependencies, and tests. Selecting parameterized test locations can
expand a target into both 2D and 3D cases.

Each revision finished the serial controls with **8 passes and 4 failures**:

| Control group | Baseline pass / fail | Candidate pass / fail |
| --- | ---: | ---: |
| Headed Chrome edge width and 2D/3D hover-label styles | 2 / 1 | 2 / 1 |
| Headed Chromium label continuity during layout | 1 / 0 | 1 / 0 |
| Native WebGPU deterministic picking and state rendering | 0 / 3 | 0 / 3 |
| Headless Chrome label-state priority | 1 / 0 | 1 / 0 |
| Headless Chromium metrics panel, 2D/3D label styles, autosave | 4 / 0 | 4 / 0 |

The four failures are the same on both revisions: supersampled edge width,
deterministic native WebGPU picking, and the two native WebGPU state-rendering
tests. All other newly observed full-matrix failures passed serially on both.
The [previous checkpoint audit](./rendering-optimization-results-2026-10-19.md)
documents controls for the remaining familiar failures. This audit found no
repeatable new failure attributable to the density change; it does not establish
that the existing suite is reliable or green.

### WebGL, combined changes, and image controls

Native WebGL (ANGLE/Metal on the M4) completed all eight workload cases at 10k
nodes. Stable density and advanced scenes reduced weight uploads from 16 to 0
(640,000 bytes to 0). Property edits reduced them from 16 to 2 (640,000 to 80,000
bytes); single-node focus edits reduced them from 16 to 2 (64 to 8 bytes).
These short runs were mostly display-refresh limited and do not establish an FPS
gain.

A separate 100k-node comparison against the original checkpoint `4ea4d49`
exercises the combined buffer-identity, binding/view, and density optimizations.
Density CPU p50 was 2.5 → 0.5 ms and advanced CPU p50 was 1.2 → 0.4 ms.
Both final images were identical. Completed-window times changed by +6.73% and
+2.19%, respectively; these single pairs are integration checks, not evidence
of improved throughput.

Of 49 before/after image pairs, 42 have identical decoded RGBA hashes and 45 have
no differing pixels above the harness's per-channel threshold of 8. All
camera-only density images are exact at every tested size. The four pairs above
that threshold are advanced scenes with labels: 0.0747% of pixels at 100k,
0.0656% at 1M, 0.0813% at 2M, and 1.2451% in the WebGL 10k case.

Identical-source controls also vary: one native advanced 1M pair differs at
0.1417% of pixels; two WebGL advanced 10k pairs differ at 0.6844% and 0.2069%.
The WebGL before/after images visibly differ in label placement. The controls
demonstrate nondeterminism, but do not reproduce the full 1.2451% difference or
prove that every differing pixel is harmless. Strict pixel parity in labeled
advanced scenes therefore remains unproven. The density numeric tests and live
feature regressions provide separate correctness checks.

Identical-code advanced timing controls also vary: two pairs at 100k differ by
+5.13% and +12.37%, and two at 1M by +5.14% and +13.78%. GPU/whole-window timings
need longer controlled runs before attributing differences of this scale to an
optimization.

### Saved evidence and limits

All **122 benchmark runs (61 pairs)** completed with `ok` status, including
identical-code controls. The
[evidence JSON](./density-optimization-evidence-2026-10-20.json) retains every
accepted report, raw timing samples, feature contracts, source/dependency/harness
hashes, decoded image hashes, command outcomes, full-suite failure details, and
serial control results. PNGs, source archives, and full test logs remain locally
under `artifacts/performance-comparison/` and
`artifacts/optimization-validation/`; those directories are ignored by Git.

The measured benefit is less CPU preparation and fewer CPU-to-GPU weight
transfers while retaining GPU accumulation, compositing, layout, and label
reduction. CPU submission measurements cover `renderer.render`, not the entire
application scheduler or GPU execution. The cache still performs small
dependency checks, and actual property/focus/topology changes still require
their weight calculations.

This stage does not measure GPU timestamps, full-frame CPU traces, peak memory,
pick latency, sustained dynamic-layout throughput, or 5M-node capacity. Results
come from one M4 host with short windows; million-scale advanced checks use one
pair each. Running GPU layout is covered functionally, but its throughput has
not been compared. The next density optimization remains style-only splat reuse,
with projection, position-delegate, and export-target invalidation tests before
enabling it.
