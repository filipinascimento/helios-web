# 3D Label Coherence Experiment Log

Date: 2026-08-23

Authoritative checkout:
`/Users/filipinascimentosilva/Downloads/helios-new/helios-web`

The sibling `archived/helios-web-next` checkout is excluded from every result in
this log.

## Reproducibility and rollback

Each checkpoint under `artifacts/label-experiments/<snapshot-id>/` contains a
manifest, git revision/dirty-state metadata, hashes, the captured source files,
and raw stage results. These artifact directories are intentionally ignored by
git. Restore or compare a checkpoint from its `source/` tree; never substitute
the archived sibling project.

Primary commands:

```sh
node scripts/capture-label-experiment.mjs --id <snapshot-id> --note <description>
node scripts/run-label-experiment-stage.mjs --snapshot <snapshot-id> --stage unit --run-id <run>
node scripts/run-label-experiment-stage.mjs --snapshot <snapshot-id> --stage browser-static-chromium --run-id <run> --workers 1
node scripts/compare-label-experiment-results.mjs --snapshot <snapshot-id> --stage browser-static-chromium --baseline-runs <runs> --candidate-runs <runs> --output-id <comparison>
```

Browser experiment stages now persist bounded raw traces in
`results/traces/<run-id>/`. Passing Playwright attachments alone are not used as
the evidence store because Playwright deletes their output directories.

## Checkpoints

| Snapshot | Purpose | Result |
| --- | --- | --- |
| `baseline-current-2026-08-23` | Pre-change interaction and CPU baseline | 142 curated unit tests passed; seven serial browser cases passed |
| `phase2-unified-geometry-2026-08-23` | One bounded CSS-pixel gap and exact spring settlement | 153 curated unit tests and seven serial browser cases passed |
| `phase1-temporal-audit-2026-08-23` | Scheduler-time metrics and action deadline telemetry | 160 curated unit tests and seven static browser cases passed |
| `phase4-continuous-service-v2-2026-08-23` | Same-build bucket versus absolute replacement-service A/B | 161 curated unit tests passed; both seven-case browser arms passed; candidate rejected |
| `phase5-material-retention-cached-frame-2026-08-23` | Accepted material-only retention and stable cached Scheduler frames | 169 captured-source unit tests passed; current-tree seven-case interaction/hover matrix passed |
| `phase5-final-material-retention-2026-08-23` | Final accepted implementation, tests, and documentation | 169 captured-source unit tests passed; result stored as `results/unit.final-unit.json` |
| `phase5-final-ledger-2026-08-23` | Exact final implementation plus the complete experiment ledger | Self-describing 74-file rollback snapshot; captured-source unit result stored as `results/unit.final-unit.json` |

## Accepted correctness changes

The geometry/quiescence checkpoint fixes concrete contract violations:

- one normalized ordinary gap is carried through canonical selection,
  alternative placement, retained placement, and hover derivation;
- public and UI `offsetPx` use one finite 0-32 CSS-pixel bound;
- all six slots have explicit edge and nearest-point tests;
- alternative placement no longer silently falls back to four pixels when the
  configured gap differs;
- one spring settlement predicate is shared by tracking and transitions;
- settled offsets snap exactly to the identity-local target with exactly zero
  stored velocity.

Compared with the original baseline, the first serial continuous-rotate release
settled in 4.898 seconds instead of 6.390 seconds. Wheel and overlay convergence
had mixed results, so this checkpoint is accepted for correctness, not claimed
as the complete temporal-coherence fix.

## Temporal audit

`LabelTemporalMetrics` evaluates Scheduler-time utility, occupancy, target
coverage, activation intervals, flicker, slot changes, rolling 25/50/100-ms
cohorts, false batching, deadline lateness, and quiet residuals. Transition
changes carry bounded `eligibleAt`, `serviceDueAt`, `dueAt`, `committedAt`, and
`deadlineLatenessMs` fields.

The first controlled static continuous-rotation audit reproduced the reported
wave defect:

- false-batch ratio: 0.94;
- maximum membership edges in a 25/50/100-ms window: 30;
- deadline lateness: 808 ms p95 and 912 ms maximum;
- post-release changes arrived in roughly 467-ms epochs despite distinct
  calculated deadlines.

