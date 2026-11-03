# GPU index/depth label experiment: implementation and measurement log

Decision: **keep the current selector**. Both GPU ID approaches are implemented
and measured, but neither establishes a Safari interaction improvement at 1M
nodes. Shared picking reduces isolated request cost; it remains research-only
because whole-scene gains and feature parity are not established.

## Frozen recovery point

- Accepted code, tests and previous evidence are committed as `e2870f9`.
- Recovery tag: `label-index-depth-baseline-2026-11-03`.
- Experiment branch: `codex/label-index-depth-experiment`.
- The archived baseline source hash is `518d239c1344be4f74a5e6e25e0fec8b95be7d33c0fbc8393dbc4e53bcc80bff`.
- It is byte-identical to every source file in the previous attribution snapshot;
  only the ignored Finder `.DS_Store` file is absent. That explains its different
  whole-directory hash from the previous `22b83e7...` snapshot.

## Implemented candidate

`WebGpuIndexDepthLabelCandidateReducer` renders active nodes into a retained
`r32uint` ID image and `depth32float` depth image. It uses four billboard vertices
per node, spherical depth in 3D and render order in 2D. Two GPU image passes
resolve spatial/global scores and stable full-ID ties. Separate GPU priority
passes keep selected/highlighted nodes eligible even when they are not nearest
in a coarse pixel. The existing compact emit/decode format includes world
centers and returns through one asynchronous map. The image stays on the GPU.

Targets are 256 or 512 pixels wide, preserving viewport aspect ratio independently
of DPR. At the measured 1280×720 CSS viewport, nominal ID/depth storage is 288 KiB
or 1.125 MiB. The ordinary candidate cap, label budget, SVG, membership, placement
and graph rendering are unchanged. Small existing uniforms and bounded slot
initialization remain; there is no graph-sized CPU scan, image readback, position
copy or caller-managed upload.

This is a genuine raster-plus-GPU-reduction experiment, rather than a different
name for the existing projection-only compute selector. It has extra geometry,
priority-scan and render-pass cost. Its nearest-surface policy also differs from
projection-only eligibility for ordinary occluded, transparent and subpixel
nodes. These limitations prevent treating it as an equivalent-output default
replacement without further evidence.

The production reducer now exposes internal shader/encoding hooks for reuse.
The default shaders and dispatch sequence retain their prior behavior. A
frozen-baseline/current-baseline control measures that refactoring separately.

## Focused validation

- All 1,028 unit tests pass; library build passes.
- Four focused real Metal/WebGPU browser tests pass: the existing shader,
  production-path and interpolation checks, plus the new index/depth fixture.
- The new GPU fixture verifies nearest-surface exclusion, deterministic repeat,
  selected/highlighted admission despite occlusion, discard state, offscreen
  rejection, 2D ordering, empty input, interpolated world coordinates and resize.
- New unit checks verify texture reuse across DPR-only changes, disposal on
  extent changes, and explicit rejection of unsupported sampling extents.

The broader default-path regression matrix is recorded at the end of this report.
It does not establish complete feature parity for the opt-in prototypes.

## Native Safari comparison environment

The dedicated scene uses native Safari 26.6.2, 1M nodes, 2M edges, 120-label budget,
1280×720 CSS viewport, DPR 2 and a 2560×1440 graph canvas. GPU force layout cooled
naturally for about 165 seconds to epoch 2,299 and alpha 0.001. It remains stopped
for the initial comparison; no positions are downloaded for checkpointing.

The frozen experimental source hash is
`94d6261ae6fff05dcd6d378f474849dd7babb158e72fe770ade7531473996b76`.
Complete reducer modules/instances switch outside timing on the same graph.
The graph, host, SVG, transitions and placement continue to use the frozen
baseline. Pipelines and labels warm up before each trajectory. Each trial uses
four three-second wheel-handler zoom legs, four seconds of rotation and six
seconds of quiet recovery. Focus/visibility/resize changes, GPU/runtime errors,
unexpected reducer replacement and layout advancement invalidate a trial.

A [machine-readable evidence summary](label-index-depth-experiment-evidence-2026-11-03.json)
retains the per-trial metrics, matched pairs and report/source hashes.
Raw source snapshots, harness and JSON reports are retained under
`artifacts/safari-index-depth-2026-11-03/`; scene tag `safari-1m-initial`.
“Visible” counts below mean opacity above 0.5 and geometric intersection with
the renderer viewport. They do not test occlusion by nodes or UI panels. The
variants share the same text source/style/budget; changed node IDs can also
change numeric text length and collision costs.

