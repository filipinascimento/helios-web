# 3D Temporal Label Coherence, Experimentation, and Performance Plan

Date: 2026-08-23

Status: core temporal-coherence implementation accepted and measured; optional
depth, projected-3D slot, and monotone-path experiments remain isolated behind
the phase gates below

Execution evidence and rollback ledger:
`Future/labels_3d_temporal_coherence_experiment_log.md`

Authoritative checkout:
`/Users/filipinascimentosilva/Downloads/helios-new/helios-web`

Scope rule: all implementation, testing, benchmarks, and previous-version
comparisons use this checkout and its own git history. The sibling
`archived/helios-web-next` tree is historical and is excluded from execution,
measurement, and source-of-truth decisions.

Related documents:

- `Future/google_maps_label_system_redesign_plan.md`
- `Future/labels_stability_handoff.md`
- `docs/webgpu-label-reducer-spike.md`
- `docs/README.md`
- `docs/UI.md`

## Execution status (2026-08-23)

The first production increment is complete. It promotes Scheduler-time
membership service, material-improvement retention, viable-slot preservation,
stable cached Scheduler frames, bounded CSS-pixel geometry, actual-DOM geometry
tracing, deterministic replay/rollback tooling, and bounded sparse/large-N
selection. It does **not** promote depth rejection, projected-3D slot ordering,
or a monotone-path guard; those remain separately measurable experiments.

Accepted interaction evidence includes continuous orbit, orbit bursts,
shift-pan, wheel zoom, running-layout stop, ordinary hover isolation, and forced
hover. The seven-case serial Chromium matrix passed. In the accepted continuous
orbit trace, active membership churn was 11 with maximum adjacent churn 5,
there were no post-release membership changes or replacements, retained labels
had no frozen tracking intervals, and the final field became quiescent after
about 2.55 seconds. Shift-pan retained-label movement was observed in 99.45% of
comparable camera-motion samples, with no frozen interval and about 0.04 CSS px
maximum anchor/target error.

The accepted default is `material-only` retention. Compared with the
`forced-max-stick` experimental arm on the same trace, it reduced membership
changes from 96 to 4, replacements from 54 to 0, flicker from 5 to 0, and the
peak 25-ms cohort from 18 to 1, at roughly 3.6% lower time-weighted utility.
This is an explicit stability/utility tradeoff, not an unmeasured visual tweak.

Collision-forced cleanup and render-time overlap suppression were rejected:
they reduced overlaps only by creating excessive churn, delayed cleanup, or
severe density collapse. Actual and planned overlap counts remain recorded as
quality metrics for future depth/visibility and 3D-slot work, but zero overlap
is not a temporal-coherence gate by itself.

Large-N evidence passed the current promotion envelope: the CPU reducer's
five-run medians were 7.153 ms at 10k, 32.931 ms at 100k, and 223.004 ms at 1M;
the large route performs bounded sparse work rather than a whole-graph
main-thread scan. On headed Apple Metal WebGPU, p50/p95 reduction times were
2.5/4.1 ms, 2.6/6.0 ms, and 5.8/8.9 ms respectively, with fixed 111,376-byte
readback, one request in flight, and eight storage buffers. Sparse quality was
exact at 2k; at 20k it retained 0.98834 median utility ratio and 0.9596 occupied
cell ratio while running about 2.35 times faster than the exact comparison.

The authoritative detailed evidence, commands, rejected arms, and rollback
snapshots are in `Future/labels_3d_temporal_coherence_experiment_log.md`.

## 1. Decision

Extend the current modular label system instead of replacing it. The existing
separation between deterministic canonical selection, persistent displayed
state, placement continuity, render-cadence anchor tracking, and passive SVG
rendering remains the foundation.

The work will be executed as a sequence of measured experiments. No heuristic
will become the default because it looks plausible in one interaction or one
small graph. Each experiment must demonstrate:

1. a repeatable improvement in temporal coherence or 3D label relevance;
2. no correctness regression in panning, orbiting, zooming, layout motion,
   hover, release, or quiet-state behavior;
3. negligible render-cadence cost and bounded target-update cost;
4. no graph-scale JavaScript copy, no unbounded history, and no resource growth;
5. acceptable results at 10k, 100k, and 1M active nodes on every applicable
   backend path;
6. deterministic results for the same current scene and configuration after
   transitions settle.

The initial production candidates are:

- time- and path-based quality instrumentation;
- one normalized, bounded CSS-pixel placement contract and exact quiescence;
- a bounded CPU planning path that cannot monopolize the main thread;
- an audit of the existing per-identity evidence timestamps, token buckets, and
  exact Scheduler deadlines before changing their semantics;
- conservative renderer-derived depth/occlusion evidence;
- a bounded hybrid 3D-derived direction for ordering existing screen-space
  placement slots;
- an optional monotone-path re-entry guard, promoted only if time-based
  stabilization still produces repeated activation during 3D orbit;
- optional semantic level-of-detail only after the core behavior is accepted.

The force-based continuous-label simulation described in some prior work is not
a candidate. It conflicts with Helios quiescence and would recreate labels that
continue drifting after the scene stops.

## 2. Research Basis and Interpretation

The plan uses the following ideas without copying any one system wholesale:

