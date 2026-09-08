# Running-layout label region repair — 2026-09-08

## Reproduction and cause

The user's open Chrome tab (`localhost:5173`, 10,000 nodes / 20,000 edges)
exposed 120 displayed labels, 120 display-only labels, 120 target-only labels,
zero current-target coverage and zero replacements. The original label set could
remain indefinitely even after the independent selector preferred an entirely
different set. The screenshot's concentrated, unreadable region was real.

Two rules combined to cause this:

1. Collision persistence restarted whenever either rectangle moved over four
   pixels, including a pair that remained overlapped while moving together.
   Running layout and rotation could prevent collision repair from maturing.
2. Conflict repair could only move retained slots. An obsolete incumbent whose
   priority tied a current candidate remained protected even when its text was
   persistently overlapped and its placement repair failed.

The faster geometry sampling from the preceding change kept labels attached to
nodes; it could not repair that membership/placement deadlock.

## Implementation

`LabelSystem` now measures continuous overlap of each pair using elapsed
Scheduler time. Separation, unusable/stale geometry and identity resets discard
that evidence. Position changes alone do not discard continuous overlap.

After 240 ms a pair can try local slot repair. If substantial overlap persists
for another 480 ms, a noncanonical resident can become eligible for replacement.
Substantial means at least 25% of the smaller rectangle's area; marginal edge
contact cannot earn the significant-overlap dwell. If both residents are current
canonical members, they retain the local slot-repair path.

Eligibility still requires a mature challenger, valid collision-free placement,
re-entry cooldown and a fired Scheduler deadline before any membership action.
Replacements remain paired fades. Failed placement retains the incumbent; there
is no exit-then-refill queue. The rules do not introduce render-count dynamics,
a global action quota or a graph-scale position copy. The bounded pair evidence
reuses records while they remain live.

Additional collision-driven replacement eligibility is available during a
running layout or a manual pointer/wheel gesture. Once those stop, unresolved
conflicts do not become a deferred membership cleanup wave; already committed
fades finish. Programmatic fit animations keep their existing material-view
adoption path. An initial trial allowed quiet-scene collision replacement and
failed the release checks; that behavior was removed before final validation.

## Acceptance tests

`labels-region-repair.spec.js` runs a real WS network for five seconds, rotates
it with layout still running, holds the pointer for another 1.5 seconds, and
continues observing the running layout after release. It measures actual SVG
text rectangles independently of the placement diagnostics. It requires visible
label changes while held, current-target adoption, continued visibility and at
most 12 significant text intersections at the 95th percentile of the final second.
The measurement calls a text intersection significant above 15% of the smaller
text box, stricter than the 25% replacement-eligibility threshold.

Loading the saved pre-change module through a Playwright route makes this test
fail: zero changes, zero coverage and 71 overlapping pairs at the final-second
95th percentile. On the repaired source, the first final-matrix run measured
76 changes by the end of the held interval, including 16 during the hold, 20%
current-target coverage and four overlapping pairs. That run initially failed
an arbitrary greater-than-20% exact-ID-coverage assertion. The assertion now
requires actual current-field adoption plus held-pointer progress and readable
geometry: retention deliberately allows a noncanonical subset. Raw coverage is
still retained in every trace.

Some older continuity assertions explicitly banned collision-driven replacement
and capped total changes across a long orbit. Those assertions could certify the
frozen, overlapping field and were removed. The suites retain spatial/Jaccard,
re-entry, false-batching, tracking and post-release checks. The tiny-rotation
case keeps its 95% continuity check for IDs outside explicitly recorded collision
handoffs during their fade interval; raw whole-field Jaccard is still reported.
Every ID remains subject to alternation and rapid on-screen reappearance checks.
The final tiny-rotation run measured raw p05 Jaccard 0.959, unaffected p05 1.0,
zero rapid reappearances, zero alternations and zero false batching.

Unit tests cover moving continuous overlap, local repair before replacement,
separation/stale-evidence resets, marginal-to-significant overlap dwell,
programmatic-animation exclusion, no post-release collision replacements, and
collision eligibility without Scheduler authorization producing no replacement.

## Final validation

- **898 unit tests passed**; production build and `git diff --check` passed.
- **19 WebGPU interaction/render-continuity checks passed** on the final source.
- The new WebGPU overlap acceptance passed **three consecutive runs**, with
  final-second p95 overlap counts **4, 2, 2**. Current-target coverage was
  **30%, 23%, 33%**, and all runs changed labels while the pointer remained held.
- **20 WebGL checks passed**, including the new acceptance: p95 overlap **7**,
  current-target coverage **35%**, and **16** changes during the held interval.
- In the user's existing Chrome tab, restarted/reheated layout and rotated in
  both directions. The visible label set changed into new regions. Temporarily
  disabled Stop at min temp to keep that manual check running, then restored it
  and scrolled the right panel back up.
- A Node microbenchmark of the bounded conflict audit with 120 moving residents
  measured p95 **0.237 ms before / 0.281 ms after** per invocation (1,500 measured
  calls after warmup). This measures the collision audit alone, not end-to-end
  browser frame time. See `profile-collision.mjs` and `profile-collision.json`.

## Evidence and commands

Artifacts are in `artifacts/labels-region-repair-2026-09-08/`:

- `LabelSystem.before.js`, `before-webgpu.json`, `before-webgpu.png`: original code and reproduction.
- `trial-webgpu.json`, `trial-webgpu.png`: first overlap improvement; not the final release policy.
- `acceptance-before.log`: the new regression failing on the saved original module.
- `interactions-webgpu.log`, `refined-webgpu.log`, `grace-webgpu.log`: intermediate failures and refinements.
- `final-webgpu.log`, `repeated-webgpu.log`: final-source interaction checks and repeated overlap acceptance.
- `final-webgl.log`: complete WebGL interaction and overlap acceptance.
- `unit-all.log`, `unit-transition.log`, `build.log`: unit/build verification.

The reproduction script uses an existing dev server on port 5173. `LEGACY=1`
intercepts only that isolated page's `LabelSystem` module with the saved original
source; it does not modify the worktree or the user's tab.

```sh
TAG=current node artifacts/labels-region-repair-2026-09-08/reproduce.mjs
LEGACY=1 TAG=original node artifacts/labels-region-repair-2026-09-08/reproduce.mjs
HELIOS_WEBGPU_ALL=1 HELIOS_REQUIRE_WEBGPU=1 npm run test:e2e:webgpu -- tests/labels-region-repair.spec.js --workers=1
```

This is a repair of the reproduced 10k-node running-layout defect, not a claim
that every transient overlap or million-node active-layout bottleneck is solved.
