# Needed shader variants and explicit preparation

Step 11 compares against the accepted range/source-sharing checkpoint `d825c3d`.
WebGL now chooses programs inside the actual node/edge color, depth or weighted
draw. WebGPU compiles only the selected edge geometry, skips unused normal edge
pipelines during weighted rendering, and requests AO pipelines only for enabled
contributors with geometry. Node pipelines are unnecessary when there are no
nodes to draw. Shaders, storage layouts, quality settings and draw formulas are
unchanged.

No graph-sized CPU pass, buffer copy, manual update requirement or automatic
speculative compilation was added. Existing variant references and a few scalar
render settings support explicit preparation.

## Explicit preparation and lifetime

After a graph frame has rendered, `await helios.prewarm({ edgeGeometries: ['line'] })`
prepares that geometry for the current rendered configuration and enabled edge
roles. At most two geometry values (`line`, `quad`) are accepted. It does not
change settings or prepare different camera, shading or mapper configurations.
The no-argument mapper-preparation behavior remains available before first render.

WebGPU uses `createRenderPipelineAsync`; WebGL compiles during the explicit call.
One job per layer coalesces identical pending requests and compiles sequentially.
A different concurrent request rejects instead of accumulating a queue. Required
draws still obtain complete synchronous pipelines when preparation was not awaited;
there is no skipped frame, mixed layout or cheaper visual substitute. A synchronous
winner is not overwritten by a later asynchronous result. A race can duplicate a
compilation, so await explicit preparation when avoiding that work matters.

Device loss, recreation and disposal invalidate installation. Weighted completion
also verifies its format/variant configuration. Failures reject the promise. GPU
shader caches clear on disposal. Existing demanded-variant caches retain their
feature-key policy; this does not add a global LRU or claim that every cache has a
hard size cap. The optional geometries are the same pair the old renderer compiled
eagerly, so preparation adds no new variant family. Pending work is bounded.

The source JSDoc and README document this API. The repository has no declaration-
generation workflow and its generated `src/index.d.ts` does not expose the existing
`prewarm` method. That tooling gap remains documented; generated declarations were
not hand-edited.

## Correctness

All 994 unit tests and the build pass. An existing resize-test mock assumed that a
line pipeline implied readiness while the active geometry was quad; its mock now
supplies the selected quad pipeline. Real native tests cover both geometries.

The focused browser oracle passes on WebGPU and WebGL. After clearing graph caches,
a simple alpha scene creates exactly two graph pipelines/programs. Preparing the
other geometry creates one asynchronous GPU pipeline (or one WebGL program), and
the subsequent geometry switch creates none. Two simultaneous identical requests
coalesce. Retained images match cold re-creation across eight combinations of
2D/3D, alpha/weighted and line/quad, with shading and 3D AO contributions enabled.
Unit checks cover cache reuse, compiler rejection, synchronous/async races, format
changes, device loss, disposal, option validation and bounded job sequencing.

Full browser matrix results and baseline failure audits are recorded in the final
stack report. First-use experiments are separate from warm throughput and do not
clear operating-system or driver shader caches.

## First-use experiment

Five alternating pairs per configuration use 10,000 nodes and 20,000 edges in
fresh browser pages on the available native Apple/Metal and WebGL backends. No
OS/driver cache clearing is attempted. The 2D case uses alpha; the 3D case uses
weighted edges, shading and AO. Counts include all pipeline/link calls from Helios
construction, not just the graph layer. Times below are medians across runs, in
milliseconds. They do not measure a completely cold driver or total page startup.

| Backend / configuration | Startup calls, before → after | First configured renderer call, before → after | First configured request + drain, before → after |
| --- | ---: | ---: | ---: |
| webgpu / 2D | 14 → 13 | 3.7 → 3.7 | 20.8 → 20.6 |
| webgpu / 3D | 21 → 16 | 4.9 → 4.7 | 34.7 → 27.4 |
| webgl / 2D | 19 → 13 | 29.6 → 13.3 | 50.7 → 34.6 |
| webgl / 3D | 25 → 20 | 45.5 → 29.0 | 66.7 → 50.9 |

