# Rendering comparison environment

This harness compares two Helios source snapshots with one shared browser fixture and dependency installation. It serves each snapshot with Vite, launches Chrome sequentially, alternates baseline/candidate order between repetitions, and saves raw measurements and screenshots. It never changes the working checkout.

The renderer checkpoint is `4ea4d49d811ef8ab78b5211b64fd5a223c9ec0bc`. The optimization branch is `codex/rendering-optimizations`.

The [first implementation report](../../docs/rendering-optimization-results-2026-10-19.md) records binding/view allocation savings, unchanged small-scene CPU medians, checks through 2M nodes/4M edges, and baseline regression-test failures. Its linked evidence JSON includes image controls and reproducible commands.

The [density weight reuse report](../../docs/density-optimization-results-2026-10-20.md) compares the next stage against `395ab05`, including CPU time, weight build/upload counts, property/focus mutations, native WebGL/WebGPU, and integrated 2M-node scenes. CPU savings and frame-rate results are reported separately.

## Run

From the `helios-web` repository, use Node 18.19+ and the existing dependency installation (`npm install` if needed). Chrome must be installed for the default `--channel chrome`; `--channel chromium` uses Playwright's installed Chromium. WebGPU defaults to a headed window. macOS WebGPU runs use Metal. Other platforms must provide a working native WebGPU environment; inspect the recorded adapter information before treating a run as hardware performance evidence.

```sh
# All workload cases, 10,000 nodes, three paired repetitions.
npm run perf:compare

# Explicit before/after revisions; WORKTREE snapshots the current src directory.
npm run perf:compare -- --baseline 4ea4d49 --candidate WORKTREE

# Calibrate noise with the exact same revision on both sides.
npm run perf:compare -- --baseline 4ea4d49 --candidate 4ea4d49 --repetitions 5

# Compare all seven glyphs in the legacy ID cycle and an attribute mapper.
npm run perf:compare -- --baseline HEAD --candidate WORKTREE --cases nodes2d,edges2d --nodes 1000000 --nodeShape by-id --candidateNodeShape mapped

# Million-node rendering and edge workloads.
npm run perf:compare -- --suite scale --cases nodes2d,edges2d --repetitions 5

# Density/labels and combined advanced rendering at one million nodes.
npm run perf:compare -- --nodes 1000000 --cases density2d,labels2d,advanced3d --repetitions 5

# Five million nodes is an explicit capacity experiment, not the default smoke run.
npm run perf:compare -- --suite capacity --cases nodes2d --repetitions 1

# WebGL2 uses the same fixture and requested features.
npm run perf:compare -- --renderer webgl --suite smoke

# Allocation/API counters: compare only against another diagnostic run.
npm run perf:compare -- --cases weighted3d,density2d --diagnostics true

# Density cache stage against the preceding implementation; edits every 8 frames.
npm run perf:compare -- --baseline 395ab05 --cases density2d,densityProperty2d,densityFocus2d --nodes 1000000 --diagnostics true --repetitions 5

# Splat reuse against the preceding accepted stage; style edits every frame.
npm run perf:compare -- --baseline 51c09a6 --cases densityStyle2d,densityRatioStyle2d,advancedStyle3d --nodes 1000000 --diagnostics true --repetitions 5

# Resolution and DPR are part of the comparison contract.
npm run perf:compare -- --cases advanced3d --width 1920 --height 1080 --dpr 2

# A short environment check; insufficient for performance conclusions.
npm run perf:compare -- --cases nodes2d --nodes 1000000,2000000 --frames 12 --warmup 4 --repetitions 1
```

The default is 120 measured render steps (camera movement or the declared mutation) and 30 warm-up steps per run, at 1280 × 720 CSS pixels and DPR 1. A fixed pose settles for at least 1.5 seconds before measurement and again before screenshots. Warm-up drains submitted GPU work and waits up to 15 additional seconds for enabled labels to appear; these waits are outside measurement. The first repetition runs A then B; the second runs B then A. Only one benchmark browser runs at a time. Do not run unrelated rendering tests concurrently. Keep power mode, display refresh rate, thermal state, browser version, and other GPU applications stable.

