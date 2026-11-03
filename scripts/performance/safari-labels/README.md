# Native Safari label comparison

## GPU index/depth experiment

The recovery commit is `e2870f9`, tagged `label-index-depth-baseline-2026-11-03`.
Extract its `src` directory into a new artifact directory, then pass that source
to `serve.mjs` as below. Open `index-depth.html?tag=UNIQUE&nodes=1000000` on the
server. It cools the graph naturally before enabling comparison controls.

This driver imports complete frozen baseline/current/index-depth reducer modules
and replaces the reducer instance between trials; it does not use the older
four-prototype replacement mechanism. The graph, host, membership, placement
and SVG implementation stay on the frozen baseline. Targets are 256 or 512
pixels wide, independent of DPR. Labels retain their normal budget/settings.
Controls include three balanced screening repetitions, baseline/refactored
baseline comparison, and five alternating/reversed pairs per image resolution.
No default application backend is changed. `&autorun` runs one initial
baseline/256/512 smoke sequence after cooling; it is not sufficient for a
performance claim.

The collector rejects unfocused/hidden/resized trials, renderer replacement,
layout advancement, runtime/readback errors, and pending instrumented work.
Keep the window visible and do not run other GPU tests concurrently. Reports
include coverage, recovery, candidate latency and GPU-owned image/pass metrics.
There is no graph-position or image readback for a CPU checkpoint.

Summarize completed valid batches without overwriting prior evidence:

```sh
node scripts/performance/safari-labels/summarize-index-depth.mjs artifacts/RUN UNIQUE /absolute/new-summary.json
```

The initial driver covers stopped layout; running-layout and replay controls
require their own checkpoint/protocol extension. Preserve that distinction in
reports. The [experiment plan](../../../docs/label-index-depth-experiment-plan-2026-11-02.md)
defines the remaining quality, workload and acceptance gates.

For checkpoint-restored comparisons on the **same still-open cooled scene**, install
this additional driver through native Safari Inspector, then close Inspector:

```js
import('/scripts/performance/safari-labels/index-depth-running.js').then(m => m.install())
```

It stores five dynamic buffers entirely on the GPU (60 MB at 1M nodes), restores
them and sampling/chunk/seed state before each trial, and warms labels while
stopped. Running trials capture the epoch **after** `startLayout()` resets the
annealing counter, then require advancement. The first implementation's
pre-start guard is retained in the artifact archive as an invalid measurement.
No CPU position download or upload is used for checkpointing.

The controls compare standalone 256/512 raster selectors and a research-only
shared-picking selector. The latter samples the existing depth-tested ID texture
on a 256-wide GPU grid, without drawing the nodes again. It deliberately refuses
tracked structural/filter/style changes pending a proper freshness contract;
do not use this profiling class as a production replacement. Stopped and running
shared comparisons each use five alternating/reversed pairs. The idle control
measures sequential candidate-request completion with graph/layout/labels idle,
including encode, queue, mapping and decode rather than GPU execution alone.

```sh
node scripts/performance/safari-labels/summarize-index-depth-checkpoint.mjs artifacts/RUN SCENE_TAG BATCH_PREFIX /absolute/new-summary.json
```

This validates completion, errors/focus guards, start/end epochs, final camera
pose and source reports, and retains individual pairs and report hashes. Running
geometry can diverge with different throughput; epoch counts are part of the
result. Inspect controls restore the original cooled checkpoint before enabling
a selector. To update a loaded driver without losing that checkpoint, use a new
module query and `install({replaceControls:true,suffix:'NEW_UNIQUE_SUFFIX'})`.
Archive every measured helper version, including the shared shader factory,
before installing it; profile reports are never overwritten.

## Original label-system comparisons

Run from the `helios-web` root. Save a **source directory** before editing, then:

```sh
node scripts/performance/safari-labels/serve.mjs /absolute/baseline/src artifacts/safari-labels-run 5186
```

Open the printed URL in native Safari. Add `&nodes=100000` for the smaller workload or `&smoke` for a short harness check. Use a unique `tag` for every run. An optional `&ink` control compares the same baseline label computations with SVG visibility on/off; it is a profiling-only paint/compositing diagnostic, never a product policy. The output directory must not exist; report files also refuse overwrites. Keep the dedicated window visible and avoid other GPU workloads during measurement.

