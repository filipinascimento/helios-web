# Safari labels on a fully laid-out, stopped million-node network

The label budget is fixed at **120**, independent of network size. The initial visibility control below establishes a visibility-dependent slowdown in the complete label pipeline; it does **not** establish that drawing 120 text labels alone is the dominant bottleneck. The [fixed-count follow-up](safari-fixed-label-count-2026-11-01.md) holds exactly the same 120 texts/styles/identities throughout: stationary labels preserve cadence, moving them adds a smaller penalty, and neither CSS layer isolation nor removing backdrop blur restores baseline cadence. The original attribution to intrinsic SVG text rendering was too broad. Label CPU work, replacement activity and browser rendering must be considered together; a GPU text rewrite is not yet justified as the first fix.

This investigation changes the starting condition from the earlier [freshness/coverage comparison](safari-label-freshness-and-coverage-2026-11-01.md). That benchmark warmed layout for eight seconds. Here the default GPU force layout ran for **161.32 seconds and 2,299 complete epochs**, reached **alpha 0.001**, and stopped automatically at its normal minimum. The final laid-out scene was inspected in native Safari before measurement. Every trial then used those same unchanged GPU positions. No production optimization was added in this investigation.

## Main comparison

Native Safari 26.6.2, WebGPU, 1M nodes and 2M edges, default 3D demo, 120-label budget, 1280×720 CSS viewport, DPR 2. The graph retains nodes, edges, colors, outlines, and the usual demo panels. The graph remains stopped throughout.

Three balanced repetitions per condition; median of each trial's values:

| Condition | Render submissions/s | P95 render interval |
| --- | ---: | ---: |
| Labels off | 60.65 | 19 ms |
| Normal visible labels | 53.61 | 34 ms |
| Same label work and DOM updates, SVG text hidden | 60.11 | 21 ms |

Normal labels reduce submission cadence by **11.6%** and increase the slow-end interval by **79%** in this scene. Hiding only the SVG label group is a diagnostic control, not a proposed product behavior. It leaves roughly 0.5 submissions/s of the original approximately 7/s gap. That is strong evidence for prioritizing the visible-text rendering path. It is not an exact additive attribution of milliseconds to individual browser subsystems.

All three normal runs recover all 120 labels. During motion, the median trial-average would-be visible count is 80.4 with normal labels and 79.2 with hidden text. Thus the hidden condition did not gain speed by substantially shrinking the computed label cohort. Hidden-condition counts describe entries that would be visible, not actually painted text.

The penalty is especially clear while zooming out and rotating:

| Motion phase | Labels off p95 | Normal labels p95 | Hidden text p95 |
| --- | ---: | ---: | ---: |
| Zoom in | 20 ms | 26 ms | 22 ms |
| Zoom out | 19 ms | 38 ms | 21 ms |
| Rotate | 18 ms | 34 ms | 19 ms |

These are render-submission intervals, not measurements of presented frames. Three repeats on one scene/browser/machine establish a useful diagnostic direction, not universal percentages for every viewport or graph.

## Why the labels cost time

The graph renderer can reuse GPU geometry when layout is stopped. Camera motion still changes every label's screen position. The current [SVG renderer](../src/labels/SvgLabelRenderer.js) updates individual text transforms, geometry attributes, and fade opacity; outlined text must then be rendered and composited by the browser. The JavaScript duration of setting attributes does not include all of that subsequent browser work.

The hidden-text control identifies a strong interaction with SVG visibility in the complete pipeline; it does **not** distinguish text rasterization, invalidation/layout, and compositing internally or measure the standalone cost of a fixed cohort. WebKit's [SVG transform discussion](https://bugs.webkit.org/show_bug.cgi?id=249141) and [rendering implementation](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/rendering/RenderLayerModelObject.cpp) document why SVG text transforms have historically had special layout/painting behavior. They are mechanism context, not proof that a particular historical bug or current-main code path is responsible in the installed Safari build.

Two separately instrumented normal-label trials show the following amortized JavaScript costs per label callback:

| Scope | Mean across the two trials |
| --- | ---: |
| Inclusive label CPU, including asynchronous candidate finalization | 3.72 ms |
| Retained conflict audit | 0.71 ms |
| Placement solver | 0.61 ms |
| Membership planning | 0.41 ms |
| SVG DOM update calls | 0.40 ms |
| Tracking observation work | 0.27 ms |
| Candidate finalization | 0.21 ms |

Scopes overlap and must not be summed as disjoint components. Hidden text retains **3.67 ms** of label CPU per callback yet restores cadence to approximately 60/s. This shows that label computation alone can fit the frame budget in that control, but does not show it is irrelevant when combined with browser rendering. There are still occasional CPU spikes: one placement call reached 24 ms and a label callback reached 29 ms. Exact placement/conflict optimizations remain worthwhile for those spikes.

## GPU selection and position readbacks

With layout stopped, displayed labels mainly reuse cached world positions and project them through the current camera. Each normal detailed trial made only **two sparse position readbacks** during the 16-second motion window: 192 bytes/request in one trial and 72 bytes/request in the other. There was no million-node position transfer or per-frame full-position readback. Those few requests took about 195–240 ms to complete, including queued GPU/browser work; that is asynchronous latency, not CPU blocking time or transfer-bandwidth cost.