### Isolated optional GPU experiments

`--experiment discard-vertex|edge-frames|label-atomics` applies a fail-on-source-drift
transformation only to the candidate snapshot. The harness does not edit the checkout.
The commands below reproduce the original experiments against `d8cdf21`. Early
discard is now enabled in production; edge-frame caching and label atomic guards
remain experimental. For new changes, specify the immediately preceding accepted
revision and retain an identical-source control using that same revision.

```sh
npm run perf:compare -- --baseline d8cdf21 --candidate d8cdf21 --experiment discard-vertex --nodes 100000,1000000 --cases edges2d,discarded2d,moderateDiscard3d,discardedAO3d
npm run perf:compare -- --baseline d8cdf21 --candidate d8cdf21 --experiment edge-frames --nodes 100000,1000000 --cases edges2d,weighted3d,sharedAO3d
npm run perf:compare -- --baseline d8cdf21 --candidate d8cdf21 --experiment label-atomics --nodes 100000,1000000 --cases labelKernel2d,labelKernel3d,labelKernelStates3d
```

`--edgeGeometry line|quad` controls both snapshots. The last two experiments require
WebGPU. Discard scenarios initialize 20% or 90% explicit discard states before timing;
the camera then moves without graph-sized CPU updates. `sharedAO3d` enables edge AO
as well as node AO. Standard filter/color/position/picking cases remain available.

Label-kernel scenarios explicitly invoke the existing GPU reducer after each render.
They drain preceding graph work before starting `labelKernelMs`, which includes GPU
dispatch, bounded readback and existing CPU decode. Canonical candidate columns are
hashed after this timer; hashes must match at every camera pose. The complete request
loop also includes graph rendering, the queue drain and hashing; it is not ordinary
application FPS. The earlier `step12-label-screen` artifact predates the drain and
records queue-coupled request latency instead; do not pool those measurements.

`--profile true` is a separate diagnostic run. It records inclusive synchronous CPU
scopes and requested GPU resource bytes, including allocation high water. Scopes
overlap, can include driver waits, and are not CPU utilization. Texture estimates
cover base levels and nominal formats; they are not measured VRAM. Unknown formats
are listed explicitly. `experimentGeometryBytes` records the edge cache allocation.
Use uninstrumented runs for throughput conclusions. See the
[experiment protocol](../../docs/gpu-experiment-protocol-2026-10-31.md).
The [measured results](../../docs/gpu-experiment-results-2026-10-31.md) record
conditional gains, neutral/slower cases, controls, image gaps and capacity limits.
The [early-discard follow-up](../../docs/early-discard-validation-2026-10-31.md)
records its production acceptance. The geometry cache and label guards remain disabled.

GPU allocation tracking is available only on WebGPU; `requestedGpuBytes.supported`
marks that distinction. Zero WebGL GPU-byte counters do not mean zero GPU memory.
Default WebGL case lists exclude the GPU-only label kernels; explicitly requesting
one fails before browser launch instead of substituting a CPU reducer.

The focused browser suites can also load an isolated prototype without editing
`src/`. The Vite configuration transforms a temporary copy and serves those module
contents; use `HELIOS_EXPERIMENT=none` for the current-source control. Run browser
tests separately from timing batches, and pass `--workers=1` for serial GPU checks.

```sh
HELIOS_EXPERIMENT=discard-vertex npx playwright test tests/weighted-alpha.spec.js tests/density-revisions.spec.js tests/states.spec.js --config scripts/performance/playwright-experiments.config.mjs --project chromium-webgpu-headed --workers 1
HELIOS_EXPERIMENT=discard-vertex npx playwright test tests/performance-discard.spec.js --config scripts/performance/playwright-experiments.config.mjs --project chromium-webgpu-headed --workers 1
npx playwright test tests/performance-label-atomics.spec.js --project chromium-webgpu-headed --workers 1
```

