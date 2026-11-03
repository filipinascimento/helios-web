# Labels during million-node layout motion

This investigation addresses labels remaining in an old region after zooming and rotating with the layout running, and pauses during label updates. The reproduction uses the built-in Watts–Strogatz scene at `/?session=0&nodes=1000000&seed=1`: one million nodes and two million edges. Baseline source: `25057fe`.

The [machine-readable evidence](labels-million-node-evidence-2026-10-31.json) records source hashes, measurements, test results and baseline audits. The ordinary demo remains available through `npm run dev`; reload an already-open page to pick up the changes.

## Causes and changes

1. **Retention could keep the old camera scale.** A resident's area/visibility score updated only when its sampled position generation exactly matched the latest layout generation. Asynchronous GPU readback seldom meets that condition during a large running layout. The resident therefore kept its earlier zoomed-in priority. After the existing 160 ms tracking-freshness window expires, retention now uses its existing display projection while layout runs. Ordinary short-lag retention keeps its original behavior. Semantic priority remains dominant; this does not make old geometry exact-current or authorize new placement.
2. **Visual repair lost its elapsed-time evidence.** The overlap audit discarded residents whose samples were too old for placement, although SVG kept drawing those samples through the current camera. Repair now audits the actual displayed anchors and current resident offsets. Persistent offscreen display can also make an obsolete resident softly replaceable after 720 ms. Replacement still needs a mature challenger, Scheduler authorization, and successful placement. This is not a hard disappearance rule, and it does not introduce a post-layout cleanup wave.
3. **New selections could inherit older tracking positions.** GPU selection already evaluates each winning node's interpolated world position. The compact result now includes that xyz, and selected entries seed the existing bounded observer cache. Their prefetch no longer requires a second position gather. Older asynchronous completions cannot overwrite a newer cached position generation. A small source-generation token distinguishes network/delegate changes and restarted revision counters; replacing a source invalidates its bounded tracking cache and rejects late selections/readbacks from that source. Camera changes continue to project world positions normally.
4. **Placement repeated work inside an exact search.** A late challenger with unusable geometry could cause all earlier slot combinations to be searched first. Slots are now normalized once per action, impossible groups are rejected upfront, and resident collision requirements are calculated once per option. Incumbent assignments are reused for identical requirement sets. Read-only collision checks use normalized rectangles directly instead of allocating temporary rectangle objects and arrays for every pair. Candidate order, largest-feasible-subset preference, accepted slots, and handoff rules are preserved; there is no time cutoff or lower-quality heuristic.

## CPU, GPU and memory contract

Full-scene candidate projection/reduction remains on WebGPU. The CPU continues to handle bounded text metrics, SVG and label placement; it does not scan or copy the million-node position array. No application-managed buffer refresh or new WASM API is needed.

There are still eight storage bindings in each candidate pass. Candidate records grow from 48 to 60 bytes, adding only the world xyz already evaluated on the GPU. Output remains capped at 4,096 winners, or 245,776 bytes including the header. Only the selected cohort enters the existing bounded tracking cache. This trades a small bounded readback increase for avoiding duplicate position requests for that cohort. It does add three decoded numbers per candidate; it is not literally zero additional CPU instructions.

WebAssembly would not correct the stale-generation rules or change an exponential search into an efficient one. Browser text measurement and SVG also remain browser work. The first intervention is to remove redundant work and prune provably impossible searches without changing the solution.

## Experiments and interpretation

Raw profiles and exact baseline sources are under `artifacts/labels-million-2026-10-31/` (ignored generated artifacts). Chrome used native headed WebGPU/Metal and a CPU sampling profile. Safari was the installed native Safari, not Playwright's WebKit build. GPU workloads ran serially.

The interactive replays are correctness and hotspot diagnostics, **not matched throughput experiments**: evolving layout positions and startup camera fits differ between runs. Chrome uses native pointer rotation; the Safari wrapper uses the same wheel handler and a scripted quaternion rotation. Absolute Chrome/Safari times are not comparable.

Initial running-layout traces exposed stalled membership in both browsers. The original Chrome trace admitted only four membership changes over the post-gesture window. Safari's visible label count fell to 33. Reusing selection positions together with display-based repair restored ongoing turnover and markedly better coverage in the measured Safari replay. Repeat runs and final validation are recorded below.

A separate experiment forcing fresh large-graph tracking reads improved sample age but did not solve field coverage; it was reverted. Skipping repeated canvas-font assignment helped a Chrome microbenchmark, but did not consistently help Safari, so it was not retained.

Refreshing retention scores for every delayed sample fixed coverage but introduced unnecessary churn in tiny-rotation tests. Removing that refresh entirely passed Chrome checks but failed native Safari: visible labels fell to 18. The accepted rule refreshes only beyond the existing 160 ms freshness window. It passed repeated tiny-rotation checks and both native Safari million-node replays. These rejected variants are retained in the raw artifacts, not production.

