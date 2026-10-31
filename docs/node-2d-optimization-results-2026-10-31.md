# Specialized 2D node shaders

Step 9 compares against the accepted AO checkpoint `0efe1ec`. Camera mode now selects a 2D node shader without unused sphere-depth calculations and 13 floating-point world-space varyings. Circular coverage, outline, shading, state styles, semantic scaling and precision remain unchanged. WebGL evaluates outline membership before fill lighting. The 3D path and tracking geometry retain their existing calculations.

No CPU geometry, graph-sized buffer, scanning, CPU light-normalization pass, approximate root, or manual buffer-update requirement was added. The planned CPU normalization and further arithmetic substitutions were deliberately omitted: the measured shader specialization is sufficient, and those additions would require separate equivalence and performance evidence. This is not an early-depth optimization; 2D already disables depth testing.

## Validation

The full 980-test unit suite and build pass. Native WebGPU and headless/headed WebGL compare retained RGBA bytes with the original dynamic shader across 16 configurations per backend (shading, zero/tiny/normal/large nodes, outlines, zoom and selected state), including nonblank checks. All match exactly. Repeated 2D/3D transitions and AO pass. Focused weighted transparency, picking, overlapping clicks, filter/color changes, resize, export, resource retention and moving GPU-layout/density checks pass. Full-suite inherited failures remain documented in earlier reports; final-stack matrices follow the remaining stages.

## Performance

The harness adds shaded node-only and integrated advanced 2D scenes. Runs are sequential, alternating order, with five pairs for main measurements and identical-source controls. Negative changes mean less completed time per requested frame; timings include completion of submitted GPU work. GPU query measurements are separate experiments.

| One-million-node workload | WebGPU | WebGL |
| --- | ---: | ---: |
| Nodes | -35.26% | -24.80% |
| Shaded nodes | -23.92% | -25.71% |
| Weighted edges (2M edges) | -22.14% | -1.61% |
| Nodes, identical-source control | -0.22% | -0.72% |
| Shaded nodes, identical-source control | -0.53% | -0.46% |

Timed shaded-node runs give WebGPU main-pass p50 -23.25% (12.3–12.8 ms to 9.48–9.58 ms), and WebGL node-query p50 -28.12%. WebGL query absolutes exceed completed wall time in this environment; compare like-for-like queries, not their sums as exclusive frame cost. CPU submission has timer quantization (for example 0.1 to 0.2 ms on WebGPU nodes); zero added CPU *load* is not established merely by no new graph processing.

At 2M nodes/4M edges with labels, density, shading and weighted edges, both backends complete successfully at roughly 0.8 requested frames/s. The first short GPU pair changes -4.86%; the first short GL pair changes +13.77%, prompting five-pair identical-source and candidate rechecks. Capacity timing is not an interactive-scale FPS claim.

The initial 66 screenshot pairs include three nonexact GL pairs: 3 pixels in an ordinary comparison, 8 pixels in a timed comparison, and 4 pixels in an identical-source control, out of 921,600 pixels. GPU images match. No tolerance was added to the exact retained-target oracle. See the raw pixel audit rather than treating thresholded screenshot diagnostics as exact equality.

The five-pair GL capacity repeat has median +3.06% (range -4.46% to +5.36%), versus identical-source +1.15% (range -9.66% to +5.61%). The initial +13.77% does not persist; these overlapping ranges do not establish a capacity gain or regression. Three capacity screenshots have the same 15,183-pixel label-layout difference, including an identical-source pair; their 120-label snapshots differ. One further pair differs by two pixels. The dedicated retained shader oracle remains exact.

Retain step 9 for the consistent million-node shader gains and equivalent retained output. All 152 benchmark runs succeeded. Broader hardware and additional sessions are needed for general claims.

## Evidence

The [tracked evidence](node-2d-optimization-evidence-2026-10-31.json) contains raw reports, all attempted runs, commands, hashes and focused test results. Source/harness archives and images remain under `artifacts/performance-comparison/node-2d-*`; logs and the exact pixel audit are under `artifacts/optimization-validation/node-2d-*`.
