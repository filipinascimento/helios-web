# Safari label motion: exact-work experiments

This follows the [fixed 120-label investigation](safari-fixed-label-count-2026-11-01.md). The budget is still 120 labels. A fresh million-node scene was allowed to finish its normal GPU layout cooling cycle before measurement; this is not the random initialization or a short warmup. Layout remained stopped at epoch 2,299 and alpha 0.001 throughout all million-node comparisons.

## Protocol

Native Safari 26.6.2, WebGPU, 1280×720 CSS viewport, device pixel ratio 2. The Inspector was closed and the profiling window visible during timing. Each trial follows four three-second wheel-handler zoom legs (base → base/4 → base → base/8 → base), four seconds of camera-API rotation out/back, then six seconds of recovery. These are scripted inputs, not native trackpad gestures. Each before/after comparison uses the same unchanged graph positions and starting camera pose. Candidate warmup and cache reset happen outside timing.

Report medians across trials, not pooled frame samples. Render submissions/s and RAF intervals are **not displayed FPS**. CPU scopes measure JavaScript calls and exclude later browser paint/GPU work. Their costs are not additive with the control conditions. This is one machine and one naturally cooled graph per size; it does not establish universal gains or running-layout performance.

## Actual-camera fixed-cohort control

Three trials per condition, in a balanced 12-trial sequence. The fixed control copies only the existing 120-entry label position cache once, keeps the same text/style/identity/offsets, and reprojects after every graph render using the current camera. It does not upload graph buffers. Stable membership can leave fewer labels in view or permit overlap, so this is a diagnostic, not a proposed product policy.

| Condition | Submissions/s | P95 interval | Mean in-view labels during motion |
| --- | ---: | ---: | ---: |
| Labels off | 59.90 | 20 ms | 0 |
| Fixed cohort, visible | 58.27 | 30 ms | 91.25 |
| Normal complete pipeline | 52.48 | 34 ms | 75.65 |
| Fixed cohort, hidden | 59.92 | 26 ms | 91.31 |

The hidden row's in-view count is geometric: its SVG group remains hidden and draws no visible text. Normal processing costs more than merely moving the fixed cohort, even though the fixed visible control has more labels in view on average. The control omits several operations together: candidate selection, placement, membership/fades, and ordinary renderer bookkeeping. It cannot assign the difference to a single operation. Current-camera attachment error in the fixed control remained at or below 0.001 CSS pixels (metadata rounding). All visible modes recovered to 120 labels.

## Collision audit: leave experimental

Two exact broad-phase candidates sort the bounded resident rectangles by horizontal extent, then apply the existing conflict predicate and preserve original pair-processing order. One stores sorted pair arrays; the other uses a small label-count-sized bitmap. Neither scans or updates graph buffers.

Both passed 600 exhaustive pair-oracle cases and 960 stateful audit steps. Both also reproduced all 78 actual Safari audit calls exactly, including forced replacements, conflict evidence, reflow and deadlines. An initial replay suggested a gain (0.423 → 0.321 ms/call); the subsequent warm bitmap replay was flat at 0.321 → 0.321 ms/call. Synthetic Node timings also mixed improvements and regressions, including a 15.6% dense-120 regression for the array version and 2.7% for the bitmap version. Node timings are not Safari performance.

The five-per-side whole-scene bitmap comparison gave **52.24 → 52.39 submissions/s**, while P95 went **34 → 35 ms**. Audit CPU fell in these live trials, but that did not establish a useful interaction improvement. Neither collision candidate is enabled in production.

## SVG metadata: a small independent saving

The SVG candidate starts from the original baseline, not from the collision experiment. It updates each diagnostic/anchor/offset attribute only when that attribute's formatted value changes. Previously, a changing tick timestamp rewrote all 36 diagnostics; a moving anchor rewrote both unchanged offsets too. Text, transforms, styles, opacity, identities, and all diagnostic values remain available with the same formatting.

An exact mock-DOM oracle compared 400 changing frames, including text/style changes and identity churn. In a separate 120-frame steady control, diagnostic writes fell from 4,320 to 120; one moving label's counted attributes fell from 600 to 360. Real workloads change more diagnostic fields, so these are illustrative write counts, not promised per-frame totals.

Five trials per side on the million-node scene:

| Metric | Before | Candidate |
| --- | ---: | ---: |
| Render submissions/s | 51.92 | 52.76 |
| P95 submission interval | 34 ms | 34 ms |
| SVG render call CPU | 0.378 ms | 0.306 ms |
| Diagnostic call CPU | 0.048 ms | 0.035 ms |
| Mean visible labels during motion | 73.95 | 74.10 |