The label oracle loads the actual transformed shader, compares all candidate columns
against the original on the same GPU, and independently checks expected tie/state
winners. It includes repeated reductions and interpolation. Test-only CPU fixture
construction and reference comparisons are not included in the production renderer.
The discard oracle compares explicit state/no-state discard against an independently
empty graph, changes colors, and verifies exact restoration across 2D/3D,
line/quad and alpha/weighted modes. Repeat it with `HELIOS_EXPERIMENT=none` and
with `--project chrome-ci` (headless, then `--headed`) for the WebGL controls.

`--settleLabels true` additionally requires nonempty, idle label output with no
pending reductions, tracking, animations or wakeups, unchanged for 500 ms before
the final screenshot (70-second timeout). It records the before/after state and
wait duration outside the timed window. It does not reset label history: independent
runs can converge to different valid placements even when both are idle.

`--discardOracle true --experiment discard-vertex --renderer webgpu` compares
original and early-discard shaders on the same prepared frame after timing and the
normal screenshot. It checks nonblank framebuffer hashes and every bounded GPU
label candidate column in original/candidate/candidate/original order. Reference
compilation, readbacks and temporary scheduling isolation are test-only work.
This oracle is also covered by `tests/early-discard.spec.js` in the native GPU suite.
The historical discard transform is idempotent for fully enabled sources and rejects
partial transforms. See the [follow-up validation](../../docs/early-discard-validation-2026-10-31.md).

Use `--help` for every argument. All options require a value except `--help`. Output defaults to an ignored, timestamped `artifacts/performance-comparison/` directory. Choose a new directory for each invocation.

## Workloads

| Case | Nodes/edges | Enabled features |
| --- | --- | --- |
| `nodes2d` | N / 0 | 2D circles, camera pan/zoom |
| `nodesShaded2d` | N / 0 | Same 2D geometry with visual node shading |
| `advanced2d` | N / 2N | Shaded 2D nodes, weighted edges, density, and automatic labels |
| `positionUpdates2d` | N / 0 | Fixed camera, one CPU-backed position edit each measured frame |
| `advancedPositionUpdates3d` | N / 2N | Same position trace with density, labels, weighted edges, shading, and AO |
| `edges2d` | N / 2N | 2D quad edges, alpha compositing |
| `weighted3d` | N / 2N | 3D, weighted transparency, node and edge shading |
| `weighted2d` | N / 2N | 2D weighted edges without shading or AO |
| `weightedColors3d` | N / 2N | Fixed camera, public node/edge color mapper edits every frame |
| `weightedFilters3d` | N / 2N | Fixed camera, public node filter and resulting edge membership changes every 8 frames |
| `density2d` | N / 0 | Weighted density field plus nodes |
| `densityProperty2d` | N / 0 | Same density workload, one scalar property edit every 8 measured frames |
| `densityFocus2d` | N / 0 | Same density workload, one selected node switches between IDs 0 and 1 every 8 measured frames |
| `densityStyle2d` | N / 0 | Fixed camera, topography toggles each measured frame |
| `densityRatioStyle2d` | N / 0 | Same style trace with separate numerator/denominator log-ratio accumulation |
| `labels2d` | N / 0 | Automatic labels, budget 120, `$index` text |
| `advanced3d` | N / 2N | Density, labels, weighted edges, shading, and AO together |
| `aoNodes3d` | N / 0 | Shaded 3D nodes with AO; no labels/density |
| `ao3d` | N / 2N | Shaded 3D nodes and weighted edges with AO; no labels/density |
| `advancedStyle3d` | N / 2N | Same advanced features, fixed camera, topography toggles each measured frame |
| `picking2d` | N / 2N | One explicit node/edge ID and depth tracking render and pick per frame, alpha edges |
| `picking3d` | N / 2N | Same pick trace in 3D with shading and weighted edges |
| `advancedPicking3d` | N / 2N | Same 3D pick trace with AO, density, and labels |

