> Update 2026-09-07: the user explicitly requires membership changes during
> interaction, without a frozen active population and post-release wave.
> Any older zero-active-churn acceptance in this handoff is superseded by
> `docs/labels-review-2026-09-07.md` and the current interaction tests.
> Dense 3D overlap remains a known tradeoff. Do not re-enable the rejected
> collision-handoff prototype without preserving the no-release-wave contract.

# Helios 3D Labels: Current Handoff

Last updated: 2026-08-25

This is the current handoff for the label-system investigation and replacement
work. It supersedes the July `SvgLabelController` handoff that previously lived
at this path. It was reconstructed from the complete local Codex rollout, the
current worktree, the durable reported-problem ledger, and the experiment log.

## Immediate status

- The only authoritative checkout is
  `/Users/filipinascimentosilva/Downloads/helios-new/helios-web`.
  `archived/helios-web-next` is historical reference material and must not be
  used for implementation, testing, or performance conclusions.
- The rejected `SvgLabelController` runtime has been replaced by the modular
  `LabelSystem` architecture described below.
- The latest reported defects were rapid A/B label-population flicker during
  rotation/layout and pending membership progress that resumed only after a
  tiny pointer/camera movement. Both were reproduced on the real 10k-node WS
  view, corrected, and added as L29/L30 acceptance gates.
- Current verification includes 126/126 transition/orchestration/config tests,
  876/876 repository unit tests, a production build, CPU/quality/WebGPU
  performance gates, and both complete 13/13 real-WS interaction matrices.
  The enforced-WebGPU matrix passed in 1.6 minutes and fallback in 3.7 minutes.
- The label implementation is still uncommitted and unreleased in a very dirty
  worktree. Do not reset, revert, or commit unrelated changes.
- A fresh live-dev replay covers a minor whole-WS zoom, 3.2 seconds of no-input
  observation, and ten repeated rotations while layout runs. Each gesture kept
  one 120-label membership while all 120 transforms updated; a second 3.2-second
  idle window also remained unchanged. User visual confirmation is still the
  final product-acceptance step.

## Product contract: do not reinterpret these requirements

The desired behavior is Google Maps/Google Earth-like label continuity in a 3D
network:

1. Small pan, rotation, zoom, or layout motion should produce small, local,
   hysteretic membership changes. A small gesture must not replace the visible
   field when it stops.
2. Large spatial changes may change many labels immediately when the new
   evidence becomes eligible. The system must not artificially serialize a
   legitimate large change.
3. Membership decisions are based on elapsed Helios Scheduler time and current
   spatial/priority evidence, never render ticks, layout ticks, frame counts,
   event counts, or a fixed number of actions per update.
4. There must be no global replacements-per-second governor, token bucket,
   FIFO target history, or post-gesture queue. Every independently ready action
   may commit in the same evaluation.
5. Render/layout frames may refresh positions, invalidate/reset stale spatial
   evidence, and report hard disappearance. They must never accumulate dwell,
   inherit eligibility, or authorize showing a different label identity.
6. After pointer, wheel, camera animation, or layout motion stops, every real
   pending dwell/fade/conflict/endpoint deadline must wake through the Helios
   Scheduler. Settlement must not require a camera nudge or another render.
7. SVG elements are identity-owned. A DOM node must never be reused for a
   different graph identity, and a label must never interpolate from one node
   to another.
8. Hover is a forced, sparse overlay. It is current, bounded, collision-aware,
   does not consume the ordinary label budget, and does not mutate base
   membership.
9. Anchors and offsets must be finite and locally bounded. No label may appear
   far from its node, outside the viewport because of a bad transform, or at a
   stale node position.
10. Current rendered node size and perspective depth matter: larger and closer
    eligible nodes are preferred, with deterministic stable-ID tie-breaking.
11. Running and stopped layouts use the same membership policy. Layout ticks
    update geometry; they do not create a different label-selection regime.
12. Both WebGPU and fallback/WebGL paths must pass on the real 10,000-node WS
    network. A fallback-only run is insufficient.
13. Large-N work must remain bounded and cheap relative to rendering/layout.
    No graph-scale JavaScript position copy or full main-thread scan at target
    cadence is acceptable.

The durable, itemized acceptance authority is
`docs/labels-reported-problems.md`. It currently contains L1-L30, including
the exact evidence required for each report.

## User reports covered by this work

The full rollout records the following user-visible failures and constraints:

- too few labels during active layout and a radically different population
  after layout stops;
