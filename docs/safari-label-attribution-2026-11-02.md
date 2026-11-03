# Safari label cost attribution and deferred-placement experiment

This continues the [November 1 label-motion experiments](safari-label-motion-experiments-2026-11-01.md), starting from the accepted SVG metadata optimization. No application source changes were accepted in this experiment. The deferred-placement candidate remains isolated because its complete-scene comparison did not improve interaction.

## Workload and measurement limits

A fresh native Safari 26.6.2 WebGPU scene with 1,000,000 nodes and 2,000,000 edges completed its normal GPU layout cooling cycle. All trials used that same stopped scene at epoch 2,299 and alpha 0.001, with the same initial/final camera pose, a 1280×720 CSS viewport, DPR 2, and the existing 120-label budget. Positions stayed on the GPU. This is not a random-initialization workload.

Each trajectory uses four three-second wheel-handler zoom legs (base → base/4 → base → base/8 → base), four seconds of camera-API rotation out/back, and six seconds of recovery. Warmup is outside timing. Inspector is closed during measurement. Render submissions/s and RAF intervals are not displayed FPS. These results concern this machine and stopped layout; they do not establish gains for other sizes, backends, or running layout.

The frozen baseline and current production source both hash to `22b83e7d48d69216b8d9ad2a561f8a6e2cd2f15f859f709d9f1296c3af64c662`. The candidate changes only `LabelPlacementTracker.resolve`; all other code is identical. Existing earlier changes in the working tree were preserved.

## Synchronous label CPU attribution

Four normal/hidden ABBA trials wrapped synchronous methods/getters across the label system, transition manager, placement tracker, observer, renderer, host, and diagnostics. Exclusive time subtracts wrapped descendants; inclusive times overlap and must not be summed. The profiler's own `system.getDiagnostics` roots are excluded below. Promise settlement, browser paint and GPU time are not CPU scopes. Instrumentation overhead is included, especially for frequently called small methods; this diagnostic is separate from the lightly instrumented throughput comparisons.

Median exclusive CPU totals across the four 16-second motion windows:

| Scope | CPU total | Largest individual inclusive call |
| --- | ---: | ---: |
| Retained-conflict audit | 576 ms | 6 ms |
| Placement resolution | 563 ms | 31 ms |
| Membership planning | 508.5 ms | 7 ms |
| Per-label SVG update | 249.5 ms | 2 ms |
| Observation preparation | 200 ms | 2 ms |
| Displayed-state getter | 117.5 ms | 1 ms |
| Text measurement lookup | 114 ms | 1 ms |

The full `onAfterRender` callback averaged 3.67–3.99 ms in these instrumented trials, with P95 8–10 ms and maximum 23–40 ms. This localizes meaningful bounded-label CPU work and occasional placement spikes. It does not mean that drawing a million labels is the problem, nor assign the entire visible-label frame penalty to placement.

## Deferred spring/rectangle computation: not accepted

Resident slot selection consults destination rectangles. The candidate therefore calculates the spring and transient rectangle only after choosing the slot, rather than for every offered slot. Slot order, collision checks, animation formulas, elapsed time, policies, and outputs remain unchanged. It introduces no graph-sized scan/copy, GPU upload, or manually maintained application buffer.

Correctness checks:

- All 68 existing transition/placement unit tests pass against the isolated candidate.
- 500 seeded placement fixtures have exact complete outputs, including all metrics.
- Sixteen captured slow Safari placement calls replay exactly in native Safari against both baseline and candidate, including their recorded outputs. Capture cloning occurs only in the diagnostic and is excluded from throughput evidence.

After four warmup blocks, 24 alternating native Safari replay blocks gave a median **114.5 → 112.0 ms per 16-call batch**, about 2.2% lower. Separate Node/V8 replay is mixed, with a median per-case ratio improvement of about 1.1%; those are not Safari frame timings.

Five complete-scene trials per side used alternating/reversed before/after pairs:

| Metric, median across trials | Baseline | Candidate |
| --- | ---: | ---: |
| Render submissions/s | 52.07 | 50.43 |
| P95 submission interval | 35 ms | 35 ms |
| Placement CPU per call | 1.718 ms | 1.466 ms |
| P95 placement call | 4 ms | 5 ms |
| Mean in-view labels during motion | 75.1 | 77.4 |
| Final visible labels | 120 | 120 |
| Final canonical agreement | 100% | 100% |
| Final retained conflicts | 0 | 0 |

