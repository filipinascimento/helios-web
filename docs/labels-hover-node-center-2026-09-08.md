# Hover node-center repair — 2026-09-08

The user correctly identified a separate hover anchoring bug: `_prepareHover()` preferred the pointer's initial entry pixel whenever camera and position versions had not changed. Its 64-pixel pointer-distance check could also veto a valid projected center on an enlarged node. During active GPU layout, strict position-version equality could keep reverting to that entry pixel even though the observer had a newer world sample projected through the current camera.

## Change

The forced overlay now prefers the observer's projected node center. The observer already validates scene generations and projects its newest available world sample with the current camera. A lag between GPU position generations does not change the anchor back to the mouse. The picking point is retained only for a cold hover before a projected position is available; readback completion adopts the center without requiring another mouse movement. Camera-clipped centers are rejected, and null coordinates no longer become an invented (0, 0) anchor.

This does not add position reads, graph scans or a second tracking lane. Existing sparse urgent tracking, centered placement, viewport clamping and Scheduler-governed base-label membership remain in place.

## Reproduction and validation

Evidence: `artifacts/labels-hover-node-center-2026-09-08/`.

- `browser-before.log`: real 10k-node Watts–Strogatz tests enter an enlarged node away from its center. Both 2D and 3D fail before the fix, with anchor errors of approximately 19.7 and 147.3 CSS pixels respectively. Hits come from contiguous same-node pixels in the actual picking buffer.
- `unit-before.log`: the new center/entry-point regression fails before the fix.
- The browser test traverses the same node from left to right and back, then leaves and re-enters from the opposite side. It compares the rendered anchor against an independent projection of the tracked world position. After the fix, error stays below 0.01 CSS pixels, and the anchor remains constant while the pointer crosses a stationary node. One WebGPU 3D case moves the pointer 170 pixels across a 340-pixel node span with an unchanged anchor.
- The orchestration tests cover cold GPU read completion, entry points more than 64 pixels from the center, lagged moving-layout samples, camera clipping and absent coordinates. The former assertion that a completed readback must keep the initial mouse point was replaced with a node-center assertion.
- `webgpu.log` and `webgl.log`: all five hover cases pass on each native backend, including margin/resize and forced-hover collision/membership isolation checks.
- `unit-all.log`: all 906 unit tests pass. `build.log`: production build passes.

These checks validate hover anchoring; they are not a new million-node frame-rate benchmark.

The additional `interaction-webgpu.log` and `interaction-webgl.log` runs each pass four cases: both node-crossing tests, static hover membership isolation, and running 2D layout with pan/hover/mode switching. Thus all seven distinct focused browser cases pass on each backend. Screenshot artifacts are saved as `center-2d-webgpu.png`, `center-3d-webgpu.png`, `center-2d-webgl.png` and `center-3d-webgl.png`.
