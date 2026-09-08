# Selected-only label eligibility — 2026-09-08

Switching the actual Labels panel dropdown from Auto to Selected Only left
unselected regular labels visible. The real 10,000-node Watts–Strogatz browser
regression failed in both 2D and 3D before the fix, even with an empty selection.

The canonical candidate path already filtered selected-only candidates. The
resident observation path checked only active graph membership, so continuity
hysteresis kept previously visible unselected residents indefinitely.

`HeliosLabelHost.getActiveMembership()` now accepts a selected-only restriction
and tests the bounded tracked IDs against the authoritative selection Set.
This avoids scanning the full selection or confusing the capped candidate
prefix with the full selected set. `LabelSystem` applies that restriction to
resident observations and keeps it active during camera-only frames. Ineligible
residents use the existing hard-disappearance path; appearances and replacements
still require elapsed Scheduler authorization.

Automatic priority remains unchanged: there are no explicit selected,
highlighted and ordinary semantic tiers. Rendered projected size and visibility
drive ranking, with stable-ID tie breaking. State size multipliers can influence
that ranking indirectly. The independent forced hover overlay can still show
one unselected node while regular labels are selected-only.

## Validation

- Before: two native WebGPU browser failures and the focused orchestration
  failure reproduced resident leakage.
- After: the 2D and 3D real WS browser cases pass on native WebGPU and native
  WebGL. The test asserts the requested backend, uses the actual dropdown,
  checks empty/nonempty mode switches, select/deselect/clear, then clearing
  during running layout and dragging the camera. Assertions inspect all base
  SVG text IDs, including fading elements.
- Unit regression confirms hard exclusions without flushing a Scheduler
  deadline. Host regression confirms membership beyond a capped candidate
  prefix, exclusion of deleted nodes, and no iteration of the full selection.
- All 908 unit tests pass; library build and `git diff --check` pass.
- Inspected the user's existing Chrome tab at session `yubvx3t9e9`: Selected
  Only is active, selection status is one node, and only `node-5242` appears as
  a regular label. The layout controls and graph remain available.

Commands, from the helios-web checkout:

```sh
HELIOS_WEBGPU_ALL=1 HELIOS_REQUIRE_WEBGPU=1 npm run test:e2e:webgpu -- tests/labels-selected-only.spec.js --workers=1
HELIOS_LABEL_TEST_URL='/?session=0&nodes=10000&renderer=webgl' HELIOS_WEBGPU_ALL=1 npm run test:e2e:webgpu -- tests/labels-selected-only.spec.js --workers=1
npm test
npm run build
git diff --check
```

Logs, before-source snapshots, screenshots and the isolated production patch
are in `artifacts/labels-selected-only-2026-09-08/`. This is a selection-filter
repair; it does not establish new million-node performance results or change
the priority policy.