This harness specifically compares changes to `LabelSystem`, `LabelTransitionManager`, `TrackedLabelObserver`, and `LabelPlacementTracker`, switching their prototypes outside timing on one demo instance. Other renderer, host, reducer, layout, and shader code comes from the baseline. **Do not use it to measure changes in other modules.** Both full source trees and a harness snapshot are copied into the output folder before the server starts; their hashes are recorded, and HMR is disabled.

The eight trials use ABBA order with layout running, then ABBA with layout stopped. A common GPU checkpoint restores five dynamic layout buffers before each trial. Warmup is outside timing. Four three-second camera-distance sweeps are driven through `setCameraPose`: base → base/4 → base → base/8 → base. These exercise the camera API, not native wheel-event dispatch or rotation. The viewport is 1280×720 CSS pixels. The demo supplies the current default rendering settings and label budget; metadata records them.

Reports include render-submission cadence, animation callback intervals, label JavaScript scopes, asynchronous readback completion, GPU errors, layout progress, and bounded label-coverage samples. Timings are detailed/instrumented, not clean presentation-FPS measurements. Safari may not expose GPU timestamps. Scope timings overlap; do not sum nested scopes. The `label.cpu` scope uses nesting depth to count the callback and candidate finalization without double-counting, including when finalization runs outside the callback. Readback elapsed time includes queue and browser delay, not just copy bandwidth. Coverage samples are approximate viewport intersections of SVG entries above 0.5 opacity; the first sample precedes the first intercepted render and must be excluded.

The profiler restores property descriptors, including deleting temporary own methods when the original method was inherited. This matters when switching prototypes between trials. Always inspect the completion report, errors, backend, and source hashes before comparing results. Live layout can evolve differently after the identical starting checkpoint.

The independent CPU checks accept a baseline **module file**:

```sh
node scripts/benchmark-label-membership.mjs /absolute/baseline/src/labels/LabelTransitionManager.js
node scripts/benchmark-label-membership-planning.mjs /absolute/baseline/src/labels/LabelTransitionManager.js
```

The planning check verifies 640 proposals and commits against the baseline before timing. Neither CPU benchmark measures graph rendering FPS. These tools are development-only and are not imported by the application.


The freshness investigation adds `&wheel` to dispatch timed WheelEvents through the real canvas handlers instead of the pose API, and `&recovery` to measure 12 seconds with no further input after each sweep. These events are scripted, not OS input. `&manual&recovery` instead exposes Begin/End buttons for native scrolling and rotation; it runs four source/layout trials and retains the same checkpoint controls. Native input trials are correctness checks, not tightly matched throughput claims. `&off` appends one labels-off control for each layout state. `&diagnose` uses two baseline trials. `&queue` isolates a test-only four-frame submission limit in ABBA order on the candidate source; it is not a product setting. Compare render-submission intervals separately from RAF intervals, since an idle RAF during a queue wait is not a rendered frame.

Samples additionally record clipping, offscreen counts, placement availability, transition/convergence state, and interaction flags. Native input records include event trust and wheel/pointer data. The summary reports canonical cohort coverage separately from visible count and occupied cells; a full label count alone can conceal concentration in a narrow region. Summarize a completed run without overwriting evidence:

```sh
node scripts/performance/safari-labels/summarize.mjs artifacts/safari-labels-run UNIQUE_TAG /absolute/new-summary.json
```


`&capture&diagnose&wheel&recovery` collects up to twelve placement calls taking at least 15 ms per trial, with their complete bounded input/output. Capturing copies these label-only structures **outside normal production**, so exclude capture runs from throughput comparisons. Captures preserve Maps/Sets using `__profileMap`/`__profileSet`. Replay exact captured inputs with:

```sh
node scripts/benchmark-label-placement-replay.mjs BASELINE_MODULE CANDIDATE_MODULE CAPTURE_JSON
node scripts/benchmark-label-placement.mjs BASELINE_MODULE CANDIDATE_MODULE
```

The first checks exact resolution outputs and alternates repeated CPU measurements; the second also checks 500 seeded placement fields. Neither is a graph-FPS benchmark. Native Safari replay results must be reported separately from Node/V8 timings.


