# Labels v1 — user-rejected reference snapshot

Captured: 2026-07-10

This directory preserves the exact current-worktree bytes of the rejected Helios label implementation immediately before the ground-up redesign described in [`Future/google_maps_label_system_redesign_plan.md`](../../google_maps_label_system_redesign_plan.md).

## Reference-only boundary

- Do not import any file from this directory into runtime code.
- Do not execute the copied tests as part of the test suite.
- Do not edit the copied payload in place. If historical analysis needs annotations, put them in a separate document.
- Do not treat these files or their APIs as a compatibility contract for the replacement.

The snapshot is outside `src/` and the root `tests/` directory. The package publishes only `dist`, `src`, `docs`, and `README.md`, the unit-test command matches only `tests/*.test.js`, and Playwright discovers tests from the root test configuration. Consequently, this directory is excluded from runtime imports, published package payloads, and normal test discovery unless somebody deliberately violates this boundary.

The directory mirrors each original path to make comparisons unambiguous. [`MANIFEST.md`](MANIFEST.md) records payload sizes, SHA-256 checksums, worktree state at capture time, ownership, and integration roles.

