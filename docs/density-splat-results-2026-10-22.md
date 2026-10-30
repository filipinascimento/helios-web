# Density splat reuse performance and validation

A [fresh performance recheck on October 30](./rendering-performance-recheck-2026-10-30.md) revisits the slower cases and documents CPU tradeoffs alongside the confirmed gains.

Density accumulation textures now survive composite-only changes on WebGPU and
WebGL. Changing colors, topography, display range, or support correction reuses
the existing density field and runs the composite pass with the current settings.
Camera motion, changed positions or weights, bandwidth changes, and incompatible
targets still accumulate fresh splats. No shader formula, resolution, graph
membership, label budget, or rendering feature was reduced.

The immediate baseline is `51c09a6`, including the previously accepted weight
cache and postprocess binding optimizations. The final production candidate is
`08e76fd`. Most measurements used `90c52d3`, including `0b4464a` and a correction
for custom position-delegate revisions; final confirmation runs use `08e76fd`. The original
checkpoint remains `4ea4d49`. Subsequent accepted optimizations use this stage as
their immediate baseline, with separate cumulative comparisons to the checkpoint.
The follow-up `08e76fd` releases inactive accumulation records when weights change;
it is evaluated separately against `90c52d3` as well as the parent baseline.

## Cache contract

Each actual accumulation texture owns one weakly held dependency record.
Log-ratio numerator and denominator textures are independent. Dependencies include
the network, weight revision and mode, node/position counts, all 16 projection
matrix values, position revisions and storage, bandwidth, logical viewport,
density dimensions, rendering device, and splat resources/bindings. Copying the
16 matrix values detects cameras that mutate their matrices in place.

CPU-backed positions contribute their current revision and numeric backing-store
identity; no WASM view or old heap is retained. Shared GPU delegates contribute
their `version` plus the revision and matching resource already captured by the
graph renderer. This includes custom `getVersion()` results without calling the
delegate again while WASM views are live. A delegate without a known revision or
a matching captured resource redraws normally. CPU positions used when shared
resources are unavailable retain their own revision contract.

Unknown revisions and active position interpolation do not reuse splats. A
same-buffer GPU layout update invalidates the cache through its content revision.
Resize/export dimensions and replaced target textures invalidate the appropriate
record. Composite passes always run; no GPU readback, extra accumulation texture,
expanded geometry, or graph-sized CPU array was added.
Changing weights also clears records belonging to an inactive density mode, so
switching graphs or transitioning to an empty graph releases those owners without
waiting for that mode to render again.

## Style update measurements

The uninstrumented comparison uses five alternating A/B pairs at each size,
16 measured frames, four warm-up camera steps, and a fixed-pose settling period.
During measurement the camera remains fixed and topography toggles every frame.
Both versions render the same sequence and restore the initial style before the
final screenshot. The viewport is 1280 × 720, DPR/supersampling 1, density quality
1, with seeded static positions on the same native Apple M4 Metal adapter.

| Nodes | Baseline completed frames/s | Candidate completed frames/s | Median paired completed-window time change | Paired range |
| ---: | ---: | ---: | ---: | --- |
| 100,000 | 20.487 | 120.755 | −83.00% | −83.07% to −82.56% |
| 1,000,000 | 1.946 | 72.267 | −97.31% | −97.39% to −97.19% |

Throughput entries are medians of per-run completed-window rates, including the
final GPU queue drain. They are not display presentation measurements or GPU
timestamp measurements. CPU submission p50 medians were 0.4 → 0.2 ms at 100k and
0.3 → 0.3 ms at 1M. The main saving is avoided GPU accumulation. All ten final
images in this experiment match above the harness's channel threshold of 8.

These results apply to repeated style edits or other renders with unchanged
density inputs. They do not predict a similar gain during camera motion or live
layout. The candidate's short measured windows, particularly at 100k, are partly
display-refresh limited; the raw paired samples remain necessary context.

## Accumulation counts and advanced rendering

Five paired diagnostic repetitions use 12 measured frames per run:

| Workload | Nodes / edges | Baseline splat passes | Candidate splat passes | Completed frames/s before → after |
| --- | --- | ---: | ---: | --- |
| Difference style edits | 1M / 0 | 12 | 0 | 1.765 → 75.047 |
| Log-ratio style edits | 1M / 0 | 24 | 0 | 0.885 → 73.260 |
| Advanced style edits | 100k / 200k | 12 | 0 | 14.545 → 82.192 |