For a native stopped-layout before/after check, add `&manual&recovery&stoppedOnly`. Add `&candidateOnly` for a candidate correctness check and `&keep` to retain its final SVG field for visual inspection after measurements finish. Use an equal zoom-in/zoom-out round trip followed by a drag; verify the final recorded camera poses match before comparing coverage. The collector normally turns labels off at completion to leave no continuing GPU workload.

## Fully laid-out, stopped-network controls

For a labels-on/off investigation on the **current implementation**, freeze that implementation on both sides:

```sh
node scripts/performance/safari-labels/serve.mjs src artifacts/NEW_SETTLED_RUN 5195
```

Open `/scripts/performance/safari-labels/stopped.html?tag=UNIQUE_TAG&nodes=1000000` on that server in native Safari. This page runs the default GPU layout through its complete cooling cycle, with `autoStopAtAlphaMin: true`. It waits for the actual stopping threshold and drains submitted work before enabling measurement. Check the final scene visually. The prepared report records the temperature, epoch history, camera and layout settings. Positions remain unchanged across all trials; no graph positions are copied to CPU buffers for a checkpoint.

The first button runs three balanced repetitions of labels off, normal labels, and normal label calculations/DOM updates with the SVG layer hidden. Each trial resets only camera/labels, warms up, follows four 3-second wheel-handler zoom legs, rotates out/back over 4 seconds, then recovers for 6 seconds. Rotation uses the camera API; wheel events are scripted, not native trackpad events. Render submissions and RAF intervals are not presentation FPS. Hidden-label coverage is a count of would-be entries, not painted text.

The second button runs separate, detailed component controls in forward/reverse order: normal, hidden SVG, hidden SVG with DOM writes bypassed, hidden SVG with target refresh bypassed, labels off, and labels off with serial GPU candidate reductions capped at 10 Hz. The latter is a component diagnostic, not an exactly rate-matched substitute for normal selection (balanced policy permits 15 Hz). Bypassing target refresh changes the selected cohort and may reduce coverage. **None of these diagnostic removals is an accepted application optimization.** Keep detailed timings separate from the first lightly instrumented comparison.

Both batches validate that layout epochs never advance, the temperature remains at its stopping threshold, asynchronous work completes, and no runtime/readback errors are captured. The summarizer refuses incomplete or invalid batches and refuses to overwrite an existing output:

```sh
node scripts/performance/safari-labels/summarize-stopped.mjs artifacts/NEW_SETTLED_RUN UNIQUE_TAG /absolute/new-summary.json
```

Keep the page open to reuse the same settled network for the second batch. Starting the page again creates and cools a new network. Do not combine independently initialized scenes as though their GPU timings were matched.

## Fixed-count overlay controls

Keep that same fully cooled `stopped.html` page open. To add the fixed-count control without reloading the prepared scene, use its native Safari Web Inspector console:

```js
import('/scripts/performance/safari-labels/fixed-overlay.js').then(module => module.install())
```

Close Web Inspector before clicking **Run fixed 120-label overlay controls**. This profiling-only driver clones the settled 120-text group, disables normal labels, and runs eight conditions forward/reverse: hidden, stationary, individual text transforms, shared group transform, CSS layer hints, no backdrop blur, graph draws suppressed, and suppressed/hidden graph. Exactly the same texts/styles/identities are used throughout. It restores normal graph rendering and labels in `finally`.

The synthetic common translation isolates movement/invalidation cost; it does not follow the actual graph nodes and must never become product behavior. Frozen/blank controls deliberately submit no graph draws. Compare RAF cadence across all controls, and graph-submission cadence only across live-graph controls. Neither is presentation FPS. Summarize completed runs with the emitted unique tag:

```sh
node scripts/performance/safari-labels/summarize-fixed-overlay.mjs artifacts/NEW_SETTLED_RUN fixed120-TIMESTAMP /absolute/new-summary.json
```

The summarizer validates all 16 reports, fixed count, unchanged epoch/alpha, identical final pose, forward/reverse order and captured errors; it hashes the evidence and refuses to overwrite the output. If the module was added after server startup, archive its exact measured version separately in the artifact directory, since the startup harness snapshot predates it.

## Actual-camera cohort and independent CPU/DOM experiments

`motion-cohort.js` adds a real-camera follow-up on an already cooled `stopped.html` page:

```js
import('/scripts/performance/safari-labels/motion-cohort.js').then(module => module.install())
```