This evidence rejects the explanation that all observed changes were genuinely
simultaneous.

## Rejected temporal candidate: absolute replacement service

The `eligibilityClock=continuous-service` arm uses an absolute Scheduler service
timeline, preserves fractional progress across rate changes, catches up elapsed
deadlines without a per-render quota, and is off by default.

Comparison artifact:
`artifacts/label-experiments/phase4-continuous-service-v2-2026-08-23/results/baseline-vs-continuous-service-a.md`

The candidate is not promoted:

- continuous-rotate settle time improved 19.7%, but maximum 25-ms edges worsened
  from 26 to 35;
- continuous-rotate p95 deadline lateness worsened 30.0%;
- continuous-rotate target coverage fell 2.4%;
- rotate-burst peak edges improved 26.7%, but target coverage fell 5.6% and
  flicker cycles increased 15%;
- wheel peak edges worsened 6.25%.

This variant remains available only to reproduce and refine the experiment. It
does not change the production baseline.

## CPU planning calibration

Calibration artifact:
`artifacts/label-experiments/phase4-continuous-service-v2-2026-08-23/results/cpu-cutoff-calibration.json`

Nine measured runs followed three warmups:

| Active nodes | Median | p95 | Maximum |
| ---: | ---: | ---: | ---: |
| 500 | 1.863 ms | 2.351 ms | 2.351 ms |
| 1,000 | 3.079 ms | 3.687 ms | 3.687 ms |
| 2,000 | 4.933 ms | 5.429 ms | 5.429 ms |
| 4,000 | 6.442 ms | 7.759 ms | 7.759 ms |
| 8,000 | 9.756 ms | 11.825 ms | 11.825 ms |
| 10,000 | 10.393 ms | 12.548 ms | 12.548 ms |

The experimental `cpuPlanning=lower-exact-cutoff` arm therefore uses 1,000
nodes, the largest measured count satisfying the provisional 4-ms p95 gate.
Boundary tests prove that 1,000 uses exact synchronous work and 1,001 uses the
bounded 4,096-ID sparse route. Production remains `baseline-sync` until paired
sparse-quality and target-age validation passes.

## Deterministic validation substrate

- fixture randomness is seeded through the `seed` query parameter with a fixed
  default;
- the trace recorder caps input events, output samples, and residents per
  sample and never retains graph-scale position history;
- canonical/displayed hashes and bounded resident state are recorded;
- fake-Scheduler replay drives logical deadlines independently from render
  opportunities;
- 30, 60, 144 Hz and irregular schedules produce identical logical actions and
  final hashes in the controlled replay test.

## Current test status

- `npm test`: 841 passed, 0 failed.
- focused trace/temporal/orchestration suite: 52 passed, 0 failed.
- seeded wheel interaction smoke test: 1 passed.
- accepted Chromium interaction matrix: continuous rotate, rotate bursts,
  shift-pan, wheel zoom, layout-stop, hover isolation, and forced-hover overlay
  all passed serially.
- labels overlay, experiment-harness, and labels UI browser tests passed after
  removing the obsolete requirement that slow motion must cause a replacement.
- production build passed.

## 2026-08-24 reported-problem closure

The follow-up WS investigation found four concrete temporal defects rather
than a need for a lower global update rate:

- production challenger evidence survived brief canonical absence, allowing a
  returning regional set to inherit stale dwell and alternate;
- material-only retention still decayed its improvement margin with elapsed
  time;
- retained-conflict clocks accumulated while rectangles were travelling, so
  many independent pairs became eligible together near pointer release;
- active conflict-reflow keys were calculated but not passed to placement, and
  conflict deadlines did not participate completely in Scheduler quiescence.

The accepted correction gives production presets zero absence grace, keeps the
material margin fixed, resets each conflict clock after material rectangle
motion, classifies a large camera gesture from CSS-pixel pointer displacement,
passes conflict-specific reflow through active placement, and schedules each
remaining persistence deadline through the Helios Scheduler. A released or
small-motion conflict gets at most one local retained-slot repair and cannot
start a delayed identity-replacement cascade. There is
still no action-count, tick-count, FIFO, or global label-rate governor: all
independently eligible repairs may commit in one evaluation.