All five candidate repetitions in each row skip every accumulation pass after
warm-up. Log-ratio retains both of its existing accumulation textures. Advanced
rendering preserves density, AO, weighted edges, shading, and 120 automatic
labels using the GPU label reducer. All 15 paired images match above the channel
threshold. The advanced paired completed-window change has median −82.30% and
range −83.88% to −80.22%.

## Camera motion and capacity checks

The moving-camera trace at 1M nodes redraws 11 changed projections. Its first
requested pose is identical to the settled pose, so the candidate correctly skips
that one accumulation while the baseline draws all 12. Across five pairs the
completed-window change is −7.96% (range −10.07% to −5.95%), with rates of
1.776 → 1.909 frames/s. This includes the initial reuse; it does not establish
a faster splat shader or a comparable improvement during uninterrupted motion.
Every paired image is within the channel threshold.

The 2M-node capacity checks use one pair per case and eight measured style edits:

| Workload | Nodes / edges | Completed frames/s before → after | Accumulation passes before → after |
| --- | --- | --- | --- |
| Difference density | 2M / 0 | 0.762 → 35.445 | 8 → 0 |
| Advanced rendering | 2M / 4M | 0.611 → 5.057 | 8 → 0 |

The advanced case retains all 120 automatic labels with the GPU reducer, plus
AO, shading, weighted edges, and density. Both images are within the channel
threshold. These are single-pair scale checks; the advanced case still runs at
about five completed frames/s because its graph rendering remains expensive.
No peak-memory or 5M-node capacity claim follows from these checks.

## Focused correctness checks

The core candidate (`90c52d3`) passed 953 unit tests, the library build, and all eight focused
browser tests across Chromium WebGL, Chrome WebGL, and native WebGPU. Six new
unit tests cover cache hits and invalidations on both backends, including matrix
mutation, weight/content changes, WASM storage replacement, viewport/target
changes, independent log-ratio targets, custom delegate revisions, and unknown
inputs.

The new browser checks compare cached output with forced fresh accumulation in
both difference and log-ratio modes. These first focused runs passed, but a later native WebGPU matrix run exposed
a timing problem in the DOM screenshot oracle, investigated below. The final
retained-target oracle compares exact GPU output on all three browser projects
and requires style settings to visibly change both difference and log-ratio fields.
They also check camera, bandwidth, quality, CPU positions, selected-node focus,
scaled export, and return to stable rendering. Existing integrated AO/weighted
rendering/density tests pass. Running GPU force layout still redraws every
observed position revision while reusing unchanged weights, with GPU label
reduction active and no uncaptured WebGPU error.

## Final-source confirmation and controls

There are 124 completed runs (62 baseline/candidate pairs) in eleven final
experiments, with no failed or unsupported run and no backend fallback. All 62
paired final images are byte-exact after PNG decoding, including both million-node
WebGL cases and the 2M-node WebGPU checks. The raw timings, effective contracts,
source manifests, commands, and image hashes are retained in
[density-splat-evidence-2026-10-22.json](./density-splat-evidence-2026-10-22.json).

The final `51c09a6` → `08e76fd` uninstrumented confirmation at 1M nodes has five
alternating pairs: completed frames/s median **1.662 → 71.813**; paired completed
window time **−97.69%**, range **−97.73% to −97.61%**; CPU submission p50 median
**0.3 → 0.2 ms**. This confirms the style-edit saving on the final production source.

The isolated `90c52d3` → `08e76fd` cleanup comparison yields 74.906 → 77.108
completed frames/s, median paired time −3.47%, range −3.94% to +5.71%. The cleanup
releases inactive ownership records; its mixed timing range does not establish
an additional speedup. Identical-source `51c09a6` → `51c09a6` controls have median
paired change +0.77%, range −1.86% to +1.78%.

WebGL checks cover all eleven workloads at 10k nodes, preserving their settings
and images. These mostly run near the 120 Hz display cadence and establish no
broad throughput gain; one advanced moving-camera pair is 6.7% slower and is
retained in the evidence rather than discarded. At 1M nodes, single diagnostic
pairs show difference style edits at 1.737 → 77.821 completed frames/s (8 → 0
splats), and log-ratio at 0.848 → 6.564 (16 → 0 splats). The log-ratio candidate
has a slow tail frame; this is a capacity/behavior check, not a repeated WebGL
throughput estimate. The 10k WebGL advanced style case retains 116 visible labels
on both sides, with the same budget of 120.