WebGPU `--gpuTiming true` also records the main render pass and separate AO
prepass, compute, horizontal/vertical blur, and composite intervals. These are
per-pass durations, not total frame latency; the main pass has different contents
in alpha and weighted rendering. The fixed 4096-query capacity fails explicitly
if exceeded. Queries are resolved/read after measurement. `aoAttachments` records
actual owned texture formats and dimensions, independently of the timed window.
WebGL timers additionally report node draw calls outside weighted accumulation
as `nodes`. In the node-only 2D cases this is the visible node draw. Other cases
can include depth-only node draws, so do not compare that aggregate with a
different pass definition. Queries never nest inside an active weighted timer.

`smoke` selects 10k nodes; `scale` selects 100k, 1M, and 2M; `capacity` selects 5M. `--nodes` overrides these sizes. No size reduction occurs when a device cannot handle a workload.

Positions are seeded, stateless, uniformly distributed in a fixed volume. Edges join each node to IDs offset by 1 and 31, with wraparound. With these positions, many edges span the screen: the edge cases deliberately include substantial overdraw. They are not a representative substitute for every real graph distribution. Node size, edge width/opacity, quality settings, and the camera trace stay fixed between revisions. The camera/style cases use static positions to isolate rendering; the position-update cases explicitly exercise CPU-backed uploads. GPU force-layout throughput is a separate acceptance workload in the implementation plan.

Graph creation uses bounded 65,536-element batches and direct writes to WASM attributes inside `withBufferAccess`. Generation occurs before measurement. The harness adds no per-node CPU geometry calculation to measured frames. It uses the ordinary Helios scheduler so enabled density and labels still run. Controls UI is disabled on both sides to isolate rendering; label overlays remain enabled in their cases.

## What gets measured

- Actual `renderer.render` submission intervals, with raw samples and nearest-rank p50/p95.
- CPU duration inside `renderer.render`, explicitly excluding scheduler preparation, label work outside that call, and GPU execution.
- Diagnostic CPU duration inside density weight preparation, including cache lookup, focus filtering, normalization, and index hashing. This call is already inside `renderer.render`; it must not be added to submission CPU time a second time. Diagnostics also count difference/log-ratio builds and actual density weight uploads/bytes on each backend.
- Diagnostic density splat-pass counts include only actual accumulation draws, excluding cache hits. Style traces hold the camera fixed and toggle topography every measured frame, preserving both states and resolution. Difference and log-ratio cases expose one versus two accumulation passes; the final screenshot restores the initial style.
- For mutation cases, synchronous mutation API time is recorded separately. It is included in completed-window wall time, but outside `renderer.render`. A property edit changes one scalar value and bumps its revision; focus edits use the ordinary selection API. Both restore the initial state before the final fixed-pose screenshot.
- Submitted frames per second. This can be display-limited and is not measured presented FPS.
- Completed-window time per frame and frames/s: measured submission-window time plus its final queue drain, divided by requested frames. Warm-up is drained before this window starts. This reveals queued GPU backlog, but is still an amortized application measurement, not a per-pass GPU timer or a guarantee that every deferred label task has completed.
- Initialization plus warm-up elapsed time. This is not a clean cold-start benchmark.
- End-of-window queue-drain latency (`onSubmittedWorkDone` / `gl.finish`), outside measured frames. This is not a per-frame GPU timer.
- Optional warm-window API counts: WebGPU buffer/texture/texture-view/bind-group/pipeline creation, queue submissions and uploaded `writeBuffer` bytes; WebGL texture/buffer update and instanced-draw call counts.
- A fixed-pose PNG after settling, paired pixel-difference diagnostics, and a nonzero label check when labels are enabled. Final label IDs/text/transforms are recorded to distinguish temporal label differences from graph-rendering differences.