Two geometry/liveness defects were fixed in the same pass. Display-only
residents now contribute their bounded cached entries to placement, true
canonical-count surplus retires after its own elapsed dwell, and WebGL can read
the bounded resident set synchronously from the current rendered position
resource instead of waiting for an older sparse observation.

Validation after these changes:

- `npm test`: 858 passed;
- explicit-WebGL and default-renderer WS interaction matrices: 10 passed each;
- focused overlay, forced-hover, and labels UI: 3 passed;
- repeated running-layout plus small-rotation Jaccard minima: 0.905-0.951,
  with zero A-to-B-to-A alternations and zero anchors beyond 96 CSS pixels;
- CPU reducer medians at 10k/100k/1M: 7.373/29.907/212.486 ms;
- Apple Metal WebGPU reducer p50 at 10k/100k/1M: 2.8/3.4/4.2 ms, with
  111,376 bytes of readback and one request in flight.

## Accepted retention and cached-frame behavior

`retentionLiveness=material-only` is now the production baseline. The isolated
continuous-rotate comparison reduced changes from 96 to 4, replacements from 54
to 0, flicker cycles from 5 to 0, and the maximum 25-ms cohort from 18 edges to
1. The measured visible-utility rate fell about 3.6%, which is accepted in
exchange for the large continuity improvement. The `forced-max-stick` arm
remains available only as a comparison.

The decisive runtime correction is in the exact-current cached Scheduler frame:
it advances fades and elapsed-time membership service with
`alignSharedToCanonical: false`. The previous cached path aligned every shared
resident to the newest canonical slot and could therefore create synchronized
spring motion after the camera or layout had already stopped. Main and cached
paths now preserve the same viable-slot contract.

The accepted serial interaction trace showed:

- 12-second continuous rotate: 11 active membership edges, maximum adjacent
  churn 5, no post-release membership change or replacement, zero frozen
  tracking intervals, and quiescence after about 2.55 seconds;
- shift-pan: retained DOM anchors moved on 99.45% of comparable camera-motion
  observations, zero frozen intervals, maximum target-offset error about 0.04
  CSS px, one post-release addition, and no replacement;
- layout-stop: live density changed across the running-layout samples and the
  final state settled without a pointer nudge;
- forced hover: visible, collision-exclusive, and neutral to base transition
  membership.

## Geometry instrumentation correction

Placement rectangles are top-left geometry, while renderer entries are already
converted by `LabelSystem` to rectangle centers for SVG `text-anchor=middle` and
`dominant-baseline=middle`. A temporary renderer experiment added half the width
and height a second time; DOM/planned comparison exposed the double shift and it
was rejected. The retained renderer contract keeps `x`/`y` as the center.

Browser traces now retain both the planned rectangle and the actual
`getBoundingClientRect()` result. The measured DOM box is consistently about
four CSS pixels narrower than the conservative canvas measurement padding, with
no large or unbounded offset. Hover geometry continues to use the same bounded
0-32 CSS-pixel public gap plus its documented finite clearance.

## Rejected collision-cleanup experiments

Three follow-up arms were not promoted:

1. Collision-forced identity replacement could clear a final field, but a long
   orbit produced excessive active churn and multi-second cleanup backlogs.
2. Per-frame rendered-rectangle suppression guaranteed zero visible overlaps,
   but rotate bursts could finish with only 27 visible labels and layout motion
   could collapse to one incumbent without active vacancy filling.
3. Adding active vacancy filling restored layout density but caused 63-151
   sampled membership edges and an extra replay flip.

The strict zero-overlap assertion was therefore removed from the temporal
continuity gate. Actual/planned overlap counts remain recorded as quality
metrics for the future visibility/depth and 3D-slot experiments; they are not
silently discarded. This preserves the user-requested stable high-density field
instead of hiding or replacing most labels to satisfy one metric.

## Large-N and sparse-quality evidence

The reproducible sparse-quality benchmark compares a fixed 4,096-ID sparse scene
against exact host-equivalent selection:

- 2,000 nodes: exact equality for overlap, utility, and coverage;
- 20,000 nodes: median membership overlap 0.20, utility ratio 0.98834,
  occupied-cell ratio 0.9596, and about 2.35x speedup.

Five-run CPU reducer medians were 7.153 ms at 10k, 32.931 ms at 100k, and
223.004 ms at 1M. The large routes remain bounded sparse work rather than a full
main-thread graph scan. A headed Apple Metal WebGPU run passed with p50/p95
times of 2.5/4.1 ms at 10k, 2.6/6.0 ms at 100k, and 5.8/8.9 ms at 1M; compact
readback stayed fixed at 111,376 bytes with one request in flight and eight
storage buffers.

## Next decisions

1. Persist and replay recorded layout position frames; do not compare two live,
   nondeterministic GPU layout executions.
2. Correctly distinguish continuous per-identity membership eligibility from
   temporary placement/cap blocking before changing deadline semantics.
3. Evaluate `lower-exact-cutoff` at 2k/20k for sparse utility, coverage, target
   age, cancellation, and interaction smoothness.
4. Only after these gates, test projected 3D slot direction and optional path
   coherence independently.
5. Run the full serial/headed/WebGPU and large-N/resource matrix before any
   experiment becomes a production default.

## Real-WS running-layout zoom and idle zoom-out regression

The new reproduction starts from the default WS application while its layout
is still running, delivers a paced zoom-in, holds the same view for six seconds,
then stops the layout and performs one large zoom-out with no subsequent input
or explicit render request. Before the correction, the stopped zoom advanced
the canonical target version but produced zero membership change: material-only
hysteresis could declare the mismatched field stable forever, so a later tiny
camera motion appeared to wake the labels.

The accepted correction adds one O(1) camera-scale comparison to the target
application path. Perspective distance (rather than the constant public 3D
`zoom` value) is accumulated against the last adopted scale. Sub-threshold
motion remains in the hysteresis dead band. Once a material scale change reaches
the quiet endpoint, the newest target generation may adopt its complete
independently placeable delta in one spatial transaction. Intermediate targets
are neither retained nor replayed, and product replacement/vacancy rates remain
disabled. Reliable geometric hard exits now preserve the existing per-identity
re-entry cooldown instead of immediately deleting it.

This is aligned with the research basis above: Temporal Map Labeling models
presence/conflict over time intervals rather than frames; rotating-map work
penalizes fragmented activation intervals; and MapLibre retains stable symbol
identity plus only the preceding opacity/placement generation for a finite
fade. Helios keeps the same identity/time principles but does not import a map
engine's 2D placement assumptions. Cesium's explicit world/eye/pixel offset
separation also supports retaining Helios's bounded CSS-pixel offset contract.

A rejected arm treated rotation, pan, and zoom identically and forced a full
canonical adoption every 72 CSS pixels during active motion. The 12-second
orbit then dropped membership p05 Jaccard to 0.107, produced a false synchronized
cohort, and increased main-thread stalls. It was removed. Active rotation and
pan continue to use the existing progressive spatial-delta hysteresis; only the
specific scale-endpoint hole uses the new accumulated adoption rule.

Accepted real-WS evidence:

- running-layout zoom membership/visible p05 Jaccard: 0.805/0.824;
- six-second held membership/visible p05 Jaccard: 0.983/0.992;
- zero A-to-B-to-A alternations, false-batched actions, geometric rapid
  re-entries, invalid geometry, or cross-identity DOM reuse;
- stopped-layout zoom-out: 97 additions and 97 removals, with all 97 material
  replacements sharing one Scheduler timestamp;
- no replacement/vacancy product rates and no pending target, transition, or
  canonical-animation work at settlement;
- the pre-existing continuous-rotation, repeated-burst, and running-layout
  small-rotation gates still pass.

The full post-change unit run passed 861 tests, the 11-scenario serial real-WS
matrix passed, and the focused overlay/hover/UI run passed three tests. A final
in-app headed check kept 118-120 labels visible during a deliberately large
running-layout zoom with zero invalid or unbounded geometry. After the layout
became idle, one zoom-out changed the label set without another input; the last
five observations were identical at the full 120-label population. A live hover
hit stayed on its picked node/pointer anchor with a local 15.5 CSS-pixel vertical
placement and produced no browser warnings or errors.