Cumulative comparisons against `4ea4d49` at 100k nodes use one pair per case:
difference style edits 19.240 → 119.166 completed frames/s; advanced style edits
14.449 → 86.145, preserving 120 GPU-reduced labels. These include earlier accepted
optimizations and must not be attributed solely to this stage.

## Browser matrix and image-oracle investigation

The final production source (`08e76fd`) passes **954 unit tests** and the library
build. The full browser matrix was executed with these outcomes:

| Command | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| `npm run test:e2e -- --workers=4` | 403 | 49 | 7 |
| `npm run test:e2e:headed -- --workers=4` | 418 | 34 | 7 |
| `npm run test:e2e:webgpu -- --workers=1` | 32 | 4 | 3 |

The suite is **not green**. Failures are preserved in the evidence, including the
new oracle failure in the native WebGPU run. The tests inherited a substantial
set of earlier picking, state, export, UI, and label failures; unfamiliar outcomes
are checked serially against the previous production baseline.

The original oracle used a DOM screenshot after waiting for submitted GPU work.
Its cached/fresh difference reproduced 10/10 times in isolation. Repeated fresh
redraws then matched each other, but disabling the cache entirely reproduced the
same failure 5/5 times, and the actual `51c09a6` implementation also failed 5/5.
A test-only compute read sampled the accumulation texture: all sampled channels
were identical before and after forced accumulation in five runs. These controls
show that the initial screenshot failure is not attributable to splat reuse.

The final oracle reads the completed retained render target directly and compares
all decoded channels exactly. It passes nine repeated tests (three per browser
project); the previous baseline passes five native WebGPU repetitions with the
expected always-redraw count assertions. No production readback, delay, extra
render pass, image tolerance, or fallback was introduced. The fixture now uses
unequal positive weight values: normalized Degree and Uniform on a ring produce
identical fields, making a log-ratio image-change check vacuous. Both modes must
now change pixels after style edits and match forced redraws exactly. Failed
bitmap-capture prototypes and a deliberately stopped uncompressed readback run
are recorded as test development, not accepted validation.

The serial failure audit covers 15 tests per source: baseline 6 pass / 9 fail,
candidate 8 pass / 7 fail. Shared failures include standalone/WebGL picking,
transparent export alignment, native WebGPU deterministic picking, and two native
state-image tests. The only candidate-only failure in that audit was a UI default
marker; a further three-run control gives baseline 2 pass / 1 fail, candidate
3 pass / 0 fail. Layout-label continuity and worker cancellation also vary between
runs. No repeatable candidate-only failure was established in this audit. This
supports accepting the density change with the inherited suite failures explicitly
open; it does not certify every feature combination as defect-free.

GPU timestamps, full scheduler CPU traces, dynamic-layout throughput, pick
latency, peak memory, and 5M-node capacity remain unmeasured. Running GPU layout
is a correctness regression here. Faster style edits do not imply faster layout,
camera motion, or general million-node rendering.

## Reproduction

```sh
# Immediate-parent comparison, without diagnostic wrappers.
npm run perf:compare -- --baseline 51c09a6 --candidate 90c52d3 --nodes 100000,1000000 --cases densityStyle2d --frames 16 --warmup 4 --repetitions 5

# Actual one-pass/two-pass accumulation counts at one million nodes.
npm run perf:compare -- --baseline 51c09a6 --candidate 90c52d3 --nodes 1000000 --cases densityStyle2d,densityRatioStyle2d --frames 12 --warmup 4 --repetitions 5 --diagnostics true

# Forced-redraw oracle and live feature regressions.
npx playwright test tests/density-splats.spec.js tests/density-revisions.spec.js tests/postprocess-binding-cache.spec.js --workers=1
```

Only `splat-final-*` experiments contribute to this stage's performance
conclusions; each records whether it used the core or final cleanup source. Earlier `splat-stage3-*` experiments used `0b4464a`, before
the custom-delegate correction; one diagnostic run was deliberately stopped.
They remain local development evidence and are excluded from the final tables.