- labels moving or animating from one node to another;
- synchronized waves, delayed sequential popping, and apparent queued drains;
- updates occurring only after interaction stops, or only after another nudge;
- rapid alternation between labels from different regions during
  rotation/layout;
- small movements changing too much, requiring spatial and temporal hysteresis;
- running-layout behavior differing from stopped-layout interaction behavior;
- labels far from their nodes, outside their nodes, or with enormous hover
  offsets;
- missing preference for larger and closer nodes;
- hover changing ordinary membership or using a stale anchor;
- large moves not changing enough during motion;
- stopped zoom-out and double-click fit leaving the old regional population
  until another interaction;
- WebGPU-only retained-slot bouncing and target-shortfall churn;
- a minor whole-network wheel zoom that looked stable during input but replaced
  most labels after wheel quiet;
- a 12-second WebGPU rotation producing 1,029 membership changes and 301 rapid
  flicker cycles, plus a running-layout rotation alternating populations;
- a held material challenger whose finite deadline was omitted from the next
  Scheduler wake, so a tiny later movement appeared to advance hysteresis;
- the need to measure time-indexed membership/visible Jaccard, A-to-B-to-A
  alternation, cohorts, frozen tracking, identity reuse, offset bounds, and
  performance rather than relying on subjective inspection alone.

Do not close a future regression with a unit test alone. Reproduce it on the
real WS network, quantify it, and run the relevant headed WebGPU and fallback
paths.

## Current architecture

The production path is behavior-owned and modular:

- `src/labels/HeliosLabelHost.js`: narrow integration adapter to Helios.
- `src/labels/LabelSceneSnapshotProvider.js`: backend-neutral rendered scene,
  camera, generation, and sparse resource snapshots.
- `src/labels/CpuLabelCandidateReducer.js`: exact/sparse CPU fallback reducer.
- `src/labels/WebGpuLabelCandidateReducer.js` and
  `src/labels/webgpuLabelCandidateShader.js`: bounded exact GPU reduction.
- `src/labels/LabelCanonicalSelector.js`: history-independent deterministic
  target selection from current evidence.
- `src/labels/TrackedLabelObserver.js`: bounded, current resident observation
  and position ownership.
- `src/labels/LabelTransitionManager.js`: per-identity elapsed-time dwell,
  grace, lifetime, re-entry, conflict, and membership decisions.
- `src/labels/LabelPlacementTracker.js`: identity-local discrete slot ownership
  and placement persistence.
- `src/labels/SvgLabelRenderer.js`: passive, identity-owned SVG rendering.
- `src/labels/HoverLabelOverlay.js`: independent forced hover label.
- `src/labels/LabelDiagnostics.js`, `LabelTemporalMetrics.js`, and
  `LabelStageTimings.js`: bounded correctness, temporal, and cost evidence.
- `src/labels/LabelSystem.js`: orchestration, invalidation, Scheduler wakeups,
  endpoint classification, cached quiet frames, and lifecycle ownership.

Integration touches include `src/Helios.js`, behavior classes, GraphLayer
WebGL/WebGPU resource exposure, the Scheduler, UI schema, export, and tests.
The deleted `src/labels/SvgLabelController.js` is the rejected runtime; do not
restore it as a compatibility fallback.

## Temporal and geometry model

- Canonical selection answers what the current scene would prefer without
  transition history.
- The transition manager decides when each identity has enough continuous
  evidence to enter, exit, replace, or re-enter.
- Candidate absence continuity is based on evaluated targets, not time between
  target evaluations. Production uses zero grace across a real canonical
  omission so alternating regional challengers cannot inherit stale dwell.
- Material retention margins do not decay merely because wall time passes.
- Persistent conflict evidence is per identity pair and resets after material
  rectangle movement. It does not mature while rectangles travel and then
  release a synchronized cleanup wave.
- Conflict repair is identity-preserving reflow only. Overlap may never grant
  eligibility to show a different graph identity.
- Placement preserves a retained identity's valid slot. Ordinary reflow cannot
  force every new canonical slot and bypass slot dwell/cooldown.
- A changed camera/layout/input token invalidates cached geometry. An
  exact-current quiet wake may reuse bounded resident positions and update only
  the label layer.
- Quiescence must enumerate concrete pending blockers. A target/display
  mismatch with no actionable transition, animation, or future deadline is an
  intentional stable mismatch, not hidden queued work.
