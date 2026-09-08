# Selected and highlighted label priority — 2026-09-08

Regular labels now prefer selected nodes, then highlighted nodes, then ordinary
nodes. Both bits together use the selected tier. Projected size and visibility
rank candidates within a tier. Existing visibility, clipping, collision, budget
and elapsed Scheduler transition requirements still apply. Hover remains its
independent forced overlay.

The CPU scene adapter and WebGPU reducer derive semantic bands 2/1/0 from the
existing persistent node-state mask. The packed score already gives these bands
precedence over projected area. WebGPU uses one uniform flag and its existing
state buffer, with no added storage binding or selection upload. Generic reducer
callers retain the previous explicit-semantic behavior unless state priority is
enabled.

The host now includes the persistent state attribute revision in the scene
token. Resident observations read current state priority so deselection and
highlight removal do not preserve historical priority in a stationary view.

## Bounded CPU sampling

The first native WebGL test exposed selected nodes disappearing from the
uniform position sample when the label budget shrank. Ranking alone could not
prefer a node whose position was never requested. Bounded CPU sampling now
includes selected IDs before highlighted IDs, then fills remaining slots from
the ordinary uniform sample without duplicates.

The priority-ID cache stores at most the position-sample budget (capped at
4096). It scans active IDs and state masks when identity, topology/filter,
persistent state revision or sample capacity changes. Camera and layout changes
reuse this cache. Unit tests count state reads to verify that unchanged requests
read only the bounded sample. No new million-node timing claim is made here.

## Validation

`tests/labels-state-priority.spec.js` loads real 10,000-node Watts–Strogatz
networks in 2D and 3D. With one regular-label slot, it makes the selected node
smaller than its competitors and verifies it wins, including when both state
bits are set. It then deselects/removes its highlight, checks the highlighted
competitor wins, selects again, and finally clears both tiers. These changes
happen without camera movement. WebGPU runs assert that the actual GPU reducer
was used without reducer failure.

The final native WebGPU and WebGL runs each pass five browser cases: both
priority cases, both Selected Only cases (including running layout and camera
dragging), and the existing forced-hover visibility/collision/membership-isolation
case. Screenshots were saved and inspected. Full unit and build logs are kept
with the browser logs under `artifacts/labels-state-priority-2026-09-08/`.
All 912 unit tests, the library build and `git diff --check` pass.

One older WASM sampling test used arbitrary state masks that contain the
SELECTED bit. Its expected sample now reflects selected-first sampling while
still asserting exact bounded ID/size/outline/state correspondence. New tests
cover tier dominance, both bits, state-version invalidation and cached sampling.

Commands from the helios-web checkout:

```sh
HELIOS_WEBGPU_ALL=1 HELIOS_REQUIRE_WEBGPU=1 npm run test:e2e:webgpu -- tests/labels-state-priority.spec.js tests/labels-selected-only.spec.js tests/hover-label-forced-overlay.spec.js --grep 'state|selected-only|forced hover labels remain' --workers=1
HELIOS_LABEL_TEST_URL='/?session=0&nodes=10000&renderer=webgl' HELIOS_WEBGPU_ALL=1 npm run test:e2e:webgpu -- tests/labels-state-priority.spec.js tests/labels-selected-only.spec.js tests/hover-label-forced-overlay.spec.js --grep 'state|selected-only|forced hover labels remain' --workers=1
npm test
npm run build
git diff --check
```