The smaller WebGL renderer-call duration is a direct measured startup benefit.
WebGPU 2D renderer-call duration is unchanged; its 3D request-plus-drain reduction
is larger than its small CPU-call change. Drain/request timing includes scheduling
and GPU completion. API call duration alone is not complete driver compilation.

| Backend / configuration | Unprepared first line switch, before → after | Prepared first line switch, before → after | Candidate explicit preparation |
| --- | ---: | ---: | ---: |
| webgpu / 2D | 10.5 → 11.9 | 9.6 → 8.0 | 2.0 |
| webgpu / 3D | 10.6 → 12.2 | 10.3 → 8.9 | 2.2 |
| webgl / 2D | 8.5 → 11.0 | 7.9 → 5.5 | 2.9 |
| webgl / 3D | 8.8 → 12.9 | 8.3 → 5.5 | 3.3 |

Every candidate unprepared switch creates one missing geometry pipeline/program.
Every explicitly prepared switch creates zero: that one creation happens during
preparation instead. The baseline creates zero at either switch because it already
compiled both geometries. Its old `prewarm` ignores the new option; its mapper
preparation is retained on both sides. These comparisons demonstrate scheduling
the cost, not free compilation. An unprepared first switch can take roughly
1–4 ms longer; the table reports that tradeoff. Preparation also shifts RAF phase,
so a shorter switch interval alone does not prove lower combined latency.

Source-identical first-use controls use five pairs of the same parent revision.
For WebGL, renderer-call medians are 29.8 → 29.4 ms in 2D and 43.9 → 44.1 ms in
3D, much smaller changes than the candidate's approximately 16 ms reduction.
WebGPU control request-plus-drain medians are 19.3 → 21.8 ms in 2D and 33.5 →
34.4 ms in 3D. This supports treating small 2D request-time differences as noise,
while keeping the 3D reduction and raw distributions visible. No steady-frame
benefit is inferred from these first-use experiments.

## Warm million-node rendering

These comparisons disable compile-call instrumentation before steady timing. The
first batch uses three alternating pairs of 40 measured frames after four warmup
frames. The longer WebGPU repeat uses five pairs of 80 frames after eight warmup
frames. Negative values mean less completed time per requested frame. Each control
compares the parent revision against itself. Percentages are medians of paired
changes; ranges preserve the spread instead of suppressing contrary pairs.

| Backend / case / window | Candidate change (range) | Identical-source control (range) |
| --- | ---: | ---: |
| webgpu / nodesShaded2d / 40 frames | -1.13% (-1.56 to +0.93) | -1.50% (-3.21 to +2.86) |
| webgpu / weighted2d / 40 frames | +3.49% (-4.20 to +9.29) | -1.81% (-3.57 to +1.70) |
| webgpu / ao3d / 40 frames | +3.07% (-0.57 to +4.01) | -0.82% (-2.59 to +0.63) |
| webgl / nodesShaded2d / 40 frames | +0.48% (-4.95 to +1.00) | -0.81% (-2.94 to -0.51) |
| webgl / weighted2d / 40 frames | +2.04% (-14.08 to +2.76) | +0.74% (-0.14 to +1.45) |
| webgl / ao3d / 40 frames | -1.98% (-10.74 to +5.51) | -1.60% (-4.48 to -1.27) |
| webgpu / weighted2d / 80 frames | +3.10% (-0.72 to +4.38) | -1.98% (-4.45 to +12.15) |
| webgpu / ao3d / 80 frames | -0.20% (-4.91 to +3.16) | -0.72% (-5.49 to +12.50) |

The initial positive WebGPU weighted/AO medians triggered the longer repeat. AO's
median slowdown did not persist. Weighted rendering retains a roughly 3% slower
median in the longer repeat, with no measured change in renderer-call CPU medians
at the timer's resolution. The control contains both faster and materially slower
identical-source pairs. This remains visible as a timing concern; a dedicated
GPU-pass comparison follows below. No general steady-frame speedup is claimed.

### Focused weighted GPU-timestamp check

A separate five-pair, 40-frame experiment enables GPU timestamps for the same
million-node weighted workload, followed by five identical-source control pairs.
Completed time changes **-0.08%**, versus **+0.18%** in the control. The candidate
range is -2.11% to +4.93%; the control range is -1.11% to +15.71%. This run does not
reproduce the earlier warm-window median penalty, but its instrumentation differs
and cannot retroactively erase that measurement.

