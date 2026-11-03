# Safari label freshness and coverage at one million nodes

This follow-up starts from the previous [accepted membership optimization checkpoint](safari-label-optimizations-2026-11-01.md), including all earlier label repairs. It changes `LabelSystem`, `TrackedLabelObserver`, and `LabelPlacementTracker`; shader layouts, GPU-owned graph positions, and the public API remain unchanged.

**Workload clarification:** this report's layout checkpoints followed an eight-second warmup. They were not fully cooled layouts. The later [fully laid-out, stopped-network investigation](safari-settled-label-costs-2026-11-01.md) runs the normal cooling cycle to completion and isolates a substantial visible-SVG rendering penalty. Use that investigation for the user's stopped, fully laid-out network case.

## Causes and retained fixes

**Clipped residents occupied invisible slots.** The earlier offscreen-repair path first excluded residents without a usable projected rectangle. Labels clipped behind the camera or through a depth plane could therefore be hidden by the display safety check yet remain protected from replacement while a GPU layout continuously advanced. Moving the camera or resizing could temporarily shake the system out of that condition. The repair now evaluates persistent clipping before filtering the rectangle collision field. It uses the existing 720 ms soft-evidence dwell and existing Scheduler authorization, challenger dwell, collision-safe placement, and crossfades. Missing/unknown observations are not clipping evidence; stale observations still cannot authorize hard removal.

**Large-graph tracking added a cache/retry round trip.** Its request size is bounded by label count, not graph size. Large graphs nevertheless requested deferred cached results and consumed a background refresh on a later request. Tracking now waits asynchronously for the bounded read itself, retains only one request in flight, and coalesces newer desired cohorts. It keeps the same 33 ms minimum sampling interval at large sizes. It adds no graph-sized CPU scan, position buffer duplication, position upload, or application-managed buffer update. Small/medium graphs already used direct reads; synchronous WebGL tracking is unchanged.

**A large zoom round trip canceled coverage recovery.** The earlier endpoint policy used only net zoom displacement. A zoom in and out could replace labels with a narrow-view cohort, return to the original distance, and cancel the final refresh. This was reproducible in stopped-layout Safari trials: the same final camera and canonical target could leave 120 labels concentrated in only four of sixteen viewport cells. The system now records the maximum apparent scale change from the stable anchor using current frame camera metadata. The existing material-change threshold must actually be crossed; minor oscillations and rotation retain local hysteresis. Only an exact-current target can authorize full-field adoption, and the excursion clears only after a quiet successful adoption. The additional state is one scalar; no node positions are read or uploaded for it.

**Unchanged frames repeated the same conflict audit.** When planning proposes no membership action, no label slot is moving, and commit changes no membership, the first audit already describes the committed anchor/offset field. Reuse it instead of repeating the pairwise scan; retain the post-commit audit for actual changes. Construct a placement target only when the placement solver runs.

**Quiet rotation suppressed necessary local repair.** A final native Safari round-trip-and-rotate check exposed another issue that the scripted zoom-only runs missed. With layout stopped, 224 retained text overlaps remained, only 93 labels intersected the viewport, and canonical agreement stayed near 11% without further input. The previous policy disabled conflict replacement as soon as interaction ended, even after identity-preserving slot repair failed. A stable, exact-current endpoint now permits persistent local conflict repair after the same dwell and Scheduler authorization. Quiet pairs must have current positions; stale/unknown geometry cannot obtain this authority. This does not promote rotation to wholesale canonical adoption or lower the label budget. In the matched native stopped-layout comparison, the same zoom/rotation sequence left 184 collision pairs, 103 viewport-intersecting labels and 7 occupied cells before; afterward it settled to 21 collision pairs, 110 labels and 9 cells. Canonical agreement rose from 8% to 49%. These counts include clearance conflicts, not solely overlapping glyph pixels. Local repair deliberately retains viable incumbents; it does not require 100% canonical agreement after every rotation. This validates the additional fix separately from the earlier performance checkpoint.

**Trying different incumbents repeated unchanged collision checks.** Slow stopped-layout callbacks took 60–100 ms in some sweeps. Separate diagnostic runs captured complete slow placement inputs. In the captured 90/102-action cases, a slot's intersections with the same resident field were recomputed for every attempted incumbent. A transaction-local cache now shares those exact intersections and incumbent lists. Boolean collision queries keep their early exit; a later attempt resumes scanning only if its ignored-incumbent set makes the known blockers irrelevant. Blocker fields are append-only during resolution; newly appended challenger rectangles are scanned before reuse. Cache lifetime ends with the transaction, so moving geometry cannot reuse a previous frame's collisions. Feasible choices, their order, collision clearance, accepted/rejected actions, offsets, and metrics remain identical in the captured-input and 500 seeded-field comparisons. There is no time-budget truncation or approximate placement.

