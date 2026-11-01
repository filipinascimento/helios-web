# Optional GPU experiments: performance and compatibility

This report evaluates isolated prototypes against `d8cdf21`, the accepted steps
7–11 checkpoint. Production renderer sources and defaults were unchanged at the
time of these experiments. The later [early-discard follow-up](early-discard-validation-2026-10-31.md)
records its production acceptance and resolves the outstanding label-image
investigation. The original measurements and decision below are retained as history;
the geometry cache and label guards remain disabled.
The experiments are independent; no unaccepted prototype becomes another
experiment's baseline. The protocol is in
[gpu-experiment-protocol-2026-10-31.md](gpu-experiment-protocol-2026-10-31.md).

The completed record contains **31 batches / 492 runs: 488 successful and four
invalid setup runs**. There are 244 valid timing pairs, including controls and
diagnostic/capacity probes; 240 have byte-exact RGBA screenshots. The four image
differences are listed below. The [compact evidence](gpu-experiment-evidence-2026-10-31.json)
retains every batch's options, hashes, timing summaries, failures and comparisons.

## What is being tested

| Experiment | Mechanism | Added cost and scope |
| --- | --- | --- |
| `discard-vertex` | Reject an entire node/edge primitive immediately after the existing GPU discard-state calculation. | A vertex-shader branch; no new CPU scan, GPU buffer, dispatch or readback. This is explicit state discard, not offscreen culling or stable compaction. |
| `edge-frames` | Compute trimmed endpoints, radii, direction and semantic scale once per active edge on the GPU, then reuse them for ordinary/weighted rendering and edge AO. | 48 bytes per edge, another storage binding, and one compute submission per rendered frame. Picking retains its existing geometry calculation. |
| `label-atomics` | Use monotonic atomic reads to avoid redundant score-max and winning-ID-min writes. | Additional GPU reads/branches. Score and ID remain separate passes; full IDs, exact score ordering, tie rules, budgets and bounded readback remain unchanged. |

No prototype introduces a graph-sized CPU mirror or requires callers to update
new buffers when colors, filters, positions or states change. The edge-cache
prototype **does add constant CPU submission work**; GPU-only geometry does not
mean zero CPU overhead. Diagnostic wrappers and synthetic fixture construction
belong to the benchmark, not the production renderer.

## Environment and interpretation

Measurements use an Apple M4, 10 logical CPU cores, 32 GiB RAM, macOS/Darwin
25.6.0 and Chrome 156.0.8078.80. Native WebGPU reports Apple/Metal-3, no fallback
adapter, and ten storage buffers per shader stage. WebGL uses the same installed
Chrome. The viewport is 1280 × 720 at DPR 1; antialiasing and adaptive edge quality
are fixed by the existing comparison contract.

Graphs use deterministic positions in a fixed volume and two long edges per
node in edge scenarios. These scenes have substantial overdraw; they do not
represent every graph distribution. Node-only and label-kernel scenarios have
no edges. Rendering quality, camera traces, graph data and feature settings are
identical within each pair. Only one browser/GPU workload runs at a time, and
source/harness code is frozen during each measured batch.

The main timing is the submission window plus its final GPU queue drain, divided
by requested steps. It includes CPU scheduling and GPU backlog; it is neither
presented FPS nor exclusive GPU shader time. Small scenes can reach the display
cadence. Negative time changes mean improvement. Identical-source controls are
noise measurements, not optimization results; their medians are not subtracted
as if they were a calibrated correction.

The initial label screen measured request-to-readback latency behind the preceding
render. Subsequent isolated label runs drain that render before starting the
reducer timer. Those timings include the existing bounded readback and CPU decode;
they are not pure atomic-instruction timings. Canonical candidates are hashed
outside the reducer timer. The complete label-kernel loop also includes graph
rendering, draining and hashing, so its loop rate is not normal application FPS.
The two timing definitions must not be pooled.

## Repeated performance results

The principal discard confirmations use **1M nodes / 2M edges**, quad geometry,
20 warm-up and 80 measured steps, and five alternating-order pairs. Times below
are medians of the five runs on each side. Percentage changes and ranges are
computed within each pair, then summarized; a median paired change need not equal
the ratio of the two separately reported medians.

