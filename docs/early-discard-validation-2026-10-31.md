# Early-discard follow-up validation

Early vertex rejection is enabled on WebGPU and WebGL after this follow-up against
accepted production source `eb691fa` (renderer-equivalent to `d8cdf21`). The GPU geometry cache and
label atomic guards remain experimental and disabled in production. The preceding
[experiment report](gpu-experiment-results-2026-10-31.md) remains unchanged as the
record of its original measurements. The [machine-readable evidence](early-discard-validation-evidence-2026-10-31.json)
contains the new batches, comparisons, source/harness hashes and browser audit.

## Why the earlier screenshots were insufficient

The previous harness waited 1.5 seconds at the final camera pose and checked only
that labels were nonempty. That does not establish that asynchronous reduction,
tracking, fades, placement springs and pending wakeups have completed. It also
cannot make a history-dependent label layout identical between runs with different
rendering cadences.

The new optional `--settleLabels true` check waits for the existing label system to
report quiescence, verifies that asynchronous/transition work is absent, and requires
unchanged label text, coordinates and opacity for 500 ms. It fails after 70 seconds;
it never substitutes an unverified screenshot. It records before/after state and
wait duration. All of this is outside the timed window. It does not reset history,
change selection policy, hide labels, or update graph buffers.

The initial two-million-node rerun still has different final label placements even
with this stronger idle check. Waiting alone therefore does not resolve cross-run
pixel parity. The original discrepancy must not be retroactively described as only
an unfinished animation.

## Same-input shader and label-candidate oracle

`--discardOracle true` adds a WebGPU-only validation after the ordinary screenshot
and timing. It operates only on the early-discard candidate:

1. Keep the graph, camera, prepared frame, styles and existing GPU data fixed.
2. Stop automatic scheduling for the oracle; use direct renderer calls so label
   history does not advance between shader versions.
3. Compile the original vertex shaders by removing precisely the experimental
   early-return statements. Compile the candidate shaders unchanged into separate
   shader/pipeline caches, retaining the same bindings and rendering features.
4. Render original → candidate → candidate → original into the same framebuffer.
5. Compare SHA-256 hashes of every RGBA byte. After each draw, run the existing GPU
   label reducer and compare full bounded canonical candidate columns and counts.
6. Require evidence that both versions actually compiled, reject GPU errors or
   mismatches, and restore the original caches, target, methods and scheduler.

This isolates whether the shader changes geometry/advanced-rendering output or GPU
label candidate inputs. It does not claim that time-dependent label transitions in
two independently scheduled browser sessions must be identical. Buffer readbacks,
reference compilation and capture logic belong only to this test harness; they
are not production CPU work.

## Evidence locations

New raw reports, source archives, harness snapshots, timings and screenshots use
`artifacts/performance-comparison/discard-validation-*`. Logs and orchestration
are under `artifacts/early-discard-validation/`. Existing artifacts are retained.

## Label discrepancy results

At 2M nodes / 4M edges, all three same-input cases pass: discarded advanced
rendering, advanced picking, and ordinary advanced rendering. Every one of the
four draws per case has identical RGBA and GPU label-candidate hashes, with no
GPU validation errors. The smaller 10k smoke also passes. A native browser oracle
adds 2D/3D × line/quad weighted rendering with state discard, density and 3D AO,
requires a nonblank framebuffer, and verifies the same original/candidate parity.

The three repeated **identical-source** discarded-advanced pairs reproduce the
large screenshot variability after both runs report idle labels:

| Pair | Any-RGBA differing pixels | Label state difference |
| --- | ---: | --- |
| 1 | 0 | Exact |
| 2 | 687 | Label 8799 occupies different stable slots |
| 3 | 587 | One run has 118 labels, the other 120, with two additional IDs |

This demonstrates that the cross-run image equality gate was conflating renderer
equivalence with temporal label-state equivalence. The unchanged label system can
retain different valid placements/membership after different frame timings. The
same-input oracle isolates the renderer and its GPU label inputs and finds them
exact. No label policy is changed to force identical screenshots.

The full new benchmark record has 21 timing/image pairs; 16 are byte-exact and five
retain the documented integrated label differences (including two identical-source
pairs). The same-input checks are separate from those screenshots, not replacements
that erase the original differences.

## Visible-workload timing recheck

Five alternating-order pairs at 1M nodes / 2M edges, 20 warm-up and 80 measured
steps, give the following completed-window time changes:

| Comparison | Median paired change | Pair range |
| --- | ---: | ---: |
| Early discard versus accepted source | −1.76% | −3.72% to +1.76% |
| Identical-source control | +2.46% | −3.83% to +3.03% |

These results do not establish a visible-scene speedup, but do not reproduce the
initial 7.31% median slowdown either. Earlier repeats gave +0.88%. Controls are not
subtracted as a calibrated correction. The strong benefit remains conditional on
explicit discarded geometry: the preceding five-pair 1M measurements gave 89.12%
less completed frame time on WebGPU and 87.39% on WebGL for the 90%-discarded 2D
scene. Those measurements use exactly the same renderer source as this candidate.