Optional GPU queries cover weighted accumulation and resolve, as described below. Timers for other GPU subsystems, full-frame CPU traces, OS pointer-event latency, precise live/peak GPU memory, and dynamic GPU-layout performance replay are **not implemented here yet**. A separate browser regression exercises live GPU layout without claiming layout performance measurements. The remaining implementation steps are explicit in the [optimization plan](../../docs/rendering-optimization-plan.md). Do not relabel CPU submission or queue-drain results as GPU execution time.

### Picking measurements

The three picking cases disable automatic picking and issue exactly one explicit
tracking render and pick for each scripted pointer coordinate. Main rendering,
density, and labels retain their ordinary scheduler. Raw results include IDs,
depth, tracking submission time, readback time, and request-to-result time. This
measures a scripted request, not OS/DOM pointer-event latency. The tracking count
is asserted so skipped tracking cannot masquerade as a gain. Hit/miss results
must be inspected separately from latency.

With automatic labels enabled, additional main renders can occur while a pick
awaits GPU readback. These remain enabled and are counted in `renderSubmissions`
and `extraRenderSubmissions`. Exactly one explicit tracking render and pick is
still required per scripted step. For these cases the completed-window metric
divided by requested steps is a **per-request** cost; use the separately recorded
per-submission cost and actual counts when inspecting graphics throughput. The
automatic label schedule can differ with elapsed time, so it is not an identical
draw-count microbenchmark. Paired picking coordinates, IDs, depths, and request
counts must match exactly for a comparison to be valid.

Diagnostic runs count buffer creation bytes, mapped-at-creation bytes, maps,
bind groups, and queue writes. Retained uniforms replace mapped-at-creation
initialization with `writeBuffer`; additional queue-write bytes alone do not
indicate additional logical uniform data. Compare both upload mechanisms and
use uninstrumented runs for timing.

## Evidence and validity

Each output contains:

- `report.json`: revisions, source hashes, dependency hashes, lockfile hash, harness hash, OS/CPU/memory, browser/adapter/limits, requested and effective settings, raw samples, API counts, failures, and paired comparisons.
- `summary.md`: a compact comparison table. Negative timing change means less time.
- `baseline-source.tar` and `candidate-source.tar`: exact source and package snapshots, including local edits for `WORKTREE`.
- `harness/`: the shared benchmark implementation used for that run.
- One PNG per successful run.

Both snapshots use the same currently installed dependencies. Different dependency declarations cause the run to stop. Direct dependency trees are hashed; transitive dependencies are identified by the lockfile, not individually content-hashed. The harness is intended for renderer-only comparisons. If network/WASM or dependency changes are part of the experiment, create separately locked installations and extend dependency provenance before claiming a fair comparison.

A missing adapter or a known oversized storage binding is `unsupported`; exceptions, timeouts, device loss, console errors, missing labels, WebGPU label reduction falling back to CPU, or changed effective settings are `failed`. Neither contributes a timing speedup. Any unsuccessful or incomparable pair produces a nonzero exit code. Supported cases still retain their results. Label reducer backend is recorded independently from the renderer backend.

Source-identical runs are clearly marked **control comparisons**, even when the package scripts differ. Three repetitions are exploratory. For an optimization decision, use at least five paired repetitions, inspect dispersion, repeat another session, and pass the correctness matrix. Screenshot differences are diagnostic and are not an equivalence certificate; they cannot establish correct picking, state behavior, or absence of missing geometry.

The known-buffer preflight is a lower-bound check, not a total-memory estimator. It cannot guarantee allocation success. Large workloads may fail under browser/device budgets, and this is recorded rather than hidden.

The [density splat report](../../docs/density-splat-results-2026-10-22.md) compares `51c09a6` with `08e76fd` (core measurements at `90c52d3`). Its 62 image pairs are exact; large throughput gains apply to unchanged density inputs during style edits, not to continuous camera or layout motion.