| Backend and scene | Before → after, ms/step | Median paired time change | Range across five pairs |
| --- | ---: | ---: | ---: |
| WebGPU, visible 2D | 103.13 → 108.70 | +7.31% | −1.94% to +15.24% |
| WebGPU, 90% explicitly discarded, 2D | 125.50 → 13.29 | **−89.12%** | −89.66% to −88.63% |
| WebGPU, 90% explicitly discarded, 3D + edge AO | 132.26 → 30.51 | **−76.83%** | −77.88% to −76.54% |
| WebGL, visible 2D | 144.67 → 144.59 | +0.52% | −8.10% to +2.99% |
| WebGL, 90% explicitly discarded, 2D | 157.76 → 19.85 | **−87.39%** | −87.56% to −87.15% |
| WebGL, 90% explicitly discarded, 3D + edge AO | 173.60 → 33.35 | **−80.68%** | −80.94% to −80.48% |

The matched five-pair identical-source controls use the same frame/warm-up
settings. They show much smaller variation than the heavily discarded gains:

| Backend / scene | Control median | Control pair range |
| --- | ---: | ---: |
| webgpu / edges2d | -0.93% | -7.25% to 9.66% |
| webgpu / discardedAO3d | 2.26% | 1.06% to 14.90% |
| webgpu / discarded2d | -1.03% | -5.27% to 2.78% |
| webgl / edges2d | 0.26% | -0.39% to 4.77% |
| webgl / discardedAO3d | 0.40% | -2.01% to 2.94% |
| webgl / discarded2d | -0.40% | -2.02% to 0.27% |

These are conditional gains from avoiding work for primitives already marked
discarded. They are **not gains for every graph filter**: filtering can already
remove instances from the draw. The visible scene receives no equivalent saved
work, and the first WebGPU confirmation is slower on its median.

A second five-pair visible-WebGPU confirmation gives **+0.88%** median time
change (−4.10% to +9.92%), versus +7.31% in the first batch. The initial slowdown
did not repeat at the same magnitude, and both overlap control variability. This
does not establish a visible-scene win or a stable 7% regression. Retain both
batches; do not select the more favorable one as the answer.

The three-pair screening runs show size dependence. At 100k nodes, 90%-discarded
2D time falls 15.35% on WebGPU and 41.84% on WebGL; at 1M nodes the same screening
medians are 88.98% and 86.19%. With only 20% discarded, the WebGPU 3D medians fall
7.48% at 100k and 19.13% at 1M. Small 1k scenes mainly validate correctness and
can be display-cadence limited.

Line geometry also benefits conditionally at 1M nodes: three pairs of weighted
2D rendering with 90% discarded give −91.03% on WebGPU and −79.71% on WebGL.
Fully visible 3D lines give +1.07% and +0.97%; additive 2D lines give −1.07% and
+1.21%, respectively. These small visible-scene movements do not establish a win.

### GPU edge cache

Three-pair, 30-step screens at 100k and 1M nodes do not establish a repeatable
benefit. At 1M nodes, median time changes are +0.88% for 2D edges, +1.57% for
weighted 3D, and **+5.57%** for shared main/AO geometry. Their pair ranges are
−6.05% to +10.98%, −1.08% to +2.21%, and +1.16% to +13.65%, respectively.
At 100k nodes those medians are +3.10%, −1.26% and −2.22%.

An exploratory single pair of visible 3D lines at 1M is 34.29% slower. It is not
a stable estimate, but it reinforces the need to count compute dispatch and
memory traffic, not only eliminated vertex arithmetic. This prototype does not
justify its added memory, submission and binding costs, so it remains isolated.

### GPU label atomic guards

The isolated reducer screen uses five pairs, 10 warm-up and 50 measured requests.
The table reports median paired changes in per-run reducer latency p50, including
bounded readback and existing decode. Controls use identical source on both sides.

| Scene | Guard change | Guard pair range | Identical-source change | Control pair range |
| --- | ---: | ---: | ---: | ---: |
| 100k, 2D | −7.69% | −21.43% to 0% | 0% | −7.14% to +7.69% |
| 100k, 3D states | 0% | −16.67% to 0% | 0% | −8.33% to +9.09% |
| 1M, 2D | −12.90% | −47.73% to +3.45% | +9.37% | −14.29% to +50.00% |
| 1M, 3D states | 0% | −15.15% to +13.79% | +10.71% | −2.86% to +23.08% |