- [Dynamic Map Labeling](https://www.cs.du.edu/~snarayan/sada/maplabel/classes/docs/mapRef1.pdf):
  continuity, monotone activation where practical, and settled selection as a
  function of the current view rather than navigation history.
- [Consistent Labeling of Rotating Maps](https://arxiv.org/abs/1104.5634) and
  [Evaluation of Labeling Strategies for Rotating Maps](https://arxiv.org/abs/1404.1849):
  minimize fragmented activation intervals and flicker during monotone rotation.
- [Temporal Map Labeling](https://arxiv.org/abs/1609.06327): evaluate activity,
  conflict, and visibility over time intervals rather than rendered tick counts.
- [Hedgehog Labeling](https://citeseerx.ist.psu.edu/document?doi=f213a2529a6a607644592ad19c1530ef386aa556&repid=rep1&type=pdf):
  derive continuity from stable 3D geometry instead of independently optimizing
  every projected frame.
- [Labels on Levels](https://www.cg.tuwien.ac.at/research/publications/2019/kouril-2018-LoL/):
  use renderer depth information and hierarchy to select representative labels
  in dense multi-scale 3D scenes.
- [MapLibre symbol placement](https://github.com/maplibre/maplibre-gl-js/blob/main/src/symbol/placement.ts)
  and [text-rendering architecture](https://github.com/mapbox/mapbox-gl-native/wiki/Text-Rendering):
  stable symbol identity, retained opacity/anchor state, ordered alternate
  anchors, elapsed-time fades, and separation of computation budgeting from
  visible transition timing.
- [Cesium labels](https://cesium.com/learn/cesiumjs/ref-doc/Label.html): explicit
  distinction among world position, eye offset, pixel offset, distance display,
  distance translucency, and depth testing.
- [deck.gl collision filtering](https://deck.gl/docs/api-reference/extensions/collision-filter-extension):
  GPU collision is useful for broad filtering, but approximate anchor tests are
  not a replacement for Helios's bounded exact final rectangle placement.

Interpretation for Helios:

- Preserve screen-readable text and CSS-pixel offsets.
- Borrow only a stable direction or sector from 3D object/world geometry; do
  not put ordinary graph labels on unbounded 3D poles.
- Treat depth evidence as noisy unless it is current and high-confidence.
- Preserve the stateless canonical target. Temporal state belongs only to the
  transition and placement layers.
- Use Scheduler time for all membership decisions. Frames may collect positions,
  render, or perform bounded computation, but frame counts never control label
  admission, removal, replacement, or settling.

Research-to-experiment mapping:

| Prior idea | Alignment with current Helios | Experimental consequence |
| --- | --- | --- |
| Stable symbol identity, retained anchor/opacity, elapsed fades | Already aligned through identity epochs, transition state, placement retention, and Scheduler time | Preserve this architecture; measure wrong-anchor travel and quiescence as hard failures |
| Rotating-map active intervals and monotonicity | Partly aligned through dwell/cooldown, but not yet measured per orbit segment | Add activation-interval/path metrics first; test an optional bounded path guard only if fragmentation remains |
| Stateless current-view labeling | Aligned in canonical selection | Keep camera history, eligibility age, and placement retention out of canonical output; test exact final-pose equality |
| 3D object-space/geometric continuity | Not currently used for slot ordering | Try a quantized projected orbit-center direction on compact candidates; retain exact bounded screen-space rectangles |
| Depth/occlusion and hierarchy | Visibility is currently constant and semantic hierarchy is dataset-dependent | Spike borrowed WebGPU depth as soft evidence; keep WebGL neutral unless a bounded approximation passes; isolate semantic LOD as optional |
| Continuous force-based label motion | Conflicts with required idle behavior | Reject as a production candidate; a label may run only a finite analytic spring to an identity-local destination |
| GPU collision filtering | Aligned only as broad reduction | Keep bounded exact CPU rectangle placement as the final authority; do not accept approximate anchor filtering as collision proof |

## 3. Existing Baseline to Preserve

The current implementation already provides:

- deterministic, permutation-independent canonical selection;
- stable identity handles using node ID plus identity epoch;
- bounded WebGPU candidate reduction and compact readback;
- an exact CPU route only below the current 65,536-active-node guard;
- a deterministic sparse route for larger CPU/WebGL scenes;
- one in-flight reduction and one coalesced newest pending request;
- a final visible-label budget normally bounded at 120 labels;
- dwell, minimum lifetime, retention margin, cooldown, and elapsed-time action
  rates in `LabelTransitionManager`;
- viable-slot retention, separate entry/retained clearances, transactional
  placement, and bounded atomic handoffs in `LabelPlacementTracker`;
- render-cadence resident reprojection independent of target cadence;
- exact Scheduler wakeups after interaction release;
- independent crossfades at the old and new node anchors, with no label traveling
  from one identity to another;
- a forced hover overlay that does not mutate base membership;
- capped diagnostics and interaction tests;
- existing CPU and real-WebGPU reduction benchmarks at 10k, 100k, and 1M nodes;
- an end-to-end performance-history harness and a 1M-node WebGPU profiler.

All experiments begin from this baseline. They must not quietly replace these
properties with a simpler but behaviorally weaker path.

## 4. Non-Negotiable Invariants

### 4.1 Correctness and behavior

1. **Scheduler-time membership:** all dwell, cooldown, lifetime, fade, and
   throughput decisions use elapsed Helios Scheduler time. There is no
   per-rendered-tick membership cap.
2. **Tracking is not membership:** displayed node anchors follow the newest
   rendered camera/position state at render cadence without forcing canonical
   selection or membership planning.
3. **Canonical independence:** canonical output cannot use displayed membership,
   previous slots, fades, evidence ages, gesture history, or prior targets.
4. **Settled determinism:** identical camera, positions, viewport, attributes,
   active set, and configuration produce the same canonical result.
5. **No history replay:** release converges toward the newest exact-current
   target; queued intermediate camera or layout states are discarded.
6. **Quiescence:** once the latest scene is processed and finite transitions
   finish, membership, opacity, slot, offset, and DOM transforms remain unchanged
   until a relevant scene input changes.
7. **Identity-local animation:** an identity may fade or move to an accepted new
   slot. A recycled DOM element must never visually interpolate from one node's
   anchor to another node's anchor.
8. **Finite bounded offsets:** all screen positions and offsets are finite. The
   distance from the node anchor to the nearest point of its label rectangle is
   bounded by a documented CSS-pixel maximum. Label width itself is not mistaken
   for an offset.
9. **Conservative hard invalidation:** approximate occlusion, marginal depth,
   marginal size, and viewport-boundary evidence do not cause an immediate hard
   exit.
10. **Hover isolation:** hover remains a forced sparse overlay and cannot reorder
    or consume ordinary membership.

### 4.2 Resource and performance bounds

1. No new persistent `O(N)` JavaScript array, map, object collection, or copied
   position buffer.
2. Prefer no new persistent `O(N)` GPU resource. Any proposal requiring one must
   first show that existing depth/render resources and compact output fields
   cannot support the feature, and must receive explicit approval.
3. Do not increase the absolute compact label readback cap above the existing
   `16 + 4096 * 48 = 196,624` bytes without explicit approval.
4. Keep at most one candidate reduction in flight and one newest pending request.
5. Keep all temporal and placement state `O(B)`, where `B` is the bounded label
   budget/resident cap, never `O(N)`.
6. The quiet state creates no recurring RAF, timer, polling loop, GPU pass, or
   graph render.
7. A disabled experiment has zero hot-path branching beyond one stable mode
   selection and allocates no experiment-specific resources.
8. WebGL2/CPU behavior is explicit. An unsupported evidence source is reported
   as unknown; it is not silently fabricated or emulated with a graph-scale
   main-thread scan.

## 5. Experimentation Architecture

### 5.1 Internal experiment configuration

Add an internal, non-persisted experiment configuration owned by the test/demo
harness rather than the public `helios.labels()` API. Initial dimensions:

```text
visibilityEvidence:
  constant | bounded-overlap | webgpu-existing-depth | quarter-depth | test-oracle

slotDirection:
  baseline | screen-radial | projected-world-radial | projected-sector

eligibilityClock:
  baseline | per-identity | continuous-service

cpuPlanning:
  baseline-sync | lower-exact-cutoff | resumable-exact

placementGeometry:
  baseline | unified-gap | unified-gap-and-spring

pathCoherence:
  off | diagnostic | bounded-orbit-distance-guard

semanticLod:
  off | representative-category | hierarchy
```

Requirements:

- one experiment dimension changes at a time during attribution runs;
- a combined mode is tested only after each constituent passes independently;
- experiment configuration is captured in every artifact;
- production defaults remain baseline until a promotion decision is recorded;
- experiment flags are not stored in user sessions or added to the normal UI;
- tests can inject modes directly through narrow module options or a dedicated
  development-only harness.

### 5.2 Deterministic trace and replay harness

Create a test-only interaction trace format containing only bounded inputs and
outputs. Do not record a graph-scale position history.

Trace metadata:

- git revision and dirty state;
- browser, renderer backend, GPU adapter, OS, viewport, DPR;
- dataset name, node/edge counts, seed, layout, dimension;
- label configuration and experiment modes;
- Scheduler time origin and requested replay rate.

Input events:

- camera matrices or deterministic camera commands with Scheduler timestamps;
- viewport changes;
- pointer down/move/up and wheel events where the gesture path matters;
- layout start/stop/reheat and position-generation markers;
- hover target/clear events;
- explicit scene/filter/style/source changes.

Bounded output samples:

- canonical and displayed identity hashes plus capped IDs for diagnosis;
- per-identity state, opacity, slot, target offset, actual offset, and rectangle
  for residents only;
- target/display overlap, occupancy, and utility summaries;
- transition reasons and each identity's first-eligible/deadline/action times;
- depth/visibility evidence for reduced candidates only;
- reducer, placement, render, scheduling, and resource counters;
- label-layer DOM transform signatures for visible residents and hover.

The same logical trace is replayed at 30, 60, and 144 requested frames per
second, and once with an intentionally irregular/janky render schedule. The
input camera path and Scheduler timestamps remain the same; only the number and
timing of render opportunities changes.

### 5.3 A/B protocol

For each experiment:

1. run baseline and candidate on the same commit, machine, browser, seed, graph,
   camera path, and label configuration;
2. perform at least two warmups and five measured runs for microbenchmarks;
3. perform at least three complete trace replays for interaction metrics;
4. alternate paired execution order, for example `A-B-B-A` twice, or use fresh
   pages in a randomized order when thermal or browser-order effects could bias
   the result;
5. store raw JSON plus a compact comparison report;
6. report median, p95, p99 where sample count permits, worst run, and variance;
7. reject runs with page errors, device loss, backend fallback, incomplete
   targets, unexpected stale results, or mismatched fixture hashes;
8. compare quality and cost together. A quality win does not erase a performance
   regression, and a fast result does not erase visible instability.

For stage timing, require a coefficient of variation below 10% for p50 and 15%
for p95 before calling a result decisive. A noisier result is inconclusive and
must be rerun; it is not rounded into a pass. Both arms must exist in the same
build behind the internal experiment configuration so source/build drift cannot
masquerade as an algorithm difference.

Artifacts belong under an ignored path such as:

```text
artifacts/label-experiments/<date>/<experiment>/<backend>/<case>/
```

Each artifact set contains `metadata.json`, `trace.json`, `quality.json`,
`performance.json`, and a short `comparison.md`.

## 6. Validation Metrics

### 6.1 Temporal and interaction quality

For displayed set `D(t)` and current canonical set `C(t)`, compute metrics over
Scheduler time, never by counting rendered frames alone.

1. **Visible utility-time:** integral of displayed label utility over milliseconds.
2. **Target coverage-time:** integral of `|D(t) intersect C(t)| / |C(t)|`.
3. **Occupancy-time:** integral of visible ordinary count relative to the
   achievable canonical count and configured budget.
4. **Identity churn:** enters, exits, and replacements per second and per camera
   radian/zoom unit.
5. **Activation intervals:** number and duration of contiguous visible intervals
   per identity during a monotone orbit, pan, or zoom.
6. **Flicker cycles:** visible -> absent -> visible cycles within one monotone
   path and within configurable elapsed windows.
7. **Slot-switch count:** accepted slot changes per identity and per second.
8. **Slot angular continuity:** change in label-offset direction relative to the
   projected node under small camera rotations.
9. **Small-motion resident retention:** resident-set Jaccard and retained-slot
   fraction over +/-2-degree orbit, short pan, and small zoom windows.
10. **Anchor tracking error:** distance between rendered label placement and the
   placement implied by the newest node projection plus the committed offset.
11. **Hover tracking error:** hover anchor error, effective-gap error, identity,
    and first-visible latency during pan, orbit, zoom, running layout, and clear/
    recreate cycles.
12. **Unrelated travel:** any visual interpolation between distinct identity
    anchors is a correctness failure, not a scored metric.
13. **Transition synchronization:** maximum membership actions within rolling
    25, 50, and 100 ms windows, reported together with the number whose
    eligibility timestamps were actually equal. Simultaneous legitimate events
    are not penalized; batch-created artificial waves are.
14. **False-batch ratio:** fraction of actions committed in one cohort even
    though their independently calculated deadlines differ by more than the
    declared fixed Scheduler epsilon. Target cadence is not the tolerance.
15. **Active-motion progression:** rolling 250-ms occupancy/coverage, visible
    additions and removals, and duration of underfilled windows while pan,
    orbit, zoom, or layout is active.
16. **Release settle time:** pointer/layout/camera release to a valid quiescent
    state or documented collision-stable mismatch.
17. **Quiet residual motion:** transform, opacity, offset, slot, and membership
    changes after quiescence. The required result is zero.
18. **History independence:** canonical hash and final settled visible hash for
    multiple paths ending in the exact same scene.
19. **Frame-rate independence:** action timestamps and final results across
    30/60/144-Hz replay, within a tolerance set by target sampling and exact
    Scheduler deadlines rather than by one frame count.

Timing assertions use two distinct layers:

- pure/fake-Scheduler logical commits match `dueAt` to numeric epsilon;
- real Scheduler callback lateness is measured against a fixed 1-ms cohort
  epsilon, with p95 at most 4 ms and maximum 16 ms on the controlled trace;
- DOM observation may occur on the next forced render opportunity, but that
  render tolerance never changes or excuses the logical membership timestamp.

### 6.2 Placement and offset safety

For every rendered ordinary and hover label:

- all anchor, rectangle, transform, and offset values are finite;
- rectangle dimensions are finite and nonnegative;
- each side/corner slot obeys the documented axis-aligned gap contract; the
  anchor-to-nearest-point distance stays at most `sqrt(2) * maxGapPx` before any
  explicitly reported viewport clamp;
- offscreen allowance never exceeds documented viewport overscan;
- slot changes honor dwell and cooldown;
- retained labels do not move merely because a rejected challenger was tested;
- a long text label does not falsely fail the gap test because its center is far
  from its anchor;
- DPR changes do not multiply CSS-pixel offsets;
- perspective near-plane, behind-camera, and extreme zoom cases do not generate
  huge coordinates.

### 6.3 Visibility/depth quality

At sampled checkpoints, generate a slow test-only ground truth using an ID or
visibility render that is not part of production. Compare candidate evidence to:

- whether the annotated node contributes visible pixels;
- visible pixel fraction of the projected node footprint;
- which object owns the anchor pixel;
- depth separation from the nearest visible surface;
- evidence stability under subpixel camera motion;
- correct handling of the node's own front surface versus its center depth.

Report:

- clearly visible true-positive rate;
- clearly occluded true-negative rate;
- false rejection rate;
- unknown/ambiguous rate;
- evidence-band flips per second while the scene is static;
- evidence latency and freshness-token mismatches;
- quality by projected radius band and camera depth band.

Renderer-derived approximate evidence is promoted only as a soft
ranking/transition signal and never becomes a hard-invalid reason in this plan.

### 6.4 Performance and resource metrics

Measure separately:

- full frame interval p50/p95/p99 and long-frame count;
- `renderer.render` and graph-render CPU duration;
- layout CPU/GPU duration over the same active window;
- label resident tracking-only CPU duration;
- scene capture/projection duration;
- reducer command encoding, GPU completion, compact readback, decode, dedupe,
  and stable-sort duration;
- canonical selection, transition planning, placement resolution, SVG reconcile,
  and DOM-write duration;
- Scheduler label wakeups, frames, timeouts, and render requests per second;
- target requested/completed/applied/stale/coalesced counts;
- GPU passes, dispatches, sampled texture reads where measurable, and queue waits;
- compact readback bytes and output count;
- JS heap, ArrayBuffer/external memory, DOM label count, and GPU resource count;
- post-destroy resource return and device-loss cleanup.

For each active trace, report label CPU milliseconds/second and GPU
milliseconds/second, the label share of the 16.67 ms 60-Hz frame budget, and the
label share relative to measured render-plus-layout cost. Always include three
arms—labels off, current baseline labels, and candidate labels—so an apparently
small whole-frame delta cannot hide a large label-subsystem regression.

Also measure the longest synchronous label task, each resumable CPU work-slice
duration, slice cancellations/coalescing, target age, and whether a partial
target was ever exposed. CPU elapsed time is measured by a host-injected work
clock or outer profiler. That clock budgets computation only and is never used
for dwell, membership, fade, cooldown, or other Scheduler-time semantics.

## 7. Benchmark Matrix

### 7.1 Graph sizes and label budgets

| Tier | Active nodes | Purpose |
| --- | ---: | --- |
| tiny | 0, 1, 24, 200 | exact edge cases and visual inspection |
| ordinary | 2,000 | default interaction development fixture |
| dense-real | 20,000 | existing exported UMAP asset and dense-label behavior |
| medium | 10,000 | CPU/WebGPU benchmark continuity |
| large | 100,000 | large-scene interaction and backend specialization |
| extreme | 1,000,000 | bounded-resource and real-WebGPU target path |

Use one comparison grid everywhere: label budgets `B = 24, 120, 480`.
`B = 120` is the full-matrix default, `B = 24` exposes turnover waves, and
`B = 480` stresses the deliberately bounded `O(B)`/`O(B^2)` final paths without
changing `N`. A separately labeled `B = 1,000` extreme depth/resource case may
be run, but it is not mixed into standard A/B summaries.

Pure reducer/placement microbenchmarks additionally cover candidate-pool caps
2,880, 4,096, and 8,192 using budgets 24/120/480; sparse-route boundaries
4,095/4,096/4,097; and the current exact-CPU boundary
65,535/65,536/65,537. The current boundary is a measurement point, not a
promise that it remains an acceptable synchronous cutoff.

### 7.2 Rendering and scene dimensions

- WebGPU 3D, headed, real adapter: required for depth and 1M promotion.
- WebGPU 2D: required to prove that 3D additions are disabled or cheap.
- WebGL2 with CPU-visible positions: required for exact guarded CPU behavior.
- WebGL2 with GPU-layout sparse positions: required for bounded sparse behavior.
- Orthographic and perspective cameras where supported.
- Viewports 1280x900 and 1920x1080; DPR 1 and 2.
- Layout stopped, layout running, and layout settling immediately after stop.
- Balanced preset for the full matrix; stable and responsive presets for focused
  temporal cases.
- Seeded uniform, clustered, dense central-overlap, depth-layered, long-text,
  viewport-edge, and near-plane adversarial scenes.

### 7.3 Required interaction traces

1. **Small orbit:** repeated +/-2-degree rotations around the same region.
2. **Monotone orbit:** constant angular velocity through 360 degrees, then stop.
3. **Orbit reversal:** 90 degrees forward, reverse to the initial camera, stop.
4. **Short pan:** 100 CSS pixels over 400 ms, then release without another move.
5. **Long pan:** steady pan across multiple dense regions.
6. **Monotone zoom in and zoom out:** include reversal and return to the exact
   initial camera.
7. **Wheel burst:** coalesced wheel events followed by complete pointer stillness.
8. **Programmatic camera transition:** no pointer events available to trigger
   settling accidentally.
9. **Layout-only motion:** camera static while layout runs, then layout stops.
10. **Camera plus layout:** orbit while layout runs and then stop both in each
    possible order.
11. **Hover:** hover a node, passive camera motion, drag clear, wheel clear,
    programmatic clear, and fresh unpressed pointer restoration. At every sample
    during pan, orbit, zoom, and layout motion, assert hover identity, anchor
    error, effective-gap bound, and no contribution to base membership; clear and
    recreate the hovered identity epoch to detect stale/wrong-node reuse.
12. **Scene mutation:** filter, selection mode, label source, style, and network
    identity changes during and after motion.
13. **Resize/DPR:** resize during motion and after quiescence.
14. **Near-plane/extreme offset:** nodes at near/behind-camera boundaries, long
    labels, high DPR, and extreme zoom.

## 8. Provisional Promotion Budgets

Phase 0 records a fresh baseline on the target machine and locks the exact
thresholds before a behavior experiment is promoted. Until then, use these
conservative starting gates.

### 8.1 Hard gates

- zero page errors, WebGPU validation errors, device loss, NaN/Infinity output,
  unbounded resource count, or backend substitution;
- zero post-quiescence changes;
- identical settled canonical output for identical scenes;
- no frame-count-based membership behavior in 30/60/144-Hz replay;
- no synchronous CPU label task above 4 ms p95 during interaction;
- synchronous label task p99 above 6 ms or maximum above 8 ms is a failure;
- no graph-scale CPU scan above the guarded route, and no retained/cached WASM
  view across a work slice or any call that can allocate or grow memory;
- no increase in compact readback cap;
- no new persistent graph-scale JS state;
- no stale depth/visibility result applied to a newer structural generation;
- no change to hover isolation or identity-local animation.

### 8.2 Relative performance gates

Compared with baseline on the same run environment:

- interaction frame-interval p95 and p99: no more than 5% or 1 ms regression,
  whichever allowance is larger;
- tracking-only label CPU p95 at `B = 120`: no more than 10% or 0.20 ms
  regression, whichever allowance is larger;
- tracking-only label CPU p95 at `B = 480`: no more than 10% or 0.50 ms
  regression;
- target-cycle CPU p95: no more than 15% or 0.50 ms regression;
- candidate-only amortized CPU/GPU cost during active traces must satisfy both:
  no more than 10% of the baseline label subtotal and no more than 2% of measured
  render-plus-layout work, as well as the absolute stage limits. Phase 0 may
  tighten these provisional ratios but cannot replace one with the other;
- every resumable CPU slice and aggregate label cooperative work per Scheduler
  turn: hard maximum 2 ms, with no partial target publish;
- real-WebGPU reducer p95 at 1M: remain below a provisional 6.5 ms ceiling and
  increase by no more than both 10% and 0.75 ms over the paired fresh baseline;
- no new label-related task above 50 ms;
- no additional recurring graph draw or full-screen pass on tracking-only or
  quiet frames;
- heap-after-GC, DOM, diagnostic, and GPU resource counts plateau over the
  five-minute 100k soak and subsequent quiet period.

For the soak, “plateau” means: after the declared warmup, owned GPU
texture/view/buffer/pipeline counts and label DOM counts are exactly unchanged;
all `O(B)` maps/rings remain at their documented caps; the median of the final
three forced-GC heap samples is no more than the smaller of 5% and 5 MiB above
the paired baseline; and the last two minutes' fitted heap slope is at most
1 MiB/minute. If forced GC is unavailable, the heap result is reported as
inconclusive rather than silently passed.

Cost formulas use paired arms and non-overlapping clocks:

```text
baselineLabelCost = baselineLabels - labelsOff
candidateIncrement = candidateLabels - baselineLabels
```

CPU wall time, GPU timestamp intervals, queue wait, and frame interval are
reported separately and never summed when their intervals overlap. All arms
receive identical forced render opportunities, camera/layout inputs, and page
lifecycle so `labelsOff` cannot win merely by rendering fewer frames.

If a candidate exceeds a provisional gate but produces a large quality gain,
record the result and request an explicit tradeoff decision. Do not weaken the
gate silently.

### 8.3 Quality promotion gates

Across the scenarios the experiment targets:

- at least a 20% median improvement in its primary metric, or elimination of a
  named correctness failure that the baseline reproduces;
- no more than 5% loss in visible utility-time or target coverage-time;
- no material increase in settle time or collision-stable underfill;
- no regression in any non-targeted interaction trace;
- the improvement is present at 2k and 20k and remains valid at 100k/1M where
  the backend supports it;
- after entry warmup, every 250-ms active-motion window retains at least 80% of
  its collision-achievable canonical occupancy unless a recorded hard invalid or
  placement proof explains the deficit; target coverage p5 loses no more than
  5 percentage points against the paired baseline;
- small-motion resident-set Jaccard and retained-slot fraction each remain at
  least 0.90, and a candidate cannot regress either paired baseline by more than
  0.02;
- layout/camera stop requests the first newest-scene target within one target
  interval, applies each due membership action at its own Scheduler deadline,
  and reaches quiescence within the phase-specific bound without another input;
- manual video review agrees with the metrics but is not the sole acceptance
  evidence.

These are experiment-promotion thresholds, not universal claims that every
scene must have a single activation interval. Real 3D occlusion can require a
label to leave and re-enter.

### 8.4 Experiment-specific gates

| Experiment | Promote only if | Reject if |
| --- | --- | --- |
| Unified geometry/quiescence | Zero non-finite or wrong-gap placements; slot edges are within 1 CSS pixel of the normalized axis-aligned contract except documented viewport clamping; nearest-point distance obeys its derived bound; stored spring velocity is exactly zero after settle; no label-only wake remains | Any huge offset, wrong-anchor interpolation, visible spring truncation, or placement p95 increase above 5% or 0.1 ms |
| Resumable exact CPU planning | Final hash equals the unsliced exact reducer; every slice and Scheduler-turn aggregate is at most 2 ms; only newest work survives cancellation; at the chosen exact-route maximum, a stable scene completes within two target intervals while moving scenes retain fresh sparse/GPU targets | A partial target becomes visible, membership depends on slices/ticks, a queue of history forms, a quiet scene starves, or a WASM view survives allocation-prone work |
| Per-identity deadlines | Independently staggered deadlines stay distinct; controlled real-Scheduler lateness is at most 4 ms p95/16 ms max; equal deadlines remain one legitimate cohort; `falseBatchRatio` is zero; no extra quiet wake loop | Random/artificial delay, tick count, inherited age, stored idle burst, or worse churn/settle time |
| WebGPU depth evidence | Clearly occluded visible-label time falls at least 80% in controlled fixtures; false demotion is at most 2%; utility regret is at most 2%; reducer/frame/resource gates pass | Depth readback, an extra recurring full-scene pass, hard invalidation from approximate evidence, stale evidence, or graph-scale state |
| Bounded WebGL overlap fallback | At least 10% fewer clearly occluded labels and 4,096-candidate p95 below 0.5 ms | It is treated as complete visibility truth, selected/hover labels are demoted, or cap/quality gates fail |
| Projected 3D slot direction | Slot switches and anchor-relative travel fall at least 20% on at least four of five seeds; utility/coverage loss is at most 2 points; canonical p95 grows by at most 5% or 0.2 ms | Any unbounded offset, continuous orbiting of text around a node, extra GPU dispatch/readback, or worse activation fragmentation |
| Monotone-path guard | Repeated activation intervals fall at least 50% and rolling flips at least 30%; utility/coverage loss is at most 2%; release delay is at most 100 ms | Path state alters canonical output, survives quiescence, causes starvation, or regresses pan/zoom/layout |

Direction, timing, and path variants—and optional depth variants if separately
approved—are first tested independently. Only passing variants enter the
combined experiment, so interaction effects can be attributed instead of tuned
away.

## 9. Implementation Phases

Each phase ends with a stop/go decision. Do not begin production integration of
the next heuristic while the prior phase has unresolved correctness or cost.

### Phase 0 - Fresh baseline and measurement trust

Goal: establish a reproducible baseline before changing visible behavior.

Work:

1. Add a label experiment runner that reuses the existing app and Playwright
   infrastructure.
2. Extract bounded trace sampling from
   `tests/labels-interaction-continuity.spec.js` into reusable test helpers
   without weakening that test.
3. Add method-level timings for canonical, transition, placement, tracking,
   renderer reconcile, and DOM writes. Detailed timers are enabled only in
   diagnostics/benchmark mode.
4. Populate the existing bounded `reductionMs`, `canonicalMs`, and
   `transitionMs` diagnostic fields. Keep `src/labels` free of raw clocks:
   measure through a host-injected work clock or the outer profiler, and prove
   that these timings never influence Scheduler membership time.
5. Add machine/browser/config/fixture metadata, git revision, dirty-diff hash,
   seed, policy values, and stable input/output hashes.
6. Replace nondeterministic benchmark generation with a seeded generator. For
   layout-running comparisons, replay recorded position frames rather than
   comparing two nondeterministic GPU layout executions.
7. Rename the misleading current-checkout performance artifact schemas
   `helios-web-next.performance-history.v1` and
   `helios-web-next.1m-profile.v1` to `helios-web...` names, with a documented
   schema migration, so artifacts cannot again be confused with the archived
   project.
8. Extend the 1M profiler to wrap the label snapshot, reduction, canonical,
   transition, placement, tracking, reconcile, and DOM stages.
9. Run the existing CPU reducer, real-WebGPU reducer, performance-history, and
   1M profiling harnesses without behavior changes.
10. Where a previous-version comparison is useful, select commits from this
   repository's git history, record the exact commit, and replay the same trace
   in a separate clean worktree/build. Never substitute the archived sibling.
11. Record baseline interaction quality for the required traces at 2k and 20k.
12. Record end-to-end large-N results at 10k, 100k, and 1M.

Likely files:

- new `tests/helpers/labelInteractionTrace.js`;
- new `tests/label-temporal-quality.spec.js`;
- new `scripts/run-label-experiments.mjs`;
- `src/labels/LabelDiagnostics.js` for bounded optional summaries;
- `src/labels/LabelSystem.js` only for timings not observable at the harness.

Validation:

- diagnostics-disabled production results and hot-path counts are unchanged;
- trace output is byte/hash stable for deterministic unit fixtures;
- repeated baseline runs have reported variance and no resource drift;
- instrumented versus uninstrumented overhead is separately measured;
- instrumentation adds less than 0.1 ms p95 at `B = 120`;
- no instrumentation-only Scheduler callback, RAF, GPU dispatch, readback, DOM
  mutation, or resource growth occurs;
- diagnostic storage remains bounded independently of test duration.

Exit gate:

- baseline artifacts exist for all required backends available on the machine;
- the trace can distinguish a true Scheduler-time event from a render sample;
- no visible behavior or public API changed.

### Phase 1 - Pure temporal/path metrics and frame-rate replay

Goal: validate the current implementation and future experiments with metrics
derived from Scheduler-time intervals.

Work:

1. Implement a pure `LabelTemporalMetrics` evaluator that consumes trace events.
2. Derive active intervals, flicker cycles, utility-time, coverage-time,
   synchronization cohorts, slot switches, settle time, and quiet residuals.
3. Add a fake-Scheduler replay for 30/60/144 and irregular render opportunities,
   while delivering exact Scheduler deadlines independently of those samples.
4. Add path-return tests that approach the same camera through pan, orbit, zoom,
   and programmatic transition.
5. Add an explicit nearest-edge offset bound and non-finite scan.

Validation:

- pure metric unit tests use hand-calculated traces;
- changing sample rate without changing Scheduler events leaves interval metrics
  invariant;
- logical membership commits match their own deadlines to numeric epsilon;
- real-Scheduler delivery lateness and next-render DOM observation are reported
  separately;
- final canonical hashes match across equivalent final scenes;
- the harness detects deliberately injected drift, tick-based admission, huge
  offsets, unrelated identity travel, and a missed quiet wakeup.

Exit gate:

- every later phase can state a primary quality metric and compare it to a trusted
  baseline automatically.

### Phase 2 - Unified placement geometry and exact quiescence

Goal: remove current offset/spring ambiguity before evaluating new directional
placement.

Current-code findings to resolve:

- canonical slot rectangles use configured `offsetPx`, but
  `LabelPlacementTracker.placementOptions()` can recompute alternatives through
  `resolveLabelSlotRect()` without passing that value, silently falling back to
  4 CSS pixels;
- public normalization accepts any nonnegative `offsetPx`, while current control
  definitions advertise inconsistent maxima of 32 and 64;
- placement-motion settlement uses duplicated 0.05-pixel/error-speed thresholds
  in the transition and tracking paths;
- tracking-only spring advancement is analytic/render-only and is committed to
  persistent resident state on a later full plan, so equivalent target refreshes
  and destination revisions must be distinguished explicitly.

Work:

1. Define one pure normalized placement-geometry contract shared by canonical
   selection, retained alternatives, placement retries, hover, and rendering.
   If hover intentionally uses extra clearance, express it as one documented,
   bounded derivation from the normalized ordinary gap rather than an unrelated
   magic default.
2. Choose and document one public absolute `offsetPx` maximum, reconcile both UI
   surfaces to it, and clamp/reject non-finite or out-of-range programmatic input
   consistently.
3. Carry the effective normalized CSS-pixel gap in each bounded placement option
   or observation; never let a helper default substitute a different gap.
4. Define `offsetPx` as the axis-aligned gap inserted by each slot. Side slots
   have nearest-point distance `gap`; corner slots have `sqrt(2) * gap`. Validate
   those edges/distances, and never confuse a long label's center distance with
   its gap.
5. Extract one analytic spring function returning
   `{ offset, velocity, settled }` and use it in tracking and committed
   placement.
6. Give each committed destination a revision. Re-render frequency or an
   equivalent canonical refresh cannot restart the spring.
7. When settlement thresholds are met, snap exactly to `targetOffset`, persist
   exactly zero velocity, and cancel any placement-only wake.
8. A/B test the current thresholds and a small calibrated set of position and
   velocity thresholds rather than assuming `0.05` is perceptually correct.

Likely files:

- `src/behaviors/LabelsBehavior.js` and UI schema/control definitions;
- `src/labels/labelTypes.js`;
- `src/labels/LabelCanonicalSelector.js`;
- `src/labels/LabelPlacementTracker.js`;
- `src/labels/LabelSystem.js` and `HoverLabelOverlay.js`;
- canonical, placement, hover, UI-schema, and continuity tests.

Required cases:

- gaps 0, 4, the selected public maximum, negative, non-finite, and excessively
  large programmatic inputs;
- all slots, long/multiline labels, viewport corners, resizing, DPR 1/2, extreme
  zoom, near/behind-camera nodes, hover, and placement retry;
- same destination refreshed repeatedly during 30/60/144/irregular rendering;
- layout and camera stop with no later input;
- recycled DOM elements and distinct identities, proving no cross-anchor travel.

Exit gate:

- every rectangle is finite, its slot edges obey the axis-aligned gap contract
  within 1 CSS pixel, and nearest-point distance stays inside the derived bound,
  except explicitly reported viewport clamping;
- pure analytic state at identical Scheduler time matches within numeric epsilon
  across replay rates; browser DOM observation may use 0.05 CSS pixel only as a
  perceptual/settlement tolerance, never as a timing tolerance;
- stored velocity is exactly zero and no transform changes after quiescence;
- release settle time grows by no more than 100 ms or 10%;
- placement microbenchmark p95 grows by no more than 5% or 0.1 ms.

### Phase 3 - Bound the current CPU planning cost

Goal: prevent label target computation from monopolizing the main thread before
adding any CPU heuristic.

The fresh local calibration of the current checkout measured the exact CPU
reducer at 65,536 nodes at approximately 26.8 ms median and 29.4 ms p95. Those
numbers are machine-specific, but they prove that the current fixed exact-route
guard is not itself a real-time guarantee.

Reference only; Phase 0 must reproduce and supersede these values:

| Active nodes | CPU median | CPU p95 |
| ---: | ---: | ---: |
| 10,000 | 7.75 ms | 10.95 ms |
| 65,536 | 26.82 ms | 29.40 ms |
| 100,000 | 34.48 ms | 36.18 ms |
| 1,000,000 | 220.74 ms | 226.72 ms |

The existing documented real-WebGPU calibration is approximately 3.0 ms p95 at
100k and 5.8 ms p95 at 1M on its reference Metal machine. These values justify
separate backend policies; they are not portable pass/fail thresholds.

Experiment variants:

1. **baseline-sync:** current exact scan through its fixed guard;
2. **lower-exact-cutoff:** choose a conservative fixed cutoff from Phase 0
   calibration and use exact synchronous work only below it; route selection
   depends on backend/config/active count, never recent frame timing;
3. **resumable-exact:** scan exact columns in host-scheduled 1-2 ms elapsed-time
   work slices over a proven immutable stable-scene input, then publish one
   complete target atomically. It is rejected if that input contract would
   require an `O(N)` JavaScript copy.

Rules for resumable work:

- computation is sliced by an injected monotonic work clock; membership, dwell,
  fading, eligibility, and placement remain Scheduler-time based;
- continuation is owned by a bounded Helios Scheduler cooperative-work lane,
  not raw `setTimeout`, RAF, promises chained without lifecycle ownership, or a
  render-tick quota. If the Scheduler lacks this narrow facility, add and test it
  before the reducer uses it;
- run at most one slice and at most 2 ms of aggregate label cooperative work in
  one Scheduler turn, then yield behind pending input, render, and layout work;
  prohibit immediate microtask self-chaining of slices;
- do not add a per-frame adaptive threshold that oscillates between exact and
  sparse results as machine load changes;
- no per-render/tick quota controls the number of membership changes;
- maintain one current job and one newest pending snapshot; a newer token cancels
  obsolete work instead of queuing camera/layout history;
- never publish a partial candidate/canonical target;
- before enabling resumable exact work, prove that its position/attribute columns
  remain immutable for the job's generation. Reopening a live WASM view does not
  make concurrently mutating layout input coherent;
- the completed output hash and ordering must exactly match the unsliced reducer;
- allocate/snapshot first and take WASM views second; reopen views for each slice
  and never retain one across allocation-prone work or possible memory growth;
- do not create per-node JavaScript objects or copy graph-scale columns;
- continuous motion may cancel obsolete exact jobs only while a fresh bounded
  sparse or WebGPU target continues to update. Once the newest scene is stable,
  exact resumable work must complete; report target age and cancellation rate so
  an apparently smooth but permanently stale quiet scene cannot pass.

The sparse/GPU-to-exact quiet handoff is not itself a promoted heuristic. It
must preserve active-motion occupancy and pass the independent per-identity
deadline gates with no stop-time wave. If it cannot, choose the lower fixed
synchronous cutoff and keep the sparse policy rather than shipping a mass reflow.

Likely files:

- `src/labels/CpuLabelCandidateReducer.js`;
- `src/labels/LabelSystem.js` and `HeliosLabelHost.js`;
- label-system orchestration and CPU reducer tests;
- `scripts/benchmark-label-reduction.mjs` and the new A/B comparator.

Validation:

- exact/sparse boundaries 4,095/4,096/4,097 and
  65,535/65,536/65,537, plus 10k, 100k, and 1M;
- uniform, clustered, dense-overlap, long-text, and worst-order inputs;
- identical exact hash across slice sizes, cancellations, 30/60/144/irregular
  render delivery, and deliberately late Scheduler evaluation;
- each slice and each Scheduler turn's aggregate label cooperative work at most
  2 ms; any synchronous interactive label task at most 4 ms p95, 6 ms p99, and
  8 ms maximum, using enough samples to make p99/max meaningful;
- no partial target, queue growth, starvation, extra quiet work, or stale apply;
- at the selected resumable exact-route maximum `N`, final exact target within
  two configured target intervals after the newest scene becomes stable. Larger
  CPU-only scenes remain on the bounded sparse policy unless a separate measured
  latency budget is approved;
- full CPU, WebGL sparse, and WebGPU specialization tests remain explicit.

Exit gate:

- select the cheapest variant that meets the 2 ms slice/4 ms synchronous-task,
  target-age, exactness, and interaction gates; do not keep the 65,536 cutoff
  merely for compatibility;
- finish this phase before adding a candidate-overlap WebGL visibility heuristic
  or any other target-planning CPU work.

### Phase 4 - Audit per-identity eligibility and exact deadlines

Goal: prove whether the existing identity-keyed evidence and elapsed-time token
buckets create artificial batch waves, and change them only when the trace
demonstrates a defect.

Current code already preserves `targetEnteredAt` for identities that remain
continuously canonical, uses elapsed-time token buckets, and schedules one exact
next Scheduler deadline. Begin by instrumenting those semantics. Do not replace
working per-identity state merely because new IDs discovered in the same target
sample legitimately share `now`.

Experiment variants:

1. **baseline:** current token buckets and evidence handling;
2. **per-identity:** each challenger/incumbent pair records its own first
   continuously eligible Scheduler time and absolute dwell deadline;
3. **continuous-service:** membership throughput uses an absolute next-service
   timeline at `1000 / rate` intervals instead of spending a newly observed
   batch at one wake. Candidates whose true `dueAt` values are equal within the
   fixed Scheduler epsilon must remain a legitimate cohort; the service timeline
   cannot invent a cosmetic stagger.

Promote variant 3 only if the baseline or variant 2 has a nonzero false-batch
ratio. Otherwise retain the current bucket and ship stronger diagnostics/tests
without an unnecessary scheduler rewrite.

Rules:

- no random jitter;
- no rendered-tick counters;
- no stockpiling idle tokens for a future target;
- a newer target updates only affected identities;
- the minimum next deadline is obtained by scanning bounded `O(B)` state unless
  profiling proves a heap is necessary;
- stopped Scheduler intervals shift deadlines consistently with existing pause
  semantics;
- every bounded identity records eligibility, calculated due time, actual commit
  time, and reason, so legitimate simultaneity can be distinguished from batching;
- progressive behavior must arise from real per-identity evidence/deadlines,
  never an animation-only delay;
- a rejected placement does not consume or reset unrelated identities' clocks;
- quiet settling continues with no pointer nudge.

Likely files:

- `src/labels/LabelTransitionManager.js`;
- `src/labels/LabelSystem.js` Scheduler wake integration;
- `src/labels/LabelDiagnostics.js` eligibility/deadline summaries;
- `tests/labelTransitionCore.test.js`;
- `tests/labelSystemOrchestration.test.js`;
- `tests/labels-interaction-continuity.spec.js`;
- new temporal-quality trace cases.

Required tests:

- identities becoming eligible at distinct times receive distinct deadlines;
- identities truly becoming eligible at the same time may act together;
- target sampling that returns a batch does not erase earlier per-identity ages;
- blocked candidates retry without resetting viable later candidates;
- 30/60/144-Hz replays produce equivalent Scheduler action times;
- active pan/orbit/layout retains the rolling occupancy floor instead of showing
  only a few labels;
- after stop, distinct `dueAt` values produce correspondingly progressive
  commits without another pointer/camera nudge and without a mass wave;
- release with no subsequent input reaches quiescence;
- Scheduler stop/start preserves relative ages and does not create a mass action;
- all current dwell, lifetime, cooldown, liveness, and hard-invalid tests remain.

Promotion metric:

- reduce illegitimate 50/100-ms action waves and make `falseBatchRatio` zero
  without reducing utility/coverage or increasing settle time; p95 deadline
  lateness is at most 4 ms with a 16-ms maximum on the controlled real-Scheduler
  trace, while fake-Scheduler commits match exact deadlines to numeric epsilon.

Reject if:

- it merely makes changes slower;
- it requires random timing;
- it causes target starvation or underfill;
- it increases quiet wakeups or produces frame-rate-dependent behavior.

### Optional Track D1 - Depth/occlusion evidence spike

This renderer-heavy relevance experiment does not gate the direct temporal
coherence phases below. Run it only after Phases 0-6 have passed and an explicit
depth/relevance experiment is approved.

Goal: find the cheapest reliable 3D visibility signal before changing
membership behavior.

This phase produces evidence and measurements only. The candidate selector and
transition manager continue to ignore the evidence until a variant passes.

Current renderer facts constrain the spike:

- WebGPU already has the main depth attachment, but it is currently allocated
  for render attachment use only and exposes only its view;
- the WebGPU label reducer already evaluates every active node in its bounded
  two-pass reduction and reads back only compact winners;
- WebGL's default/main depth and offscreen renderbuffer depth are not cheaply
  sampleable during interaction;
- both existing reducer paths currently publish constant maximum
  `visibilityBand`, so disabled/unknown output can remain byte-equivalent.

Experiment variants:

1. **V0 constant:** exact current behavior and artifact baseline.
2. **V1 bounded overlap:** after reduction, build a reusable CSS-space grid over
   at most 4,096/8,192 compact candidates and mildly demote a candidate only
   when a nearer projected node disc covers its anchor by a safe interior
   margin. Cap checks per cell; never claim this incomplete pool is ground truth.
3. **V2 existing WebGPU depth:** recommended path. Make the main depth texture
   sampleable and perform one depth fetch per existing candidate evaluation.
   The score, ID-tie, and bounded emit structure means approximately `2N + B`
   depth loads, not one total fetch per node. Add no extra `O(N)` pass,
   full-scene draw, or readback.
4. **V3 quarter-resolution node-depth prepass:** contingency only if V2 is
   unreliable and a separate cost review finds a large quality gain. At
   1920x1080 CSS/DPR 2, quarter-linear-resolution 32-bit depth is already about
   2.1 MB plus an extra node draw, so this is rejected by default.
5. **Test-only exact oracle:** analytic occluded-sphere fixtures plus an ID/depth
   raster oracle. It measures classification and is never assumed to be a
   production design.

V2 implementation spike:

1. Add `GPUTextureUsage.TEXTURE_BINDING` to the existing depth allocation and
   expose a borrowed resource descriptor with texture/view, format, raster
   extent, sample count, availability reason, and frame/resource generation.
   First benchmark a renderer-only arm with labels off and the usage bit toggled
   so allocation/resource cost is separated from depth-label sampling cost.
2. Include the underlying depth texture—not its per-frame view—in `GraphLayer`'s
   committed label-resource lifetime. Resize/reallocation/device replacement
   advances `resourceGeneration`; each frame advances a separate
   `depthFrameRevision`. The reducer borrows both and never owns or destroys them.
3. Cover the main `WebGPUDevice` framebuffer allocator and `RenderTargetPool`
   allocation paths with sampleable usage, or explicitly return unknown for an
   unsupported offscreen/export target.
4. Compile explicit depth/no-depth and single-/multisample pipeline variants;
   keep the existing score, ID-tie, and bounded emit structure.
   Begin with MSAA as unknown; a four-sample policy can approach `8N + 4B` loads
   and must pass its own quality/performance gate before use.
5. Reconstruct the rendered node's front-center surface depth from interpolated
   position, rendered radius, camera, and projection—not the center depth alone.
6. Normalize both array and `{ x, y, width, height }` viewport forms, then convert
   the CSS anchor to the actual attachment extent with DPR, supersampling,
   viewport origin, export geometry, and Y orientation accounted for.
7. Quantize self-depth match, clearly nearer depth, marginal depth, and unknown
   into existing visibility/confidence bits before utility reduction.
8. Commit depth availability only after the graph draw was successfully encoded
   and the frame graph ran. A zero-node, failed-pipeline, depth-disabled, or
   ambiguous-later-writer frame reports unknown.
9. Immediately before bind/submit, require exact backend, underlying resource,
   depth-frame, camera, position, viewport, and draw-success provenance. After
   readback, drop structural/resource/request-order failures. If only the camera
   or positions advanced and current policy retains/reprojects the candidates,
   strip depth evidence to unknown; never reproject old depth evidence or apply
   it as current. Pass the existing resource-snapshot validity hook through
   `LabelSystem`.
10. Use WebGPU queue ordering first; do not add double buffering unless a real
   validation test demonstrates an ordering problem.

Enable V2 only when a 3D graph actually wrote compatible node depth. Treat 2D,
node-depth-disabled, stale, marginal, tiny-node, unsupported-MSAA, and ambiguous
edge-depth cases as neutral unknown. Initially disable or lower confidence when
edge depth writes can obscure the node surface. Record provenance for node depth
writes, edge depth writes, node opacity/translucency semantics, graph draw
success, and later custom-layer writers; high-confidence demotion requires an
opaque-compatible node-depth result.

WebGL/CPU contract:

- do not call `gl.readPixels` for interaction depth;
- do not force the renderer through an offscreen framebuffer merely for labels;
- V0 reports an explicit `unavailable/unknown` source and keeps
  `visibilityBand = 255`;
- V1 is a separately measured bounded approximation; selected-only labels and
  forced hover bypass its demotion, and it ships only if its own gate passes.

Output contract:

- prefer filling the existing compact `visibilityBand` and spare validity bits;
- do not increase compact record stride if a quantized band and confidence flag
  suffice;
- return `unknown`, `ambiguous`, `visible`, or `occluded` anchor confidence plus
  quantized anchor-depth separation for diagnostics. A single center sample does
  not claim a node-visible fraction;
- evidence is immutable and tied to exact renderer/camera/position/viewport
  and depth-resource/frame generations;
- approximate occlusion never sets `HARD_INVALID`.

Likely files:

- `src/rendering/engine/GraphLayer.js`;
- `src/rendering/engine/WebGPUDevice.js` and `RenderTargetPool.js`;
- `src/rendering/engine/GraphLayerWebGPU.js` and shared WebGPU base/lifecycle;
- `src/rendering/engine/GraphLayerWebGL.js` for explicit capability reporting;
- `src/labels/webgpuLabelCandidateShader.js`;
- `src/labels/WebGpuLabelCandidateReducer.js`;
- `src/labels/labelTypes.js`;
- possibly a pure `src/labels/LabelVisibilityEstimator.js` for V1 and oracle
  comparison;
- `docs/webgpu-storage-buffers.md` if any storage-buffer contract changes;
- `docs/webgpu-label-reducer-spike.md`;
- real-WebGPU reducer and renderer tests.

Validation:

- synthetic two-node and multi-layer occlusion cases with known depth ordering;
- own-sphere/front-surface correctness;
- partially occluded large nodes;
- subpixel orbit stability;
- perspective, orthographic, near-plane, behind-camera, and MSAA cases;
- current versus stale depth token rejection;
- resize/resource replacement and async pipeline-compilation race rejection,
  while per-frame view creation does not churn `resourceGeneration`;
- zero-node, failed draw/pipeline, depth-disabled, translucent-node,
  depth-writing-edge, and later-writer provenance produces neutral evidence;
- CSS-to-raster mapping with array/object viewport forms, viewport origin, DPR,
  supersampling, attachment extent, export/offscreen target, and Y flip;
- interpolation factors 0, 0.5, and 1;
- WebGPU validation scopes and device-loss cleanup;
- 10k/100k/1M reducer latency and frame-cost A/B at standard budgets
  24/120/480 plus the separately labeled `B = 1,000` extreme, sparse/dense
  scenes, DPR 1/2, and sample counts 1/4;
- renderer-only labels-off current-depth-usage versus sampleable-depth-usage,
  then baseline labels versus V2, so resource and heuristic cost are not
  confounded;
- zero additional work in quiet and tracking-only frames.

Promotion metric:

- V2 reduces clearly occluded label time by at least 80% in controlled fixtures,
  with clearly visible false demotion at most 2%, occupancy loss at most 5%,
  oracle utility regret at most 2%, and no worse small-motion Jaccard or
  activation-interval count;
- V2 adds at most both 10% and 0.75 ms to 1M reducer p95, at most 3% to interaction
  frame p95, at most 1% graph-frame p95 from the added texture usage alone, and
  no more than 2 points to stale/coalesced target percentage;
- V1 adds less than 0.5 ms p95 at 4,096 candidates and reduces clearly occluded
  labels at least 10%; otherwise WebGL remains neutral V0.

Reject or redesign if:

- depth evidence requires a recurring full-screen pass;
- it adds a persistent per-node resource;
- it adds depth readback or per-target texture allocation;
- own-node depth produces systematic false occlusion;
- it materially slows the 1M reducer;
- it cannot prove freshness during layout motion.

Reject all production depth work if the visible-quality improvement is below
10%; the complexity is not justified by a merely theoretical signal.

### Optional Track D2 - Conservative visibility integration

Goal: use the selected depth evidence without introducing flicker.

Integration order:

1. diagnostics only;
2. low-weight canonical visibility band;
3. separate entry and retention thresholds;
4. Scheduler-time evidence dwell in the transition layer;
5. keep renderer-derived approximate occlusion out of the hard-invalid path.
   Any future hard invalidation requires a different, separately proven exact
   evidence source and approval.

Rules:

- canonical selection receives only current-scene quantized evidence;
- canonical output remains stateless and deterministic;
- evidence age/dwell remains in transition state;
- retained labels use a more permissive visibility threshold than new entrants;
- one ambiguous or stale sample cannot remove a label;
- WebGL/CPU unknown evidence is neutral, not lowest priority;
- a scene-token change invalidates cached depth evidence immediately;
- depth changes do not start offset springs unless a placement change is
  actually committed.

Required tests:

- visible labels survive ambiguous samples;
- persistently occluded low-priority labels yield to visible alternatives;
- small orbit noise does not cause evidence-driven flicker;
- a newly visible node observes entry dwell;
- current and stale evidence are never mixed;
- final canonical result remains history-independent;
- visibility integration can be disabled with exact baseline output.

Promotion metric:

- improved visible utility and fewer labels attached to fully hidden nodes, with
  no increase in activation fragmentation or loss beyond the quality gates.

### Phase 5 - Hybrid 3D-derived slot-direction experiment

Goal: make placement under 3D orbit more predictable while keeping text and
offset lengths in bounded screen space.

Candidate variants:

1. **baseline:** fixed current slot order;
2. **projected-orbit-radial:** project the current 3D orbit/scene center once,
   derive the screen direction from that center to each already reduced node,
   and quantize it through an immutable sector-to-slot-permutation table;
3. **projected-world-radial:** only if variant 2 is insufficient, derive a
   stable world-space center-to-node ray and project its direction;
4. **packed GPU sector:** contingency only if bounded CPU direction proves too
   costly. It requires its own compact-field/readback review.

The experiment should first use a single scene center supplied as a small
snapshot uniform. Component-specific centers require a separate data/resource
proposal and are not assumed.

Rules:

- 3D geometry influences slot preference, not unbounded offset length;
- actual rectangles still use existing CSS-pixel gaps and exact collision tests;
- compute the first experiment only for the already bounded reduced candidates,
  with no GPU dispatch, buffer, or readback change;
- use componentwise comparisons and a small table where possible; do not allocate
  a slot array or require `atan2` per candidate;
- within a dead zone around the projected center or camera axis, retain the
  current fixed order;
- canonical slot preference uses only current scene data;
- persistent displayed-slot retention and switch dwell remain in the placement
  layer;
- existing viable slots win over marginal directional improvement;
- no leader line or world-space pole is introduced in this phase;
- the nearest-edge anchor-gap bound is enforced after every placement.

Likely files:

- a new pure `src/labels/LabelSlotDirectionModel.js` if the experiment survives;
- `src/labels/LabelCanonicalSelector.js`;
- `src/labels/LabelPlacementTracker.js`;
- camera/snapshot capture for three small orbit-center values;
- compact candidate output/shader only if the separately justified packed
  sector contingency is selected;
- canonical, placement, interaction, and real-WebGPU tests.

Required tests:

- deterministic slot order for a fixed scene;
- smooth small-orbit sector evolution;
- degeneracy at the scene center and camera axis;
- return to the same canonical slot at the same scene;
- no giant offsets near the perspective near plane;
- long labels, corners, viewport edges, DPR 1/2, and resize;
- retained-slot viability remains stronger than the soft direction preference;
- rejected challengers cannot move residents;
- 30/60/144-Hz results remain equivalent.

Promotion metric:

- slot switches and anchor-relative travel fall at least 20% on at least four of
  five seeds, repeated activation does not increase, utility/coverage loss is at
  most 2 points, and canonical p95 overhead is at most 5% or 0.2 ms at 2,880
  candidates while remaining bounded at 8,192;
- GPU dispatch count and readback bytes remain unchanged for the preferred
  variant.

Reject if:

- radial ordering merely rotates labels around nodes continuously;
- slot capacity falls materially in dense areas;
- direction changes create more discontinuities than fixed ordering;
- it requires graph-scale component-center data at target cadence.

### Phase 6 - Optional monotone-path coherence experiment

Goal: test whether a small amount of bounded 3D path evidence can prevent a
label from repeatedly leaving and re-entering during one monotone orbit. This
phase is optional: if the time/depth/direction phases already meet activation
interval gates, ship no path-dependent behavior.

Add a bounded temporal `LabelViewPathTracker` outside the canonical selector and
reducer. It consumes Scheduler time plus a tiny current camera-pose descriptor
and reports interaction/path epoch, kind, cumulative coordinate, monotone
direction, and reversal/release. For orbit, use quaternion angular distance and
normalize quaternion sign before delta calculation. Skipped render frames may
coarsen samples but never change membership by a tick count.

Variants:

1. **diagnostic:** record orbit/pan/zoom/layout segments and activation intervals
   without affecting behavior;
2. **distance guard:** combine time cooldown with a small minimum orbit-distance
   re-entry guard;
Rules:

- path evidence may affect only transition-layer re-entry eligibility;
- it cannot change current-scene canonical rank, membership, or slot output;
- reversal, interaction-kind change, layout lifecycle epoch change, or release
  ends the monotone segment. Per-position layout generations do not reset the
  segment on every layout update;
- the distance guard has an elapsed-time ceiling swept initially at
  100/200/300 ms and can never suppress a newly eligible identity indefinitely;
  a proven material visibility-state change also clears it;
- after release, ordinary exact Scheduler deadlines govern convergence, and all
  path state clears by quiescence;
- state is `O(1)` for the pose/segment plus `O(B)` bounded recent-identity data;
- no camera-pose history or graph-scale path state is retained.

Validation:

- monotone 360-degree orbit, small oscillation, reversal, dropped/janky render
  delivery, pan, zoom, camera plus layout, and exact final-pose return;
- repeated activation intervals fall at least 50% and rolling flips at least
  30%, with utility/coverage loss at most 2 points;
- quiet release delay is at most 100 ms; path overhead is below 0.1 ms p95;
- canonical hashes are identical with the path experiment on/off, final settled
  state is route-independent, and path state is empty after quiescence.

If variant 2 fails these gates, retain the tracker only as test/diagnostic
instrumentation and ship no path guard.

### Phase 7 - Combined validation of promoted variants

Goal: detect interactions that isolated experiments miss.

Work:

1. combine only independently promoted modes;
2. rerun the entire interaction and backend matrix;
3. when depth was separately promoted, test depth changes that also change slot
   preference and eligibility;
4. test camera plus running layout, then release in both orders;
5. test hover over directionally repositioned residents and, only when present,
   depth-suppressed residents;
6. perform a five-minute orbit/layout/hover soak at 100k, a shorter confirmed
   WebGPU 1M soak, and then at least 30 seconds of complete quiet;
7. profile 100k and 1M with labels off, baseline labels, each promoted
   experiment alone, and the combined candidate to
   isolate incremental cost.

Exit gate:

- all hard invariants pass;
- combined quality improvement remains present;
- combined cost remains inside the budgets;
- there is no emergent synchronized reflow or post-release animation;
- heap-after-GC, DOM, diagnostic, Scheduler, and GPU resource counts plateau;
- after quiescence, label DOM mutations, callbacks, reductions, membership
  changes, and label-induced render requests are all zero;
- the candidate survives manual headed inspection in addition to automated
  metrics.

### Optional Track S - Semantic level-of-detail experiment

This phase is explicitly optional and follows acceptance of the core system.

Goal: show representative category/community/hierarchy labels when individual
node labels are not the appropriate scale.

Preconditions:

- the dataset exposes real semantic hierarchy or categories;
- representative labels have a defined identity distinct from node identity;
- parent/child transition semantics are designed rather than inferred from text;
- the user approves the product behavior and public API direction.

Rules:

- group metadata is built on topology/attribute changes, not camera frames;
- no category dictionary rebuild at target cadence;
- parent and child labels crossfade at their own meaningful anchors;
- hierarchy transition is Scheduler-time based and traceable;
- category representatives do not silently replace selected-node labels;
- base node-label behavior is unchanged when semantic LOD is off.

Validation:

- zoom-level activation intervals and parent/child coverage;
- representative diversity and semantic correctness;
- no duplicated category/node text at the same scale unless intended;
- 100k/1M memory and target cost;
- full return-path and history-independence tests.

## 10. Progressive Performance Checkpoints

Run this ladder after every phase. Stop at the first failed tier, diagnose, and
do not hide a regression by moving to a larger or noisier benchmark.

### Tier A - pure/unit, seconds

```bash
node --test \
  tests/labelCanonicalSystem.test.js \
  tests/labelTransitionCore.test.js \
  tests/labelSystemOrchestration.test.js \
  tests/webGpuLabelCandidateReducer.test.js
```

Add focused files for temporal metrics, visibility evidence, or slot direction
as they appear.

### Tier B - focused browser behavior, ordinary graph

```bash
npx playwright test \
  tests/labels-interaction-continuity.spec.js \
  tests/hover-label-forced-overlay.spec.js \
  tests/labels-overlay.spec.js \
  --project=chromium
```

Add the deterministic temporal-quality spec and run 2k balanced baseline versus
candidate before continuing.

### Tier C - dense-real 20k trace

Run the 20k exported UMAP fixture in 3D with layout stopped and running. Exercise
orbit, pan, zoom, release, hover, and quiescence. Phase 0 must record the fixture's
repository-relative path, node/edge counts, and SHA-256 in every artifact so a
different export cannot be compared under the same name. Save paired A/B
artifacts.

### Tier D - CPU reduction 10k/100k/1M

```bash
HELIOS_LABEL_PERF_RUNS=100 \
HELIOS_LABEL_PERF_WARMUP_RUNS=2 \
HELIOS_LABEL_PERF_COUNTS=4095,4096,4097,65535,65536,65537 \
HELIOS_LABEL_PERF_OUTPUT=artifacts/label-experiments/cpu-boundaries.json \
npm run perf:labels:cpu

HELIOS_LABEL_PERF_RUNS=10 \
HELIOS_LABEL_PERF_WARMUP_RUNS=2 \
HELIOS_LABEL_PERF_COUNTS=10000,100000,1000000 \
HELIOS_LABEL_PERF_OUTPUT=artifacts/label-experiments/cpu-large.json \
npm run perf:labels:cpu
```

Also run focused measurements at 4,095/4,096/4,097 and
65,535/65,536/65,537. Report full synchronous task duration separately from
total elapsed resumable completion. Features without a CPU evidence source must
produce exact baseline output and cost on this path.

### Tier E - real WebGPU reduction 10k/100k/1M

```bash
HELIOS_WEBGPU_LABEL_PERF=1 \
HELIOS_WEBGPU_LABEL_PERF_RUNS=5 \
HELIOS_WEBGPU_LABEL_PERF_WARMUPS=2 \
npx playwright test \
  tests/webGpuLabelCandidateReducer.perf.spec.js \
  --project=chromium-webgpu-headed
```

Do not accept a skipped or fallback backend as a passing depth result.

### Tier F - end-to-end large-N history

```bash
HELIOS_PERF_NODE_COUNTS=10000,100000,1000000 \
HELIOS_PERF_MODE=3d \
HELIOS_LABEL_EXPERIMENT_ARMS=off,baseline,candidate \
HELIOS_LABEL_EXPERIMENT_ID=candidate-id \
HELIOS_PERF_HISTORY_FILE=artifacts/label-experiments/history.json \
npm run perf:history
```

Compare labels off, baseline, and candidate on layout-running and layout-stopped
scenarios. Phase 0 extends this runner to loop internally through those arms in
fresh pages while forcing identical render opportunities.

### Tier G - 1M profile and full verification

```bash
HELIOS_PERF_MODE=3d \
HELIOS_LABEL_EXPERIMENT_ARMS=off,baseline,candidate \
HELIOS_LABEL_EXPERIMENT_ID=candidate-id \
HELIOS_PROFILE_OUTPUT_DIR=artifacts/label-experiments/profile-1m \
npm run perf:profile:1m
npm test
npm run test:e2e
npm run test:e2e:headed
npm run test:e2e:webgpu
npm run build
git diff --check
```

The headed suites are required for major renderer/depth changes. WebGPU may skip
only when the phase does not claim WebGPU behavior; otherwise use a machine with
a confirmed adapter.

Add these package scripts as part of Phase 0 rather than relying on undocumented
one-off commands:

```text
perf:labels:ab       paired deterministic baseline/candidate trace and report
perf:labels:e2e      10k/100k interaction plus per-stage timing
perf:labels:soak     bounded memory/resource/quiescence soak
perf:labels:compare  compare JSON artifacts and apply promotion gates
```

All future runners use the same arm/config contract above and store the resolved
experiment modes in metadata. An unknown arm or experiment ID is a hard error;
it cannot silently fall back to baseline.

The comparison script must fail only on declared hard/relative gates and mark
high-variance measurements inconclusive. It must never rewrite thresholds based
on the observed candidate result.

## 11. Test Ownership by Layer

### Pure unit tests

- scene-only canonical determinism and permutation independence;
- temporal metric calculations;
- eligibility timestamps and exact deadlines;
- offset/rectangle finite and nearest-edge gap bounds;
- slot-direction degeneracy and deterministic sector mapping;
- evidence quantization and confidence thresholds;
- resource/cap planning and packed-field encoding.

### Orchestration tests with fake Scheduler/host

- one-in-flight/one-pending coalescing;
- exact wakeup ownership and lifecycle pause/resume;
- stale camera/position/depth token rejection;
- quiet cached-position loop and no-nudge convergence;
- backend unknown-evidence specialization;
- no unbounded synchronous graph-scale CPU scan; exact work above the measured
  synchronous capability must be guarded, resumable, or absent;
- destroy/recreate/device-loss cleanup.

### Browser/rendering tests

- real projected node/label tracking during camera and layout motion;
- real DOM opacity, transform, and identity-local crossfades;
- hover clearing and forced overlay isolation;
- real depth ordering and visibility evidence;
- panning, orbiting, zooming, programmatic camera transitions, and release;
- post-quiescence DOM mutation absence;
- viewport/DPR/near-plane offset safety;
- WebGL2 and headed WebGPU backend verification.

### Manual review

Record short side-by-side videos for:

- small repeated orbit;
- full monotone orbit;
- running layout then stop;
- zoom in/out and exact return;
- dense 20k graph with hover.

Manual review checks association, readability, perceived flicker, waves,
unrelated travel, and whether the metrics reflect the visible experience. It
does not substitute for automated correctness or performance gates.

## 12. Documentation and Observability

When a feature is promoted:

- update `docs/README.md` and `docs/UI.md` with behavior, not internal research
  switches;
- update `docs/webgpu-label-reducer-spike.md` with the chosen evidence path and
  current measurements;
- update `docs/webgpu-storage-buffers.md` in the same change if any WebGPU storage
  buffer is added, removed, or repurposed;
- add a concise entry to `CHANGES.md`;
- expose bounded diagnostic summaries for evidence, eligibility, intervals,
  slot direction, timings, and resource counts;
- do not attach unbounded identity/evidence arrays to the DOM;
- document unsupported backend behavior explicitly;
- remove rejected experiment code and flags instead of leaving dormant branches
  in production.

## 13. Stop/Go and Rollback Rules

At the end of each experiment, record one of:

- **promote:** passes correctness, quality, performance, and resource gates;
- **revise:** mechanism is promising but has a named, measured failure;
- **reject:** benefit is absent, inconsistent, or too costly;
- **blocked:** required renderer capability or reliable evidence is unavailable.

Rules:

- keep baseline behavior selectable until combined Phase 7 passes;
- do not tune multiple heuristics simultaneously to hide causality;
- do not lower quality or performance thresholds after seeing a result without
  documenting and obtaining an explicit tradeoff decision;
- remove rejected hot-path code and resources;
- retain only small reproducible test fixtures and comparison summaries, not
  enormous benchmark artifacts;
- a rollback restores the previous promoted mode, not the historical rejected
  label controller.

## 14. Definition of Done

The core work is complete only when:

1. deterministic traces cover all required interactions and 30/60/144-Hz replay;
2. labels track nodes correctly during pan, orbit, zoom, and layout motion;
3. release settles without another pointer/camera event;
4. quiet scenes have zero residual label movement or membership change;
5. no label visually travels between node identities;
6. offsets remain finite and bounded in CSS pixels in all camera/DPR cases;
7. any promoted 3D visibility evidence is current, conservative, and measurably
   useful; rejected or unapproved depth work is not a completion dependency;
8. any promoted slot-direction or path logic reduces orbit discontinuity without
   hurting density or association; rejected optional experiments are removed;
9. membership scheduling is demonstrably Scheduler-time based and
   frame-rate-independent;
10. the CPU planning path has no synchronous interactive label task above its
    4 ms p95 gate, publishes no partial target, and does not starve;
11. legitimate simultaneous actions remain possible while false batching is
    measured as zero;
12. ordinary, dense-real, 100k, and 1M performance gates pass;
13. no new graph-scale JavaScript copy or unbounded resource exists;
14. WebGPU, WebGL2, CPU-visible, and sparse-path behavior is documented and
    verified where applicable;
15. the full unit, browser, headed WebGPU, build, and diff checks pass;
16. documentation, diagnostics, and `CHANGES.md` describe the accepted behavior;
17. side-by-side manual review confirms that the measured improvement is visible
    and does not introduce a different distracting failure.

## 15. Recommended Execution Order

1. Phase 0 baseline and instrumentation.
2. Phase 1 time/path metrics and replay.
3. Phase 2 unified gap/spring/quiescence contract.
4. Phase 3 bounded CPU planning cost.
5. Phase 4 eligibility audit and only evidence-driven deadline refinement.
6. Phase 5 bounded 3D slot-direction experiment.
7. Phase 6 optional monotone-path experiment only if activation fragmentation
   remains measurable.
8. Optional Tracks D1/D2 only as a separately approved 3D visibility/relevance
   experiment; they do not block direct coherence work.
9. Phase 7 combined validation, soak, and large-N profiling using only promoted
   variants.
10. Optional Track S semantic LOD only as a separately approved follow-up.

This order establishes measurement trust, repairs the current offset contract
and main-thread cost envelope, then changes timing only when its diagnostics
show a real defect. Depth, 3D direction, and path coherence are isolated before
combination so no visual gain is accepted by hiding latency, wrong offsets, or a
different instability.