`positionUpdates2d` and `advancedPositionUpdates3d` change one existing CPU-backed
position each measured frame and publish its normal geometry revision. They restore
the original coordinate before image comparison. They measure the supported upload
path; they do not move GPU layout computation to the CPU. Diagnostic runs count
supplied texture-upload bytes, bytes passed through the graph padding helper, and
its retained scratch capacity. API texture redefinitions are not physical driver
allocation measurements. Use uninstrumented runs separately for timing.

The [WebGL texture-retention report](../../docs/webgl-texture-retention-results-2026-10-22.md) compares `d9ab43b` with `b2e4e24`, adds CPU-backed position-update workloads, and records reduced storage redefinitions and padding copies. It includes long-window timing controls, 2M-node/4M-edge integration, temporal label-image differences, and the nonzero browser matrix. GPU layout still supplies its existing GPU position resources directly.

### Weighted transparency measurements

`weighted2d` isolates weighted edges without lighting or AO. `weighted3d` uses
shaded edges. `weightedColors3d` changes constant node/edge colors through the
public mapper API every frame; `weightedFilters3d` changes a numeric node filter
(and consequently edge membership) every eight frames. The latter records active
counts and asserts that filtering actually reduces geometry. Both restore their
initial state before the final image. These are test workloads, not additional
updates performed by the production renderer.

Use `--gpuTiming true` for optional, benchmark-only GPU queries on both snapshots.
WebGPU requests `timestamp-query` through the existing device descriptor option;
WebGL uses `EXT_disjoint_timer_query_webgl2`. Unsupported/disjoint clocks are
reported, never replaced with CPU time. Raw samples and per-pass summaries are
in `gpuTiming`. Query readback happens after the completed measurement window.
The WebGL accumulation scope includes the existing depth-only node pass; WebGPU
resolve includes any nodes drawn in that pass. Compare a scope within one backend,
not between APIs. GPU timer wrappers add harness overhead: use separate runs with
`--gpuTiming false --diagnostics false` for CPU and end-to-end timing. Neither
instrumentation mode is included in the library build. Attachment byte estimates
are format/dimension calculations, not measured driver memory or bandwidth.

WebGPU queries support up to 2048 measured frames per run. Timer-enabled API
counters include the harness's query-buffer setup; use diagnostics without timers
to inspect production upload counts. Query intervals are not an additive partition
of total frame time: in the M4 audit their sums can exceed the completed window.
Keep raw query results, matched source-identical controls, and uninstrumented
application timings separate. See the [weighted-alpha report](../../docs/weighted-transparency-alpha-results-2026-10-31.md)
for the measured savings and limitations.


Step 10 adds `stateSingle2d`, `statePercent2d`, `stateAll2d`, `advancedState3d`, and `sourceColors2d`. State cases change one, 1%, or all logical rows through public state APIs; caller-owned input IDs are prepared before timing. `mutationMs` includes CPU mutation/range bookkeeping and is separate from renderer submission. State traces must match. Source colors use four node-derived edge channels and alternate node palettes. Run timing with diagnostics disabled, then a separate byte-count experiment with `--diagnostics true`; compare each stage with the immediately preceding accepted commit and identical-source controls.

Step 11 adds `variantsCold2d`, `variantsWarm2d`, `variantsCold3d`, and
`variantsWarm3d`. These record pipeline/link calls from Helios construction,
first fully configured renderer-call CPU duration, first configured request plus
queue drain, explicit preparation cost, and first line-switch request plus drain.
The warm cases await `prewarm({ edgeGeometries: ['line'] })` after a rendered quad
frame; the old source already compiles both geometries eagerly. Restore quad
before steady-state measurement and screenshots. These are fresh browser-page
experiments; OS/driver shader caches are not cleared. Link-call CPU time is not
complete driver compilation time, and request-plus-drain includes RAF scheduling
and rendering. Keep these separate from the warm FPS comparisons and run controls.
