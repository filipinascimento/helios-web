# Remaining GPU optimization experiments

The experiment baseline is `d8cdf21`, following the implemented steps 7–11.
Experiments are applied to isolated copies by `scripts/performance/experiments.mjs`;
production `src/` stays unchanged until a candidate passes its acceptance checks.
Every report archives the exact transformed source, harness, settings and hashes.
Experiments are independent. A retained candidate must subsequently be compared
against the previous retained checkpoint before stacking another change.

Subsequent status: early discard is enabled following the
[follow-up validation](early-discard-validation-2026-10-31.md). Its transformation
remains available for historical comparisons and is idempotent on enabled sources.
The geometry cache and label atomic guards remain isolated experiments.

## Candidates

1. **Discarded geometry:** return a clipped, degenerate vertex result immediately
   after the existing discard-state calculation. Test nodes and line/quad edges,
   normal/weighted color and AO depth on WebGPU and WebGL. This first experiment
   concerns explicit discarded states, not a new offscreen-compaction system.
   It neither removes edges solely because endpoints are offscreen nor changes
   label, density or picking eligibility.
2. **GPU edge-frame reuse:** compute trimmed endpoints, endpoint radii, direction
   and semantic scale once per active edge. Read the 48-byte intermediate from
   the ordinary edge shaders and AO edge pass. Recompute on the GPU every rendered
   frame using the current existing buffers/uniforms, so camera, filters, source
   changes and GPU layout require no caller-managed updates. Picking retains its
   original calculation. Account for the extra dispatch/submission, binding slot
   and memory (192 MB for four million edges). Reject unsupported binding budgets;
   do not silently remove an attribute or fall back to CPU geometry.
3. **Label atomics:** guard atomic max/min writes with monotonic atomic reads.
   Keep the separate score and ID passes, exact score ordering and smallest-ID tie
   rule, both spatial grids, global reservoir, budgets and readback cap. No packed
   approximate score/ID encoding, graph readback or CPU candidate scan is added.

These are hypotheses. A negative or neutral result is useful evidence and does
not justify enabling a prototype by default.

## Coverage and measurements

- Small deterministic scenes plus 100k and 1M nodes; 2M nodes / 4M edges for
  capacity/integration where the device supports the exact workload; explicit
  5M-node-only WebGPU capacity probes for rendering and label reduction.
- 2D/3D; WebGPU/WebGL for the discard experiment; line/quad edges; alpha,
  additive and weighted transparency; shading; node+edge AO; density/labels;
  no discards, 20% discards and 90% discards; public color/filter/position changes.
- GPU label reduction is measured directly as request-to-completed-readback
  latency, separately from integrated rendering. Compare SHA-256 traces of the
  bounded canonical candidates (IDs, identities, anchors, depth, scores/bands and
  counts) for each measured camera pose. Hashing occurs after the timed reduction.
- Diagnostic-only inclusive CPU scopes cover scheduler tick and callbacks,
  rendering, density and available mapper/label entry points. Resource tracking
  estimates requested GPU buffer/texture bytes and high-water bytes; these are
  not actual driver VRAM. Keep diagnostics separate from uninstrumented timings.
- Record additional prototype storage and API submissions; do not hide startup,
  extra passes or memory behind a shader-only timing number.

Start with smoke/compiler/correctness checks, then a screening matrix of three
alternating pairs. Confirm worthwhile candidates with at least five pairs and
matched source-identical controls. Increase the measurement window or repeat
questionable results. Run only one browser/GPU workload at a time. Freeze all
production, prototype and harness code during a measured batch; retain failed or
superseded attempts instead of overwriting them.

Compare pixel/ID/candidate outputs and feature settings before accepting speed
claims. Run relevant existing state, filter, color, picking, density, label and AO
checks against experimental snapshots. A promoted renderer change additionally
requires the unit/build/headless/headed/native-WebGPU matrix. Existing suite
failures remain visible and require baseline comparison. No result establishes
that every renderer, size or scene is faster.

## Scope beyond this batch

Global shader-cache eviction, a full visibility-list compactor, cross-pass picking
geometry reuse, and complete dynamic-layout/driver-memory instrumentation are
separate extensions. Cache eviction can trade memory for compilation stalls;
none is implicitly enabled by these experiment controls. The initial profiles
and measured prototypes determine whether those extensions are justified.