| Query scope, paired p50 change | Candidate median (range) | Control median (range) |
| --- | ---: | ---: |
| Weighted accumulation | +0.73% (-7.66 to +3.76) | +1.38% (-1.38 to +20.06) |
| Weighted resolve | -3.37% (-10.64 to -0.33) | -2.62% (-6.22 to +21.20) |
| Main pass | -3.78% (-7.43 to +0.82) | +2.04% (-0.47 to +6.29) |

These query scopes are not an additive partition of frame time on this M4 host;
reported absolute intervals can exceed the completed frame window. Keep their
relative comparisons and controls, but do not interpret the sum as exclusive GPU
work or use it to claim a precise shader-throughput improvement. Taken together,
the warm experiments do not establish a consistent penalty or gain. A small
weighted-frame cost remains within the uncertainty of this environment. The
accepted benefit of step 11 is reduced startup compilation and explicit scheduling
of first-switch work, not a guaranteed improvement to every warm workload.

## Two-million-node capacity and images

The advanced scene keeps four million edges, density, labels, shading, weighted
transparency and AO enabled. The initial eight-frame WebGPU pair changes completed
time +1.52%; the initial WebGL pair changes +14.50%. The latter triggered five
additional alternating pairs and five identical-source control pairs. The WebGL
repeat median is **-3.55%**, spanning -24.42% to +28.68%, against control **-4.00%**,
spanning -8.57% to +4.32%. The original slowdown is not a stable result. These
short, very slow capacity runs do not establish a throughput gain either.

Every repeat submits eight measured renders. The unchanged 120-label budget can
settle at different counts during the recorded snapshot: the candidate comparison
contains 102 versus 104 labels in one pair, and 113 on both sides in the others.
Control snapshots also vary among 102, 104 and 113. Snapshot metadata are captured
before the final screenshot and can differ from its subsequently settled labels.
There is no reduction of the configured budget or change to the label algorithm.

Across **292 successful runs / 146 screenshot pairs**, 138 pairs match every RGBA
byte. The eight non-exact pairs are retained and classified:

- Five WebGL capacity candidate pairs differ between two label arrangements.
  Every candidate capacity image matches the complete RGBA image of an observed
  unchanged-baseline run; both arrangements occur on both sources. This was
  checked by decoded-pixel hashes, not only visual inspection.
- One identical-source WebGL capacity control differs at 3,826 pixels, maximum
  channel difference 27, despite matching recorded label snapshots. This is
  additional observed run-to-run pixel variation; its specific cause was not
  isolated. It is not attributed to the optimization.
- The WebGPU capacity pair differs at 442 pixels inside x=528–568, y=409–420, where
  label `203` moves horizontally. Both have 120 labels; the other label snapshots
  match. The screenshot outside that label region is exact.
- One million-node WebGL weighted pair differs at two pixels, maximum channel
  difference 26. It did not recur in the other candidate pairs or controls. No
  blanket claim of exact benchmark images is made.

The stricter same-scene eight-configuration shader oracle passes on both backends.
The full-stack matrix, inherited failures and baseline audit are documented in the
[steps 7–11 report](rendering-optimization-results-steps-7-11-2026-10-31.md).

## Acceptance and evidence

Retain step 11 for fewer startup compilations and explicit preparation of likely
next geometry. It preserves full rendering settings and introduces no graph-sized
CPU work or manual buffer updates. First unprepared geometry switches can cost
more; warm weighted timings remain uncertain. This is not a claim that every
scene or every interaction becomes faster. Existing cache retention and the
declaration-generation gap remain documented above.

All optimization comparisons used the same candidate source hash; all 18 batches
used the same harness hash.
Source-identical controls use the exact parent `d825c3d`; production sources and
the harness were frozen throughout the measurements. Browser tests and benchmark
batches were sequential. The [tracked evidence](shader-variant-optimization-evidence-2026-10-31.json)
contains all reports, source/harness hashes, compile calls, timings, controls,
image classifications and integrity checks. Local source archives and screenshots
are in `artifacts/performance-comparison/shader-*`; validation logs are in
`artifacts/optimization-validation/shader-*`.