Close Inspector before clicking its button. Twelve balanced trials compare labels off, normal labels, and an identical fixed 120-label cohort visible/hidden. The fixed cohort uses only world positions already present in the bounded label cache and projects them after each graph render. Font/outline styles and screen offsets are fixed; current-camera clipping is retained. Its stable membership can thin or overlap during motion, so it is a diagnostic control, not an acceptable replacement policy. No graph-position buffers are uploaded. The trajectory is four 3-second wheel zoom legs plus four seconds of camera-API rotation and six seconds of recovery.

Prepare each independent candidate from the same frozen baseline, outside production:

```sh
node scripts/performance/safari-labels/prepare-candidate.mjs artifacts/RUN/source-before artifacts/RUN/audit-array-src audit-array
node scripts/performance/safari-labels/prepare-candidate.mjs artifacts/RUN/source-before artifacts/RUN/audit-bitmap-src audit-bitmap
node scripts/performance/safari-labels/prepare-candidate.mjs artifacts/RUN/source-before artifacts/RUN/svg-src svg
```

The collision experiments replace only the retained-conflict audit's pair enumeration. Both preserve original pair order and exact narrow-phase checks. The SVG candidate preserves all metadata values and changes only redundant write suppression. These source snapshots do not become production changes by being generated.

Run exact-input checks separately from browser throughput measurements:

```sh
node scripts/benchmark-label-conflicts.mjs artifacts/RUN/source-before/labels/LabelSystem.js artifacts/RUN/audit-bitmap-src/labels/LabelSystem.js
node scripts/benchmark-svg-metadata.mjs artifacts/RUN/source-before/labels/SvgLabelRenderer.js artifacts/RUN/svg-src/labels/SvgLabelRenderer.js
```

On the cooled native Safari page, install one control at a time through Inspector, then close Inspector before running it:

```js
import('/scripts/performance/safari-labels/audit-experiment.js').then(module => module.install('/artifacts/RUN/audit-array-src/labels/LabelSystem.js'))
import('/scripts/performance/safari-labels/audit-replay.js').then(module => module.install('/artifacts/RUN/audit-bitmap-src/labels/LabelSystem.js', '/artifacts/RUN/audit-TAG-capture.json'))
import('/scripts/performance/safari-labels/audit-compare.js').then(module => module.install('/artifacts/RUN/audit-bitmap-src/labels/LabelSystem.js'))
import('/scripts/performance/safari-labels/svg-compare.js').then(module => module.install('/artifacts/RUN/svg-src/labels/SvgLabelRenderer.js'))
```

Capture/replay checks compare full conflict evidence, reflow, forced sets and deadlines on identical inputs; capture runs are excluded from throughput claims. Whole-scene comparisons run five trials per side in alternating/reversed pair order. They switch only the named methods on the same instance, keep the normal label pipeline visible, and restore original methods afterward. For an identical-code ABBA control, pass `{ control: true }` as the second argument to `audit-compare` or `svg-compare`. The SVG driver clears signatures outside timing on both sides so prototype switches cannot reuse another implementation's private caches.

Summarize the completed motion or whole-scene batch with its emitted tag:

```sh
node scripts/performance/safari-labels/summarize-motion.mjs artifacts/RUN TAG /absolute/new-summary.json
```

It validates final camera pose, epoch/alpha, errors and completion, and records individual trials and evidence hashes. Per-phase timing excludes gaps between disjoint zoom legs. CPU scopes and render submissions are separate measurements; neither establishes presentation FPS. Archive modules loaded after server startup alongside the original startup harness snapshot.

## Hierarchical CPU attribution and placement experiment

On an already cooled `stopped.html` scene, load one driver through Safari Inspector, then close Inspector before pressing its button:

```js
import('/scripts/performance/safari-labels/attribution.js').then(m => m.install({ detailed: true }))
import('/scripts/performance/safari-labels/attribution.js').then(m => m.install())
```

The detailed four-trial normal/hidden ABBA diagnostic wraps synchronous label methods and getters. Inclusive scopes overlap; exclusive scopes subtract wrapped descendants. Promise settlement and browser paint are excluded. Wrapping thousands of small methods adds overhead, so use this only for attribution, not headline performance. Exclude the probe's `system.getDiagnostics` root from application CPU conclusions. The plain nine-trial run balances labels off, visible normal labels, and hidden normal labels three times each. Hiding is a diagnostic only; the original mode and visibility are restored afterward.