At 1M/2D, baseline p50s are 4.4, 3.0, 2.9, 3.2 and 3.1 ms; candidate p50s are
2.3, 2.8, 3.0, 2.6 and 2.7 ms. The controls vary enough that these results do not
establish a reliable general improvement. Whole-loop median changes are small
(−0.76%, +0.29%, −0.88%, −1.76% in table order) and are not application FPS.
Readback stays bounded at 61,936 bytes per request for this viewport/configuration;
every compared canonical candidate trace matches. No graph-sized readback or
additional CPU candidate scan is introduced.

The earlier queue-coupled screen is retained separately, including regressions
(100k/2D reducer-request median +31.82%). It cannot be pooled with the subsequently
isolated timer or silently discarded as an unfavorable result.

## Large-scene integration and capacity

These are **single-pair exploratory checks**, with four warm-up and eight measured
steps at 2M nodes. Edge scenes contain 4M edges; label-only scenes have none.
They exercise compatibility/capacity and expose possible regressions; they do not
establish stable speedups. A final RGB difference is a diagnostic that still needs
investigation even when feature settings and picking traces match.

| Experiment / backend | Scene | Before → after, ms/step | Paired change | Final RGB exact |
| --- | --- | ---: | ---: | --- |
| discard-vertex / webgpu | advanced3d | 1114.45 → 1099.64 | -1.33% | Yes |
| discard-vertex / webgpu | discardedAdvanced3d | 1325.64 → 1016.41 | -23.33% | No |
| discard-vertex / webgpu | weightedColors3d | 180.66 → 180.30 | -0.20% | Yes |
| discard-vertex / webgpu | weightedFilters3d | 94.16 → 86.35 | -8.30% | Yes |
| discard-vertex / webgpu | advancedPicking3d | 1788.31 → 1936.46 | 8.28% | No |
| discard-vertex / webgl | advanced3d | 1004.02 → 991.41 | -1.26% | Yes |
| discard-vertex / webgl | weightedFilters3d | 118.05 → 110.54 | -6.36% | Yes |
| edge-frames / webgpu | advancedPositionUpdates3d | 1165.31 → 1321.44 | 13.40% | Yes |
| edge-frames / webgpu | sourceColors2d | 2645.15 → 2585.71 | -2.25% | Yes |
| edge-frames / webgpu | weightedFilters3d | 88.06 → 90.81 | 3.12% | Yes |
| edge-frames / webgpu | advancedPicking3d | 1772.40 → 1956.70 | 10.40% | No |
| label-atomics / webgpu | labels2d | 19.78 → 20.07 | 1.52% | Yes |
| label-atomics / webgpu | labels3d | 32.24 → 31.34 | -2.79% | Yes |
| label-atomics / webgpu | advanced3d | 1044.19 → 1132.59 | 8.47% | Yes |

The dense combined advanced scene remains around one completed step per second.
Large picking workloads remain slow too: the edge-cache comparison has request
p50 1,821.3 → 1,985.1 ms and p95 2,407.3 → 2,521.7 ms. Those costs and the image
variability are retained, rather than hidden behind a successful run status.
Submission-interval p95 can disagree with completed-window time: for example,
early-discard `advanced3d` has 1,139.2 → 1,559.7 ms p95 despite an almost flat
completed window. Do not interpret a small average-window change as a latency win.

At **5M nodes with no edges**, WebGPU rendering completes the 12-step capacity
probe at 49.68 → 49.42 ms/step for early discard with all nodes visible (−0.52%).
The label probe gives reducer p50 7.1 → 4.7 ms and whole-loop 76.70 → 70.99 ms.
Both image pairs are exact and label candidate traces match. Each is one pair:
the label result is a lead for further measurement, not a confirmed gain at 5M.
No 5M-edge-scene or 5M-WebGL claim is made.

## Functional evidence

Discard rejection uses the existing primitive-wide state decision, which already
causes fragment discard. Every vertex of that primitive is placed at the same
outside-clip position; surviving draw order and IDs are unchanged. It does not
reject an edge merely because its endpoints are offscreen. For the label guard,
scores only increase during the score pass and winning IDs only decrease during
the separate ID pass. A stale guard read can cause a redundant atomic operation,
but cannot suppress an update that would beat the current winner. Slots are reset
between reductions; the empty-input/reuse oracle checks that boundary too.

