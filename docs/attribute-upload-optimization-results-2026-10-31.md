# Automatic state ranges and identical texture sources

Step 10 compares against the accepted 2D shader checkpoint `681363b`. Sparse `nodeState`/`edgeState` writes collect logical row bounds in their existing mutation loop. A bounded metadata journal propagates those bounds with exact content versions. Compatible GPU buffers receive aligned subranges; compatible WebGL textures receive row rectangles over the original source view. There is no value comparison pass, graph-sized shadow array, CPU repack, or new manual update requirement.

Dense mutations keep the original loop without per-row range checks. Unknown or bulk writes, version gaps, topology/count changes, storage replacement, WASM growth, excessive fragmentation and dense spans still refresh the complete resource. The journal retains at most 16 spans per attribute and 32 attributes per network; its data are numbers only. Filtered views forward the original logical rows. Existing active-index dirty ranges remain separate.

WebGL node-derived edge color, width, opacity and endpoint-size channels share textures only for matching physical contents, source identity/version, format/layout and logical rows. Independent sources detach to their owned handles. Physical metadata prevents an old alias from validating overwritten data. Destruction deduplicates shared and owned handles. Previously allocated independent textures can remain resident for reuse, so sharing does not promise immediate reclamation of every old allocation.

## Validation and CPU constraint

All 989 unit tests and the build pass. Tests cover ranges, multiple consumers, unknown versions, dense/fragmented writes, integer precision, row boundaries/flipping/padding, pixel-store restoration, WASM memory growth, shifted views, topology invalidation, alias detachment and repeated destruction. Native GPU and WebGL compare partial updates with forced full-resource refreshes through filters, color changes, independent custom sources, selection promotion and 3D weighted AO. Images match exactly; sparse node and edge state uploads are 4 bytes for one row and 8 bytes for two rows.

Eight focused native checks and four headless WebGL checks also cover the previous AO, node shader, weighted, picking and export changes. Headed WebGL passes the initial range/alias oracle. Final-stack full matrices are reported separately.

The initial candidate added about 0.3 ms to a million-row CPU state mutation (3.1 to 3.4 ms). It was not accepted. The revised dense path keeps the original loop and repeats at 3.1 ms on both sources; 1% mutations repeat at 0.1 ms on both. Tiny range bookkeeping still exists on sparse updates; these measurements do not establish literally zero CPU instructions or zero cost on every host.

The initial benchmark batch was stopped after identifying that CPU cost. All completed runs and the interruption are retained. One later first pair overlapped the tail of a browser test; it is explicitly excluded and repeated separately. Color-mapper workloads use shorter, equal windows on both sides because mapping one million colors is already slow; no feature settings were reduced.

## Initial measured transfer evidence

With eight measured million-node state edits, total WebGPU `writeBuffer` bytes (including uniforms) fall from 33,564,048 to 9,168 for one changed row, and to 329,136 for 1% changed rows. Dense updates retain 33,564,048 bytes. Warm buffer allocation remains absent. Node-source sharing is a WebGL change; WebGPU color-source uploads remain identical, as expected.

The first revised WebGPU paired runs reduce the median of per-run mean CPU mutation-plus-submission time from about 0.45 to 0.23 ms for one row, and 0.54 to 0.35 ms for 1%. This sum excludes scheduler/mapper work outside those two measured scopes and is not total application CPU utilization. The five-pair, 120-frame dense recheck measures mutation mean 3.275 to 3.241 ms and mutation-plus-submission mean 3.621 to 3.592 ms (medians across runs). Completed time changes +0.09%, against -0.31% for the same-source control. The earlier dense penalty does not persist. Short eight-frame instrumented diagnostic runs still show larger cold mutation timings; those runs establish bytes, not a steady-state speedup.

## Accepted paired results

Negative percentages mean less completed time per requested frame. Main cases use five alternating pairs; color controls use three. Sparse-single GPU repeat uses 60 frames, other main state cases 40, dense repeat 120, and the slow color-mapper cases 8.

| 1M-node workload | WebGPU | GPU control | WebGL | GL control |
| --- | ---: | ---: | ---: | ---: |
| One state row (GPU repeat) | -0.80% | -0.72% | +0.70% | -0.98% |
| 1% state rows | -3.50% | -1.53% | -1.92% | +0.20% |
| All state rows (initial revised) | +1.12% | -1.07% | -0.79% | +0.90% |
| All state rows (long GPU repeat) | +0.09% | -0.31% | n/a | n/a |
| Shared color sources | -0.31% | -0.06% | -0.54% | -0.46% |

WebGL transfers 34,078,720 bytes for eight full state updates, versus 32 bytes for eight single-row updates and 320,000 bytes for eight 1% updates. Dense transfers remain identical. Source-color supplied texture bytes fall from 939,524,096 to 700,973,056 (**25.4% less**), with 88 to 56 graph upload calls and no texture redefinitions. Renderer-call time plus mutation time changes from 13.05 to 10.38 ms in that workload, but those calls include driver waiting; this is not measured CPU utilization. Existing mapper work outside that scope dominates its roughly 1.3-second frames, so no application FPS gain is established.

The 2M-node/4M-edge advanced state case completes on both backends with unchanged settings and matching output. Its short GPU/GL pairs change +4.62%/-9.63%; treat these as capacity observations, not stable speed estimates. All 126 completed screenshot pairs are byte-exact, including the initial rejected CPU candidate. The evidence contains 253 recorded successful runs plus one explicitly interrupted candidate attempt; one overlapping timing pair is excluded and replaced by an independent five-pair repeat.

Retain step 10 for automatic sparse transfers, identical-source sharing, exact output, and reduced measured submission cost for sparse GPU updates. Dense work retains its original upload volume and mutation behavior. No general frame-rate improvement or literally zero bookkeeping cost is claimed.

## Evidence

The [tracked evidence](attribute-upload-optimization-evidence-2026-10-31.json) contains raw reports, exact source/harness hashes, mutation timing and traces, upload diagnostics, controls, test results and exclusions. Local reports and archives are under `artifacts/performance-comparison/attribute-*`; validation logs are under `artifacts/optimization-validation/attribute-*`.
