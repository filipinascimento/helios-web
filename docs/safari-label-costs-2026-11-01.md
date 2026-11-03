# Native Safari label costs at one million nodes

Measured on 2026-11-01 using the installed Safari 26.6.2, WebGPU, Apple M4, 32 GiB RAM, macOS 26.7. This profiles the current implementation, including the earlier [million-node label repairs](labels-million-node-repair-2026-10-31.md). It is a labels-on/off investigation, not a new implementation before/after comparison.

**The largest measured delay was asynchronous completion under rendering load, not the volume of positions transferred to the CPU.** With layout running, the label callback also used meaningful CPU time: 5.88 ms on average, primarily membership and placement work. With rendering and layout paused, a complete million-node candidate reduction returned in 5.3 ms on average; during the zoom workload, it returned in 316–543 ms. Those elapsed times include more than GPU execution, and Safari did not expose GPU timestamps in this run.

The controlled sweep did **not** reproduce a huge drop in average animation cadence with labels enabled. It did show worse slow frames with layout stopped, long delays before new label data became available, and temporary loss of the displayed label cohort during the stopped-layout zoom. These are separate concerns; average cadence alone does not establish smooth, current, well-distributed labels.

## Workload and controls

- Actual demo: `/?session=0&nodes=1000000&seed=1&startup=0&mode=3d`, one million nodes and two million edges. Default demo rendering, perspective camera, label budget 120, balanced stability/responsiveness, existing text and outlines.
- Viewport: 1280 × 720 CSS pixels, device pixel ratio 2, 2560 × 1440 canvas. This is one dense-view configuration, not an AO/density/transparency/backend matrix.
- Layout: GPU force; pause-on-interaction disabled so the running condition continued computing throughout zoom. Auto fit, orbit and target following were disabled after warmup.
- Each measured trial lasted approximately 16 seconds: four exponential camera-distance legs, each four seconds, `base → base/4 → base → base/8 → base`. Base distance was 3203.9845. Rotation and target stayed fixed. This drives the camera API on animation frames; it does not measure native wheel-event handling or rotation.
- Before each trial, five dynamic GPU buffers were restored from a common GPU checkpoint, along with layout scalar state and camera pose. Checkpoint work and warmup were outside measurement. There was no million-node GPU-to-CPU checkpoint copy.
- Twelve lightly instrumented trials: three alternating labels-on/off pairs for each layout state. Four additional detailed trials measured CPU scopes and asynchronous completions. Detailed trials are excluded from the headline cadence comparison.
- Eight preliminary native Safari smoke trials checked the harness at 1,000 nodes. All 16 main trials completed without captured runtime or GPU validation errors. Running-layout epochs advanced; stopped-layout epochs did not. All measured asynchronous requests finished before collection closed.

The exact scene, settings, trial order and source hashes are in the [machine-readable evidence](safari-label-costs-2026-11-01.json). Profiling source was frozen with HMR disabled and verified byte-for-byte against current `src/`: `0ec9c063e645a55c0b6a05356d3b32ca0ab0c474b187528abf51bc2869bc49b8`. The checkout HEAD was `25057fe`, with the prior uncommitted label fixes present.

## Animation cadence and stuttering

Each cell below is the median of three plain trials. Cadence measures animation callbacks; renderer-submission cadence was also recorded. **Neither is a direct measurement of displayed presentation FPS.** P95 is the slow-end animation-frame interval, where lower is better.

| Layout | Labels off, callbacks/s | Labels on, callbacks/s | Off p95 interval | On p95 interval |
| --- | ---: | ---: | ---: | ---: |
| Running | 25.37 | 25.18 | 62 ms | 63 ms |
| Stopped | 19.76 | 19.46 | 74 ms | 93 ms |

The median paired cadence change was −0.28% with layout running, with individual pairs ranging from −2.26% to +0.06%. With layout stopped, it was −2.15%, ranging from −3.18% to +0.79%. Three pairs are insufficient to claim statistical significance. The 93 versus 74 ms stopped-layout p95 is approximately 26% longer, despite a small average-cadence difference.

Separating directions exposes different behavior:

| Layout / direction | Off callbacks/s | On callbacks/s | Off p95 | On p95 |
| --- | ---: | ---: | ---: | ---: |
| Running / zoom in | 24.21 | 24.28 | 76 ms | 70 ms |
| Running / zoom out | 26.48 | 26.03 | 51 ms | 57 ms |
| Stopped / zoom in | 20.97 | 20.41 | 75 ms | 93 ms |
| Stopped / zoom out | 18.76 | 18.50 | 75 ms | 69 ms |

