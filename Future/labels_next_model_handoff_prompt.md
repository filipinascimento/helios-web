> Update 2026-09-07: the user explicitly requires membership changes during
> interaction, without a frozen active population and post-release wave.
> Any older zero-active-churn acceptance in this handoff is superseded by
> `docs/labels-review-2026-09-07.md` and the current interaction tests.
> Dense 3D overlap remains a known tradeoff. Do not re-enable the rejected
> collision-handoff prototype without preserving the no-release-wave contract.

# Handoff Prompt: Continue the Helios 3D Label System Work

You are taking over the Helios Web 3D label-system stabilization, validation,
and delivery work. Work autonomously from evidence, but do not claim completion
until every relevant interaction is reproduced and verified in the real app.

## Authoritative project

Work only in:

`/Users/filipinascimentosilva/Downloads/helios-new/helios-web`

Never implement or test this work in `archived/helios-web-next`. That directory
is historical. Confirm `pwd`, repository root, branch, and `git status` before
doing anything else.

The current branch has a large dirty worktree containing label work plus
unrelated GPU-layout, UI, scheduler, mapper, documentation, and test changes.
Treat every existing modification as user-owned. Do not reset, revert, delete,
clean, broadly reformat, or indiscriminately commit anything. Do not commit,
publish, or release unless the user explicitly asks.

## Read these files before changing code

Read them in this order:

1. `AGENTS.md`
2. `Future/labels_stability_handoff.md`
3. `docs/labels-reported-problems.md`
4. `Future/labels_3d_temporal_coherence_experiment_log.md`
5. `Future/google_maps_label_system_redesign_plan.md`
6. `Future/labels_3d_temporal_coherence_performance_plan.md`
7. `CHANGES.md`
8. `docs/webgpu-label-reducer-spike.md`
9. `docs/webgpu-storage-buffers.md`

If the reproduced problem appears to involve browser wheel/pinch event
normalization rather than label membership, also read
`Future/google_maps_style_dual_zoom_input_plan.md`. Keep camera-input plumbing
and label-membership policy as separate diagnoses.

Authority and precedence:

- Current source and tests are the implementation authority.
- `Future/labels_stability_handoff.md` and
  `docs/labels-reported-problems.md` L1-L30 are the current behavior and
  acceptance authority.
- The redesign and performance plans explain architecture, experimentation,
  resource gates, and progressive validation. Some early phase descriptions
  predate later L28-L30 corrections. If older plan language conflicts with the
  current handoff or L1-L30, the current handoff and problem ledger win.
- Do not redo completed phases merely because they remain written as a plan.
  Inspect the current implementation and identify the true remaining work.

## Current state

The old `SvgLabelController`/`LabelStabilityEngine` design was rejected and has
been replaced by the modular `LabelSystem` runtime. Important modules include:

- `src/labels/LabelSystem.js`
- `src/labels/LabelTransitionManager.js`
- `src/labels/LabelCanonicalSelector.js`
- `src/labels/LabelPlacementTracker.js`
- `src/labels/TrackedLabelObserver.js`
- `src/labels/LabelSceneSnapshotProvider.js`
- `src/labels/CpuLabelCandidateReducer.js`
- `src/labels/WebGpuLabelCandidateReducer.js`
- `src/labels/SvgLabelRenderer.js`
- `src/labels/HoverLabelOverlay.js`
- `src/labels/LabelDiagnostics.js`
- `src/labels/LabelTemporalMetrics.js`
- `src/labels/LabelStageTimings.js`
- `src/labels/HeliosLabelHost.js`

The durable problem ledger currently covers L1-L30. The latest corrections
address:

- L28: a minor whole-WS zoom looked stable during input but replaced almost the
  entire label set after wheel quiet;
- L29: rotation/running layout could rapidly alternate label populations and
  produce post-release replacement waves;
