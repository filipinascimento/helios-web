# Labels review — 2026-09-07

The subsequent [resize/layout repair](labels-resize-layout-repair-2026-09-08.md)
corrects visual defects missed by this review’s membership checks. Use that report
for current tracking and camera-clipping behavior.

This review targets `helios-web`, on the existing working checkout. Its acceptance
contract supersedes older handoffs that accepted a frozen label set during input.

## Behavior

Labels follow current node positions on render frames. Soft membership changes
require a fired Helios Scheduler deadline, including while a pointer is held or
layout is running. The real-WS rendered-size test explicitly introduces material
priority changes and requires a replacement before releasing the held pointer. Dwell, minimum visible lifetime, material priority improvement,
and re-entry cooldown still apply. Frame count and input count grant no credit.

Balanced retention requires more than two feature bands of sustained improvement.
Area bands double at each boundary; visibility/density break ties within a band.
The previous six-band margin combined with a pointer lock made ordinary rotation
nearly immutable. Automatic age-based weakening of that margin is removed, so
waiting alone does not replace viable labels for marginally better candidates.

Whole-field adoption requires an exact-current camera, transition, viewport,
position, and structural snapshot. An older in-flight result from an intermediate
fit pose cannot consume the material-change marker after the camera moves on.

Rotation uses local handoffs. It no longer contributes to the global scale-change
threshold that previously triggered replacement waves on pointer release. Large
zoom/fit changes can adopt a fresh field during input after the existing dwell;
small, separately settled zooms retain local continuity. Release itself grants no
membership permission. A finite recent-camera deadline wakes the final quiet
check even if the last rendered frame fell just before that deadline.

Hover-label-only option changes preserve picking resources and node/edge styles
when another hover consumer is still active. This fixes a WebGL case where
re-enabling labels lost the current picked node. If labels are the only hover
consumer, tracking still enables/disables with the label policy.

Labels whose entire rectangle leaves a 64 CSS-pixel viewport buffer release their
slots using exact-current geometry. Previously an entire extra viewport of
invisible residents could fill the budget indefinitely after a 2D pan. In the
real-WS 600 px pan probe, the old behavior left 67 labels on screen and admitted
none; the repair retained 111 on screen and admitted new identities while the
pointer was still held, with zero membership changes after release. Candidate
admission dwell and re-entry cooldown remain Scheduler-driven. Edge bounds and
stale-projection rejection have unit coverage; the held large-pan case runs on
both native backends.

Rapid layout sweeps also exposed premature eviction from the old 240-entry
cooldown history. Capacity now follows the bounded evidence pool and the ratio
of cooldown duration to admission dwell (5,040 entries for balanced 120-label
settings, independent of graph size). This reserves enough history for successive
admissible populations without imposing a throughput limit. Expiry pruning stops
at the oldest live entry instead of rescanning every entry per exit. A stress
unit test covers all presets; the formerly failing WebGL layout-zoom case passed
twice after this repair.

Geometry-only transition evaluations retain their stable-mismatch classification
without permission to commit replacements. This fixes false non-quiescence after
a final fade frame. Young candidates that cannot overcome any incumbent's
hysteresis are classified immediately, even before admission dwell: they have
no future material-action deadline. This resolves contradictory "quiescent but
unclassified mismatch" diagnostics after a tiny oscillation, without admitting
a candidate early. Materially better young candidates retain their exact deadline.

A replaced label that goes offscreen during its exit fade is retired immediately.
That physical removal does not emit another membership exit or restart cooldown.
This corrects a false three-flip diagnostic (enter, replace-out, physical retire)
that appeared in a running WebGL layout trace.

## Remaining visual tradeoff

Dense 3D projections can still have overlapping retained labels. Local slot repair
is enabled for the default fixed-margin path. An experimental second-stage
collision handoff reduced a reproduced field from 102 conflicts to zero, but
caused delayed changes after release and failed five native continuity checks.
That prototype was rejected; its patch and traces are saved as
`rejected-collision-handoff.patch` and `spatial-webgpu.log`. The delivered policy
prioritizes the requested interaction continuity over aggressive cleanup waves.
This is not a claim of Google Maps parity or universally overlap-free 3D labels.

## Performance changes

