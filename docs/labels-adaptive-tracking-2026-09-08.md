# Adaptive label geometry tracking — 2026-09-08

## Behavior

Moving WebGPU layouts now use fresh asynchronous sparse position reads for
smaller graphs. Geometry is projected with the current camera on every rendered
frame; the interval controls acquisition of changing world positions.

| Active nodes | Minimum interval between ordinary observation requests | Read policy |
| --- | ---: | --- |
| 1–4,096 | 8 ms | Fresh asynchronous GPU read |
| 4,097–32,768 | 16 ms | Fresh asynchronous GPU read |
| Above 32,768, empty, or unknown | 33 ms | Existing bounded cache/background refresh |

Actual throughput depends on rendered frames and GPU completion. Canonical
warmups and newly hovered labels can request positions between ordinary sampling
deadlines. Compact canonical tokens retain the current scene's size policy;
structural replacements discard that assumption. An explicit internal observer
interval remains fixed; setting it to `null` restores automatic sizing.

CPU-visible and synchronous WebGL geometry already update on each rendered
frame. Camera-only motion continues projecting available world positions each
frame. Label membership, priority hysteresis, visibility re-entry and fades
retain their elapsed Scheduler-time rules. This change adds no release timer,
interaction lock, graph-size scan, full position readback, or per-frame membership
quota.

## Dropped completion repair

Resident tracking and canonical warmup reads share a single in-flight path. If
both completed before the next render, the second completion previously replaced
the first in the ready slot. The resident sample was lost. Before publishing a
second completion, the observer now consumes the previous one into its bounded
world cache after validating against the latest observed scene's structural
token. This does not accumulate a completion queue or authorize label membership.
The regression test reproduced the lost resident sample before the repair and
also checks rejection after an identity change.

## Measurements and validation

Results and reproduction scripts are in
`artifacts/labels-adaptive-tracking-2026-09-08/`. Native Chrome uses WebGPU/Metal,
1280 × 720, with real generated Watts–Strogatz networks, active layout and fixed
camera. Profiles run for five seconds and discard the first second. Sample age
is the elapsed time between the cached world's acquisition timestamp and its
use while rendering a resident label; it is not a direct pixel-error measurement.
Before/after runs use independently generated graphs and are directional local
measurements, not deterministic scene replays or hardware-independent targets.

| Nodes | Median sample age, before → after | P95 sample age, before → after | P95 render interval, before → after |
| ---: | ---: | ---: | ---: |

| 1,000 | 71.9 → 12.4 ms | 113.8 → 22.3 ms | 9.1 → 9.1 ms |
| 10,000 | 71.6 → 14.6 ms | 114.0 → 31.9 ms | 9.4 → 9.4 ms |
| 100,000 | 69.1 → 74.7 ms | 155.6 → 159.5 ms | 12.1 → 12.0 ms |

At 1,000 and 10,000 nodes, median world-sample age fell by about 80–83%,
without a material change in rendered-frame intervals in these measurements.
The 100,000-node cached tier has similar timing to its baseline. The final
one-million-node active-layout run remained bounded (154 IDs in the largest
observed sparse request, world-cache cap 488), but the whole-scene median frame
interval was 226.6 ms and median sample age was 706.8 ms. This is not smooth
million-node active-layout rendering; the configured 33 ms observer interval
cannot overcome a scene that renders only around four times per second. A
separate one-million-node run using the saved pre-change observer measured a
202.9 ms median frame interval and 911.1 ms median sample age. Both versions
therefore show the roughly 4–5 fps limitation; the independent scenes and short
measurement windows do not establish a precise million-node speedup or regression.

All profile runs reported no uncaught page errors. Screenshots accompany the
final profiles. The checked-in browser test asserts fresh sparse reads, one
in-flight tracking read, bounded IDs, and moving-layout sample age in both small
WS modes. Exact interval thresholds, compact canonical tokens, scene replacement,
fixed overrides, and consecutive completions are covered by unit regressions.

Final checks:

- `npm test`: **898 passed**, zero failures or skips.
- `npm run build`: passed.
- Native Chrome WebGPU small-WS adaptive tracking: **2 passed** (2D/3D).
- Native Chrome WebGPU interaction and render-continuity suites: **19 passed**.
- Native Chrome WebGL interaction and render-continuity suites: **19 passed**.
- `git diff --check`: passed.

The interaction suites cover continuous rotation, held/reversed gestures, pan,
wheel zoom/reversal, double-click fit, running/stopped layout, small running-layout
rotations, hover isolation, rendered-size priorities, 2D/3D mode switching,
window/panel resize, and camera/depth clipping. The render-continuity audit checks
actual SVG anchors against the current camera projection of the newest cached
world positions. These passes do not claim to resolve the dense-region overlap
limitations documented in [the earlier interaction audit](labels-interaction-audit-2026-09-08.md).

Reproduce the final profile with:

```sh
TAG=final NODES=1000,10000,100000,1000000 node artifacts/labels-adaptive-tracking-2026-09-08/profile.mjs
```

It uses an existing local dev server on port 5173. `LEGACY=1` substitutes the
saved pre-change observer inside the profiling page only; it does not replace
source files or disturb the running app. Test and profile logs are preserved
alongside the script, including the initial failed completion-order regression
and browser-discovered compact-token policy reset.