The candidate source-tree SHA-256 is
`ce3019bbfffa686a9bce8f1e51608a8f843c1f04cff87f54f9467693d8828759`;
the working-tree source hash was checked against the measured snapshot before
the full browser matrix. Production changes are confined to the node and edge
vertex shaders, with unchanged resources, uploads, CPU geometry work and API.

## Regression validation

The enabled source passes all **1,003 unit tests**, the library build, and the
focused native same-input/discard-restoration tests. The complete required browser
matrix ran after freezing the source and separately from performance measurements:

| Suite | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| Headless, four workers | 439 | 39 | 7 |
| Headed, four workers | 446 | 32 | 7 |
| Native WebGPU, one worker | 46 | 2 | 3 |

These are **not green full-suite results**. The previous full audit also had
failures: 37 headless (including one timeout), 29 headed, and three native WebGPU.
The current source adds five browser outcomes in each broad matrix and three in
the native project, so raw pass/fail totals alone are not a regression comparison.
Failure identities were matched by file, test title and browser project. Four
headless and six headed failure occurrences were absent from the corresponding
older failure set; none were new in the serial native suite.

All ten new failure occurrences were then replayed serially against original and
candidate shaders using identical current fixtures and dependencies. A Vite
override served only the three shader modules from `eb691fa` for the baseline;
all other production sources match. The evidence includes the override and replay
scripts plus every result/error.

| Replay outcome | Test occurrences |
| --- | ---: |
| Passed on both versions | 7 |
| Failed on both versions | 2 |
| Failed on baseline, passed on candidate | 1 |
| Passed on baseline, failed on candidate | 0 |

The two shared failures are the Chrome docs-boot missing resources (404) and
headed Chrome supersampling edge-width threshold. The Chromium supersampling
case fails on baseline and passes on candidate; its changing sampled ratio is
not treated as an optimization benefit. Worker cancellation, hover anchoring,
random-position layout and the three headed label cases pass on both versions.
There are 15 passing and five failing replay outcomes in total. These isolated
replays find no new reproducible shader regression; they do not turn the concurrent
full suite green or establish that its timing-sensitive failures cannot recur.

The focused discard/state and no-state color-restoration tests pass on both
WebGL browser projects and native WebGPU. The matrix also passes the new
same-input shader/label oracle, weighted-transparency filter/color/mode/resize/export
checks, density mutation/export checks, GPU force-layout compatibility, exact
WebGPU picking/depth/filter/overlap checks, and demanded shader-variant checks.
Older broad tests still expose label/UI/export/picking/state issues; their errors
are retained in the evidence rather than dismissed or hidden by retries.

## Acceptance scope and limitations

This accepts the measured early-return implementation for explicitly discarded
states. Each vertex of a node/edge uses the same decision, placing the complete
primitive outside the clip volume before its remaining geometry/visual calculations.
The existing fragment discard checks stay in place. No visibility-list compaction,
CPU culling, extra buffer, dispatch, per-frame upload or public update API is added.
Existing density, label selection and picking policies remain unchanged.

All measurements are from one Apple M4 with 32 GiB RAM using Chrome
156.0.8078.80. The earlier proposal to repeat on another GPU has **not** been
completed. These results support a conditional benefit on the measured hardware,
not a guarantee of unchanged cost on every GPU/browser. No dynamic-layout
throughput improvement is claimed. The short large-scene runs establish capacity
and parity, not statistically reliable speedups.

The new record contains eight batches, 42 successful runs and 21 timing/image
pairs. Earlier multi-size/backend discard timing results remain in the preceding
report and are not counted again here. GPU geometry caching and label atomic
guards remain disabled; no timing improvement beyond noise was established for
either under the acceptance criteria.

## Reproduction

Run performance commands sequentially, with no simultaneous rendering tests.
Choose a fresh output directory per invocation. `eb691fa` is a fixed historical
baseline; the idempotent transform can also compare it against the enabled
working-tree source by changing only `--candidate WORKTREE`.

```sh
# Visible-scene confirmation and its identical-source control.
npm run perf:compare -- --baseline eb691fa --candidate eb691fa --experiment discard-vertex --renderer webgpu --nodes 1000000 --cases edges2d --frames 80 --warmup 20 --repetitions 5
npm run perf:compare -- --baseline eb691fa --candidate eb691fa --experiment none --renderer webgpu --nodes 1000000 --cases edges2d --frames 80 --warmup 20 --repetitions 5

# Large integrated same-input parity, outside timing.
npm run perf:compare -- --baseline eb691fa --candidate eb691fa --experiment discard-vertex --renderer webgpu --nodes 2000000 --cases discardedAdvanced3d,advancedPicking3d,advanced3d --frames 8 --warmup 4 --repetitions 1 --settleLabels true --discardOracle true

# Source-identical idle-label variability.
npm run perf:compare -- --baseline eb691fa --candidate eb691fa --experiment none --renderer webgpu --nodes 2000000 --cases discardedAdvanced3d --frames 8 --warmup 4 --repetitions 3 --settleLabels true

# Focused correctness and the complete browser matrix (separate from timings).
npx playwright test tests/early-discard.spec.js tests/performance-discard.spec.js --project chromium-webgpu-headed --workers 1
npm test
npm run build
npm run test:e2e -- --workers 4
npm run test:e2e:headed -- --workers 4
npm run test:e2e:webgpu -- --workers 1
```