CPU reduction reuses only its own immutable normalized priority weights. Mutable
caller-owned objects remain re-read, and packed-score saturation is preserved.
The bounded tile reservoir uses numeric row/column lookup and rejects losing
offers before allocating tile and candidate-heap objects. Deterministic output,
reservoir caps, and sparse large-graph behavior are unchanged. Diagnostics now
identify the synchronous exact CPU route as `cpu-full` instead of reporting
`none`; large fallback graphs report `cpu-sparse`.

## Validation scope

The real default app uses a generated 10,000-node Watts–Strogatz graph. Its browser
matrix covers continuous rotation, held pauses/reversals, bursts, pan, fine/large
zoom, zoom reversals, double-click fit, running layout, layout stop, small/tiny
layout rotations, rendered-size/depth ranking, hover isolation, and 2D zoom/pan,
layout, and mode switching. It checks actual camera movement, runtime errors,
identity-owned DOM elements, finite bounded transforms, retained anchor motion,
Scheduler authorization, autonomous settlement, and population alternation. The independent anchor audit captures SVG anchors
and exact WebGL world geometry together before the separate picking pass;
reading live SVG nodes between awaited picks can compare different layout frames.

The orbit test now requires membership changes during held input. Zero active churn
can no longer pass as proof of smoothness. The restarted-layout zoom case measures
retained-anchor movement: large turnover is allowed only with substantial median
motion (at least 24 CSS pixels of median retained-anchor travel over the
observation interval and preceding 300 ms, including motion before the final wheel pulse and allowing for dwell/fade visibility);
small-motion intervals retain at least 80% consecutive-set Jaccard. Large
rearrangements may adapt abruptly, as requested. Returning identities are audited separately from rapid flicker (a hidden interval
under 500 ms), matching the existing tiny-rotation check. A multi-second reversal
may legitimately revisit labels after cooldown; regional A-to-B-to-A population
alternation remains forbidden. Static-camera and small-rotation checks retain
their stricter continuity assertions. This distinguishes rapidly rearranging graph geometry from label-only
instability without adding a product-side quota.

Full-app scaling probes use actual 10k/100k/1M WS graph topology with static seeded
positions, moving cameras, and both 2D/3D projections. They isolate graph rendering
and labels from million-node force-layout cost. Running force-layout interaction
acceptance uses the real 10k default graph. Whole-scene frame time and label-stage
CPU time must be reported separately. These measurements do not establish smooth
million-node force layout on every GPU.

## Evidence

Logs, CPU profiles, reproducible profiling scripts, screenshots, and machine-readable
traces are under `artifacts/labels-review-2026-09-07/`. The pre-change source snapshot
is `artifacts/label-experiments/review-2026-09-07-before/source/`; it separates this
review's changes from the substantial pre-existing dirty worktree.

### Measurements

Sequential CPU runs used three warmups and seven measured repetitions, with no
browser benchmarks running concurrently. All three output ID hashes match the
pre-change snapshot exactly.

| Nodes | Previous CPU reduction median | Current median | Improvement |
| ---: | ---: | ---: | ---: |
| 10,000 | 17.268 ms | 16.385 ms | 5% |
| 100,000 | 59.006 ms | 47.488 ms | 20% |
| 1,000,000 | 404.377 ms | 302.428 ms | 25% |

These are full synthetic CPU scans, not per-frame costs. Automatic large graphs
use the existing capped sparse route. Across five seeds, the 1M sparse quality
probe selected 98.4–98.7% of exact total utility and 94.9–103.3% of its occupied
screen cells, using at most 4,096 sampled identities. This tests the synthetic
quality distribution; it does not promise exact global top labels from a sparse
sample on arbitrary datasets.

The real WebGPU reducer measured median 3.9 / 4.3 / 6.1 ms at 10k / 100k / 1M,
including encoding, submission, compact readback, decoding, deduplication, and
sorting. The 1M p95 was 8 ms. Readback remained 111,376 bytes at all sizes.

Full-app WS camera-motion measurements (milliseconds, Apple M4, 32 GiB, local Chrome/Metal):