- L30: a finite material hysteresis deadline could be omitted, making another
  tiny movement appear necessary to resume progress.

Latest recorded evidence from the current working tree:

- 126/126 focused transition/orchestration/config tests passed;
- 876/876 repository unit tests passed;
- production build passed;
- fallback/Chromium real-WS matrix passed 13/13 in about 3.7 minutes;
- explicitly enforced WebGPU renderer/reducer WS matrix passed 13/13 in about
  1.6 minutes;
- minor whole-WS zoom: WebGPU had seven vacancy fills, zero removals and zero
  replacements, with endpoint Jaccard at least 0.80; fallback had zero endpoint
  membership changes in its final run;
- corrected 12-second WebGPU rotation had seven vacancy fills, zero removals,
  zero replacements, zero flicker cycles, zero premature actions, and no
  post-release membership work;
- corrected running-layout plus small rotation retained the same membership
  while label transforms followed the nodes;
- the atomic double-click-fit endpoint committed its complete bounded material
  delta at one Scheduler timestamp and reached target coverage and membership
  Jaccard 1.0;
- CPU reducer medians at 10k/100k/1M were
  7.311/32.784/226.042 ms;
- Apple Metal WebGPU p50 at 10k/100k/1M was 2.7/2.8/4.1 ms, with fixed
  111,376-byte readback, eight storage buffers, and one request in flight.

Do not quote these as freshly verified after modifying runtime code. Rerun the
appropriate gates and report the new output.

## Non-negotiable behavior

The target is Google Maps/Google Earth-like continuity for labels in a moving
3D graph:

1. Small pan, rotation, zoom, or layout movement causes small, local,
   hysteretic membership changes.
2. Large spatial changes may produce many simultaneous changes when those
   changes are independently justified.
3. Label appearance, replacement, disappearance, dwell, lifetime, re-entry,
   conflict persistence, fade, and endpoint adoption are based on elapsed
   Helios Scheduler time only.
4. Render/layout frames may update geometry, invalidate stale evidence, or
   report hard disappearance. They must never grant membership eligibility,
   accumulate dwell, or decide which identity becomes visible.
5. Never add per-tick, per-frame, per-event, or fixed-count quotas.
6. Never add a global replacements-per-second limiter, token-bucket smoothing,
   FIFO target queue, gesture-history replay, or post-release drain.
7. Every real finite deadline participates in `nextUpdateAt` and receives an
   exact Scheduler wake. The system must settle with no pointer nudge.
8. An immaterial fixed-margin mismatch may remain stably quiescent. A material
   challenger with a finite dwell/lifetime deadline may not be silently treated
   as quiescent.
9. SVG nodes are identity-owned. A label must never interpolate or travel from
   one graph node to another.
10. Hover is a separate forced overlay. It does not consume or mutate ordinary
    membership and must use a current, finite, bounded anchor/offset.
11. Labels must prefer larger currently rendered nodes and otherwise-equal
    closer nodes.
12. Running and stopped layouts must use the same membership policy. Only their
    geometry changes at layout/render cadence.
13. No label may acquire a huge offset, remote anchor, stale-node position, or
    nonsensical off-viewport transform.
14. No graph-scale JavaScript position copy, unbounded history, or full
    main-thread scan at target cadence is allowed.
15. Both fallback/WebGL and explicitly enforced WebGPU must be tested on the
    real 10,000-node WS network.

Important current endpoint rule in `LabelSystem.js`:

- The former `LARGE_CAMERA_GESTURE_PX = 72` movement exception was removed by
  the L29 correction. The 72 CSS-pixel figure is the historical L28
  reproduction displacement, not a current runtime threshold. Do not restore a
  gesture-size exception that grants membership or preserves conflict credit.
- `MATERIAL_VIEW_CHANGE_PX = 180` is the current full-field material endpoint
  threshold. A settled sub-material view rebases its spatial anchor so multiple
  small gestures cannot accumulate into a surprise global swap.