- All **999 unit tests** and the library build pass.
- The focused browser matrix has **72 passes and 16 failures across 88 outcomes**.
  Each native WebGPU configuration—baseline and all three prototypes—has 13 passes
  and the same two state-test failures. Headless/headed WebGL, baseline and discard
  prototype, each have five passes and the same two WebGL state-test failures.
  There are no candidate-only failures in this focused matrix.
- Failures are in `tests/states.spec.js`: the WebGL tests at lines 151/155 and
  native WebGPU tests at lines 159/170. They reproduce on the unmodified baseline.
  This is **not a green full-suite claim**, and no production renderer change is
  promoted on the basis of these experiments.
- All **435 saved rendering comparisons are byte-exact**: 87 per prototype/backend
  combination. These cover 2D/3D, line/quad, four weighted resolve modes, independent
  node/edge color changes, partial/empty/restored filters, alpha switching, and
  combined density/shading/AO/selected-state rendering. Export, resize, picking,
  GPU label behavior and moving GPU layout pass their focused functional checks.
  Export correctness is a functional check; the 435 count refers to retained
  framebuffer images, not exported figures.
- A separate discard oracle passes on baseline and candidate in native WebGPU,
  headless WebGL and headed WebGL (six tests, eight configurations each). It
  compares state/no-state discard to an independently empty graph and checks
  red/green color changes and exact restoration. The seven framebuffer hashes
  in each configuration match across versions: 168 additional hash comparisons,
  separate from the 435 PNG comparisons above.
- The separate label oracle passes 54 repeated candidate comparisons on the same
  GPU, with independent expected winners for ties, reversed IDs, selected and
  highlighted states, discarded selected winners, all-discarded inputs, reuse after
  empty results and varying sizes. A distributed case adds
  dual-grid/global selection and interpolation. All candidate columns match.

The full headless/headed/native browser matrix from steps 7–11 remains documented
in the [previous report](rendering-optimization-results-steps-7-11-2026-10-31.md).
This turn adds focused prototype checks; production `src/` remains at `d8cdf21`.

### Large-scene image differences and controls

The separate audit decodes all retained benchmark PNGs and compares every RGBA
byte, rather than relying only on the runner's eight-level RGB diagnostic
threshold. The nonexact pairs are all 2M-node WebGPU integrated scenes:

| Batch / scene | Pixels with any RGBA difference | Observation |
| --- | ---: | --- |
| Early discard / discarded advanced | 673 | Same 120 label IDs; label 3439 moves vertically by 23 px. |
| Early discard / advanced picking | 38,805 | Label IDs/placements differ; picking IDs, depths and coordinates match exactly. |
| Edge cache / advanced picking | 5,044 | Label snapshots differ; picking results match exactly. |
| Identical-source control / advanced picking | 4,178 | Label snapshots also differ with no source change; picking results match exactly. |

The matched control for discarded advanced rendering is exact, so it does **not**
clear that prototype's single-label displacement. The source-identical picking
control demonstrates temporal variability, but does not prove that every pixel
difference in a candidate is harmless. Large integrated parity remains unresolved;
the successful small-scene oracles do not erase that gap. The final settling logic
currently waits 1.5 seconds and for nonempty labels, not a proven stable label
history—particularly weak when rendering takes around a second per step.

The 2M identical-source controls give −0.82% completed-window change for discarded
advanced rendering, −6.28% for position updates, and +7.32% for advanced picking.
Picking request p50 changes +14.17% and p95 −4.60% in that control. These are single
pairs, useful for exposing variability, not calibrated corrections or evidence of
a stable picking speedup/regression.

### Invalid and superseded attempts

The four invalid runs are the first WebGL line-geometry smoke: a stale quad-only
harness assertion rejected the requested line mode. They remain in
`step12-discard-smoke-gl`, contribute no speedup, and are replaced by six successful
corrected smoke runs in `step12-discard-smoke-gl-v2`. The initial queue-coupled label
screen is retained with its original timing definition, not mixed with the isolated
reducer results. Browser-test development logs also retain the initial oracle
fixture failure; the corrected final label oracle is the 54-comparison run cited
above. Failed development attempts are not counted as passing validation.

## Resource constraints