Current CPU reducer medians at 10k/100k/1M were 7.919/31.335/218.582 ms, within
the established run-to-run range. The new endpoint predicate itself is O(1)
and does not touch the reducer. At 20k nodes, the bounded sparse path retained a
0.98834 median utility ratio and 0.9596 occupied-cell ratio with about 2.15x
median speedup.

## Programmatic fit endpoint regression

The native empty-background double-click path exposed a separate endpoint bug:
`frameNetwork` emits many legitimate camera poses, and an intermediate pose
could consume the material-view marker before the animation reached its final
generation. The camera then stopped with labels from the zoomed region and no
remaining Scheduler deadline, so a later pointer movement appeared to repair
the field.

The accepted arm gives each programmatic camera transition a monotonic
generation, makes that generation part of target freshness, and requires 120 ms
of camera-pose stability before a material endpoint can be adopted. The exact
stability and wheel-idle times are scheduled through the Helios Scheduler. No
render or layout count advances membership. Intermediate poses remain useful
for current geometry and evidence, but cannot satisfy the final endpoint. A
running layout advances its material anchor with the current field so layout
stop cannot manufacture a full-field release backlog. At a proven endpoint,
obsolete exiting blockers release their slots in the same cohort and the exact
canonical identities may bypass only the ordinary re-entry cooldown created by
the immediately preceding animation field.

Accepted evidence on the real WS 10,000-node network:

- native empty-background double-click, not a direct camera API call;
- camera distance moved from approximately 425 to 774;
- no input and no explicit render request after the double-click;
- final membership-to-target Jaccard 1.0 and target coverage 1.0;
- all material changes shared one Scheduler timestamp, with no fixed-size drain;
- no pending target, convergence, transition, or animation wake at settlement;
- full 12-scenario WS interaction matrix passed, including rotation, shift-pan,
  wheel/reversal zoom, running layout, size/depth priority, and hover isolation;
- live dev replay moved from 0.000 target coverage during animation to 1.000
  after the endpoint wake, then remained unchanged and quiescent;
- live hover on node 1210 used the exact current 580,378 anchor with the local
  15.5 CSS-pixel text baseline offset, and disappeared immediately on exit.

The endpoint-only post-change suite passed 867 unit tests and the production build.
Focused overlay/hover/UI tests pass 3/3. Isolated CPU reducer medians at
10k/100k/1M are 7.876/33.367/226.505 ms with a 2,048-candidate cap; the new
endpoint checks are O(1) and add no graph-scale scan. The 20k sparse-quality run
retains a 0.98834 median utility ratio and 0.9596 median occupied-cell ratio
with a 2.383x median speedup.

## Enforced-WebGPU interaction audit

The earlier live check proved that the double-click endpoint used the WebGPU
label reducer, but it did not run every interaction under the formal headed
WebGPU project. Enabling the full matrix with explicit assertions for both the
renderer and reducer exposed two label defects that the fallback path did not:

1. Exact GPU targets arrived frequently enough that ordinary conflict reflow
   repeatedly forced retained identities onto newly canonical slots. The first
   12-second orbit recorded five slot changes for one identity, above the
   two-change acceptance limit. Conflict evidence now makes placement run but
   cannot bypass the slot's own elapsed dwell/cooldown. A material camera
   endpoint remains the only full canonical-alignment case.
2. Small camera oscillation produced transient canonical-count dips. Treating
   every dip as a true shortfall caused 11 membership states and 14 removals.
   Small camera motion now holds viable surplus residents as a stable mismatch
   with no drain deadline. The later L29/L30 audit generalized this rule:
   material displacement, active layout, and structural motion also cannot
   authorize a soft shortfall exit; only hard invalidity or a fully eligible
   challenger handoff may remove the resident.

Final evidence:

- enforced-WebGPU real-WS interaction matrix: 12/12 passed serially in 1.6 min;
- ordinary Chromium real-WS interaction matrix: 12/12 passed in 3.6 min;
- focused WebGPU label motion and reducer suite: 5/5 passed;
- small-oscillation result: four unique memberships, adjacent churn two, four
  additions, zero removals/replacements, maximum one flip per identity;