The label budget, SVG text and outlines, multiline rendering, selected/highlighted priority, hover overlays, filters, color mapping, density, AO, transparency, and export paths are retained. No rotation-time hiding policy or reduced label budget is introduced. More labels actually becoming visible can increase measured total CPU work even though redundant work was removed.

## Protocol and interpretation

Native Safari 26.6.2, macOS 26.7, Apple M4, 32 GiB RAM, WebGPU; 1280×720 CSS viewport, DPR 2. The million-node scene has two million edges, seed 1, 3D default rendering, and 120 labels. Each source comparison uses ABBA order separately with layout running and stopped. Five dynamic layout buffers are restored GPU-to-GPU before each trial; setup and warmup are outside measurement. Pause-on-input is disabled so the running condition continues computing during gestures. Live trajectories can diverge after the common checkpoint.

Four three-second exponential distance sweeps follow base → base/4 → base → base/8 → base, followed by 12 seconds without input. Unlike the previous pose-API-only benchmark, these sweeps dispatch WheelEvents through the actual canvas input handlers. They are scripted events, not OS trackpad input. Separate native Safari scrolling/rotation checks exercise trusted input; those checks are not tightly matched performance measurements.

Cadence counts graph-render submissions, not displayed presentation FPS. Readback completion includes GPU queue and browser scheduling delay, not just transfer bandwidth. Safari did not expose timestamp queries here. CPU scopes overlap; the inclusive `label.cpu` scope avoids double counting callback and candidate finalization. Visible-label counts use viewport intersection and opacity >0.5; recovery results use the last six seconds, and initial uninitialized samples are excluded. The viewport differs from the user's larger screenshot, so these numbers are not a prediction for every display size.

## Results

The final comparison measures all retained changes against the saved starting source. Earlier sequential checkpoints isolate the mechanisms; their speedups are not additive. Source hashes, individual trials, controls, and rejected experiments are preserved in the accompanying evidence.

### Final retained source against the original baseline, 1M nodes

This final ten-trial native Safari batch includes ABBA with layout running, ABBA with it stopped, and one labels-off control per state. It includes the quiet-rotation repair as well as the freshness, coverage, audit and placement changes. Cells below are medians of the two trial-level values per source/state.

| Metric | Running before → after | Stopped before → after |
| --- | ---: | ---: |
| Graph render submissions/s | 24.14 → 24.06 | 16.65 → 16.81 |
| P95 render interval | 73.0 → 71.5 ms | 121.5 → 112.0 ms |
| Inclusive label CPU per callback | 5.27 → 5.78 ms | 3.46 → 2.65 ms |
| Placement CPU per actual call | 1.80 → 1.51 ms | 1.59 → 0.67 ms |
| Visible labels during motion | 24.9 → 33.5 | 31.8 → 24.9 |
| Visible labels during final recovery | 50.7 → 63.4 | 120 → 120 |
| Clipped residents during final recovery | 37.4 → 3.9 | 0 → 0 |
| Recovery canonical-cohort agreement | 34.6% → 46.1% | 61.7% → 100% |
| Position request completion | 457.6 → 283.2 ms | No reads after position-cache warmup |

The final stopped-layout comparison reduces total label CPU by **23%** and the p95 render interval by **8%**, with essentially flat render throughput. The baseline's stopped trials retain 1,091 and 84 collision pairs at recovery; both candidate trials finish with zero, all 120 labels, and full canonical-cohort agreement. The separate native rotation comparison above exercises the additional rotation-specific repair.

With layout running, position requests complete **38% sooner**, placement calls cost **16% less**, and recovery has **25% more visible labels**. Total label CPU nevertheless rises about **10%**, and render throughput changes by −0.35%. Recovery collision counts rise from 4.5 to 9.4 as the usable cohort grows; fewer clipped residents is not a claim that every remaining overlap has disappeared. Stopped-layout motion visibility is lower in this batch, so temporary label thinning during deep zoom remains unresolved. These results support faster placement and better eventual coverage, not a universal frame-rate or visibility improvement.