The isolated placement candidate delays each resident's spring/current-rectangle computation until its target slot is selected. Keep it in a separate source snapshot until measured; it must preserve complete outputs and metrics. Reproduce the November 2 candidate with `node scripts/performance/safari-labels/prepare-candidate.mjs artifacts/RUN/source-before artifacts/RUN/candidate-slot-src placement-selected-spring`. The script asserts exact source matches and refuses overwrites.

```js
import('/scripts/performance/safari-labels/placement-compare.js').then(m => m.install('/artifacts/RUN/candidate-slot-src/labels/LabelPlacementTracker.js', { capture: true }))
import('/scripts/performance/safari-labels/placement-replay.js').then(m => m.install('/artifacts/RUN/candidate-slot-src/labels/LabelPlacementTracker.js', '/artifacts/RUN/placement-inputs.json'))
import('/scripts/performance/safari-labels/placement-compare.js').then(m => m.install('/artifacts/RUN/candidate-slot-src/labels/LabelPlacementTracker.js'))
```

Capture collects up to sixteen calls taking at least 4 ms with complete bounded placement inputs/outputs. Its cloning overhead invalidates it as a throughput trial. Replay checks both implementations against captured outputs, including all metrics, then runs four warmup and 24 measured alternating blocks in native Safari. The ten-trial comparison switches only `placementTracker.resolve` and keeps normal labels visible. `{ control: true }` uses the same method on both sides in ABBA order. Use `summarize-motion.mjs` for complete plain/attribution/comparison batches; placement CPU and P95 are separate from graph-submission cadence. Do not use the one-trial capture with that summary tool.

## Isolated SVG interaction example

Open `/scripts/performance/safari-labels/svg-isolation.html` on the development server. This imports only the production `SvgLabelRenderer` and its text-style helper: no Helios instance, graph, WebGL/WebGPU context, layout, picking, label selection, or collision solver is created. An offscreen 2D canvas is used by the renderer's normal text-measurement cache; it is not a graph layer.

The default is exactly 100 live SVG `text` elements with Helios's 12 CSS-pixel font, 2-pixel outline, numeric IDs, and four selected/highlighted style overrides. Drag/scroll provide manual rotation, pan and zoom; **Play interaction** runs a deterministic 12-second sequence with orbiting, concentration into a small region, expansion and zoom/rotation. Fades last 180 ms, and turnover replaces the cohort over four seconds (25 identities/s at 100 labels). The fixed text-element budget includes fading entries. This synthetic sequence intentionally allows crowding/clipping; it does not claim to emulate the selection algorithm.

**Measure all cases** runs three repetitions of empty, static, moving, turnover, cluster, combined and hidden, in forward/reverse/rotated order. Each trial has 1.5 seconds of warmup, then a 12-second measurement. Empty still prepares the exact combined entries but performs no SVG writes. Hidden runs the complete combined SVG update path with group visibility hidden. Static calls the renderer with unchanged geometry and updates diagnostic metadata. All cases retain the same viewport and styles. Prepare and SVG-call CPU are separate from RAF intervals; none measures asynchronous browser paint duration or displayed FPS. A near-refresh-limit result does not prove rendering is free.

For native Safari evidence, start a frozen-source server:

```sh
node scripts/performance/safari-labels/serve.mjs src artifacts/NEW_SVG_RUN 5198
```

Open `/scripts/performance/safari-labels/svg-isolation.html?save` on that server, keep the entire 1280×720 stage visible, and press **Measure all cases** with Inspector closed. Add `&count=120&cases=empty,combined,hidden` for a focused 120-label repeat. Without `save`, results stay on the page and can be downloaded as JSON. Each saved batch has a unique tag; files refuse overwrites. Hidden/blurred/resized measurements are rejected and retained as invalid evidence, not silently rerun or discarded.

```sh
node scripts/performance/safari-labels/summarize-svg-isolation.mjs artifacts/NEW_SVG_RUN svg-isolation-TIMESTAMP /absolute/new-summary.json
```

The summary checks complete batches, runtime errors, window events, exact DOM counts, unique identities, actual turnover, and geometric concentration/expansion. It reports medians across trials plus individual trials, phase results, and raw-file hashes. The example starts and finishes paused to avoid background animation after testing. Application source and label policies remain unchanged.