- A material challenger recorded as hysteresis-held can still have a finite
  dwell/lifetime deadline. That deadline must remain in `nextUpdateAt`; only a
  truly immaterial fixed-margin hold is allowed to have no future wake.
- Legacy/experimental rate-named policy fields may still exist in configuration
  code. They are not authority for production behavior. Production diagnostics
  must report spatial-delta service with no replacement/vacancy rate or FIFO
  backlog.

## Latest correction: rotation/layout flicker and movement-dependent progress

The new L29/L30 reproduction found several independent ways that movement or
frame arrival could effectively grant membership progress even though the
public policy claimed otherwise.

### Reproduced failures

- Exact enforced-WebGPU 12-second rotation: 1,029 membership changes, 879
  additions, 872 removals, 722 replacements, and 301 rapid remove/re-enter
  flicker cycles. Of the replacements, 729 were attributed to placement
  conflict and 143 to target shortfall.
- Running layout plus small rotation could finish with 103 target-only and 103
  display-only identities while the old test accepted that mismatch without
  auditing whether motion was alternating populations.
- In the live WS view, a tiny rotation generated new targets while membership
  made no progress; after interaction stopped, three seconds could pass with no
  Scheduler wake or membership evaluation. Another tiny movement then appeared
  to advance the system.

### Root causes and current rules

- A fresh challenger could inherit an old incumbent's age through an
  incumbent-only max-stick shortcut. Replacement eligibility now always
  includes the challenger's own continuous enter dwell and the incumbent's
  minimum visible lifetime.
- Plans could contain actions whose per-action `eligibilityDueAt` was still in
  the future. Such actions are now rejected before commit; diagnostics and the
  browser gates explicitly count premature actions.
- Large camera/layout motion could zero enter dwell, authorize soft
  target-shortfall exits, preserve conflict credit after rectangles moved, or
  convert conflict repair into identity replacement. All four movement
  exceptions are removed. Geometry can reset evidence or report hard
  disappearance, but it cannot grant identity membership.
- `_deriveNextUpdateAt` skipped every hysteresis-held challenger. It now keeps
  finite material dwell/lifetime deadlines and schedules their exact Helios
  Scheduler wake; only fixed immaterial holds remain quiescent.
- Persistent conflict audit now requests one-shot reflow of the same identities
  and returns no conflict-forced membership keys.
- Balanced ordinary retention now uses the same six-band material margin as
  Stable. A five-band arm passed an isolated layout-rotation replay but failed
  the full fallback sequence with 14 replacements; six bands passed repeated
  focused runs and the complete matrix.
- An immaterial fixed-margin mismatch is stable even before exit dwell, while a
  materially better pair retains its exact finite Scheduler deadline.

### Accepted focused result

- Enforced-WebGPU 12-second rotation: seven vacancy fills, zero removals, zero
  replacements, zero flicker cycles, zero premature actions, zero false-batched
  actions, p05 adjacent membership Jaccard 1.0, and zero post-release changes.
- Running layout plus small rotation: zero membership churn during the active
  interaction, adjacent Jaccard 1.0, zero flicker, and zero conflict/shortfall
  replacements.
- Live WS replay: tiny rotation retained all 120 identities while all 120
  transforms moved; minor zoom produced zero membership changes over 2.5
  seconds and remained unchanged for another 3.2 seconds without input;
  repeated rotation while layout was running retained one membership set while
  positions changed in 19/20 sampled intervals.
- Direct fake-Scheduler regression: dense and sparse frame schedules publish
  the same absolute membership deadline, and the timeout requests the decisive
  render/evaluation without a pointer nudge.

### Atomic material endpoint correction

The final native double-click-fit gate found one remaining endpoint wave: an
exact final target reached coverage 1.0, but 87 material replacements committed
across four render evaluations. Exact target rectangles were being re-vetoed by
ordinary entrant clearance and younger final-target challengers had not all
completed the same 120 ms admission dwell.

The endpoint now waits for the latest challenger admission deadline through one
autonomous Scheduler wake. Placement then treats the already collision-solved
exact target as geometry authority and resolves the complete bounded identity
delta transactionally; true target-count surplus exits share the same material
reason and timestamp. The final enforced-WebGPU replay committed 94 material
changes—87 replacements plus 7 exits—at one timestamp, with final target
coverage and membership Jaccard both 1.0 and no pending target, convergence, or
transition wake.