The edge cache uses 9.6 MB for 200k edges, 96 MB for 2M edges and 192 MB for 4M
edges, in decimal bytes. It retains capacity and adjusts the bound range when
filters change active counts. Lifecycle tests check reuse, growth, destruction
and range changes. It cannot fit a production variant that already consumes all
ten storage bindings on this device: its explicit budget check rejects eleven.
No attribute is removed and no CPU geometry fallback is introduced to hide that
limitation. This prevents treating the prototype as a feature-complete replacement.

Diagnostic memory profiles count requested buffer/texture bytes and allocation
high water, not actual VRAM. Texture estimates use nominal base-level formats;
driver allocations, shader caches, canvas storage and WASM/JS heaps are outside
that estimate. Inclusive CPU scopes overlap and can include driver waits; they
must not be summed or described as CPU utilization.

The 2M-node / 4M-edge profile records 376,173,624 requested live bytes for the
baseline and 568,174,648 for the cache candidate. The latter includes the 192 MB
cache plus 1,024 bytes of additional observed staging allocation. Warm writeBuffer
traffic is identical: 84 calls / 26,016 bytes. Queue submissions increase from 20
to 34 in that short diagnostic window. Inclusive scheduler time is 8.1 versus
10.8 ms over 12 requested steps; this single instrumented observation cannot
establish a stable CPU-time effect. The implementation necessarily adds a compute
submission whenever it prepares an edge frame. WebGL profiles explicitly report
GPU allocation accounting as unsupported; their zero counters are not zero VRAM.

## Scope limits

Offscreen visibility compaction, shader-cache eviction, cross-pass picking
geometry reuse, and controlled dynamic GPU-layout performance replay are not
implemented by these prototypes. Moving GPU layout is checked for compatibility,
not claimed as a measured layout speedup. Results on this one Apple GPU do not
establish performance on other GPUs or browsers.

## Decision and next acceptance work

Keep **all three prototypes opt-in in the experimental harness**. They are not
public renderer options and do not alter library behavior. The strongest candidate
is early discard for heavily state-discarded scenes; the measured evidence does
not support saying that every scene becomes faster.

Before promoting early discard, make final large-scene label stabilization
deterministic and resolve its image differences; repeat the visible-scene
comparison in another session and on another GPU. If the vertex branch has a
repeatable visible-scene cost, investigate specialization using existing discard
style configuration, without scanning node/edge buffers on the CPU. Measure that
as a new candidate against `d8cdf21`; do not reuse these numbers for a different
shader. A production change then requires the complete renderer acceptance matrix.

Do not stack the edge cache: its observed timing, extra submission, 48-byte
per-edge storage and full-variant binding incompatibility do not meet the current
requirements. Revisit only with evidence that a specific shared calculation
dominates and a design that fits the existing binding budget. Label guards also
remain experimental until repeated component timings beat their controls while
preserving exact candidates and integrated behavior.

## Reproduction

The benchmark-only entry point is `scripts/performance/run.mjs`. Use `--help` and
the [benchmark README](../scripts/performance/README.md) for complete options and
the isolated browser-test configuration. Every batch retains its exact baseline
and candidate source archives, harness, hashes, settings, raw samples and PNGs
under `artifacts/performance-comparison/step12-*`. Browser logs and the 435-image
audit are under `artifacts/step12/`. These large raw artifacts remain local and
Git-ignored; the final compact evidence file records their locations and results.

For example, the long discard confirmation and its matched control are:

```sh
npm run perf:compare -- --baseline d8cdf21 --candidate d8cdf21 --experiment discard-vertex --renderer webgpu --nodes 1000000 --cases edges2d,discarded2d,discardedAO3d --repetitions 5 --frames 80 --warmup 20
npm run perf:compare -- --baseline d8cdf21 --candidate d8cdf21 --experiment none --renderer webgpu --nodes 1000000 --cases edges2d,discarded2d,discardedAO3d --repetitions 5 --frames 80 --warmup 20
```

Repeat with `--renderer webgl` for that backend. Controls in this report were
split into visible/AO and discarded-2D batches with those same settings. Use a
fresh output directory every time, preserve the reported device/feature contract,
and run no other GPU work concurrently. The per-batch options and source hashes
in [the evidence file](gpu-experiment-evidence-2026-10-31.json) are the authority
for reproducing individual runs.