## Reproduction and regression checks

```sh
npm test
npm run build
npm run test:e2e
npm run test:e2e:headed
npm run test:e2e:webgpu
HELIOS_LABEL_MILLION=1 npx playwright test tests/labels-million-motion.spec.js \
  --project=chromium-webgpu-headed --workers=1
node scripts/benchmark-label-placement.mjs 25057fe
```

The million-node test leaves the camera untouched after the gesture and checks continued membership progress, visible count, and spatial coverage while layout stays running. The placement benchmark compares complete solutions with the prior solver, tests 500 seeded collision cases, and measures late-stale-candidate cases with alternating before/after order. Timing claims apply to the workload measured, not all rendering modes.

For repeatable rendering comparisons, run each invocation separately from tests and other GPU workloads. The harness fixes graph generation, camera steps, viewport, quality settings and backend, alternates before/after order, and archives exact source snapshots. `--settleLabels true` waits for stable labels outside the measured window. Use a new output directory for each run.

```sh
npm run perf:compare -- --baseline 25057fe --candidate WORKTREE \
  --renderer webgpu --nodes 10000,100000,1000000 --cases labels2d \
  --repetitions 3 --frames 60 --warmup 15 --settleLabels true
npm run perf:compare -- --baseline 25057fe --candidate WORKTREE \
  --renderer webgpu --nodes 1000000 --cases advanced3d \
  --repetitions 3 --frames 24 --warmup 8 --settleLabels true
npm run perf:compare -- --baseline 25057fe --candidate WORKTREE \
  --renderer webgl --nodes 100000,1000000 --cases labels2d \
  --repetitions 2 --frames 60 --warmup 15 --settleLabels true
```

## Validation results

### Placement CPU comparisons

The seven-candidate late-stale fixture originally checked 299,598 placements; it now checks six. Median Node timing across five alternating runs on the final source was 120.20 ms before and 0.15 ms after. This is an adversarial regression fixture, not a claimed average frame speedup. All 500 seeded placement cases produced the same complete result (excluding the intentionally reduced work counter).

Eight actual slow placement inputs were captured from native Safari's million-node replay and then replayed unchanged in each browser. After three warmup rounds, eight timed rounds alternated implementation order. The intermediate column includes search pruning and slot reuse; the final column also avoids temporary rectangle allocations.

| Browser | Original, ms per 8-input batch | Search/cache changes | Final | Final CPU-time reduction |
| --- | ---: | ---: | ---: | ---: |
| Safari | 117.5 | 116.5 | 20.0 | 83.0% |
| Chrome | 23.9 | 22.0 | 14.1 | 41.0% |

Every captured input produced identical placement results across all three implementations in both browsers. These are medians for the placement routine, excluding input parsing, result comparison and rendering; for eight rounds, the median averages the two middle batch sums. They are not end-to-end FPS gains. Native Safari's millisecond timer resolution limits precision.

### Native Safari replay and remaining pauses

Two native Safari 26.6.2 replays of the accepted freshness rule completed without runtime errors. During the 12-second post-gesture running-layout windows, visible labels ranged from 95–120 and 92–120. Membership advanced by 187 and 183 changes without further input. The baseline trace fell from 110 visible labels to 33 with only 17 changes. Placement averaged 1.08 and 1.12 ms per call; both runs had a 3 ms p95. Maximum placement times were 10 and 52 ms, and complete measured label-callback maxima were 16 and 55 ms.

This does **not** eliminate every long frame at one million nodes and two million edges. Accepted replays still recorded frame intervals up to 583/285 ms while zooming in and 128/147 ms while zooming out. Label callbacks alone do not account for pauses of that size. The evolving-layout replays do not isolate all remaining rendering, layout, browser scheduling or allocation costs and cannot establish an end-to-end Safari speedup. The matched-input placement comparison supports the CPU reduction above.

Correcting stalled membership restores useful work that the baseline skipped. The complete label callback averaged 5.09 and 4.92 ms in the accepted Safari replays versus 4.28 ms in the frozen baseline replay, while keeping more labels visible and changing membership much more often. These different workloads must not be described as a universal CPU reduction. The contract here is bounded work with no graph-sized CPU scan or application-managed update, plus the measured reduction for identical placement work.

### Million-node motion regression

On baseline `25057fe`, the automated gesture left zero current-target coverage and zero autonomous membership changes during the observation window. It failed the new regression test. The accepted freshness rule passed twice: final-window medians of 96 and 99 visible labels, 15 occupied central-view grid cells out of 16 in both runs, and 291 and 286 autonomous membership changes. Current-target coverage was 52.5% and 36.7%; retention intentionally does not demand exact canonical identity equality.