- full unit suite: 870/870 passed; production build passed;
- current Apple Metal reducer p50 at 10k/100k/1M: 3.6/3.1/7.4 ms;
- GPU compact readback: 111,376 bytes, eight storage buffers per pass, one
  request in flight, and 1,335 returned candidates in every size case.

The repository-wide `npm run test:e2e:webgpu` run also exposed two failures in
the unrelated WebGPU state-styling screenshot tests (`tests/states.spec.js`).
They do not exercise the label system and were not changed as part of this
work; the label-only WebGPU suites above are clean.

## Whole-WS minor-zoom endpoint regression

Paired screenshots exposed a case missing from the earlier small-oscillation
audit: one native fine wheel zoom from the fitted 10,000-node WS view stayed
visually stable during input, then replaced most labels after wheel quiet. The
pre-fix enforced-WebGPU reproduction measured 72 CSS pixels of apparent-scale
displacement (about 10.5% at the 720 px viewport extent), endpoint membership
Jaccard 0.131, 93 additions, 86 removals, and 86 replacements. All replacements
were one `material-view-change` cohort after release, directly identifying the
72 px material-endpoint threshold as the cause.

The accepted arm reserves full canonical endpoint adoption for 180 CSS pixels
of accumulated scale displacement (about 28% at the same extent). Below that,
ordinary per-identity spatial/priority hysteresis remains in control. Once a
sub-material endpoint is current, quiet, camera-stable, and transition-
quiescent, its view token becomes the next spatial anchor. This prevents
separately settled fine zooms from accumulating against an old hidden anchor.
A target/display mismatch with no animation and no Scheduler deadline is now
reported as an intentional stable mismatch, rather than invisible queued work.
The rule uses continuous screen-space displacement and elapsed Scheduler time;
it contains no event, render, layout, or tick count and no service queue/rate.

Accepted evidence:

- enforced-WebGPU 72 px zoom: seven vacancy fills, zero removals, zero
  replacements, endpoint Jaccard at least 0.80, autonomous settlement;
- fallback 72 px zoom: zero endpoint membership changes in the final run and
  the same Jaccard/quiescence gates pass;
- large native double-click fit still crosses 432 px, adopts the final target,
  reaches target coverage 1.0, and settles without a nudge;
- large stopped-layout zoom-out still commits its full material spatial delta
  in one Scheduler cohort and settles with no pending work;
- enforced-WebGPU WS matrix: 13/13 passed in 1.7 minutes; Chromium fallback WS
  matrix: 13/13 passed in 4.0 minutes;
- unit suite: 871/871 passed; production build passed;
- Apple Metal WebGPU reducer p50 at 10k/100k/1M: 2.7/2.8/6.5 ms, versus the
  preceding 3.6/3.1/7.4 ms run-to-run baseline. Readback remains 111,376 bytes
  with one request in flight, confirming no graph-scale cost was added.

## Rotation/layout flicker and movement-dependent timing audit

The next real-WS report showed that passing endpoint tests was insufficient:
while rotation or layout was active, visible populations could alternate
rapidly, and in another state an almost imperceptible movement could resume
membership progress that did not happen while the view was idle.

### Baseline reproduction

The exact enforced-WebGPU 12-second continuous rotation recorded 1,029 changes,
879 additions, 872 removals, 722 replacements, and 301 rapid flicker cycles.
Replacement reasons were dominated by 729 placement-conflict and 143
target-shortfall decisions. Adjacent membership p05 Jaccard was 0.7939. A live
idle probe also showed 173 target versions after a tiny rotation but no
membership progress; three more no-input seconds produced no Scheduler/target/
membership work, while another tiny movement resumed evaluation.

The old layout-plus-small-rotation test could pass with 103 target-only and 103
display-only identities because it accepted an arbitrary stable mismatch
without proving that finite held evidence had an autonomous deadline.

### Rejected experimental arms

- Default time-coherent retention with a 500 ms max-stick bound produced about
  767 changes and 174 flicker cycles. A finite maximum age did not help because
  a fresh challenger could inherit the incumbent's already-old age.
