# Safari follow-up: the label count is fixed

Follow-up: the [actual-camera motion and exact-work experiments](safari-label-motion-experiments-2026-11-01.md) test the next routes below, retain only a small SVG metadata saving, and leave collision-search candidates disabled.

The normal label budget is **120**, not one label per node. Increasing the network to one million nodes does not increase that budget. The earlier hidden-SVG experiment established a visibility-dependent cost in the complete pipeline; attributing the whole slowdown to drawing many texts was too broad.

This follow-up ran **16 native Safari trials**, forward then reverse, on the **same fully laid-out million-node graph** used in the [stopped-layout investigation](safari-settled-label-costs-2026-11-01.md). Layout stayed stopped at epoch 2,299 and alpha 0.001. Every visible-overlay trial used exactly the same **120 text elements, identities, content, outlines and styles**. Normal label selection, tracking, membership changes and fades were disabled, and a cloned text group was moved synthetically. No graph-position buffers were changed or copied by the profiler.

## Results

Median of two trials per condition. The principal metric is requestAnimationFrame callback cadence, **not presented FPS**. Each trial follows four 2-second wheel-handler zoom legs and a 4-second camera-API rotation. Movement controls translate the fixed texts together by the same time-dependent displacement; this is a component experiment, not normal node attachment.

| Condition | RAF callbacks/s | P95 callback interval | Mean DOM update time/callback |
| --- | ---: | ---: | ---: |
| Live graph, texts hidden | 60.59 | 18.0 ms | 0.001 ms |
| Live graph, 120 stationary texts | 60.95 | 20.5 ms | 0.002 ms |
| Live graph, 120 individually moved texts | 57.93 | 30.5 ms | 0.226 ms |
| Live graph, one shared text-group transform | 58.51 | 26.5 ms | 0.021 ms |
| Live graph, individually moved texts, CSS layer hints | 57.94 | 27.0 ms | 0.138 ms |
| Live graph, individually moved texts, backdrop blur removed | 58.33 | 28.5 ms | 0.235 ms |
| Frozen graph image, individually moved texts | 64.28 | 19.0 ms | 0.224 ms |
| Blank underlay, individually moved texts | 64.37 | 18.5 ms | 0.191 ms |

Live-graph submission cadence closely tracks the RAF values (60.65/s hidden, 61.01/s stationary, 57.96/s moving). Frozen/blank trials deliberately submit no graph draws. Their roughly 64 callbacks/s are browser callback measurements, not a claim about the display refresh rate.

## What this changes in the diagnosis

- **Text count is not the scaling problem.** Merely displaying the same 120 stationary labels causes no throughput loss in this control. Moving them does add a smaller penalty: about 4.4% below the hidden-text control, with longer slow-end callback intervals. The normal pipeline previously measured about 53.6 render submissions/s on its longer trajectory. Those experiments cannot be subtracted to obtain additive component costs.
- **The cost depends on concurrent work.** Fixed moving labels retain good callback cadence when graph drawing is suppressed. This is consistent with a shared frame budget: bounded label work can push an already busy graph frame past its deadline. It does not establish how that interaction scales with graph size, or prove a particular Safari compositor mechanism.
- **No demonstrated simple CSS fix.** Layer hints (`translateZ(0)`, `will-change: transform`, `isolation: isolate`) yield essentially the same throughput as ordinary movement. Removing backdrop blur gives only a small change and does not restore baseline cadence. Tail intervals vary, so these two-repeat results are not proof of zero possible benefit; they do not justify shipping either intervention.
- **Batching one common transform is insufficient.** It reduces DOM-call time by about 0.20 ms but improves cadence only modestly. Normal 3D zoom/rotation requires different projected displacements for different nodes, so a shared translation is not a general substitute anyway.
- **No evidence that SVG forces all million nodes to be redrawn again.** These controls observe callback/submission timing, not internal WebKit paint or compositor traces. Frozen versus blank underlays perform similarly, which weakens the hypothesis that a complex static graph image under the labels is itself the major cause.

The relevant work is (a) GPU selection among the network's nodes, (b) bounded CPU placement/conflict and membership logic, and (c) browser updates/rendering for the small displayed cohort. Only the first directly scans the full graph. Earlier component controls kept selection-only cadence near baseline; they do not prove it is free in every combined workload. With layout stopped, the detailed normal trials made just two sparse position readbacks per 16-second motion interval, not a per-frame million-position transfer.

The next focused route is reducing **exact placement/conflict work and unnecessary updates**, followed by a same-motion replay separating steady-cohort movement from replacement/fade activity. Prior detailed measurements found about 3.7 ms of inclusive label CPU per callback, with occasional larger placement spikes. Preserve output decisions and measure the normal visible pipeline after each optimization. A full GPU text backend or WebAssembly migration is not justified as the immediate remedy by these controls. Adaptive refresh remains a later option, with current-camera anchoring preserved.

## Validation and reproduction

All 16 trials completed with exactly 120 cloned text elements, identical final camera poses, unchanged layout epoch/alpha, and zero captured runtime/GPU errors. The native Safari window was visually checked afterward: the normal label system and graph rendering were restored, with layout still stopped. No production source changed.

The [machine-readable summary](safari-fixed-label-count-2026-11-01.json) includes per-trial metrics, source hashes and raw-file hashes. Raw evidence is under `artifacts/safari-settled-labels-2026-11-01/fixed120-1793577620424-*`. The driver is [fixed-overlay.js](../scripts/performance/safari-labels/fixed-overlay.js); reproduction steps are in the [profiling README](../scripts/performance/safari-labels/README.md#fixed-count-overlay-controls). Syntax checks and the native batch validate the profiling addition; the application regression suite was not rerun because production source is unchanged.