Actual running position-map completion is still about 298 → 279 ms; candidate-map completion is 326 → 327 ms running and 623 → 610 ms stopped. This isolates the remaining load-dependent completion delay from the cache/retry delay removed by the fix. The labels-off controls give 24.40/17.47 render submissions per second and p95 intervals 63/86 ms (running/stopped). They are single controls, not repeated paired estimates. Stopped slow frames therefore still have a meaningful labels-on penalty. A million-node scene is not yet stutter-free.

Original full-source hash: `a5288674ef7553cbfb33748fc2069ea1d2699bb9a8aa22d68b9e450fbb867517`. Final retained full-source hash: `93b63e585b2e2de4885a77268880d782cb111c95a69494edc160b80dfc467bc2`. Only the three label modules named at the start differ between those snapshots.

### Freshness and coverage checkpoint, 1M nodes

Medians of two trials per source/layout state (with two values, the median is their mean):

| Metric | Running before → after | Stopped before → after |
| --- | ---: | ---: |
| Graph render submissions/s | 24.09 → 24.47 | 20.30 → 20.36 |
| P95 render interval | 72.5 → 74.0 ms | 98.0 → 100.5 ms |
| Inclusive label CPU per callback | 5.64 → 5.92 ms | 3.96 → 4.49 ms |
| Visible labels during motion | 43.4 → 36.9 | 37.9 → 42.9 |
| Visible labels during final recovery | 54.9 → 68.4 | 119 → 120 |
| Position request completion, running | 446.6 → 276.8 ms | Too few reads for inference |

The running position request is **38% faster**, and mean recovery coverage has **25% more visible labels**. Actual position-map completion changes only from about 293 to 273 ms: removing the cache/retry delay does not drain the GPU queue. Motion visibility does not improve uniformly, and neither average render throughput nor p95 intervals establish a stutter-free scene. Total label CPU rises in parts of the workload because it keeps more labels usable and performs the recovery previously missed.

Both stopped candidate trials finish with all 120 labels and 100% canonical-cohort agreement, without further user input. Baseline trials finish with approximately 66% and 29% canonical agreement despite nearly full label counts. In an earlier checkpoint, identical final camera and target could leave 120 retained labels in only 4/16 cells; the new endpoint rule addresses that demonstrated failure. Cell occupancy depends on the projected network and is not expected to fill every viewport cell.

One labels-off control per layout state in the same batch yielded 24.82/21.37 render submissions per second (running/stopped), with p95 intervals 63/78 ms. These unpaired controls confirm that dense graph drawing itself remains substantial and that labels still add slow-frame cost. They are not a precise causal decomposition or a repeated off/on significance test.

### Exact captured placement replay

Native Safari, same captured inputs, alternating order, eight warmups, twelve measured blocks of four resolutions per side:

| Captured case | Before | Cached collisions | Reduction |
| --- | ---: | ---: | ---: |
| 102 proposed actions | 15.00 ms | 5.00 ms | 67% |
| 90 proposed actions | 25.50 ms | 6.00 ms | 76% |

Outputs match exactly, including metrics. These two particular blocked-placement cases are 3.0×/4.25× faster; this is **not** a claim that every placement or complete rendered frame is four times faster. Node/V8 also passed exact-output replay and the seeded parity check; the table reports the native Safari measurements. Capturing inputs copies bounded label structures only in the profiler and is excluded from scene-throughput comparisons.

### Whole-scene placement comparison and validation

The retained placement cache preserves early-exit checks. Compared with the preceding coverage/freshness checkpoint, the final 1M ABBA run gives:

| Metric | Running before → after | Stopped before → after |
| --- | ---: | ---: |
| Graph render submissions/s | 23.84 → 24.31 | 16.83 → 16.84 |
| P95 render interval | 71.5 → 68.5 ms | 106.5 → 110.5 ms |
| Inclusive label CPU per callback | 5.50 → 5.75 ms | 3.21 → 3.04 ms |
| Placement CPU per actual call | 1.77 → 1.54 ms | 1.46 → 0.96 ms |
| Visible labels during final recovery | 67.5 → 70.9 | 120 → 119.4 |
| Recovery canonical agreement | 46.4% → 49.3% | 100% → 100% |

Placement calls are about **13% cheaper running and 34% cheaper stopped** in this batch. Whole-label CPU is not uniformly lower because other label work and the live cohorts differ. Stopped render p95 is slightly worse, despite less placement work. Readback queues and graph rendering still dominate many frames. Two repeats per source are insufficient to claim significance or a universal FPS gain. Stopped geometry differs between independently initialized batches; compare within each batch, not 16.8 versus the earlier batch's 20.3 as though it were a code regression.