- Increasing max-stick to 3,000 ms improved continuous-rotation p05 Jaccard to
  about 0.958 and reduced active churn, but it failed the accepted minor
  whole-WS zoom gate: endpoint Jaccard was about 0.752, with 20 additions, 13
  removals, and 23 post-release changes. It also made harmless canonical churn
  a future identity swap merely because wall time passed.
- Allowing conflict persistence to force membership replacement eliminated
  some overlaps but still produced 17 unnecessary placement-conflict
  replacements. Conflict repair must preserve identity; overlap quality is a
  placement-solver concern, not permission to display another node.

### Accepted correction

- Replacement eligibility always includes the challenger's own continuous
  enter dwell and the incumbent's minimum visible lifetime. The incumbent-only
  double-max-stick shortcut and movement-forced eligibility were removed.
- Proposed actions whose `eligibilityDueAt` is later than the current Scheduler
  time are rejected. The real-WS analyzer now fails on any premature action and
  separately audits false time-batched cohorts.
- Large camera/layout motion no longer zeroes dwell or authorizes target-
  shortfall exits. Material rectangle movement always resets per-pair conflict
  evidence, and persistent conflict returns identity-preserving reflow only.
- Replacement candidates always use the dwell-ready set; fresh target presence
  alone is insufficient.
- `_deriveNextUpdateAt` no longer drops every hysteresis-held challenger.
  Finite material dwell/lifetime deadlines remain scheduled; truly immaterial
  fixed-margin holds remain deadline-free and quiescent.

Accepted focused evidence:

- enforced-WebGPU continuous rotation: seven vacancy fills, zero removals,
  zero replacements, zero flicker cycles, p05 adjacent Jaccard 1.0, zero
  premature actions, zero false batches, and zero post-release changes;
- enforced-WebGPU running layout plus rotation: zero active membership churn,
  adjacent Jaccard 1.0, zero flicker, and zero conflict/shortfall replacement;
- live WS: tiny rotation preserved all 120 identities while all 120 transforms
  moved; minor zoom produced no membership change through 2.5 seconds plus 3.2
  seconds idle; layout-plus-repeated-rotation preserved one membership set while
  retained transforms changed in 19/20 sampled intervals;
- focused transition/orchestration/config tests: 123/123 passed, including
  dense and sparse frame schedules sharing one exact absolute Scheduler
  deadline and the timeout requesting evaluation without a pointer nudge.

## Exact-current material cohort and final verification

The native double-click-fit regression then exposed a separate endpoint-only
wave. Final coverage and membership were correct, but 87 material replacements
committed at four timestamps because ordinary entry clearance re-vetoed an
already collision-solved canonical field and the endpoint activated before the
youngest final-target challenger completed its 120 ms dwell. Using exact target
geometry without waiting for the youngest identity reduced the run to two
timestamps, proving geometry authority alone was insufficient.

The accepted correction adds an all-or-nothing material cohort barrier. The
Scheduler publishes the latest challenger admission deadline; no render can
admit the older subset. At that deadline, exact canonical geometry owns the
transaction and true target-count surplus exits receive the same material
reason. The final enforced-WebGPU replay committed 94 changes—87 replacements
and 7 exits—at one timestamp, with target coverage and membership Jaccard 1.0.

Final current-tree evidence on 2026-08-25:

- transition/orchestration/config: 126/126 passed;
- repository unit suite: 876/876 passed; production build passed;
- fallback real-WS matrix: 13/13 in 3.7 minutes;
- enforced-WebGPU real-WS matrix: 13/13 in 1.6 minutes;
- CPU reducer median at 10k/100k/1M: 7.311/32.784/226.042 ms;
- Apple Metal WebGPU reducer p50 at 10k/100k/1M: 2.7/2.8/4.1 ms,
  with p95 4.7/3.7/5.1 ms and 111,376-byte bounded readback;
- final live WS tiny zoom: one membership over 26 samples, all 120 transforms
  moved, then no change for 3.2 seconds idle;
- final live layout-plus-rotation: ten gesture pairs updated all 120 transforms
  with zero membership changes, followed by 3.2 seconds with no idle change.