This is about 19% less CPU in the measured SVG render call, but only a 1.6% cadence difference and **no P95 improvement**. It is not a solution to the remaining Safari stutter. A separate identical-code ABBA control was flat (51.99 → 51.95 submissions/s); its P95 varied 35 → 36 ms. Do not subtract this control as a calibration correction.

The independent 100k-node graph cooled normally to epoch 2,300 and alpha 0.001. Its five-per-side results were **60.57 → 61.46 submissions/s**, P95 **22 → 21 ms**, SVG render CPU **0.526 → 0.430 ms** (18.4% lower), and diagnostic CPU **0.055 → 0.045 ms**. Both sides recovered to 120 visible labels, complete agreement with the final canonical target, and zero retained conflicts. The same recovery checks passed in every normal 1M trial.

Whole-scene cadence remains noisy: three of five adjacent 1M pairs were slightly slower with the candidate (−0.12%, −0.29%, −0.98%), and two of five 100k pairs were slightly slower (−0.16%, −0.10%). The median differences do not establish a reliable overall speedup, much less improvement in every case. The stronger evidence is exact output preservation, fewer DOM writes, and lower SVG render-call CPU in all ten pairs (11.8–26.2% reductions).

**Decision:** retain only the small SVG metadata optimization. It adds no graph-sized scan/copy, GPU buffer upload, caller-managed update, adaptive throttling, or label hiding. The production file differs from the measured candidate only by indentation cleanup. Collision candidates remain isolated in the development harness. Larger gains require a separate experiment; this change does not resolve the main Safari frame-time penalty.

## Application validation

All 1,021 unit tests passed, including two new regressions for diagnostic values and independent anchor/offset updates. The production library build and syntax checks for 19 profiler/benchmark files passed. The exact 400-frame SVG oracle also passed against the final production file.

- Headless Chromium/WebGL: 8/10 passed. The two selected-only checks failed to clear the last label within two seconds after restarting layout (2D and 3D, `labels-selected-only.spec.js:56`). Against the frozen original source, the same failure reproduced in 3D; 2D passed. Three additional isolated 2D repeats passed on each side. This establishes a pre-existing 3D clearing problem and a non-reproduced initial 2D failure; the passing repeats do not erase the failed suite result. Neither test was weakened or skipped.
- Headed Chromium/WebGL: 12/12 passed, including both selected-only checks, filter/color changes, multiline text, selection/highlight priority, automatic turnover/quiescence, label export, density and AO.
- Headed WebGPU project: 19/19 passed (including the two explicit WebGL filter fixtures). Checks cover filters/colors, multiline text, selection/highlight priority, selected-only behavior, motion/quiescence, density, AO, label export, and attachment during layout/window/panel movement. The attachment audits compared 120,135 3D anchors and 91,645 2D anchors; maximum error was below 0.00071 CSS pixels with no violations or unsafe rendered anchors.

Native Safari's completed 46 motion/comparison trials captured no runtime/GPU errors and retained their initial epoch, alpha and final camera pose. A final visual check showed normal automatic labels on the cooled million-node scene with the candidate active. The native performance comparison covers stopped layouts; the separate browser attachment tests exercise running layouts but are not running-layout speed benchmarks. This small SVG-only change was checked with focused browser suites, not the entire repository E2E matrix.

## Evidence and reproduction

The [machine-readable report](safari-label-motion-experiments-2026-11-01.json) includes all trial summaries, candidate/source hashes and raw-evidence hashes. Raw reports, frozen source trees, candidates, exact-input fixtures and validation logs live under `artifacts/safari-label-motion-2026-11-01/`. The profiling [README](../scripts/performance/safari-labels/README.md#actual-camera-cohort-and-independent-cpudom-experiments) documents candidate generation and native Safari execution. The independent candidates can be regenerated without changing production source.

Tags: `motion120-1793580884186` (actual-camera controls), `audit-1793581369680` (capture/array replay), `audit-replay-1793581535325` (bitmap replay), `audit-compare-1793581604264` (whole-scene collision comparison), `svg-compare-1793581912887` (1M SVG), `svg-control-1793582236238` (identical SVG), and `svg-compare-1793582582853` (100k SVG).

The initial fully crowded 480-label stateful stress attempt was interrupted without a result; it is not counted as passing. The completed stateful matrix is bounded by the actual 120-label budget, while pair-oracle cases still include 480 labels. An initial summary's per-phase cadence spanned gaps between disjoint zoom legs; corrected summaries exclude those gaps. Headline whole-motion results were unaffected. Both issues are preserved in `invalid-attempts.json`.
