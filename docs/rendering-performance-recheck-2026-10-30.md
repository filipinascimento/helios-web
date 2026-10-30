# Rendering performance recheck

The changes provide specific benefits, not a universal speedup. Fresh comparisons
confirm much faster density style edits and faster million-node WebGL uploads.
They also show small CPU submission costs in some cases. Combined rendering with
2M nodes and 4M edges remains slow on both revisions; the earlier single-pair
slowdown did not repeat consistently. The previous short summary emphasized the
gains too strongly.

This review tests production commit `624cd2e` without changing renderer code.
WebGL texture retention is compared with its immediate baseline `d9ab43b`.
The density camera comparison uses `51c09a6` → `d9ab43b`; the native WebGPU style
comparison uses `51c09a6` → `624cd2e`, whose additional WebGL changes do not run
on that backend. Each pair uses the same dependencies, generated data, harness,
viewport, and requested/effective feature settings.

## Fresh measurements

Negative time change means **less time per completed frame**, hence faster.
Positive means slower. Completed-window time includes the final GPU drain;
it is neither presented FPS nor a GPU pass timer. CPU submission includes
browser/driver waits and excludes work outside `renderer.render`.

Values before and after are medians of run measurements. Percentage changes are
medians of paired time ratios, so they need not equal the ratio of those medians.
No overall average is meaningful without knowing how often each workload occurs.

| Workload | Valid pairs | CPU submission p50 before → after | Completed frames/s before → after | Paired time change | Paired range |
| --- | ---: | --- | --- | ---: | --- |
| WebGL position edits, 100k nodes, 120 frames | 5 | 4.6 → 5.0 ms | 119.510 → 119.617 | −0.09% | −0.46% to +0.06% |
| Same workload, 360 frames | 5 | 4.8 → 5.0 ms | 119.872 → 119.888 | −0.02% | −0.13% to +0.11% |
| WebGL position edits, 1M nodes, 120 frames | 5 | 24.6 → 22.2 ms | 37.970 → 41.219 | **−7.83%** | −8.32% to −7.13% |
| Advanced WebGL position edits, 100k nodes / 200k edges | 5 | 82.3 → 83.9 ms | 11.151 → 11.027 | +1.21% | −0.35% to +2.95% |
| Advanced WebGL position edits, 2M nodes / 4M edges | 6 | 1741.3 → 1736.5 ms | 0.5363 → 0.5374 | −0.19% | −1.37% to +0.95% |
| Advanced WebGL camera motion, 10k nodes / 20k edges | 5 | 5.0 → 3.9 ms | 111.972 → 112.761 | −1.62% | −4.45% to +6.19% |
| Native WebGPU density style edits, 1M nodes | 5 | 0.3 → 0.4 ms | 1.504 → 61.468 | **−97.50%** | −97.71% to −97.28% |

Advanced cases retain density, labels, AO, shading, and weighted edges. They show
120 visible labels at 100k/10k and 113 at 2M on both revisions, with the same
budget of 120. Position-edit workloads exercise the existing CPU-backed input
path; they do not measure GPU force-layout throughput. The density style workload
holds positions and camera fixed, allowing accumulated density to be reused.
Its large gain does not apply to changing positions or camera motion.

## What the slower cases mean

The 100k upload tests remain near display cadence. Their CPU medians rose in both
fresh series, by 0.4 ms and 0.2 ms, so it is incorrect to claim that this change
always lowers CPU time. The longer series has higher CPU p50 in four of five
pairs. However, its identical-source control also has substantial CPU variation:
paired changes range from −22.9% to +32.4%, while completed-frame timing stays
nearly constant. The small CPU cost deserves profiling; these measurements do
not establish its exact size across devices or sessions. The upload code removes
large copies but adds state handling and subimage calls; this is a plausible
tradeoff, not a measured attribution to one API call.

