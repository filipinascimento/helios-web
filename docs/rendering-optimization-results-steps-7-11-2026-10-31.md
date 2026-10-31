# Rendering optimizations 7–11: results and compatibility

This series preserves the existing rendering settings and GPU data paths. Each
candidate is compared with the immediately preceding accepted checkpoint, using
alternating before/after runs and source-identical controls. Production sources
and the benchmark harness are frozen during each measurement batch. Browser
correctness tests and performance runs execute separately.

## Changes and measured outcomes

| Step | Parent → accepted checkpoint | Result |
| --- | --- | --- |
| 7. Picking reuse | `7899efc` → `ed64831` | Eight warm picking cycles: staging/uniform buffer allocations 56 → 0, bind groups 16 → 0, maps 32 → 8, submissions 40 → 16. Exact overlapping requests and clicks preserved. |
| 8. Depth-only WebGPU AO | `ed64831` → `0efe1ec` | Removes one 4-byte-per-pixel attachment. One-million-node, node-only AO prepass median GPU time falls 6.06%; 48 configurations retain exact depth and final color. |
| 9. Specialized 2D nodes | `0efe1ec` → `681363b` | One-million-node node-only/shaded/weighted completed frame time falls 35.26%/23.92%/22.14% on WebGPU and 24.80%/25.71%/1.61% on WebGL. These are workload-specific results. |
| 10. Changed ranges and shared sources | `681363b` → `d825c3d` | Eight million-node state updates transfer 33,564,048 → 9,168 WebGPU bytes when one row changes; dense uploads stay unchanged. Identical WebGL color-source uploads fall 25.4%. |
| 11. Needed shader variants | `d825c3d` → final commit containing this report | Startup WebGL renderer-call medians fall 29.6 → 13.3 ms (2D) and 45.5 → 29.0 ms (3D). Explicit geometry preparation moves first-switch compilation earlier. Warm timings remain inconclusive. |

Step 11 records 292 successful runs and 146 image pairs, with 138 byte-exact pairs.
The other pairs and reproduced baseline label variation are classified in its
report. An 80-frame WebGPU weighted repeat retains a +3.1% median completed-time
change; a separate timestamp-instrumented repeat measures -0.08%. These and the
controls do not establish a consistent warm penalty or gain. Unprepared first
geometry switches can cost about 1–4 ms more; explicit preparation schedules that
compilation before the switch.

These percentages are not additive and are not a cumulative whole-application
speedup. The advanced two-million-node/four-million-edge cases exercise capacity,
labels, density, picking and advanced rendering at unchanged settings; they remain
slow. Some short capacity timings and WebGL integrated measurements are inconclusive.

## CPU and API contract

There is no new graph-sized CPU scan, CPU geometry expansion, shadow copy of graph
buffers, CPU replacement for GPU calculations, or requirement for callers to keep
GPU buffers updated manually. Sparse state bounds are recorded during the existing
state mutation loop, with capped numeric metadata. Unknown or bulk mutations still
refresh completely. Dense updates retain their original mutation loop.

An initial dense-update CPU regression was rejected and corrected before step 10
was accepted. A five-pair, 120-frame million-row recheck measures mutation means of
3.275 → 3.241 ms and mutation plus renderer-call means of 3.621 → 3.592 ms (medians
across runs). Tiny sparse bookkeeping remains; this is not a claim of zero CPU
instructions or zero cost on every device. Renderer-call timing also includes any
driver waiting inside that call.

Shader preparation is optional: `await helios.prewarm({ edgeGeometries: ['line'] })`
after a graph frame prepares that geometry for the current rendered configuration.
WebGPU compilation is asynchronous; WebGL compilation occurs during the explicit
call. Default rendering does no speculative compilation. Required draws still
obtain a complete pipeline synchronously when preparation was not awaited.

## Validation

The final source passes **994 unit tests** and the library build. Focused native
WebGPU and WebGL tests verify exact images/depth, state/filter/color changes,
partial updates versus forced full updates, shared-source detachment, concurrent
picking, 2D/3D transitions, weighted transparency, shading, outlines and AO. The
full matrix also exercises density, labels, GPU layout and figure export.

The broad browser suites are **not entirely green**. Their raw results are retained:

| Required run | Passed | Failed | Timed out | Skipped |
| --- | ---: | ---: | ---: | ---: |
| Headless configuration | 436 | 36 | 1 | 7 |
| Headed configuration | 444 | 29 | 0 | 7 |
| Standalone native WebGPU | 42 | 3 | 0 | 3 |

The first two configurations each include their configured native WebGPU project;
these are not three disjoint collections of tests. All new optimization-specific
browser tests pass in these runs. Existing failures include label/interaction,
export, UI and state assertions; some depend on worker scheduling or backend.

An old WebGPU renderer test expected both edge geometries to compile eagerly. It
failed once in each raw matrix after step 11 deliberately removed that behavior.
The updated test now proves that only the requested geometry exists initially,
requesting the other creates it, and subsequent requests preserve both identities.
Both tests in that file pass on the targeted native rerun. The raw matrix counts
above have not been rewritten to count that later result as an original pass.

Three other newly observed failure instances were audited serially against the
step-6 source (`7899efc`) and the final candidate: appearance persistence and real
pointer hover passed on both; attribute picking failed on both. All other failed
matrix entries had already failed in the step-7 full matrix, whose baseline audit
is retained in the picking report. Thus no remaining candidate-only failure was
reproduced in the audited set; this does not mean the entire application test suite
passes. In native WebGPU, the two remaining failures are the inherited state-style
assertions. Full failure records, baseline reruns and the corrected renderer test
are in the linked evidence.

## Scope and remaining work

Steps 7–11 do not lower resolution, AO quality, label budgets, edge counts or layout
frequency. Labels and density remain enabled in the integrated capacity checks.
Exact targeted image oracles are stronger than isolated benchmark screenshots;
some earlier benchmark images include independently reproduced label-placement
variation, documented in their stage reports.

Explicit preparation is bounded to one pending job and at most two requested edge
geometries. Existing demanded-variant caches retain their previous retention
policy; a global LRU for arbitrary attribute/variant keys is not part of this
change. The generated TypeScript declaration surface lacks the existing `prewarm`
method and has no generation workflow; it was not hand-edited. These are documented
follow-up gaps, as are full scheduler traces, measured driver-memory high-water
marks and dynamic layout throughput. Optional GPU culling, geometry intermediates
and label-candidate experiments remain step 12, not silently enabled here.

## Detailed reports and reproducibility

- [Picking reuse and latency](picking-optimization-results-2026-10-31.md)
- [Depth-only AO](ao-depth-optimization-results-2026-10-31.md)
- [2D node specialization](node-2d-optimization-results-2026-10-31.md)
- [Automatic ranges and identical sources](attribute-upload-optimization-results-2026-10-31.md)
- [Needed variants and first-use measurements](shader-variant-optimization-results-2026-10-31.md)
- [Final browser matrix and baseline-audit evidence](rendering-optimization-evidence-steps-7-11-2026-10-31.json)
- [Benchmark commands and measurement definitions](../scripts/performance/README.md)

Each stage report links tracked JSON with raw comparisons, source/harness hashes,
settings, diagnostics, unsuccessful attempts and exclusions. Local screenshot and
source archives remain under `artifacts/performance-comparison/`; test logs remain
under `artifacts/optimization-validation/`. No deployment or remote push is included.