RAF/submission intervals are not presentation FPS. Candidate completion latency
includes queue, mapping and CPU decode time rather than isolated shader time.

## Stopped-layout results: standalone raster

All 25 trials below completed without focus, visibility, resize or runtime errors.
Values are medians within each batch; do not pool baseline trials across batches.

| Batch | Variant | Trials | Render submissions/s | P95 interval | Final labels | Final occupied screen cells |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Refactor control | Frozen baseline | 3 | 51.64 | 35 ms | 120 | 6 |
| Refactor control | Refactored baseline | 3 | 51.53 | 34 ms | 120 | 6 |
| Resolution screen | Frozen baseline | 3 | 51.98 | 35 ms | 120 | 6 |
| Resolution screen | New 256-wide raster | 3 | 51.71 | 35 ms | 120 | 8 |
| Resolution screen | New 512-wide raster | 3 | 51.41 | 36 ms | 120 | 8 |
| Five matched pairs | Frozen baseline | 5 | 51.77 | 35 ms | 120 | 6 |
| Five matched pairs | New 256-wide raster | 5 | 51.64 | 35 ms | 120 | 8 |

The five paired submission-rate changes were −0.56%, +4.10%, −1.41%, −1.68%
and +0.69%; median **−0.56%**. The median paired P95 change was effectively zero.
This is not evidence of an interaction-speed improvement. Final canonical
membership agreement was 1.0 for both methods. Coarse 4×4 viewport occupancy
increased, but it is not coverage normalized to the visible network, and cannot
establish that clustering is solved. Median candidate-request completion remained
about 222 ms for both selectors under the graph workload.

Evidence summaries: `control-summary.json`, `screen-by-batch-summary.json`,
`confirmed-stopped-summary.json`. These contain raw report hashes and individual
trials. Earlier pooled summaries are retained but superseded by per-batch results.

## Isolated candidate requests and reuse of picking

With the same cooled GPU geometry, labels/layout stopped, five warmups per variant
and five alternating blocks of 20 measured requests each (300 measurements),
median block-mean completion was **5.8 ms baseline, 12.5 ms new 256-wide raster,
and 12.0 ms new 512-wide raster**. This measures encode, queue, map and decode,
not isolated GPU execution. The three variants emitted 760, 618 and 636 candidates
respectively in that view. Full-scene map latency cannot be interpreted as the
transfer duration or shader execution cost alone.

The standalone pass adds another million-node draw. Inspection established that
the demo already maintains a 640×360 `r32uint` picking target at DPR 2 with
`resolutionScale: 0.25`, `autoRender: true` and `trackDepth: false`. Its depth
attachment resolves frontmost IDs but is render-only, not sampleable. A separate
research variant samples the existing ID texture on a 256×144 GPU grid, keeps the
priority scans and compact world-center emit, and adds **no raster pass, owned
image, image readback or graph-sized CPU update**. Reading the resolved ID does
not require sampling the depth attachment again.

That shared variant is intentionally outside the production selector. It uses
latest-available picking visibility hints and current-camera projection of GPU
world centers. It refuses tracked structural/filter/style changes because a
complete cross-pipeline freshness contract is not implemented. Its focused GPU
fixture passes, including reuse, selected admission and explicit style-change
rejection. This is a performance experiment under stable scene structure, not
feature-complete integration.

Idle evidence: `safari-1m-initial-idle0.json`. Picking configuration/checkpoint:
`safari-1m-initial-running-checkpoint.json`.

## Stopped-layout results: shared picking texture

Five matched pairs on the same restored GPU checkpoint also did not establish a
speedup. Baseline/shared median submission rates were **50.17 / 50.20 per second**,
with median P95 intervals **37 / 36 ms**. Pairwise changes were −4.11%, +1.77%,
−1.17%, +0.27% and +0.78%; their median is **+0.27%**. Median paired P95 change was
zero, so the difference between group medians should not be presented as a
consistent one-millisecond gain.

Both recovered to 120 labels with canonical agreement 1.0; final occupied coarse
cells were 6 versus 9. Mean motion-visible counts were about 78 for both. Neither
count nor grid occupancy proves occlusion, fine coverage or anchor parity.
Evidence: `shared-stopped-summary.json`, with all ten reports and hashes.

