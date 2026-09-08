# Hover label margin repair — 2026-09-08

The large hover offset was reproduced with real picking-buffer hits on the 10,000-node Watts–Strogatz graph in headed Chrome. The pointer and canvas used a 1,000 × 700 CSS-pixel surface, but the camera still reported 680 × 700. A hover at x=961 consequently had its label centered around x=644 instead of near the node. This was a stale viewport boundary, not an excessive configured label gap.

Camera poses include viewport dimensions for serialization. Both the standalone camera transition and the auto-fit/follow interpolation replayed those captured dimensions after the renderer had resized. The error survived animation completion. This can affect label projection as well as the forced overlay's boundary clamp.

`CameraTransitionController.transition()` and the two Helios interpolation application paths now apply animated poses using the live camera viewport. The renderer remains responsible for resizing it. Source/target snapshots are unchanged, and explicit `applyCameraPose()` viewport application retains its existing behavior. The viewport correction does not change label membership, gap, dwell, or update-cadence settings.

## Reproduction and tests

Evidence is under `artifacts/labels-hover-margin-2026-09-08/`:

- `edges-dimensions.log` records the incorrect 680-pixel camera width against the 1,000-pixel canvas and the distant hover rectangles. `edges-after.log` records matching dimensions and local hover placement after the fix. These use real node picking with UI overlays hidden to expose all four canvas margins; they do not inject hover identities.
- `unit-before.log`: all six new regressions fail on the original implementation. They cover 2D/3D transitions, the direct auto-fit/follow interpolation step, and the render pump, with width, height and pixel-ratio changes both during interpolation and at completion.
- `unit-camera.log`: all 61 camera-control tests pass after the fix.
- `unit-all.log`: all 905 unit tests pass. `build.log`: production build passes.
- `hover-label-forced-overlay.spec.js` now also resizes a 10k-node WS view during camera interpolation with layout running, verifies camera/surface dimensions independently, then stops layout for exact node picks at all four margins. It checks actual rendered SVG rectangles and pointer-to-label distance in both 2D and 3D. Existing forced-hover collision exclusion and membership-neutrality checks remain.
- The existing `labels-render-continuity.spec.js` exercises running-layout window/panel resizing, camera movement, 2D/3D attachment and camera clipping.

The headed WebGPU run passes all five browser cases (`webgpu.log`). Hover center distances in the margin cases are approximately 14–46 CSS pixels, reflecting the label's width when placed beside an edge; the hundreds-of-pixels displacement is gone. The independent post-fix reproduction also has matching camera and surface dimensions.

This is a bounded camera-state correction. It does not add graph scans, GPU readbacks or membership updates. It does not establish a new performance claim for million-node layouts.


## Follow-up: labels appeared left-aligned

The SVG renderer still uses `text-anchor="middle"`. However, the ordinary-label placement list started at `upper-right` and contained no horizontally centered positions. This put the text rectangle beside its node and could look like left-aligned text. `labelTypes.js` now includes `above` and `below` as the first default choices, followed by the existing side/diagonal choices for collision or boundary constraints. Explicit custom slot lists retain their order. A centered label shares the node's horizontal coordinate; side placement is still allowed when centered space is unavailable.

The new default-centering unit regression fails on the previous placement list (`centering-before.log`). The existing deterministic three-label collision test now explicitly requests its original side slots, preserving its ranking/slot-order coverage; the new test independently checks the centered default across several text widths. Browser checks assert computed middle alignment and actual text-rectangle centers against node anchors. Scheduler membership authorization remains unchanged.


Final centered-placement WebGPU coverage includes all 23 distinct cases in the four hover, interaction-continuity, region-repair and render-continuity suites. `centered-webgpu.log` has 21 passes and two failures in the new alignment probe, which initially used the wrong internal identity key. The corrected probe also subtracts the SVG surface's page origin, because narrow layouts position the canvas beside a 320-pixel dock. `centered-hover-webgpu.log` passes all three hover cases after those test-harness corrections. No production change was needed for either probe correction. Observed centered-label error is below 0.00005 CSS pixels. The running-layout region-repair case retains p95=2 significant text intersections with 20 changes while the pointer is held.

`production.patch` isolates this task's production changes from the pre-existing dirty worktree. The initial viewport-only runs (`webgpu.log`, `webgl.log`) each passed all five hover/render-continuity cases before the centered-placement follow-up.

The final headed WebGL run passes all 23 cases in one run (`centered-webgl.log`), including the corrected SVG alignment probes. Both backends are explicitly selected and the WebGPU run requires an actual WebGPU device. These are focused label/camera suites, not a claim that every repository E2E suite was run. Screenshots are saved as `centered-2d-webgpu.png`, `centered-3d-webgpu.png`, `centered-2d-webgl.png` and `centered-3d-webgl.png` in the evidence directory.