Do not restore the rejected controller or any rejected smoothing mechanism as
a fallback.

## Your immediate objective

1. Inspect the current worktree and compare implementation, tests, problem
   ledger, experiment log, and handoff. Identify any drift since the recorded
   evidence.
2. Run the current application with `npm run dev` and perform the manual WS
   acceptance sequence below. The user's own visual confirmation remains the
   outstanding product-acceptance gate.
3. If a visible failure occurs, reproduce it before editing. Capture a bounded,
   native Playwright regression on the real WS fixture, record pre-fix metrics,
   and add or update the problem ledger.
4. Diagnose the mechanism from exact Scheduler deadlines, target/display
   membership, action reasons, Jaccard traces, identity ownership, projected
   geometry, and reducer/resource generations. Do not tune blindly.
5. Make only the smallest architecture-aligned correction that addresses the
   reproduced cause. Keep membership timing independent of render/layout
   frequency and keep large motions free to make large justified changes.
6. Rerun progressively: focused unit/orchestration, focused browser case,
   complete fallback matrix, complete enforced-WebGPU matrix, full unit/build,
   then relevant performance/resource gates. Stop and diagnose the first
   regression instead of hiding it with a broader or noisier run.
7. Update the problem ledger, experiment log, handoff, `CHANGES.md`, and any
   public/storage-buffer documentation affected by the accepted change.
8. Report exact commands, pass/fail/skip counts, backend actually used,
   before/after metrics, remaining caveats, and all files changed. Do not say
   “everything passes” when a suite skipped WebGPU or unrelated failures remain.

## Manual real-WS acceptance sequence

Use the normal application at `http://localhost:5173/` and the real WS network.
Do not force a renderer, layout, dimension, dataset, or node count unless that
specific override is under test. `?session=0` is acceptable for isolation.

Test all of the following while watching both membership and anchor motion:

1. From the fitted whole-network view, make one small zoom, stop, and wait at
   least three seconds without touching the camera. The set must remain stable.
2. Repeat several separately settled fine zooms. They must not accumulate into
   a later global swap.
3. Perform a clear large zoom and native empty-background double-click fit.
   The final whole-network population must adopt autonomously and atomically.
4. Rotate continuously for at least 12 seconds, reverse direction, use
   intermittent pauses, and try short bursts.
5. Repeat rotation with layout running and stopped. Label transforms must track
   moving nodes while membership obeys the same Scheduler-time policy.
6. Pan, zoom in/out, reverse zoom direction, stop the layout, and then wait
   without a nudge.
7. Hover nodes throughout. Hover must remain correctly attached and bounded,
   and base membership must remain unchanged.
8. Look specifically for cross-node interpolation, regional A/B alternation,
   synchronized delayed waves, artificial one-by-one drains, density collapse,
   remote anchors, enormous offsets, frozen labels, or progress triggered only
   by another movement.

Measure diagnostic and actually visible DOM membership separately. Use
time-indexed adjacent Jaccard, A-to-B-to-A alternation, rapid re-entry cycles,
action cohorts/reasons, premature actions, deadline lateness, frozen tracking,
DOM-token identity reuse, slot changes, anchor error, target coverage,
quiescence blockers, and post-release changes.

## Commands

Run from the authoritative project:

```sh
cd /Users/filipinascimentosilva/Downloads/helios-new/helios-web
```

Focused logic and orchestration:

```sh
node --test \
  tests/labelCanonicalSystem.test.js \
  tests/labelTransitionCore.test.js \
  tests/labelSystemOrchestration.test.js \
  tests/labelExperimentConfig.test.js \
  tests/webGpuLabelCandidateReducer.test.js
```

Fallback real-WS matrix:

```sh
HELIOS_LABEL_TRACE_STDOUT=0 \
npx playwright test tests/labels-interaction-continuity.spec.js \
  --project=chromium --workers=1
```

