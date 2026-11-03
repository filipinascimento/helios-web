# SVG-only interaction at a fixed label budget

The standalone [SVG example](../scripts/performance/safari-labels/svg-isolation.html) imports the production `SvgLabelRenderer` and its style helper, without constructing Helios, a graph, GPU layout, WebGL/WebGPU context, label selection, or the collision solver. It uses the existing offscreen Canvas2D text-metrics cache. Application source and label policies are unchanged.

The default is 100 SVG text elements, each with a tspan, the same system font family, 12 CSS-pixel base size, 2-pixel outline, and numeric IDs as the demo. Two selected and two highlighted labels use the existing style overrides. The stage is 1280×720 CSS pixels; native Safari measurements use DPR 2. The script updates each text's transform and metadata through the actual renderer, including creation/removal when identity changes.

A deterministic 12-second sequence covers orbiting, concentration into a small region on one side, expansion, and zoom/rotation with viewport clipping. Turnover replaces the cohort over four seconds, with 180 ms fades before and after identity changes: 25 replacements/s for 100 labels, or 30/s for 120 labels. The text-element count stays fixed, including fades. Crowding is intentional; this example does not reproduce Helios's collision or selection decisions.

Controls are empty (same entry preparation, no SVG writes), static, moving, turnover, cluster/expand, combined, and combined with SVG hidden. Hidden and empty receive exactly the same synthetic entries as combined at the same time. Static still calls the renderer and updates diagnostic timestamps. Manual drag, wheel zoom, play/pause and reset are available. Each measured trial uses 1.5 seconds of warmup plus 12 seconds of animation, with forward/reverse/rotated trial order.

## Completed native Safari comparison

The clean 100-label batch completed all 21 trials (three per condition) with no page errors, focus/visibility events, viewport changes, or count violations. Native Safari 26.6.2 used the same 1280×720 CSS stage at DPR 2. Each table entry is the median across three trials:

| Case | RAF callbacks/s | P95 interval | Mean SVG call CPU |
| --- | ---: | ---: | ---: |
| Empty control | 61.40 | 19 ms | 0.001 ms |
| Static | 61.96 | 18 ms | 0.566 ms |
| Moving | 61.20 | 18 ms | 0.744 ms |
| Turnover and fades | 61.37 | 18 ms | 0.530 ms |
| Cluster and expand | 62.78 | 18 ms | 0.711 ms |
| Combined | 61.64 | 18 ms | 0.658 ms |
| Combined with SVG hidden | 60.73 | 18 ms | 1.021 ms |

The combined visible condition is not slower than either control in these measurements. This is not evidence that painting SVG makes the page faster: scheduling variation and the callback cadence limit make small differences uninformative. Hidden SVG also has a higher measured synchronous call time here; that is retained rather than forcing an additive paint-cost interpretation. No callback interval exceeded 50 ms in any of the 21 trials; the largest was 41 ms, and occasional intervals above 25 ms also occurred in the empty/static controls.

The combined workload used 400 distinct identities over each 12-second trial while retaining exactly 100 live text elements. Its horizontal label span contracted to roughly 67 CSS pixels and expanded to roughly 2,767 pixels during zoom, exercising overlap and offscreen clipping. This was not merely moving a fixed group of labels together.

A second clean batch used the usual **120-label** budget, with three repetitions of the combined/hidden/empty controls (nine trials):

| Case | RAF callbacks/s | P95 interval | Mean SVG call CPU |
| --- | ---: | ---: | ---: |
| Empty control | 61.13 | 20 ms | 0.001 ms |
| Combined | 61.34 | 19 ms | 0.679 ms |
| Combined with SVG hidden | 60.86 | 19 ms | 1.137 ms |

All nine trials passed the same validation. The combined workload visited 480 distinct identities while retaining exactly 120 live text elements, contracting to roughly 67 CSS pixels in horizontal extent and expanding beyond the viewport. There was one interval above 50 ms (57 ms) in an empty-control trial; none occurred in any combined visible trial. All **30 clean native trials** had no captured errors, no focus/visibility/resize events, and exact DOM-count checks.

The two earlier interrupted batches remain archived in `invalid-attempts.json` and are excluded from these tables. The first lost focus in its hidden trial; the second lost focus in its static trial. The original preliminary report is retained with the raw evidence.

## Interpretation limits

RAF intervals measure callback scheduling, not presentation FPS. JavaScript timings measure entry preparation and SVG-renderer calls separately; they exclude subsequent browser style/layout, rasterization and compositing. Maintaining refresh cadence does not prove SVG has zero cost. It does test whether this isolated workload alone reproduces the large interaction slowdown seen over the million-node graph.

The completed controls do **not** reproduce the million-node interaction slowdown with 100 or 120 standalone SVG labels, despite movement, turnover, dense overlap, expansion and clipping. The visible renderer has a small nonzero CPU cost; there is no demonstrated sustained SVG-only cadence penalty here.

This narrows the investigation toward the combined graph/label workload: label-selection and placement scheduling, contention with graph rendering, or browser compositing/synchronization are still hypotheses. The earlier graph-plus-hidden-SVG comparison established a visibility-dependent difference in that combined workload, not that SVG text alone was intrinsically slow. The next experiment should isolate those interactions before adopting a GPU text renderer or WebAssembly rewrite. No replacement renderer has demonstrated a benefit in this investigation.

## Validation and reproduction

All 1,026 unit tests pass, including exact visible/hidden input equality, unique bounded identities, real contraction/expansion, turnover through fades, and summary statistics. Both focused Chromium browser checks pass: actual SVG rendering and wheel interaction, reset, complete visible/hidden/empty measurement, absence of a graph instance, and rejection of hidden-page trials with preview restoration.

Open `http://127.0.0.1:5173/scripts/performance/safari-labels/svg-isolation.html` for the interactive example. A native measurement server with source snapshots and saved JSON is documented in the [profiling README](../scripts/performance/safari-labels/README.md#isolated-svg-interaction-example). The [machine-readable report](safari-svg-isolation-2026-11-02.json) includes individual trials, per-phase timings, metadata and evidence hashes. Native Safari reports are under `artifacts/safari-svg-isolation-2026-11-02/`. Clean tags are `svg-isolation-1793660528796` (100 labels) and `svg-isolation-1793660872930` (120 labels). The measured production source matches the frozen baseline byte-for-byte, with source hash `22b83e7d48d69216b8d9ad2a561f8a6e2cd2f15f859f709d9f1296c3af64c662`. The harness refuses to count blurred, hidden or resized trials as valid performance evidence and retains interrupted attempts.
