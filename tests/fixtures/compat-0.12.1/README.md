# Fixtures written by helios-web 0.12.1

Written by the real 0.12.1 build (tag `v0.12.1`, commit `1bf582f`), driven in Chromium by
`scripts/ui-compat-fixtures.mjs`. Read by `tests/ui-compat-state.spec.js` (checks compat-state-01 and
compat-state-02 of `docs/ui/spec/14_compatibility.md`).

| File | What it is |
| --- | --- |
| `sessions.json` | The IndexedDB database `helios-web` (version 1, store `sessions`, key path `id`) and the `localStorage` keys that 0.12.1 wrote for two sessions of the workspace `compat-0121`: a plain 5×5 grid, and a 6×6 grid with a colour mapping, a size mapping, labels, a camera pose and an arrangement of the 0.12 panels. Every record is kept as stored; binary values are `{ "$type": "Uint8Array", "base64": … }`. |
| `state.zxnet` | The 6×6 grid saved as a portable network with attached visualization state, with the call of the 0.12.1 Data panel's "Save" button (`helios.storage.saveNetworkSnapshot('zxnet', { includeVisualization: true, fullVisualizationState: true, … })`). |
| `expected.json` | What the 0.12.1 page reported: the session ids, nicknames and counts, the arrangement it was given, and for the session and the file the mapping, the camera pose, the labels and `ui.serializeState()`. |

The arranged session was saved with `storage.saveSession({ fullVisualizationState: true, … })`: 0.12.1 stores the
panels of the interface in a session only then. Its autosave, its Sync button and its "Save Session" button write
the sparse state, whose `uiState` is `{}` (the plain session is written that way, with `storage.sync()`).
`Math.random` is seeded in the page, so the attribute values are the same on every run.

To regenerate, with a checkout of the 0.12.1 release where `npm ci` was run:

```sh
node scripts/ui-compat-fixtures.mjs <path of the 0.12.1 checkout>
```

The script starts that checkout's Vite server on 127.0.0.1:4378 and stops it at the end.