Camera-dependent candidate selection still reads a bounded result from a GPU scan. Normal labels completed 55/58 candidate maps during the motion window, with mean map completion around **211 ms**. Hidden text completed 83/75, averaging **133 ms**, despite similar label JavaScript cost. This suggests the visible rendering path also affects how quickly new candidates become usable; it is not a pure shader-time measurement. Safari exposed no timestamp-query feature in this device.

Additional detailed controls ran in forward/reverse order:

| Diagnostic condition | Render submissions/s | P95 interval | Label CPU/callback |
| --- | ---: | ---: | ---: |
| Normal labels | 52.84 | 34.5 ms | 3.72 ms |
| Hidden text, all label work retained | 60.39 | 20.5 ms | 3.67 ms |
| Hidden text, SVG DOM writes also bypassed | 60.53 | 20.5 ms | 3.77 ms |
| Hidden text, candidate refresh bypassed | 60.40 | 20.0 ms | 2.69 ms |
| Labels off | 60.63 | 20.0 ms | 0.16 ms |
| Labels off, GPU candidate reduction/decoding only | 60.66 | 19.5 ms | 0.19 ms |

The candidate-only control issued 124/121 searches, approximately 7.6/s, while preserving approximately 60/s rendering. It is capped at 10 Hz rather than the normal balanced policy's nominal 15 Hz, but its *observed* search rate exceeds both normal visible and hidden-label trials. It supports treating GPU scanning as secondary for this observed cadence loss; it does not prove selection is free under other geometry/settings. Its CPU column covers the labels-off callback, not all reducer/decoder work.

Bypassing candidate refresh changes semantics and recovers only 115 labels, so it is not acceptable as a product optimization. Bypassing DOM writes does not establish a separate total-CPU saving: differing cohorts/placement work and timing noise remain. These controls are kept separate from the lightly instrumented headline comparison.

## Prioritized routes

Updated after the [fixed-count controls](safari-fixed-label-count-2026-11-01.md): the simple CSS-isolation and blur hypotheses did not explain the throughput loss. The controls do not justify implementing either change.

1. **Reduce exact CPU conflict/placement work and redundant updates first.** Broad-phase collision filtering and reuse within one placement transaction can target the approximately 0.7/0.6 ms average scopes and occasional long placement calls. Preserve decisions in same-input replay. Evaluate the actual visible-label pipeline after each change; the same CPU work has a different frame-budget impact when browser rendering is also active. Avoid unnecessary text/style/geometry invalidations, while preserving current-camera attachment, fractional-position quality, and exports.

2. **Isolate replacement/fade activity from steady-cohort movement.** Replay the same projected cohort with the same individual node motions before changing selection frequency or implementing a different text renderer. The fixed-count follow-up moves all texts together for a component control; it cannot measure the cost of normal cohort churn or prove that these costs are additive. Selected/highlighted priority and coverage must remain unchanged.

3. **Consider cached text textures only if moving-label rendering remains material after those checks.** Rasterize shaped text and outlines into a bounded cache when content/style changes, then draw cached text during camera motion. Anchor each label to existing GPU node positions and camera; evaluate fades from timestamps on the GPU, avoiding per-frame CPU position-buffer uploads. Membership/style changes still require automatic bounded metadata/cache updates. Retain SVG generation for vector export and validate fonts, outlines, multiline labels, hover/selection priority, filtering, high-DPI quality, and graph composition. This backend has not been implemented or proven faster; the hidden-text result is not its achievable speedup.

Adaptive membership refresh remains a later experiment. Keeping current labels attached every frame while selecting replacements less often does not by itself remove SVG movement cost. Hiding labels during rotation is unnecessary as the first intervention. WebAssembly would target bounded JavaScript computation; these controls do not establish that an implementation-language change would improve whole-scene cadence.

## Reproduction and validation

- Nine lightly instrumented trials and twelve detailed controls completed without captured runtime/GPU/readback errors or pending measured asynchronous work.
- All 21 trials retained epoch 2,299 and alpha 0.001, and ended at the identical camera pose.
- Full source hash on both frozen sides: `93b63e585b2e2de4885a77268880d782cb111c95a69494edc160b80dfc467bc2`.
- JavaScript syntax checks passed for the new driver and summarizer. Production source is unchanged, so the existing application/browser regression matrix was not rerun for these profiling-only additions.

The [machine-readable results](safari-settled-label-costs-2026-11-01.json) retain individual trial statistics, phases, completion checks, settings, and raw-file hashes. Raw reports, prepared-layout history, frozen source, and the driver snapshot are under `artifacts/safari-settled-labels-2026-11-01/`. Follow the [settled-network harness instructions](../scripts/performance/safari-labels/README.md#fully-laid-out-stopped-network-controls).

The trajectory is four three-second exponential zoom legs (base → base/4 → base → base/8 → base), using scripted wheel events through the canvas handlers, then four seconds of camera-API rotation out/back and six seconds of recovery. It is not native trackpad latency measurement. Warmup, cooling, reset and post-trial collection are excluded. Keep the prepared page open to reuse the same scene; reloading generates and cools a new graph.