These phase p95 values are medians of per-trial percentiles, not pooled percentiles. Whole-sweep frames longer than 100 ms numbered 2/2/2 with labels and 7/1/0 without labels for running layout; for stopped layout they numbered 15/8/14 with labels and 6/11/8 without. Results are not uniformly worse in every direction or repetition.

Do not interpret the lower stopped-layout cadence as proof that stopping layout itself is slower: the stopped scene stays at the checkpoint geometry, while the live force layout evolves and changes screen coverage/overdraw. Initial buffers match, but the later geometry does not. Labels-on/off comparisons within a layout condition are the relevant controls.

## Where label CPU time goes

One detailed trial per condition; numbers below are milliseconds amortized over each `onAfterRender` label callback. Native Safari's timer was effectively millisecond-granular, so small individual-call timings are approximate.

| CPU scope | Layout running | Layout stopped |
| --- | ---: | ---: |
| Entire label callback, mean | 5.88 | 1.16 |
| Entire label callback, p95 | 12 | 3 |
| Membership planning | 1.08 | 0.16 |
| Membership commit | 0.97 | 0.06 |
| Placement solver | 1.23 | 0.14 |
| Conflict checks | 0.65 | 0.12 |
| Tracking observation work | 0.32 | 0.12 |
| SVG DOM updates | 0.33 | 0.11 |

Rows can be nested and must not be summed as disjoint costs. Running placement averaged 1.98 ms per actual solver invocation; it did not execute on every callback. The running callback occupied about 148 ms of JavaScript wall time per second of the measured window. With labels off, the callback averaged 0.045 ms running and 0.022 ms stopped.

Candidate finalization runs when asynchronous selection returns, separately from the regular callback. It averaged 3.44 ms per result running and 2.57 ms stopped, including text measurement. Its amortized contribution was approximately 0.33/0.23 ms per label callback. SVG/browser paint and compositing were not isolated; the small DOM-update scope does not establish that label painting is cheap.

**Displayed label work differed substantially between layout states.** Diagnostic lists in the plain running trials contained 120–238 entries, including fading entries. Stopped trials ranged from 0–120 and repeatedly reached zero during the deep zoom sweep. These lists are not counts of unclipped visible glyphs. Consequently, the stopped CPU number is not the cost of maintaining 120 continuously visible labels. The disappearing cohort is a quality concern to investigate alongside delayed camera-dependent selection, not a performance improvement.

## GPU-to-CPU observations and delay

The detailed trials measured actual `GPUBuffer.mapAsync` promises, separately from the cached/deferred tracking API. Mean completion latency:

| Readback | Layout running | Layout stopped | Mapped bytes/request |
| --- | ---: | ---: | ---: |
| Selected/displayed node positions | 288.8 ms | No requests in measured window | 2,727 average, 3,252 maximum |
| Candidate selection output | 313.4 ms | 541.5 ms | 77,416 |

There were 54 actual position maps in the running detailed trial, about 3.37/s, versus 39 candidate maps, about 2.43/s. With layout stopped, 29 candidate maps occurred, about 1.81/s. Positions were already cached after warmup; camera changes continued projecting those world positions without ongoing position readback. Labels-off detailed trials had neither category of readback.

The public position-read request averaged 437 ms because it also waits in the backend's serialized readback chain; actual executing requests averaged 292 ms including map and decoding. The front tracking API often returned a deferred/cached result quickly: 270 of 297 requests were deferred. Timing that facade alone would substantially understate fresh-data latency.

This is a bounded transfer of a few hundred xyz values, **not a transfer of all one million positions**. Existing [`_readNodePositionsById`](../src/delegates/GpuForcePositionDelegate.js) records a 12-byte GPU copy for each requested ID, then maps one staging buffer. CPU time recording those commands averaged about 0.11 ms per executing request. Candidate projection/selection stays in [`WebGpuLabelCandidateReducer`](../src/labels/WebGpuLabelCandidateReducer.js), scanning active nodes on the GPU and returning a bounded result.

These asynchronous latency values are **not milliseconds blocking the JavaScript thread**, nor are they isolated data-transfer or shader timings. The queue-completion marker after each plain trial also took 266–301 ms with running layout and labels, 291–299 ms without labels; stopped-layout values were 475–485 ms with labels and 418–436 ms without. This shows substantial outstanding work even with labels disabled. It does not identify the exact render pass or browser-process cost.