An experimental switch to time-coherent retention reduced active churn at a
long max-stick duration but failed the already accepted minor whole-WS zoom
gate (endpoint Jaccard about 0.752 and post-release replacements). Production
therefore remains material-only; finite material evidence wakes exactly, while
immaterial canonical churn cannot erode the fixed margin with time.

## Latest correction: minor whole-WS zoom on release

The paired screenshots and native-wheel reproduction exposed L28.

### Before

- Start: fitted real WS network, 10,000 nodes.
- Input: one native pixel-mode wheel event, `deltaY = -50`.
- Apparent-scale displacement: 72 CSS px, about 10.5% across the 720 px
  viewport extent.
- The old endpoint gate classified this ordinary fine zoom as a material view
  change after the 120 ms quiet dwell.
- Result: 93 additions, 86 removals, 86 replacements in one
  `material-view-change` cohort; endpoint membership Jaccard 0.131.

### Current rule

- The former `LARGE_CAMERA_GESTURE_PX = 72` movement exception was removed by
  the L29 correction because large camera/layout motion must not grant
  membership or preserve conflict credit. The 72 CSS-pixel value is now only
  the measured displacement of the historical L28 reproduction, not a current
  runtime threshold.
- `MATERIAL_VIEW_CHANGE_PX = 180` reserves full canonical endpoint adoption
  for an unmistakably material accumulated view displacement, roughly 28% at
  the same viewport extent.
- Sub-material endpoints remain under per-identity spatial/priority hysteresis.
- Once a sub-material endpoint is current, camera-stable, transition-quiescent,
  and has no real pending deadline, it becomes the next spatial anchor. Several
  separately settled fine adjustments therefore cannot accumulate silently
  against a stale anchor and later fall off a large-swap cliff.
- The rule uses continuous CSS-pixel displacement and elapsed Scheduler time.
  It contains no wheel-event count, render count, layout tick, queue, or global
  rate limit.

### Accepted result

- Enforced WebGPU: seven vacancy fills, zero removals, zero replacements,
  endpoint Jaccard at least 0.80, autonomous settlement.
- Fallback: zero endpoint membership changes in the final run, with the same
  Jaccard and quiescence gates passing.
- Large native double-click fit still crosses about 432 px, adopts the final
  target, reaches target coverage 1.0, and settles without a nudge.
- Large stopped-layout zoom-out still commits its full independently eligible
  spatial delta in one Scheduler cohort and reaches quiescence.

Primary implementation: `src/labels/LabelSystem.js` near the material-view
constants and endpoint convergence logic. Direct unit regression:
`tests/labelSystemOrchestration.test.js`, “a settled 72 px zoom remains
hysteretic and rebases without material adoption”. Browser regression:
`tests/labels-interaction-continuity.spec.js`, “minor whole-WS wheel zoom
preserves local membership through release”.

## Verification evidence from the full rollout

These are fresh results from the current 2026-08-25 working tree.

| Gate | Latest persisted result |
| --- | --- |
| Unit suite | 876 passed, 0 failed |
| Focused transition/orchestration/config | 126 passed, 0 failed |
| Production build | Passed |
| Fallback/Chromium real-WS matrix | 13/13 passed, 3.7 minutes |
| Enforced WebGPU renderer + reducer WS matrix | 13/13 passed, 1.6 minutes |
| Atomic double-click-fit endpoint | 94/94 material changes at one Scheduler timestamp; coverage/Jaccard 1.0 |
| Minor zoom, WebGPU | 7 additions, 0 removals, 0 replacements, Jaccard >= 0.80 |
| Minor zoom, fallback | 0 endpoint membership changes in final run |
| Double-click fit | About 432 px displacement, target coverage 1.0, autonomous settlement |
| Identity ownership | 0 DOM-token identity changes; 0 animated identity changes |
| Geometry | 0 invalid/unbounded anchors, offsets, or transform-contract failures |
| Alternation | 0 diagnostic or visible A-to-B-to-A alternations in accepted matrices |
| Tracking | 0 frozen retained-label intervals or projection-version mismatches |
| Priority | Real-WS current rendered-size and perspective-depth comparison passed |
| Timing model | 30/60/144 Hz and irregular fake-Scheduler replays agree |

The exact scenario-level criteria and outcomes are in
`docs/labels-reported-problems.md`. The chronological rationale, rejected arms,
and measurements are in
`Future/labels_3d_temporal_coherence_experiment_log.md`.

## Performance evidence and bounds

Latest accepted measurements:

- CPU reducer median at 10k/100k/1M nodes:
  7.311/32.784/226.042 ms, with at most 2,048 returned candidates.
- Real Apple Metal WebGPU reducer p50 at 10k/100k/1M:
  2.7/2.8/4.1 ms (p95 4.7/3.7/5.1 ms).
- WebGPU compact readback: 111,376 bytes, eight storage buffers per pass, one
  request in flight.
- At 2,000 nodes the sparse fallback matches exact selection.
- At 20,000 nodes sparse fallback retains about 0.988 median priority utility
  and 0.960 occupied-cell ratio with about 2.38x median speedup.
- Automatic CPU reduction avoids a synchronous full scan above 65,536 active
  nodes and uses the deterministic bounded sparse route. The calibrated exact
  planning threshold is 1,000 nodes.
- The minor-zoom endpoint checks are O(1) and add no graph-scale scan or
  readback.

Do not compare only mean frame rate. Record reducer latency, bounded candidate
count, readback bytes, in-flight requests, target age, label-layer stage time,
interaction continuity, and quiescence together.

## Reproduction and validation commands

Run from the authoritative checkout:

```sh
cd /Users/filipinascimentosilva/Downloads/helios-new/helios-web
```

Core checks:

```sh
npm test
npm run build
git diff --check
```

Focused fallback matrix:

```sh
npx playwright test tests/labels-interaction-continuity.spec.js \
  --project=chromium --workers=1
```

Full explicitly enforced WebGPU matrix:

```sh
HELIOS_WEBGPU_ALL=1 \
HELIOS_REQUIRE_WEBGPU=1 \
HELIOS_LABEL_TRACE_STDOUT=0 \
npx playwright test tests/labels-interaction-continuity.spec.js \
  --project=chromium-webgpu-headed --workers=1
```

Focused minor-zoom runs:

```sh
npx playwright test tests/labels-interaction-continuity.spec.js \
  --project=chromium --workers=1 \
  --grep "minor whole-WS wheel zoom"

HELIOS_WEBGPU_ALL=1 HELIOS_REQUIRE_WEBGPU=1 \
npx playwright test tests/labels-interaction-continuity.spec.js \
  --project=chromium-webgpu-headed --workers=1 \
  --grep "minor whole-WS wheel zoom"
```

Performance and quality:

```sh
npm run perf:labels:cpu
npm run perf:labels:quality

HELIOS_WEBGPU_LABEL_PERF=1 \
npx playwright test tests/webGpuLabelCandidateReducer.perf.spec.js \
  --project=chromium-webgpu-headed --workers=1
```

For manual acceptance, start `npm run dev`, use the normal app at
`http://localhost:5173/`, load the real WS network, and test the default UI
state. Do not force a renderer, layout, dimension, dataset, or node count unless
that override is the thing being audited. `?session=0` is acceptable for test
isolation.

## Manual acceptance sequence still required

The next person should ask the user to verify the current tree directly, then
repeat these interactions while watching both label identities and anchors:

1. Fitted whole-WS view: make one very small zoom, release completely, and wait
   without touching the camera. The field should remain substantially the same.
2. Repeat several separately settled fine zooms. There must be no later surprise
   global swap caused by accumulated hidden displacement.
3. Make a clearly large zoom and use native empty-background double-click fit.
   The overall field should repopulate autonomously.
4. Rotate continuously, reverse direction, pause intermittently, and make burst
   motions with layout both running and stopped.
5. Pan, zoom in/out, reverse zoom, stop layout, and then wait without a nudge.
6. Hover nodes throughout. The hover label must remain attached and bounded,
   while base membership remains unchanged.
7. Watch for labels moving between identities, regional A/B alternation,
   synchronized delayed waves, low-density collapse, remote anchors, and
   post-release queued changes.

If the user observes a regression, capture the exact interaction as a native
Playwright action on the real WS fixture, attach bounded diagnostics, add it to
`docs/labels-reported-problems.md`, reproduce before editing, and verify both
render paths after the correction.

## Current worktree and change-safety warning

- Branch: `main` at `50a764f` (`origin/main` at the same revision when this
  handoff was written).
- The tree contains many modified and untracked files spanning labels, layout,
  renderer, scheduler, UI, tests, benchmarks, and documentation.
- Some non-label changes predate or overlap this work. Do not use
  `git reset --hard`, `git checkout --`, broad cleanup, or an indiscriminate
  commit.
- Before committing, create a path-bounded inventory and separate label work
  from unrelated GPU-layout/UI work with the user.
