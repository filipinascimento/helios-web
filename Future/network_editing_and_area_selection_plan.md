# Network editing, inspection and area selection

## Data ownership

The existing Helios Network instance owns topology and attribute values. An editing operation from the UI and the equivalent JavaScript method update the same object. Listen to its mutations so callers using the underlying graph directly get the same visual refresh. Coalesce refreshes, track changed rows when available, and discard pending work on graph replacement. Selection and hover must clear removed IDs before the graph can reuse them.

## Inspector and editing controls

Offer inspection independently of editing. Support both clicking an element and looking it up by sparse ID. Show edge endpoints and the attribute schema. Validate writable values before applying them. In edit mode, support click-to-place nodes, two-click edges, and deleting selected nodes and edges together. The UI asks for confirmation and explains incident-edge removal. The programmatic method returns the actual counts.

## Area selection

Use the existing node picking pass on WebGPU and WebGL2. Read the bounding rectangle once at gesture completion and intersect its pixels with the rectangle or lasso. Derive the selected IDs from visible pixels under the active filter and camera. The app exposes both tools beside zoom. Embedded views opt in. Support replacement, addition and subtraction, and allow Escape to return control to the camera.

## Verification

Exercise empty networks, mixed selections, incident-edge removal, sparse ID reuse, read-only panels and editable fields. Verify that new nodes enter the active layout while surviving nodes keep their simulated positions. Check area picking under both GPU backends, including cancellation, filters, resize and a large-network query. The [framework guide](../docs/network-editing.md) documents the public entry points.