Explicitly enforced WebGPU real-WS matrix:

```sh
HELIOS_WEBGPU_ALL=1 \
HELIOS_REQUIRE_WEBGPU=1 \
HELIOS_LABEL_TRACE_STDOUT=0 \
npx playwright test tests/labels-interaction-continuity.spec.js \
  --project=chromium-webgpu-headed --workers=1
```

Use a unique `HELIOS_PLAYWRIGHT_PORT` if another dev/test server is already
running.

Core repository gates:

```sh
npm test
npm run build
git diff --check
```

Performance and quality:

```sh
npm run perf:labels:cpu
npm run perf:labels:quality

HELIOS_WEBGPU_LABEL_PERF=1 \
HELIOS_WEBGPU_LABEL_PERF_RUNS=5 \
HELIOS_WEBGPU_LABEL_PERF_WARMUPS=2 \
npx playwright test tests/webGpuLabelCandidateReducer.perf.spec.js \
  --project=chromium-webgpu-headed --workers=1
```

Use the progressive large-N tiers and artifact comparison rules in
`Future/labels_3d_temporal_coherence_performance_plan.md` for any new heuristic,
data-path, renderer, or reducer change.

## Known caveats

- The implementation is uncommitted and unreleased.
- The user's own fresh visual confirmation remains outstanding even though the
  latest in-app live replay and automated matrices passed.
- A prior repository-wide WebGPU run exposed two unrelated state-styling
  screenshot failures in `tests/states.spec.js`. They are not label evidence;
  report them separately and do not conceal them.
- Experiment snapshots under `artifacts/label-experiments/` are intentionally
  ignored. Preserve manifests, source hashes, resolved experiment modes, and
  raw bounded traces used for decisions.
- Headless Chromium may fall back to WebGL/SwiftShader. Never accept it as proof
  of WebGPU behavior. Assert the renderer and reducer backend in WebGPU runs.
- A browser timeout or starved `page.evaluate` is inconclusive, not a label
  policy result.
- Do not hand-edit generated `src/index.d.ts`.
- If a WebGPU storage buffer is added, removed, repurposed, or re-specialized,
  update `docs/webgpu-storage-buffers.md` in the same change.

## Optional work versus required work

The core temporal-coherence redesign is implemented. Optional depth/occlusion,
projected-3D slot direction, monotone-path coherence, and semantic level-of-
detail experiments remain behind the promotion gates in the performance plan.
Do not broaden the task into those experiments unless the user asks or current
measurements demonstrate that one is necessary to resolve a reproduced defect.

## Historical transcript recovery

If details appear missing from the visible Codex task, the raw rollout is
intact at:

`/Users/filipinascimentosilva/.codex/sessions/2026/08/23/rollout-2026-08-23T03-21-10-01a02db5-983e-7ac2-90d5-f7a2f9ac1375.jsonl`

It is over 200 MB and contains embedded screenshots. Query it selectively with
`jq`; do not print it wholesale. The UI history projection stalled at duplicate
ordinal 9233 and repeatedly logged `expected ordinal 9234, got 9233`. That is a
Codex projection issue, not evidence that the label work or messages were lost.

## Completion standard

Do not declare completion from plausibility, unit tests alone, fallback alone,
or old recorded counts. Completion requires current evidence that:

- all relevant L1-L30 gates still hold;
- the user's reproduced interaction is fixed in the actual dev app;
- small movement remains stable and large movement remains responsive;
- all identity, geometry, hover, Scheduler, quiescence, backend, and large-N
  resource invariants hold;
- the full required test/build/performance scope passes or every unrelated
  failure is precisely separated;
- documentation reflects the accepted behavior and rejected approaches;
- the user has had an opportunity to validate the visible result.

Begin by reporting the confirmed checkout, current dirty-state boundary, which
documents you read, and the exact first reproduction/verification you will run.
Then continue the work rather than only proposing another plan.