Density style edits similarly show a small absolute CPU increase, 0.3 → 0.4 ms,
while eliminating far more repeated GPU work. No graph calculation was moved
from GPU to CPU. Avoiding redundant work can improve total frame time without
every individual timing metric improving.

The 100k advanced workload is 1.21% slower in the new series. Its identical-source
control spans −3.09% to +2.24%, so the observed change overlaps ordinary run
variation. This is not evidence of a combined-scene speedup, nor proof that a
small regression is impossible.

The 2M advanced result is essentially unchanged. Its identical-source control
spans −2.02% to +0.87%, overlapping the before/after range. The previous +2.47%
single-pair slowdown is not a repeated result. Both revisions remain near
0.54 completed frames/s in this scene: texture retention does not solve the main
cost of rendering and recomputing density under position motion. The seeded
long edges deliberately produce heavy overdraw; this rate is not a claim about
every real graph with 2M nodes.

The million-node upload benefit is consistent in all five new pairs, following
both positive series from October 22. The fresh identical-source control has
median time change +0.27%, with an outlier range of −7.87% to +5.79%; this is why
one pair alone would be inadequate. Camera motion has mixed before/after results
and no demonstrated general speedup or repeatable slowdown.

## Validation and failed runs

There were **134 attempted runs**, yielding **66 comparable pairs**. One 2M
baseline browser closed during evaluation, invalidating that pair. The error
contains no cause beyond the closed page/context/browser. The failed run remains
in the evidence and contributes no timing gain. Two additional complete pairs
were run, producing six valid large-scene pairs in total; none were discarded
because they were slow.

**44 of 66 comparable image pairs are exact after RGBA decoding.** Eleven unequal
pairs occur in identical-code controls and eleven in before/after comparisons.
Label membership/placement varies in the smaller advanced scenes on both sides;
visual inspection of the largest 100k candidate difference showed changed labels.
Tiny non-label image differences also occur in the unchanged-code upload controls
and one density style pair. These screenshots do not establish universal visual
parity, and the image tolerances have not been relaxed.

Fresh focused checks passed **17 unit tests and five headed browser tests**,
including native WebGPU. They cover benchmark arithmetic, density reuse and
invalidation, and integer/float texture uploads, padding, flips, resizing, and
pixel-store state. The browser oracles compare retained uploads with full uploads
and cached density with forced redraws. The full browser matrix was not rerun for
this source-unchanged review; its previously documented failures remain unresolved.
See the [October 22 report](./webgl-texture-retention-results-2026-10-22.md) for that
matrix and baseline controls.

## Environment and reproduction

All fresh pairs ran sequentially on the same Apple M4 with 32 GiB RAM, Metal-backed
rendering, 1280 × 720 viewport, and DPR 1. No other rendering tests ran during the
benchmarks. Chrome is now `156.0.8078.80`, versus `156.0.8078.48` on October 22;
Node changed from `v24.10.0` to `v22.16.0`. Dependency and lockfile hashes match.
Only the README differs between the old long-window harness and the current
harness; executable benchmark code is unchanged. Absolute rates across the two
dates should not be attributed solely to this code change.

```sh
npm run perf:compare -- --baseline d9ab43b --candidate 624cd2e --renderer webgl --nodes 1000000 --cases positionUpdates2d --frames 120 --warmup 20 --repetitions 5
npm run perf:compare -- --baseline d9ab43b --candidate 624cd2e --renderer webgl --nodes 100000 --cases positionUpdates2d --frames 360 --warmup 60 --repetitions 5
npm run perf:compare -- --baseline d9ab43b --candidate 624cd2e --renderer webgl --nodes 2000000 --cases advancedPositionUpdates3d --frames 16 --warmup 4 --repetitions 5
```

For each texture-retention workload, use `--candidate d9ab43b` for an identical-code
control. Every actual command, raw sample, source identity, contract, failed run,
image hash, and fresh test result is retained in the
[machine-readable evidence](./rendering-performance-recheck-evidence-2026-10-30.json).