Four of five adjacent pairs were slower in submission cadence: −2.73%, +1.79%, −10.82%, −7.30%, −1.80%. Placement call CPU also increased by approximately 4% in two pairs. These are observed differences, not proof that this small code change caused every slowdown; an identical-code control was not repeated for this rejected candidate. Dynamic label inputs depend on timing, so live per-call averages are less controlled than exact-input replay.

**Decision:** retain the experiment and its evidence, but do not enable it. It did not establish useful interaction gains, and the unchanged 35 ms P95 does not address the stutter. No label hiding, adaptive throttling, feature removal, WebAssembly migration, or application buffer changes were introduced.

## Visible text versus normal hidden-label computation

Nine lightly instrumented baseline trials balanced labels off, normal visible labels, and normal labels with only the SVG group's visibility hidden, three times each. Hidden mode keeps selection, tracking, membership, placement, and DOM updates enabled. It is a diagnostic control, not a product policy.

| Condition | Submissions/s | P95 interval | Mean geometrically in-view labels during motion |
| --- | ---: | ---: | ---: |
| Labels off | 59.77 | 20 ms | 0 |
| Normal visible labels | 51.44 | 34 ms | 73.60 |
| Normal computation with hidden SVG | 59.67 | 22 ms | 74.85 |

The hidden row counts would-be visible entries, not painted text. All normal/hidden trials recovered to 120 geometrically visible entries, complete final canonical agreement, and zero retained conflicts. Graph positions and final camera pose remained identical.

This points to a substantial **visibility-dependent browser cost** in this settled workload. It does not isolate paint from compositing, prove that CPU work is free, or quantify GPU-to-CPU copy bandwidth. Both controls approach a roughly 60/s cadence ceiling, and their costs are not additive. A text rendering experiment is better justified by this result than assuming a WebAssembly rewrite will remove the slowdown.

## Follow-up: isolated SVG controls

The subsequent [SVG-only investigation](safari-svg-isolation-2026-11-02.md) completed 30 clean native Safari trials with 100/120 labels, including movement, turnover, fades, concentration, expansion and clipping. Combined visible motion had no sustained cadence penalty relative to hidden/empty controls. This narrows the interpretation of the visibility-dependent result above: it does not establish intrinsically slow SVG text rendering. Investigate the interaction between the graph, label updates and browser scheduling/compositing before prioritizing a renderer replacement.

## Architectural candidate, still unproven

The remaining architectural candidate is a GPU text overlay that samples the same GPU position/interpolation/camera sources as nodes. It would need an isolated comparison before adoption and parity for fonts, outlines, multiline text, priorities, hover, colors/filters, clipping, WebGL, and vector export. Existing browser-layer hints, backdrop-blur removal, and conflict broad-phase experiments already failed to demonstrate useful gains and should not be presented as new fixes.

A WebAssembly rewrite of the bounded placement code would not itself eliminate browser SVG rendering or asynchronous GPU queue delay. There is no demonstrated large-network gain from such a rewrite in this investigation.

## Validation, source preservation, and evidence

All **1,023 unit tests** pass, including two new tests for nested CPU attribution, getter handling, exception/promise identity and exact property-descriptor restoration. The library build and syntax checks for the six new/changed profiler drivers pass. Regenerating the candidate with `prepare-candidate.mjs` produces a byte-identical source tree. Current `src/` remains byte-identical to the frozen baseline. There is no new production change requiring a new backend feature-parity claim; the full browser matrix was not rerun for this rejected candidate.

All 23 non-capture native trials completed with unchanged epoch/alpha, identical final pose, no captured JavaScript/GPU errors, and no pending instrumented asynchronous work. The capture trial and exact native replay also completed. No new running-layout or smaller-network speed claim is made, because the candidate already failed the primary stopped-1M acceptance check.

The [machine-readable report](safari-label-attribution-2026-11-02.json) retains individual trial summaries, CPU attribution, exact-input replay, source hashes and evidence hashes. Raw files, frozen source trees, fixtures, candidate generation patch and validation logs are under `artifacts/safari-label-attribution-2026-11-02/`. `harness-final/` archives the modules added after the server's startup snapshot. The [profiling README](../scripts/performance/safari-labels/README.md#hierarchical-cpu-attribution-and-placement-experiment) documents capture, replay, comparison and reproduction.

Tags: `attribution-cpu-1793654029377`, `placement-capture-1793654427077`, `placement-replay-1793654500718`, `placement-compare-1793654541551`, and `attribution-plain-1793654857814`.
