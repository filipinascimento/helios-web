# WebGPU AO depth-only prepass

Step 8 compares the accepted picking checkpoint, `ed64831`, with a depth-only WebGPU AO prepass. The change removes an unused full-resolution color texture, its attachment clear/write/store, and color fragment output. Dedicated node and edge fragments retain the existing circle/discard coverage, spherical node depth, and edge depth. All geometry, state inputs, position interpolation, quality settings, and contributor selection stay on their existing GPU paths.

No CPU geometry, graph-sized array, data scan, per-frame readback, or manual buffer-update requirement is introduced. The existing node/edge storage layouts are retained. The AO computation, filtering, and composition are unchanged; WebGL is unchanged.

## Correctness and memory

The native GPU oracle switches between the new depth-only path and a test-only reconstruction of the previous color-writing prepass. It compares every sampled depth value by float bits and every final color byte. **All 48 configurations are exact:** two AO modes, four quality presets, nodes/edges/both contributors, and line/quad edges. The scenes include shading, outlines, selected nodes, filters, and alpha/weighted transparency.

Eight focused native GPU checks pass, including the parity oracle, both AO modes with 4× alpha canvas MSAA, runtime changes, retained postprocess resources, picking, overlapping clicks, weighted transparency, filter/color changes, resize, and export. AO retains a single-sample depth prepass with four-sample alpha canvas rendering. This does not resolve the previously documented weighted canvas-MSAA incompatibility.

The full 977-test unit suite and library build pass. The subsequently added GPU-timer unit test also passes, checking query bounds, pass categorization, and wrapper cleanup. Allocation tests verify that AO now creates depth plus its three existing compute/filter textures, recreates them on resize, and destroys them exactly once. The full final-stack browser matrix follows the remaining optimization stages; inherited failures from the step 7 matrix remain documented in its report.

Nominal removed storage is 4 bytes per full-resolution pixel: 3.52 MiB at 1280 × 720, 7.91 MiB at 1920 × 1080, and 31.64 MiB at 3840 × 2160. These are format/dimension calculations, not measured driver peak memory or compressed bandwidth. The benchmark separately records actual owned texture formats and dimensions. The three AO textures still use their selected quality resolution.

## Performance method and results

Runs are sequential on Apple M4/32 GiB with native Metal WebGPU and Chrome 156. Principal comparisons alternate A/B order over five pairs. The baseline is always step 7, with separate source-identical controls. No browser test runs concurrently with a benchmark. Exact source/harness archives, settings, raw CPU/GPU samples, and screenshots are retained.

Benchmark-only timestamps separate AO prepass, AO compute, horizontal/vertical blur, and composition. They also identify weighted and main render passes. Query readback occurs after the measured window; pass durations are not summed into a claimed total frame latency. An initial 8192-query smoke pool exceeded this adapter's 4096-query limit; all four failed baseline/candidate runs are preserved. The corrected pool is bounded at 4096 and throws explicitly if the measurement needs more entries.

Negative changes mean less time. Values below are medians of paired percentage changes.

| Workload | Pairs | Completed time/frame | AO prepass GPU p50 |
| --- | ---: | ---: | ---: |
| 100k nodes only, timed | 5 | -0.14% | +7.77% |
| 100k nodes only, repeat | 5 | -0.63% | -4.26% |
| 100k nodes only, identical-source control | 5 | +0.28% | +20.07% |
| 1M nodes only, timed | 5 | -4.73% | -6.06% |
| 100k nodes / 200k edges, timed | 5 | -1.95% | +0.77% |
| 1M nodes / 2M edges, timed | 5 | +0.85% | -2.02% |
| 1M nodes / 2M edges, timed control | 5 | -2.44% | -2.12% |
| 100k nodes / 200k edges, uninstrumented | 5 | -0.69% | n/a |
| 100k nodes / 200k edges, uninstrumented control | 5 | -0.94% | n/a |
| 1M nodes / 2M edges, uninstrumented | 5 | -2.07% | n/a |
| 1M nodes / 2M edges, uninstrumented control | 5 | -1.66% | n/a |
| 2M nodes / 4M edges, advanced capacity | 1 | -3.45% | n/a |

At 1M nodes without edges, every timed pair improves AO prepass p50 (3.37–6.57% less time); the median is 6.06%. Baseline medians are 17.2–17.7 ms, versus 16.5–16.7 ms after the change. The smaller node-only case is noisy: an apparent 7.77% initial increase reverses on repeat, and an identical-source control changes by 20.07%. That does not establish a small-scene regression or gain.

Combined node/edge results are similar to controls. They do not establish a general application FPS improvement. The unmodified WebGL advanced path changes by +0.44% over three exploratory pairs. The short 2M capacity pair demonstrates successful integrated operation and equivalent output; its timing is not a stable speedup estimate.

**Retain step 8 for exact AO output, one fewer full-resolution attachment, and reduced node-only prepass time at 1M in this session.** The evidence contains all 126 runs: 122 successful and four invalid initial instrumentation smoke runs. Broader hardware and session replication remain necessary before claiming a general GPU-time improvement.

All main WebGPU benchmark screenshots, including the 2M-node/4M-edge advanced case with labels and density, are exact. WebGL's unchanged path has asynchronous label screenshot variation (up to 4.43% of pixels over the diagnostic threshold); the strict AO oracle uses retained targets and excludes DOM label timing.

## Evidence

The [tracked evidence](ao-depth-optimization-evidence-2026-10-31.json) includes each report and raw samples, commands, source hashes, native oracle results, and failed instrumentation smoke runs. Local archives and images are under `artifacts/performance-comparison/ao-*`; logs are under `artifacts/optimization-validation/ao-*`.
