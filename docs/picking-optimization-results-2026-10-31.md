# Picking buffer reuse and batched readbacks

Step 7 compares the accepted step 6 source, `7899efc`, with retained WebGPU tracking uniforms/bindings and batched pixel readbacks. WebGL keeps its existing readback path. No graph-sized CPU buffer, geometry repack, data scan, or manual application update requirement is added.

## Resource behavior and correctness

The tracker retains its 192-byte camera, 96-byte global, and 1104-byte tracking uniforms. Updating their contents uses the same logical uniform data as before; `queue.writeBuffer` replaces mapped-at-creation writes. Bindings are retained by device, layout, and resource identity. Device or resource replacement invalidates them.

Node ID, edge ID, and their optional depths are copied in one encoder/submit/map. Copies are submitted before the first asynchronous boundary, so all outputs refer to the captured targets. Requested formats, coordinates, DPR, enabled scopes, and target references are captured together. Exact unsigned IDs above the float precision range remain intact.

The device retains at most four idle 1024-byte staging buffers. An in-flight buffer remains exclusively owned until its result is copied and it is unmapped. Additional overlapping requests use transient buffers, which are destroyed after completion. Large image/export reads are transient too. This bounds retained storage, not the number of outstanding requests: clicks are not dropped. Pixel result arrays remain independent allocations, as before. Failed maps, disposal, and device loss release their buffers.

Hover keeps the existing pointer/camera freshness checks and also checks tracker identity. An initial scene-signature check was removed after a new test demonstrated that continuous layout updates could otherwise starve hover. A changing layout may legitimately complete an atomic earlier snapshot; it must not prevent interaction indefinitely. Click completion remains independent of hover coalescing.

The native GPU oracle checks exact full-target reference IDs and depths across 2D/3D, high unsigned attribute values, filters and clearing filters, resize, DPR, tracking scale, and 69 overlapping point reads. A separate test sends 12 overlapping DOM clicks through the actual handlers and receives all 12 correct node events. These tests pass on both baseline and final candidate. They do not simulate physical OS pointer latency.

Eight warmed tracking/pick cycles measured:

| Operation | Before | After |
| --- | ---: | ---: |
| GPU buffer creation | 56 | 0 |
| Bind-group creation | 16 | 0 |
| Buffer maps | 32 | 8 |
| Queue submissions, tracking plus readback | 40 | 16 |

The final source passes 975 unit tests and the library build, both native GPU oracles, and focused headless/headed WebGL picking checks. Pool unit tests cover overlap, failed mapping, device loss, disposal, large reads, layout alignment, independent results, and resource invalidation.

## Broader regression matrix

| Matrix | Passed | Failed including timeouts | Skipped |
| --- | ---: | ---: | ---: |
| Headless | 420 | 41 | 7 |
| Headed | 431 | 30 | 7 |
| Native WebGPU | 37 | 2 | 3 |

This full matrix preceded the final continuous-layout hover refinement and the additional DOM-click test. The final focused checks and unit/build runs include both. The full matrix is not green. Newly observed label/picking failure locations were replayed serially on baseline and candidate: timing-sensitive label failures passed in isolation on both; persistent attribute-picking and hover-margin failures reproduced on baseline. The audit found no remaining candidate-only failure in the replayed cases. The previous native weighted canvas-MSAA limitation remains outside this change.

## Performance method

Comparisons run sequentially on Apple M4/32 GiB, Chrome 156, native Metal WebGPU, with alternating A/B order and five pairs for the principal workloads. Source-identical controls estimate timing variation. No browser test overlaps a benchmark. Exact source/harness snapshots, raw request traces, environment, and counter samples are retained with each report.

Each scripted request submits one tracking render and awaits one pick. A comparison requires identical complete coordinate/ID/depth traces, backend, feature settings, and geometry counts. Request p50/p95 measures scripted request-to-result time, including tracking submission. It is not physical pointer-event latency or display FPS. CPU submission timing covers `renderer.render`, not all application CPU work.

The advanced case includes weighted edges, shading, AO, density, and labels. Asynchronous label completion can request additional main renders while a pick is pending. Those renders are allowed and counted; tracking renders and picks must still exactly match the scripted request count. Completed time per requested step in this case is a request-throughput measure, not throughput at a fixed main-render count. The initial 12 invalid advanced runs failed an overly strict harness assertion on both sources; they remain in the evidence, followed by corrected rechecks.

Diagnostics are separate from uninstrumented timings. The candidate's larger `writeBufferBytes` counter includes the 1392 uniform bytes previously written through mapped-at-creation buffers; it does not represent new logical upload data. Zero warmed GPU buffer creation does not mean zero JavaScript allocation.

## Paired results and decision

Negative percentages mean less time. These are medians of five paired percentage changes, except the explicitly exploratory capacity pair.

| Workload | Request p50 | Request p95 | Completed time per requested step |
| --- | ---: | ---: | ---: |
| 1k, 2D, initial session | -33.33% | -31.25% | +0.00% |
| 1k, 3D, initial session | -30.77% | -32.26% | -1.01% |
| 1k, 2D, final-source repeat | -31.03% | -34.21% | -0.89% |
| 1k, 3D, final-source repeat | -32.14% | -25.81% | -0.46% |
| 100k, 2D | -1.09% | -2.18% | -5.21% |
| 100k, 3D | -6.45% | -4.04% | -5.05% |
| 1M, 3D, 30 requests | -2.73% | +9.23% | -0.73% |
| 1M, 3D, 120-request recheck | -0.34% | -1.88% | -1.95% |
| 100k, advanced | -2.63% | -7.31% | -6.14% |
| 2M nodes / 4M edges, advanced, one short pair | -12.11% | -15.93% | -12.24% |

The initial million-node p95 increase prompted the longer recheck. It did not persist. The corresponding identical-source 120-request control had median p50 +3.55%, p95 +0.61%, and completed time +1.84%; individual control pairs varied substantially. The result supports broadly unchanged large-graph latency, not a reliable million-node speedup. Small-scene request latency improved consistently across two sessions, while total frame/request cadence remained near its scheduling limit.

The advanced 100k same-source control measured p50 +1.11%, p95 -2.09%, and completed time +2.76%. Its variable label-driven main-render count limits throughput attribution. The 2M checks establish capacity and exact picking/feature compatibility for the tested configuration; a short single pair does not establish a stable performance gain. WebGL's unchanged path measured p50 -0.54%, p95 -0.95%, and completed time +0.16% at 100k.

**Retain step 7 for verified allocation/readback reduction and exact picking behavior.** No universal FPS increase is claimed. CPU submission medians are often close to timer resolution; large percentages on tenths of a millisecond should not be interpreted as a CPU-load regression or gain. GPU layout itself and physical pointer latency are not performance-measured here.

All 202 runs are preserved: 190 successful runs and 12 invalid runs from the corrected advanced-case harness assertion. Every successful paired comparison has exact complete picking traces. Advanced screenshot differences include asynchronous DOM label timing; retained-target ID/depth oracles provide the strict correctness evidence.

## Evidence

The [tracked evidence](picking-optimization-evidence-2026-10-31.json) contains reports, raw samples, exact pick traces, full-matrix statuses, isolated baseline controls, and final focused checks. Local source archives, PNGs, and logs are under `artifacts/performance-comparison/picking-*` and `artifacts/optimization-validation/picking-*`.