- `src/index.d.ts` is generated and must not be hand-edited.
- When storage-buffer specialization changes, update
  `docs/webgpu-storage-buffers.md` in the same change.

Label-specific source, tests, docs, and scripts are currently mostly untracked.
The deleted `SvgLabelController.js` and its deleted direct test are intentional
parts of the replacement, but must be reviewed together with the new runtime
before any commit.

## Known caveats and unfinished delivery work

1. The fix is not committed or released.
2. The in-app live-dev replay passed L28-L30, but the user's own visual
   confirmation of the current tree remains outstanding.
3. The repository-wide `npm run test:e2e:webgpu` exposed two unrelated
   WebGPU state-styling screenshot failures in `tests/states.spec.js`. They do
   not exercise labels and were not changed here; do not hide them in a broad
   “all WebGPU tests pass” claim.
4. Experiment snapshots live under `artifacts/label-experiments/` and are
   intentionally ignored. Preserve their manifests and source hashes when
   comparing or rolling back an arm.
5. Passing temporal tests does not by itself prove visual acceptance. Inspect
   a headed real window and the user's actual dev-server path.

## Rejected approaches: do not reintroduce them

- per-render or per-layout-tick replacement quotas;
- “two labels per tick” or any fixed action count per evaluation;
- global replacements-per-second/token-bucket smoothing;
- FIFO queues of historical targets or post-release drain loops;
- recurring polling when an exact Scheduler deadline exists;
- reusing an SVG text element for another graph identity;
- animating a retained element to a different identity's anchor;
- suppressing most labels merely to achieve zero overlap;
- admitting fresh membership directly on every layout reprojection;
- letting challenger dwell survive a real canonical omission;
- allowing retention margins to decay from wall time alone;
- letting overlap clocks mature while rectangles materially move;
- preserving conflict credit after a large gesture merely because it was large;
- using conflict persistence to replace a graph identity instead of reflowing
  the same identities;
- letting a fresh challenger inherit an incumbent's age or committing any
  action before that action's own eligibility deadline;
- zeroing challenger dwell or allowing soft target-shortfall exits because a
  camera/layout gesture is active or large;
- skipping a finite material deadline merely because the challenger is
  recorded as hysteresis-held;
- forcing retained labels to every newly canonical slot during ordinary reflow;
- treating transient small-motion target-count dips as immediate removals;
- using the 72 px conflict-gesture threshold as the full-field zoom-adoption
  threshold;
- validating only headless fallback and assuming it represents WebGPU;
- changing or testing `archived/helios-web-next` instead of `helios-web`.

## Full Codex rollout and recovery note

The visible Codex transcript for this task is incomplete because its local
history projection stalled; the raw conversation was not deleted.

- Original task ID: `01a02db5-983e-7ac2-90d5-f7a2f9ac1375`.
- Full raw rollout:
  `/Users/filipinascimentosilva/.codex/sessions/2026/08/23/rollout-2026-08-23T03-21-10-01a02db5-983e-7ac2-90d5-f7a2f9ac1375.jsonl`.
- The rollout is over 200 MB because it contains embedded screenshots. Do not
  dump it wholesale; use `jq` to select text messages, ordinals, timestamps,
  or individual records.
- The UI-facing `thread_history_1.sqlite` projection stops at expected ordinal
  9234 because two adjacent rollout records use ordinal 9233. Logs repeatedly
  report `expected ordinal 9234, got 9233`.
- The small-zoom request is preserved at rollout ordinal 20240, and the final
  fix report is preserved at ordinal 20651.
- A separate healthy verification task,
  `01a0374c-b44e-7a61-823e-289b51f2311e`, reran the exact minor-zoom regression
  on fallback and enforced WebGPU and confirmed the current working-tree fix.
- Do not delete or rewrite the raw rollout as a history repair. Back up all
  Codex state before any projection rebuild or surgical database correction.

## Next recommended actions

1. Have the user manually repeat the exact minor whole-WS zoom and the broader
   interaction sequence above on the current `npm run dev` tree.
2. Review the full dirty tree path-by-path, separate unrelated work, and decide
   the commit/release boundary with the user.
3. Preserve `docs/labels-reported-problems.md`, the experiment log, raw traces,
   and this handoff in that commit so future work retains both accepted and
   rejected decisions.
4. Do not call the label system complete if any reported interaction lacks
   current real-WS headed evidence or the user reproduces a visual defect.