## Idle-GPU component control

A separate 1M-node scene was warmed, then rendering, layout and the scheduler were stopped and the GPU queue drained. Four request types were interleaved in alternating order, with two warmup rounds and ten measured rounds each. This uses real production reducer/readback methods and real GPU buffers.

| Isolated operation | Mean total completion | Median total completion | Mean map completion |
| --- | ---: | ---: | ---: |
| Read 1 position, 12 bytes | 6.7 ms | 6.5 ms | 1.2 ms |
| Read 240 positions, 2,880 bytes | 7.9 ms | 8.0 ms | 2.2 ms |
| Select candidates from 1,000 active nodes | 4.1 ms | 3.5 ms | 1.5 ms |
| Select candidates from 1,000,000 active nodes | 5.3 ms | 5.0 ms | 2.5 ms |

Both candidate sizes mapped the same 77,416 bytes. The returned candidate counts differed (461 and 638), so the timing difference also includes decoding differences; it is not an exact shader-cost subtraction. Total completion includes CPU submission, GPU execution, browser completion and decoding. No canonical membership/placement work is included in the isolated reducer call.

**Inference:** the increase from single-digit milliseconds when idle to hundreds under load is strong evidence for load-dependent queue/browser completion delay. It does not support treating 289 ms as the cost of moving roughly 3 KB. The idle scene used a separately warmed geometry/camera, so it is a mechanism control, not a matched subtraction from the live zoom trials.

## What to optimize next

1. **Investigate freshness and queue pressure together.** The reducer already permits only one selection in flight and coalesces pending snapshots. A lower nominal selection frequency alone is unlikely to cure the measured 300–540 ms completion lag: actual selection is already only about 2/s here. Test completion-latency feedback and scheduling of current-camera work, while checking that labels remain distributed and do not disappear during zoom. Bound outstanding work without introducing graph-sized CPU updates.
2. **Reduce repeated membership/placement CPU work while positions move.** This is the largest identified JavaScript label component. Cache or skip only provably unchanged bounded work, preserving selected/hover priorities, collision rules, filters and camera correctness. Any adaptive frequency experiment must measure both CPU cost and coverage/sample age; silently showing fewer labels is not an accepted speedup.
3. **Measure SVG painting separately before deciding on a GPU text renderer.** DOM-update timing excludes browser painting. A paint-disabled control or Safari rendering trace would help separate that cost, but was not included in this run. GPU anchors/text would be a larger feature-parity project, not something this evidence alone justifies implementing.

Moving placement to WebAssembly might reduce some bounded CPU work, but would not address the measured asynchronous completion delay or browser painting. These results do not justify making WASM migration the first intervention. No new production optimization or quality reduction was made during this profiling task.

## Reproduction and retained evidence

Raw trials, the frozen source tree, browser probes and result collector are retained under `artifacts/safari-label-cost-2026-11-01/` (ignored generated artifacts). The canonical JSON contains per-trial summaries, phase breakdowns, idle raw measurements, source hashes and hashes of raw reports/harness files.

From the repository root:

```sh
node artifacts/safari-label-cost-2026-11-01/server.mjs
```

In native Safari, open the following URLs serially, with a new unique tag for each run. Keep the window visible and avoid competing GPU workloads. The collector refuses to overwrite an existing report.

```text
http://127.0.0.1:5185/artifacts/safari-label-cost-2026-11-01/index.html?tag=NEW_MAIN_TAG
http://127.0.0.1:5185/artifacts/safari-label-cost-2026-11-01/components.html?tag=NEW_IDLE_TAG
```

The main page shows `DONE …: 16 trials`; the idle page shows `DONE …: 40 measured requests, 0 errors`. A `&nodes=1000&smoke=1` main-page run provides the short eight-trial smoke check. Analyze a main run with `node artifacts/safari-label-cost-2026-11-01/analyze.mjs NEW_MAIN_TAG`. The archived `summarize.mjs` validates and regenerates this investigation's JSON from its named original runs, including source equality and layout/readback invariants.

The profiling server was stopped and its Safari tab parked at `about:blank` after completion. The ordinary development server on port 5173 was left running. No production source changes were made for this measurement, so this task's validation comprises the native Safari trials, artifact checks and harness syntax checks; it is not a new full browser-matrix pass.