The final production-source run also passed the small WebGPU camera-oscillation test with one unchanged membership throughout: 100 labels, no additions, removals or replacements. Earlier accepted-rule checks passed three headless tiny-rotation repetitions, four headed continuity checks, and both native GPU six-second rotation/pan quiescence tests. No existing churn threshold was relaxed.

### Test coverage and limitations

Final production source: **1,012 unit tests passed**, library build passed, and both final native GPU tests above passed. The accepted freshness rule also passed the ten targeted checks described above before promotion from its isolated source override.

Full browser matrices were run during implementation. These were not clean, and they predate the final freshness refinement:

| Matrix | Baseline pass / fail / skip | Intermediate candidate pass / fail / skip |
| --- | ---: | ---: |
| Headless command, all configured projects | 439 / 39 / 7 | 431 / 47 / 8 |
| Headed command, all configured projects | 446 / 32 / 7 | 446 / 32 / 8 |
| Native WebGPU, million-node opt-in enabled for candidate | 46 / 2 / 3 | 43 / 4 / 5 |

The candidate native GPU skip count includes two serial tests not run after a failure. Both subsequently passed in the accepted-rule checks. The headless/headed counts include the new opt-in million-node test as skipped. The entire browser matrix was not rerun after the last refinement; final validation focused on the affected continuity, quiescence and million-node behavior, alongside all unit tests and a build.

New failure occurrences were audited in **20 isolated baseline/candidate pairs**, using the same current test fixtures and dependencies. Thirteen pairs passed on both sources. Five failed on both: four occurrences of a missing startup overlay and one deterministic native picking test. Two tiny-running-layout-rotation occurrences passed baseline and failed the intermediate candidate; these were real regressions from unconditional score refresh. The accepted freshness gate resolved them in repeated focused tests. Other new matrix failures did not reproduce in the isolated comparisons. Full raw failures remain in the evidence; this is not a claim that every browser test or pipeline is green.

### Matched rendering performance

All **32 final-source runs / 16 matched pairs** completed without run errors. These workloads use static layout, a fixed moving-camera trace, the same label budget and quality settings, and alternating baseline/candidate order. The machine was an Apple M4 with 32 GiB RAM, native headed Chrome 156 and Metal WebGPU. The archived candidate source hash matches the final production tree (`0ec9c063e645a55c0b6a05356d3b32ca0ab0c474b187528abf51bc2869bc49b8`).

The metric is completed-window milliseconds per frame, including the final queue drain, not display FPS or an isolated GPU-pass timer. Positive percentages mean slower. Medians below summarize paired percentage changes; an even number of pairs uses the mean of the two middle values.

| Backend / workload | Nodes | Pairs | Median time change | Pair range |
| --- | ---: | ---: | ---: | ---: |
| WebGPU, 2D labels | 10,000 | 3 | +0.06% | −1.91% to +2.10% |
| WebGPU, 2D labels | 100,000 | 3 | +1.12% | −5.44% to +4.45% |
| WebGPU, 2D labels | 1,000,000 | 3 | +0.15% | −2.68% to +5.21% |
| WebGPU, advanced 3D | 1,000,000 | 3 | −1.22% | −2.67% to −0.79% |
| WebGL, 2D labels | 100,000 | 2 | +1.16% | +0.22% to +2.09% |
| WebGL, 2D labels | 1,000,000 | 2 | −0.45% | −1.64% to +0.74% |

These results are essentially flat at this precision and repetition count; they do not establish a general rendering speedup. The WebGL 100k runs were both slightly slower and are reported as such. No confidence interval or statistical significance is claimed. The advanced workload includes two million quad edges, density, labels, weighted transparency, shaded nodes and ambient occlusion. It remained expensive on both versions: approximately 644–662 ms per completed frame. Its short 24-frame runs are capacity/regression evidence, not a precise throughput estimate.

All 12 WebGPU pairs and three of four WebGL pairs had identical final screenshots. One WebGL 100k pair differed in 0.169% of pixels: both showed 120 labels, with 119 identities shared and some different retained placements. Both screenshots were inspected. This is consistent with asynchronous label history, but it is not exact image parity and is retained in the evidence. Screenshot equality alone is not a substitute for feature tests.

An earlier exploratory sweep also covered advanced 2D and smaller advanced 3D scenes. Its 47 completed runs / 23 pairs predate the final placement and freshness changes and are explicitly separated in the evidence. They are not used as final-source performance claims.

### Remaining work

The reproduced freeze is repaired, and identical-input placement CPU work is substantially cheaper. Full-scene rendering, GPU layout, browser scheduling and occasional placement spikes still merit separate profiling if further interaction smoothness is required. The present data do not establish which remaining component dominates every pause. A later optimization should retain the current label budget and visual settings, measure these components separately, and compare the same scene and interaction trace before changing architecture or moving bounded placement into WASM.