The isolated shared-selector control (five alternating blocks of 20 calls per
variant) measured **5.25 ms baseline → 3.35 ms shared**, about **36% lower** by
median block mean. Both returned the same 77,416-byte staging allocation per
request; unique candidates were 760 versus 607. This is a real request-level
saving for the stable prepared view, with different visibility eligibility, but
not a demonstrated whole-application improvement. Evidence:
`safari-1m-initial-v2-idle0.json`.

## Running-layout preparation and invalid attempt

The harness retains five dynamic GPU buffers (60 MB total) entirely on the GPU:
positions, output positions, velocities, scratch positions and scratch velocities.
Before each trial it restores them and the sampling/chunk/seed/alpha state from
the naturally cooled scene. Label pipelines warm while stopped; real layout then
restarts with pause-on-input disabled. Different throughput can produce different
subsequent geometry, so epoch counts are reported separately.

The first running attempt is retained as invalid: `startLayout()` resets the
annealing epoch counter to zero, but the original guard compared its final 298
epochs with the pre-start 2,299. Samples demonstrate that layout did run. The
corrected harness captures the counter after start and requires advancement from
zero. This is a benchmark-validation error; it is not evidence that layout failed.
The invalid attempt is excluded from performance conclusions.

## Running-layout screening: standalone raster

Nine clean trials (three per condition) restored the same cooled GPU checkpoint
before each real layout restart. Camera recovery here means six seconds without
camera input; **layout continues moving during that interval**.

| Variant | Submissions/s | P95 interval | Epochs over trial | Mean motion-visible labels | Final canonical agreement |
| --- | ---: | ---: | ---: | ---: | ---: |
| Baseline | 27.10 | 63 ms | 300 | 85.8 | 20.8% |
| New 256-wide raster | 26.78 | 60 ms | 297 | 76.1 | 0.8% |
| New 512-wide raster | 26.71 | 61 ms | 296 | 75.3 | 1.7% |

These screening medians are not five-pair confirmation. The small P95 change
comes with slightly lower submission/layout throughput and fewer in-view labels
during motion. All conditions end with 120 visible labels, but the ordinary
cohort agrees less with the changing canonical target for the raster variants.
That signals a membership/visibility-policy concern, not proof of pixel-level
anchor error or measured perceptual flicker. Nearest depth can change identity
when surfaces move even without a camera change. This variant is not an
acceptable feature-preserving stutter fix.

Evidence: `standalone-running-summary.json` and its nine raw reports. Running
world-cache sample-age P95 medians were 281/259/281 ms respectively; those ages
are not measured screen-space displacement.

## Running-layout results: shared picking texture

Five matched pairs give **26.57 / 26.60 submissions/s** and **64 / 64 ms P95** for
baseline/shared. Paired submission changes were −1.36%, −0.008%, +1.79%, −1.45%
and +1.41%; median **−0.008%**, effectively unchanged. Median paired P95 change
was also effectively zero. Both completed a median 296 epochs per trial.

Mean motion-visible labels were 81.7 versus 75.3; final visible counts were 120
for both. Final canonical agreement while layout was still moving was 21.7%
versus 1.7%. Actual membership changes were 279 versus 185, so the mismatch does
**not** demonstrate more observed flicker: the existing retention policy can hold
labels that differ from the changing visibility-based target. Different text lengths and collision
constraints can also affect that agreement; this comparison does not isolate
their contributions. Motion
world-cache age P95 was 267 versus 271 ms, not an anchor-error measurement.

Evidence: `shared-running-summary.json`, all ten raw trials and report hashes.

## Interpretation and decision

Across **54 clean full-scene interaction trials** and **500 isolated measured
candidate requests**, changing discovery does not fix the target Safari stutter.
The isolated shared-selector saving is useful evidence that this GPU approach
can be cheaper when a compatible picking image already exists. The independent
raster approach is more expensive in the idle control. Neither is a demonstrated
feature-preserving whole-application optimization on this workload.

The default selector remains active. Both experiments keep discovery on the GPU
and return one bounded asynchronous result. They introduce no full image download,
CPU graph-position scan, WASM rewrite, graph-sized application upload, label hiding
or adaptive reduction in the label budget. The shared experiment still scans GPU
state/ID inputs for priority candidates; it is not constant-cost in node count.