The first eager-cache prototype reduced stopped label CPU 3.80 → 2.77 ms and p95 render intervals 122 → 114 ms, but added about 0.25 ms of label CPU at 100k with active layout. It was refined to preserve early exits. Its 100k stopped timings are excluded from final claims because a short unit-test process overlapped part of that preliminary batch. Only the final early-exit implementation is retained.

At 100k nodes, final retained-cache comparisons recover all 120 labels in every trial. Running render cadence is 60.87 → 60.38 submissions/s and p95 is 19 → 18.5 ms; stopped cadence is 58.86 → 59.06/s and p95 is 22 → 22.5 ms. Total label CPU is 4.00 → 4.24 ms running and 4.26 → 4.31 ms stopped. This is not a uniform CPU-speed improvement. The running placement scope itself is approximately unchanged; live cohorts and work outside placement also vary. Preserve the small regressions alongside the slow-case improvements.

### Validation

| Check | Result |
| --- | --- |
| Final source, all unit tests | 1,019 passed |
| Final library build | Passed |
| Headed Chrome WebGPU/GL focused integration matrix | 31 passed |
| Headed WebGL filters, colors, multiline, selection and priority | 8 passed |
| Headless WebGL focused checks | 9 passed; one selection-clear timeout also reproduced on the saved baseline |
| Million nodes, layout running | 75 visible labels, 13 central screen cells, 46.7% canonical coverage, 568 autonomous changes |
| Million nodes, layout stopped | 120 visible labels, 14 central screen cells, 100% canonical coverage |
| Small WebGPU oscillation | No replacements; one vacancy fill; no repeated per-ID flipping |
| Exact placement parity | 500 seeded fields and two captured slow inputs passed |
| Native Safari evidence | 103 completed trials across checkpoints, controls, captures, and native-input checks; no captured runtime/GPU/readback errors |

The 31-case integration matrix covers 2D/3D hover, large-node center anchoring, independent styles, selected-only mode, selected/highlighted priority, multiline controls, current-camera attachment through resize/layout, near/depth clipping, label filters with mapper color changes, weighted accumulation/resolve, line/quad transparency modes, AO, density, and export. The million-node coverage thresholds remain unchanged; the earlier running-layout checkpoint failed them, while the final implementation passes.

The headless WebGL suite passed 9/10 checks. Its 3D selected-only test still fails the two-second clearing deadline immediately after restarting layout; the saved starting source fails the same assertion. This is a pre-existing headless failure, not a green test or an inferred regression. All eight final headed WebGL checks passed, including both selected-only cases. These are focused regression suites, not a claim that every unrelated repository E2E was rerun.

Raw evidence is retained under `artifacts/safari-label-freshness-2026-11-01/`, including frozen source trees, per-trial JSON, and intermediate experiments.


## Experiments not enabled

A four-frame GPU queue cap halved readback latency in a separate candidate-only control but reduced render throughput by approximately 4% running and 10% stopped. It is rejected for production. No adaptive label-count reduction, rotation-time hiding, render-resolution reduction, or manual CPU buffer-update path is introduced.

## Remaining limits

This fixes concrete persistent-coverage failures and removes unnecessary tracking/placement work. It does not eliminate every long frame or make a million-node dense 3D scene universally faster. Current-camera projection and clipping continue protecting the overlay, but the latest world positions can still be hundreds of milliseconds old under GPU load. A future GPU-anchored text experiment could address that remaining drawing latency; it would need full font, outline, multiline, hover/selection, WebGL, and vector-export parity. Moving the existing placement code to WASM would not remove GPU completion delay, and the exact JavaScript collision reuse already addresses the demonstrated repeated-work bottleneck.


## Evidence and reproduction

[Machine-readable results](safari-label-freshness-and-coverage-2026-11-01.json) include source hashes, per-trial summaries, raw-report hashes, layout progress checks, error/readback validation, input trust, and the separate final native rotation comparison. Raw reports and frozen source directories remain under `artifacts/safari-label-freshness-2026-11-01/`. The canonical JSON is regenerated by `node artifacts/safari-label-freshness-2026-11-01/collect-evidence.mjs` and verifies current source against the final quiet-repair snapshot.

Use the [Safari harness instructions](../scripts/performance/safari-labels/README.md) for fresh experiments. Baselines are full saved source directories; each experiment refuses to overwrite prior evidence. Preserve the same viewport, seed/checkpoint, settings, layout state, warmup, trajectory and recovery window. Native-input coverage comparisons must also check their recorded final camera poses. Never run a competing GPU workload while measuring performance.
