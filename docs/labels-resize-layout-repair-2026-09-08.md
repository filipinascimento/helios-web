# Resize and running-layout label repair — 2026-09-08

The user's window/panel resize and running-layout report exposed a visual defect
that the preceding membership tests missed. Keeping the same label IDs did not
mean keeping their text attached to the corresponding nodes.

## Reproduced defects and repairs

The observer reprojects its newest sampled world positions through the current
camera. Placement evidence deliberately expires after 160 ms during layout, but
the display path also used that cutoff. On expiry it fell back to the resident's
old placement rectangle, which was often far from the last rendered text. The
next usable sample jumped back to the node. This caused alternating old/current
positions during resize and motion without any membership counter changing.

Display tracking now has its own coordinates from the newest sampled world
position and keeps following the current camera across that cutoff. Missing
samples hold the actual last displayed anchor. Placement and membership retain
their existing freshness checks; stale positions gain no admission or replacement
authority. The display-anchor cache is bounded by the resident set and cleared
on lifecycle resets.

The tracking-only path also lacked camera clipping, while running layout could
keep a behind-camera resident because its sampled position was not exact-current.
SVG rendering now rejects unsafe camera projections on every path, including
lagged tracking. CPU and GPU candidate reduction both reject the near/far clip
planes. Camera-plane samples with zero homogeneous W remain explicit invalid
observations instead of disappearing from the observation map and leaving an old
visible rectangle alive. Camera matrices use clip depth [-w, w] on both backends.
An old hover hit also stops producing a forced overlay if the changed camera/layout
projects that node outside the clip volume; an outdated pointer coordinate cannot
resurrect it.

Temporary visual suppression used to end with an immediate full-opacity return.
Reappearance still needs its fired Scheduler deadline, and now begins at zero
opacity and fades using the existing transition duration. Frames animate an
authorized fade; they do not authorize reappearance or membership.

## Evidence

The saved pre-fix implementation fails both new real-WS 2D/3D visual browser
tests. Independent projection of sampled world coordinates is compared with the
actual SVG anchor attributes after each render, across native window resizing,
native panel-handle dragging, and running-layout camera motion. The 3D test also
moves the camera into the network and requires behind-camera observations to
occur, with none of those labels visible.

Pre-fix maximum anchor errors:

| Test | Window resize | Panel resize | Layout motion | Camera crossing |
| --- | ---: | ---: | ---: | ---: |
| 3D | 319.52 px | 413.04 px | 9.69 px | 1741.36 px |
| 2D | 257.27 px | 303.73 px | 302.59 px | — |

The pre-fix 3D test rendered 8,477 unsafe label observations. The new regression
has a one-pixel maximum anchor-error gate and requires zero visible unsafe
projections. These comparisons verify correspondence to the newest sampled world
positions, not a zero-latency read of every GPU vertex.

A separate recorded probe found 85 >100 px jumps touching the stale state during
resize and 1,841 during rotation before the repair; both counts became zero.
After moving the camera inside the graph, unsafe visible samples fell from 3,857
to zero and abrupt full-opacity appearances fell from 24 to zero. The runs have
separate layout trajectories, so these counts are reproduction evidence rather
than a deterministic benchmark. Raw data and the comparison script are saved.

## Validation

- 893 unit tests passed. Six new unit cases cover the reproduced cutoff rollback,
  camera/clip rejection, invalid camera-plane observations, and authorized re-entry
  fading, plus an old hover hit overriding camera clipping. The rollback, invalid-sample, display-clipping, fade, and hover cases
  failed before their fixes.
- Production build passed.
- New native WebGPU visual regressions passed in both 2D and 3D; actual GPU
  candidate clipping also passed.
- The full headed WebGPU run had 24 passes, two failures, and two tests skipped by
  a serial suite after failure. The failures were old checks requiring membership
  turnover, not the new visual checks. A focused repeat passed the original two
  failing cases twice each, but one slow-pan repetition also reported zero
  turnover (six passed, one failed, one skipped overall). Those intermittent
  membership checks remain unresolved; the full suite is not claimed clean.
- Full headed forced-WebGL matrix: 25 passed. Its 2D/3D visual tests had maximum
  anchor error below 0.001 px and zero visible unsafe projections.
- Repeated WebGPU visual/reducer checks: 10 passed (five checks, twice each).
  Both dimensions stayed below 0.001 px maximum anchor error; the 3D runs
  observed 8,704 and 5,965 unsafe resident projections and rendered none.
- The final hover guard has its own failing-before/passing-after unit regression.
  Final hover + visual browser verification passed three checks on each backend
  after that guard, with no page errors and the same sub-pixel anchor agreement.

No membership assertion was relaxed in this repair. The existing interaction
policy, including adaptation during input and Scheduler-only soft membership
authorization, remains in place. Dense-label collision tradeoffs and million-node
whole-scene throughput limitations from the preceding review remain applicable.

## Scale recheck

The million-node WS scene was rerun with static seeded positions and moving
cameras in both dimensions and backends. It is not a million-node force-layout
benchmark. The additional tracking state stayed within the bounded resident
population, with 120 residents observed and no page errors.

| Backend | Mode | Whole frame p50 | Whole frame p95 | Label tracking p95 |
| --- | --- | ---: | ---: | ---: |
| WebGPU | 3D | 33.1 ms | 34.3 ms | 0.5 ms |
| WebGPU | 2D | 41.6 ms | 50.0 ms | 0.8 ms |
| WebGL | 3D | 58.3 ms | 75.1 ms | 0.7 ms |
| WebGL | 2D | 58.3 ms | 75.0 ms | 1.0 ms |

Tracking is one label stage, not the whole label pipeline. The scene remains below
60 FPS at one million nodes on this M4 Mac. These probes preceded the final,
hover-only clipping guard; base tracking and candidate code were already final.

## Reproduce

```sh
npm test
npm run build
HELIOS_WEBGPU_ALL=1 HELIOS_REQUIRE_WEBGPU=1 npm run test:e2e:webgpu -- \
  tests/labels-render-continuity.spec.js tests/webGpuLabelCandidateReducer.spec.js --workers=1
HELIOS_LABEL_TEST_URL='/?session=0&renderer=webgl' HELIOS_WEBGPU_ALL=1 \
  npm run test:e2e:headed -- tests/labels-render-continuity.spec.js \
  --project=chromium-webgpu-headed --workers=1
```

Evidence is in `artifacts/labels-followup-2026-09-08/`: pre-fix source, failing
regression logs, full native logs, frame-level recordings, comparison script,
and the patch for this follow-up. `baseline-server.mjs` serves the saved label
modules on port 4191 without modifying the working checkout.