This experiment does not isolate the cost of mapping itself: all variants retain
the compact map. Prior stopped-layout diagnostics and current code already show
sparse batched position reads and current-camera reprojection. A useful next
experiment would replay an identical recorded label-update trace over the live
graph with discovery/placement disabled, then compare visible and hidden text.
That would help separate the graph/overlay integration cost from decision work.
A GPU text overlay is a later experiment if that evidence warrants it, with its
own font, outline, multiline, clipping, priority and export parity gates.

The visual inspection of baseline/shared at the same restored camera confirmed
different ID distributions across the graph; the shared cohort extends farther
toward its perimeter. This is consistent with coarse-cell occupancy, but does not
establish an occlusion or normalized network-coverage oracle. The user's original
coverage issue is therefore not declared solved.

## Explicit limits and deferred gates

The primary 1M-node acceptance gate failed, so the experiment stops without
expanding performance claims to 100k/2M, other machines, 2D/orthographic or
advanced rendering modes. That follows the plan's scale-expansion gate.
The shared experiment was brought forward after inspection found the duplicate
raster pass; this is a documented deviation from the plan's original ordering.

Nearest-surface eligibility cannot preserve all transparent/subpixel candidates.
The shared path lacks a complete camera/topology/filter/style freshness contract;
its structural/state-change rejection is an experiment guard, not a product fallback.
Live selected/highlighted edits therefore also need proper freshness integration;
the GPU fixture verifies the priority-selection mechanism, not full live shared-path
interaction parity.
The focused GPU fixture covers selected/highlighted admission, discard state,
2D order and interpolation, but does not establish complete opacity, density/AO,
virtual-hover, topology, device-loss or export parity for either new backend.
There is no reason to silently enable them before those gates pass.

The first running attempt with the counter-reset bug remains excluded and saved.
No invalid, slower or flat result is relabeled as an improvement. The broader default-path regression results follow.

## Final validation and baseline failure audit

| Check | Pass | Fail | Skip | Baseline audit |
| --- | ---: | ---: | ---: | --- |
| `npm test` | 1,028 | 0 | 0 | New texture lifecycle/extent checks included. |
| Library build | Pass | — | — | No generated declarations edited. |
| Headless Chromium (`test:e2e`, Chromium project, 2 workers) | 201 | 18 | 2 | 16 failures reproduced on frozen baseline; other 2 passed on both in isolated reruns. |
| Headed Chromium (`test:e2e:headed`, Chromium project, 2 workers) | 206 | 13 | 2 | 12 reproduced on baseline; other 1 passed on both in isolation. |
| Headed Chrome/Metal (`test:e2e:webgpu`, 1 worker) | 48 | 3 | 5 | All 3 reproduced on baseline. |

These are **failure outcomes across configurations**, not 34 distinct bugs. The
broad suite is not fully green. Failures include existing picking/state tests,
several UI/export checks, and label continuity/selection cases. Exact test names,
selectors, commands and classifications are preserved in the linked evidence JSON
and `validation/baseline-audit-summary.json`.

Failure audits ran serially against source `e2870f9` on the frozen server and the
current source on the ordinary test server. Cases that passed on baseline were
rerun on current source in isolation. Parameterized selectors also reran adjacent
cases: the extra current headless recheck failure was the already baseline-failing
3D selected-only case. No candidate-only failure was isolated, but that does not
turn the broad failures into passes or prove all behavior is correct.

The new GPU fixture passed both its focused run and the full WebGPU suite. The
existing candidate shader/production-path/interpolation fixtures also pass.
Default-path filter/color, density, AO, weighted rendering, buffer retention and
export checks ran as part of the broader matrix; the low-opacity PNG/SVG alignment
failure is explicitly retained in the baseline audit. Legacy opt-in capacity
checks remain skipped in the ordinary matrix; the separate native Safari trials
above provide this experiment's 1M-node performance evidence.

All 153 source files (excluding Finder metadata) match the measured experimental
snapshot. Default candidate shader strings compare byte-for-byte equal with the
frozen baseline. `git diff --check` and local report-link checks pass. Raw unit/build,
focused GPU, full browser and audit logs/results live under the artifact directory's
`validation/` subdirectory. The source/harness snapshots and failed counter-guard
trial remain preserved. Normal selectors, budgets and picking behavior remain the
default; no new fallback or adaptive hiding policy was introduced.

See the [experiment plan](label-index-depth-experiment-plan-2026-11-02.md) and
[harness instructions](../scripts/performance/safari-labels/README.md#gpu-indexdepth-experiment).
