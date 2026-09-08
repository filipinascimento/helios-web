# Label interaction audit — 2026-09-08

Tested the default 10,000-node, 20,000-edge Watts–Strogatz app in headed Chrome on native WebGPU and WebGL. Inspected the user's current Chrome tab, then used an isolated session for repeatable gestures and screenshots. No production label behavior was changed in this audit.

## Findings

1. **Dense moving regions still have overlapping labels.** After a fresh random layout seed and continuous 3D rotation, several retained labels cluster together while other regions have few labels. Labels remain attached, but readability is poor. The system's conservative retention and collision repair do not solve all such arrangements. A WebGL running-layout/pan repeat also ended with 16 retained rectangle conflicts. This remains an open product issue, not a passing visual-quality verdict.
2. **An intermittent one-label replacement was observed in the WebGL hover check after stopping layout and panning.** Membership Jaccard changed from 1 to 0.98347 (one replacement among 120). Three subsequent repeats passed, with unchanged membership-change totals across the hover operation. Cause is not established; do not claim this is fixed. Added before/after diagnostic attachments to retain evidence if it recurs.
3. **The tiny-rotation flicker alarm was counting offscreen SVG elements.** Initial WebGPU testing found two DOM disappear/reappear gaps of 190 ms; further repeats found similar gaps. Projection-level diagnostics showed suppressed labels at y≈1,500–4,000 in a 720 px viewport, with no hover overlay. These were offscreen safety culls. The test now records on-screen rectangle intersection independently from DOM membership and only counts a rapid visual replay when both sides of the gap were on screen. All DOM gaps remain in the trace. Three corrected repeats passed, with 88/85/90 on-screen labels at baseline and zero rapid on-screen reappearances. No rendering/clipping rule or time threshold was changed to pass this test.
4. **Tracking and clipping repairs held under the tested interactions.** Real 2D/3D window and panel resize, running layout, rotation and camera-crossing audits stayed below 0.001 px error relative to the newest tracked world position projected through the current camera. No unsafe camera/clip projection was rendered. This measures tracking consistency, not the age of the GPU position sample or a guarantee of zero overlap.

## Coverage and results

- Exploratory session: fresh random position seeds, running rotation, running window resizing, wheel zoom reversals, shift-pan, 2D/3D changes, 2D running pan, and quiet endpoints. Saved screenshots and frame traces; no page errors.
- Initial WebGPU matrix: **24 passed, 1 failed** (the offscreen-counting issue described above).
- Initial WebGL matrix: **23 passed, 1 failed** (the intermittent hover membership issue).
- Corrected WebGPU tiny-rotation measurement: **3 repeated passes**.
- WebGL running-layout/pan/hover/mode-switch recheck: **3 repeated passes**. Hover change totals remained 408→408, 472→472, and 372→372.
- The broader matrices include long and tiny rotations, reversals, short bursts, pan, zoom in/out, background double-click fit, running/stopped layout, forced hover/collision exclusion, label UI controls, and 2D/3D window/panel resizing.

This audit does not establish that labels have Google Maps quality. The remaining overlap and intermittent hover result above are explicitly unresolved. It is a 10k-node interaction audit, not a new million-node performance benchmark.

## Evidence

All paths are relative to `artifacts/labels-interactions-2026-09-08/`:

- `explore.mjs`, `webgpu.json`, `explore-webgpu.log`: exploratory gestures and frame recording.
- `webgpu-running-rotate.png`: visible clustering/overlap after a fresh random seed.
- `webgpu-quiet-3d.png`, `webgpu-back-3d.png`: later endpoints.
- `baseline-webgpu.log`, `webgl.log`: initial matrices, including failures.
- `tiny-repeat.json`, `tiny-projections.json`: complete Playwright JSON results with attached traces; `replay-analysis.txt` traces DOM suppression while membership is retained.
- `tiny-corrected.json`: three repeated checks with actual viewport intersection recorded.
- `hover-repeat.json`, `hover-summary.json`: three hover rechecks and before/after counters.
- `final-tiny-webgpu.log`, `final-tiny-webgl.log`: final focused checks.

The test-only changes are in `tests/labels-interaction-continuity.spec.js`. The audit preserved the source snapshot in `interaction.before.js` and the independent changes in `audit-only.patch`.