| Backend | Nodes | Mode | Whole frame p50 | Whole frame p95 | Label tracking p95 |
| --- | ---: | --- | ---: | ---: | ---: |
| webgpu | 10,000 | 3d | 8.3 | 9.3 | 0.3 |
| webgpu | 10,000 | 2d | 8.3 | 9.3 | 0.7 |
| webgpu | 100,000 | 3d | 8.4 | 16.7 | 0.5 |
| webgpu | 100,000 | 2d | 9.2 | 17.4 | 1.1 |
| webgpu | 1,000,000 | 3d | 33.1 | 34.3 | 0.4 |
| webgpu | 1,000,000 | 2d | 41.6 | 50.0 | 0.8 |
| webgl | 10,000 | 3d | 9.3 | 17.3 | 0.5 |
| webgl | 10,000 | 2d | 8.4 | 33.4 | 1.3 |
| webgl | 100,000 | 3d | 16.7 | 33.4 | 0.6 |
| webgl | 100,000 | 2d | 9.3 | 50.0 | 1.1 |
| webgl | 1,000,000 | 3d | 58.3 | 67.5 | 0.7 |
| webgl | 1,000,000 | 2d | 66.6 | 83.4 | 0.8 |

Tracking is one label stage, not total label processing. Selection, transitions,
placement, and DOM reconciliation are recorded separately in the JSON reports.
Observed resident counts stayed at or below 120 and reduced candidates at or below
889 in these camera probes; enforced general caps were 248 residents, 2,880
candidates, one in-flight request, and one newest pending request. No page errors
were observed. The million-node scene is not a 60 FPS result on this machine.

### Regression results

- Unit suite: 887 passed, zero failures.
- Production library build: passed.
- Headed Chrome with enforced WebGPU: 25 label/UI/reducer checks passed in one full run (`delivery-webgpu.log`).
- Headed Chrome with forced WebGL: 23 label/UI checks passed in one full run (`delivery-webgl.log`).
- Broad headless Chromium sweep (before the final viewport-buffer repair): 179 passed, 2 skipped, 12 failed (`e2e-full.log`). Nine failures reproduced with the saved pre-review label modules on a separate server: attribute picking, zero node size, appearance bindings, orbit control, supersampled edge width, picking events, session save/resume, and two state-rendering checks (`baseline-errors.log`).
- Three headless running-layout checks still failed when rerun alone: too few anchor-audit samples, tiny-rotation consecutive visibility below its 0.95 gate, and 2D settlement at 8.1 seconds versus its 7.5-second bound (`headless-isolated.log`). Software rendering produced multi-second sampling gaps; these remain limitations of that execution path, not passing acceptance evidence. The native hardware paths are tested separately.

### Reproduce

```sh
npm test
npm run build
HELIOS_WEBGPU_ALL=1 HELIOS_REQUIRE_WEBGPU=1 HELIOS_LABEL_TRACE_STDOUT=0 \
  npm run test:e2e:webgpu -- tests/labels-interaction-continuity.spec.js \
  tests/labels-overlay.spec.js tests/labels-ui.spec.js \
  tests/hover-label-forced-overlay.spec.js tests/webGpuLabelCandidateReducer.spec.js --workers=1
HELIOS_LABEL_TEST_URL='/?session=0&renderer=webgl' HELIOS_WEBGPU_ALL=1 \
  HELIOS_LABEL_TRACE_STDOUT=0 npm run test:e2e:headed -- \
  tests/labels-interaction-continuity.spec.js tests/labels-overlay.spec.js \
  tests/labels-ui.spec.js tests/hover-label-forced-overlay.spec.js \
  --project=chromium-webgpu-headed --workers=1
HELIOS_WEBGPU_LABEL_PERF=1 npm run test:e2e:webgpu -- \
  tests/webGpuLabelCandidateReducer.perf.spec.js --workers=1
```

`profile-labels.mjs` in the artifact directory runs the full-app camera probe
against the development server on port 5173. Set `LABEL_PROFILE_BACKEND=webgl`
for fallback. `baseline-server.mjs` serves the saved pre-review label modules
on port 4190 without rewriting the checkout. The review-only patch excludes
pre-existing edits where a pre-review snapshot is available.


A short real-WS recording and 2D/3D screenshots are saved beside the reports as
`ws-interactions.webm` and `real-ws-*.png`. `results.json` summarizes the outcomes.
