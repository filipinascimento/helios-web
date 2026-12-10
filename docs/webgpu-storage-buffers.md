# WebGPU Storage Buffers And Texture Data Buffers

This file tracks the current WebGPU storage-buffer usage and WebGL texture-backed data-buffer usage in `helios-web`.

`Core` means the storage is always present for that section's current specialized layout. Non-core rows are only present when the stated condition is true.

## Graph Rendering: Nodes

| Storage | What | Core | Activates When |
| --- | --- | --- | --- |
| `nodeIndices` | Maps instance order to sparse node ids. | Yes | Always in the current graph render path. |
| `nodePositions` | Packed node xyz positions. | Yes | Always. |
| `nodeSizes` | Per-node size values. | No | Node size mapper is not uniform-backed. |
| `nodeColors` | Per-node RGBA colors. | No | Node color mapper is not uniform-backed. |
| `nodeStates` | Per-node state bitmasks. | No | Node state styling or hover-state merge is active. |
| `nodeOutlineWidths` | Per-node outline widths. | No | Outline width is attribute-backed. |
| `nodeOutlineColors` | Per-node outline colors. | No | Outline color is attribute-backed. |
| `nodePositionsFrom` | Interpolation source positions. | No | Position interpolation is enabled. |
| `nodeRenderStyle` | Packed node shape and reserved style bits. | No | Shape is attribute-mapped. |

Total storages: min `2`, max `9`.

The internal WASM attribute `_helios_visuals_render_style` holds one 32-bit unsigned word per sparse node ID. The shape mapper owns bits 0–7 and preserves the upper 24 bits (8–31, mask `0xffffff00`), reserved for future node rendering options. Codes 0–6 mean circle, square, diamond, triangle, cross, star and wye, respectively. Unassigned codes currently draw a circle. The public mapper channel is still `shape`.

Attribute-mapped nodes read this word from a vertex-stage read-only storage buffer on WebGPU (group 1, binding 0) or an R32UI texture on WebGL2 (unit 7). Rendering, depth and picking share the resource. Changed ranges upload directly from WASM. Fixed contours and the by-ID cycle omit this binding. Fully mapped nodes with position interpolation require nine vertex storage bindings. An eight-slot adapter can draw mapped shapes when the other active node channels use at most seven slots.

The vertex shader scales glyphs to the area of the reference circle, with a factor of 0.85 on the star’s radius. Fixed and mapped stars use the same shader constant. Edges use the existing endpoint sizes for circle-radius trimming. Changing node shapes adds zero edge bindings and does not specialize the edge shader.

## Graph Rendering: Edges

| Storage | What | Core | Activates When |
| --- | --- | --- | --- |
| `edgeIndices` | Maps instance order to sparse edge ids. | Yes | Always in the current graph render path. |
| `edgeEndpoints` | Source and target node ids per edge. | Yes | Always. |
| `nodePositions` | Packed node xyz positions for endpoints. | Yes | Always. |
| `nodePositionsFrom` | Interpolation source positions for endpoints. | No | Position interpolation is enabled. |
| `nodeStates` | Endpoint node state bitmasks. | No | Endpoint-state edge specialization is active. |
| `edgeStates` | Per-edge state bitmasks. | No | Edge state styling is active. |
| `edgeColors` | Per-edge RGBA colors. | No | Edge color is buffer-backed from edge data. |
| `edgeNodeColorSource` | Node RGBA source for edge color. | No | Edge color is buffer-backed from node data. |
| `edgeWidths` | Per-edge width pairs. | No | Edge width is buffer-backed from edge data. |
| `edgeNodeWidthSource` | Node scalar source for edge width. | No | Edge width is buffer-backed from node data. |
| `edgeOpacities` | Per-edge opacity pairs. | No | Edge opacity is buffer-backed from edge data. |
| `edgeNodeOpacitySource` | Node scalar source for edge opacity. | No | Edge opacity is buffer-backed from node data. |
| `edgeEndpointSizes` | Per-edge endpoint-size pairs. | No | Edge endpoint size is buffer-backed from edge data and endpoint geometry is needed for trim or edge-width clamping. |
| `edgeNodeEndpointSizeSource` | Node scalar source for edge endpoint size. | No | Edge endpoint size is buffer-backed from node data and endpoint geometry is needed for trim or edge-width clamping. |

Total storages: min `3`, max `10`.

When a channel inherits a node attribute, the vertex shader uses the two IDs in `edgeEndpoints` to index node storage. WebGL2 uses node-indexed texture fetches for the same operation. The mapper registers no WASM node-to-edge transfer and allocates no per-edge column for the inherited values. Source-only and destination-only mappings use the chosen ID at both ends. The default edge color uses this path. A constant node visual can supply its value as a uniform.

Straight-edge decorations reuse the existing static vertex buffer. The first four vertices form the shaft. Triangle and diamond heads use three more vertices. A bar uses four. Head shape and scale occupy two spare floats in the existing WebGPU draw and picking uniform buffers. WebGL2 uses a vec2 uniform. Changing either setting reuses the compiled pipelines and per-edge resources. The by-ID palette uses the original edge ID. The state-bit palette reads bits 28 and 29 of the existing edge state word and excludes them from interaction styling. Fixed styles need no style resource. State-bit mode enables the existing state binding when it would otherwise be inactive. The decoration mapper writes bits 28 and 29 directly into the WASM edge-state attribute during mapper evaluation. Only changed state ranges are marked for upload. The edge-state passthrough reads existing flags without rewriting them. Color and picking shaders share the same layout and the mapped maximum remains ten storage bindings. Both palettes use one additional varying for the dash pattern. The hardware test in `tests/mapped-edge-bindings.spec.js` uploads all four mapped channels, switches each independently between edge and endpoint data, and submits every combination with both state buffers and position interpolation enabled.

Chrome and native Safari on the tested Mac both submit all sixteen combinations at ten vertex bindings. Safari enforces its separate vertex-stage limit when validating layouts. Helios requests that limit explicitly when the adapter exposes it. Devices whose adapter grants only eight still cannot fit this ten-binding combination.

### Parallel-edge routing

Routing defaults to `off`. The first routed view builds a WASM hash table of unordered endpoint pairs. A singleton bucket references one edge ID. A tag bit distinguishes groups, which store their member IDs in ascending order. Native insertion and deletion update the affected pairs, including edges removed with a node. Before drawing, the core flushes each changed group once. Multiple views share the index. The last view to disable routing or close releases it. Compaction remaps IDs and requires a fresh index. Only pairs with multiple edges need lanes. Their presence enables an extended `edgeEndpoints` upload. Its first two uint32 words per capacity slot still hold the source and target IDs. The tail stores one signed float per slot, padded to a whole RG32UI texel. The renderer borrows this single WASM allocation for upload. It retains no JS copy. The base of the tail occupies a spare uniform word used by the color and picking passes. Filtering preserves lane identities from the underlying network.

With routing off, or when offset and curved routing find only single edges, both renderers use the ordinary shader. In a mixed graph the routed shader reads one lane by sparse edge ID. Offsets translate the shaft and adjust the endpoint trim to meet the node circle. Curves use a four-vertex bounding quad with a sinusoidal centerline and horizontal end tangents in local edge coordinates. Color, picking and depth use the same coverage. Broad curves shade additional pixels. Both modes use the existing endpoint binding on WebGPU and the existing endpoint texture on WebGL2. A fully mapped edge draw still uses ten WebGPU vertex storage bindings.

Self-loop rendering is opt-in. An edge whose two endpoint IDs match uses a camera-facing quad for drawing and picking. A single loop uses an implicit rank of zero. Multiple loops on one node read their ranks from the existing endpoint lane tail. The native index tracks just loop groups when parallel routing is off. A graph with no loops uses the original shaders.

Clockwise routing uses a projected quadratic arch for every non-loop directed edge. Its shader for single edges does not read a lane. When parallel pairs exist, a second specialization reads the same lane tail to vary the bend while keeping its direction. Arrowheads follow the terminal tangent. An undirected network uses the ordinary draw path. The curve adds fragment coverage work only in the clockwise variants.

To repeat the timing comparison, start Vite and run `HELIOS_BENCH_URL=http://localhost:5173 node scripts/benchmark-parallel-edges.mjs`. The script rotates draw order, warms each shader and reports median and p95 completed draw times at overview and 4× zoom. Set `HELIOS_BENCH_SCREENSHOTS` to a directory to save the rendered views. Layout and labels are disabled. On an M1 Max in Chrome at 1560 × 1440, with 100,000 nodes and 250,000 edges, the measurements were:

| Backend and view | Off | Straight offsets | Curved |
| --- | ---: | ---: | ---: |
| WebGPU, overview | 2.1 ms | 2.1 ms | 2.5 ms |
| WebGPU, 4× | 2.0 ms | 2.0 ms | 2.9 ms |
| WebGL2, overview | 2.1 ms | 2.5 ms | 3.3 ms |
| WebGL2, 4× | 1.7 ms | 1.9 ms | 2.4 ms |

The padded lane tail used 1.53 MiB for this graph's capacity. Camera changes and moving nodes reuse the classification. Switching between offsets and curves reuses both the index and the lane tail.

Native edits mark pages of 32 RG32UI texels (256 bytes). Both backends upload the changed pages from the original WASM view when the previous revision is resident. For batches with more than 64 spans, they group nearby pages into contiguous 4 KiB blocks when doing so reduces the number of uploads. Isolated edits keep their 256-byte granularity. A new or resized resource, a missed revision, or changes covering at least half the resource use a full upload. The endpoint resource keeps its existing binding. The active edge ID list and mapped attributes have their own upload policies.

To time edits independently of drawing, run `node scripts/benchmark-edge-lane-edits.mjs` in the built Helios Network checkout. On an M1 Max with one million edges the first index build took about 175 ms. Adding a batch of 64 reciprocal edges and preparing their lanes took 0.06 ms (median of ten batches). Removing an outgoing edge from a 200,000-neighbor hub took 0.69 ms including native adjacency removal. Adding a reciprocal edge to a group of 16,384 took 0.23 ms including re-spacing the existing group.

### Isolated edge-frame experiment

`scripts/performance/run.mjs --experiment edge-frames` transforms only its temporary
candidate snapshot. It adds `experimentFrames` at group 1/binding 0: three `vec4<f32>`
values (48 bytes) per active edge for trimmed endpoints/radii, direction and semantic
scale. A compute pass writes the buffer; normal, weighted and AO edge draws read it.
Picking retains the production path. Capacity is retained until growth or destroy;
the binding range tracks the current active count. There is no CPU mirror or geometry
upload. Four million edges require 192,000,000 additional requested bytes.

The prototype adds one storage binding and compute visibility to the existing edge
layout. It explicitly rejects device binding/size limits; it cannot be treated as
feature-complete on devices where the production layout already uses every storage
binding. This buffer is absent from production builds and normal renderer defaults.

## Graph Rendering: Weighted Multipass

### Accumulate Pass

| Storage | What | Core | Activates When |
| --- | --- | --- | --- |
| Same as `Graph Rendering: Edges` | Uses the same edge storage layout as normal edge rendering. | Mixed | Same activation rules as edge rendering. |

Total storages: min `3`, max `10`.

### Resolve Pass

| Storage | What | Core | Activates When |
| --- | --- | --- | --- |
| None | Resolve uses sampled textures, not storage buffers. | Yes | Always. |

Total storages: min `0`, max `0`.

## Density

### Splat Pass

| Storage | What | Core | Activates When |
| --- | --- | --- | --- |
| `nodeIndices` | Maps splat instances to node ids. | Yes | Always. |
| `nodePositions` | Packed node xyz positions. | Yes | Always. |
| `nodeWeights` | Per-node density contribution. | Yes | Always. |

Total storages: min `3`, max `3`.

Density weight contents now use a data revision independent of camera, positions,
bandwidth, colormap, and composite settings. Stable frames reuse the existing GPU
weight buffer/texture. Log-ratio uses separately cached numerator and denominator
weight resources with the same data revision. Input revisions include active-node
order, relevant properties, interaction focus, and degree topology. Missing
revisions force recomputation and upload.

Active indices come directly from the network's existing WASM storage; density
does not allocate an additional full active-index scratch buffer. Fresh WASM views
are acquired inside buffer access each frame. Only existing owned weight arrays,
an optional owned focus subset, and scalar dependency metadata survive frames.
Accumulation textures are retained across style-only renders on both backends.
Reuse requires the same weight revision, projection matrix values, position
revision/storage, bandwidth, logical viewport, density dimensions, shader/bindings,
and actual target texture. Numerator and denominator targets are tracked separately.
GPU delegates must expose a known `version` for reuse; the cache also checks the
revision and matching resource captured by the graph renderer, including custom
`getVersion()` results. No extra delegate synchronization or readback is invoked.
Unknown revisions and active position interpolation redraw. Resize,
export scaling, and resource replacement invalidate the affected target. Composite
passes always apply current settings. No storage binding, texture format, or
graph-sized allocation is added.
Every new weight revision also releases inactive accumulation records, so an
unused difference/log-ratio mode cannot retain a replaced graph or delegate.

### Composite Pass

| Storage | What | Core | Activates When |
| --- | --- | --- | --- |
| None | Composite uses textures and uniforms only. | Yes | Always. |

Total storages: min `0`, max `0`.

## Picking / Attribute Tracking: Nodes

The WebGPU picker writes integer IDs to an `r32uint` target and reads sparse node and edge storage. An initialization error identifies a missing device or storage layout before the picker reads geometry. State-discard picking reuses the bound state buffers and four words of the tracking uniform. WebGL2 uses its existing node and edge state textures.
| Storage | What | Core | Activates When |
| --- | --- | --- | --- |
| `nodeIndices` | Maps instance order to sparse node ids. | Yes | Always. |
| `nodePositions` | Packed node xyz positions. | Yes | Always. |
| `nodeSizes` | Per-node size values. | No | Node size tracking uses buffer-backed size. |
| `nodeOutlineWidths` | Per-node outline widths. | No | Node outline tracking uses buffer-backed outline width. |
| `nodeTrackedInt` | Integer tracked values. | No | Tracked node attribute mode is `int`. |
| `nodeTrackedUint` | Unsigned tracked values. | No | Tracked node attribute mode is `uint`. |
| `nodeStates` | Per-node state bitmasks. | No | Node or edge picking needs state-aware geometry. |
| `nodeRenderStyle` | Same word consumed by the color and depth draws. | No | Shape is attribute-mapped. |

Total storages: min `2`, max `8`.

## Picking / Attribute Tracking: Edges
| Storage | What | Core | Activates When |
| --- | --- | --- | --- |
| `edgeIndices` | Maps instance order to sparse edge ids. | Yes | Always. |
| `edgeEndpoints` | Source and target node ids per edge. | Yes | Always. |
| `nodePositions` | Packed node xyz positions for endpoints. | Yes | Always. |
| `edgeWidths` | Per-edge width pairs. | No | Edge picking uses edge-backed quad widths. |
| `nodeWidthSource` | Node scalar source for edge width. | No | Edge picking uses node-backed quad widths. |
| `edgeEndpointSizes` | Per-edge endpoint-size pairs. | No | Edge picking uses edge-backed endpoint trim sizes. |
| `nodeEndpointSizeSource` | Node scalar source for endpoint size. | No | Edge picking uses node-backed endpoint trim sizes. |
| `edgeTrackedInt` | Integer tracked values. | No | Tracked edge attribute mode is `int`. |
| `edgeTrackedUint` | Unsigned tracked values. | No | Tracked edge attribute mode is `uint`. |
| `nodeStates` | Endpoint node state bitmasks. | No | Edge picking needs state-aware endpoint geometry. |
| `edgeStates` | Per-edge state bitmasks. | No | Edge picking needs state-aware width geometry. |

Total storages: min `3`, max `8`.

### Tracking uniforms and pixel readback lifetime

Each WebGPU attribute renderer retains its camera (192 bytes), globals (96
bytes), and tracking (1104 bytes) uniform buffers and matching small CPU staging
arrays. Each pick pass packs these parameters into a mapped copy source (288
bytes for direct geometry, 1,392 bytes for indirect geometry). The draw encoder
copies the parameters before the pick passes. The renderer releases the upload
buffer after submission. Bind groups follow storage/layout identities and
are bounded to two entries per draw role. Device replacement clears both caches.

The WebGPU device batches requested node/edge ID and depth copies into one
submission and one map. Each row/region respects 256-byte alignment. Up to four
1024-byte staging buffers remain idle for reuse. A buffer stays owned until its
mapping/readout completes. Excess concurrent requests use transient buffers,
preserving immediate snapshots and every click; the retained bound is not a cap
on in-flight requests. Large readbacks are transient. Failure, device loss, and
disposal release owned buffers. Returned pixel arrays are independent copies,
as before; no graph buffer or WASM view is retained by this pool.

## Label Candidate Reduction Spike

The `WebGpuLabelCandidateReducer` used by the live WebGPU label backend reuses
borrowed graph-render resources and owns only bounded scratch/output buffers.

### Score And Stable-ID Passes

| Storage | What | Core | Activates When |
| --- | --- | --- | --- |
| `activeIds` | Maps active instances to full node IDs. | Yes | Always. Borrowed. |
| `targetPositions` | Packed node xyz targets. | Yes | Always. Borrowed. |
| `sourcePositions` | Packed interpolation sources. | Yes | Bound to target when interpolation is disabled. Borrowed. |
| `nodeSizes` | Per-node rendered size input. | Yes | Bound to a tiny dummy when size is uniform. Borrowed otherwise. |
| `nodeOutlines` | Per-node outline-width input. | Yes | Bound to a tiny dummy when outline is uniform. Borrowed otherwise. |
| `nodeSemantic` | Optional quantized semantic band. | Yes | Bound to a tiny dummy until a semantic resource exists. |
| `nodeStates` | Per-node state masks for size/outline/discard and label priority. | Yes | Borrowed when current node states are available; otherwise a tiny dummy. |
| `slots` | Bounded `{atomic score, atomic bitwise-complemented ID}` per dual-grid/global slot. | Yes | Always. Reducer-owned. |

Total storages per pass: `8`.

The production label reducer enables uniform flag `32` to derive semantic
priority from the existing state mask: selected (`2`) maps to tier 2,
highlighted (`4`) to tier 1, and ordinary nodes to tier 0. Selected wins when
both bits are set. No extra state buffer, selection upload or storage binding
is added. The generic reducer keeps its explicit semantic input when this flag
is disabled. The CPU path uses the same tiers.

### Compact Emit Pass

| Storage | What | Core | Activates When |
| --- | --- | --- | --- |
| `targetPositions` | Packed node xyz targets. | Yes | Always. Borrowed. |
| `sourcePositions` | Packed interpolation sources. | Yes | Always; may alias target. Borrowed. |
| `nodeSizes` | Size input or dummy. | Yes | Always. |
| `nodeOutlines` | Outline input or dummy. | Yes | Always. |
| `nodeSemantic` | Semantic bands or dummy. | Yes | Always. |
| `nodeStates` | State masks or dummy. | Yes | Always. |
| `slots` | Complemented winning IDs, decoded before emission. | Yes | Always. Reducer-owned. |
| `output` | Atomic count plus compact 60-byte candidate records, including interpolated world xyz for bounded label tracking. | Yes | Always. Reducer-owned and copied to MAP_READ staging. |

A reusable 720-byte mapped upload holds camera and style uniforms. The candidate command encoder copies it into the uniform buffer before the compute passes. After submission, the upload remaps for the next refresh while the bounded candidate readback maps for decoding. The CPU decodes records directly from that mapped range.

The reducer clears the active slot range and the 16-byte output header on its GPU command encoder before scoring. For equal scores an unsigned atomic maximum of complemented IDs picks the smallest original ID. An all-zero slot decodes to the empty sentinel.

Total storages per pass: `8`. Reducer-owned slot, output, and readback capacity
is capped by 4,096 slot winners (at most 245,776 output bytes including the
16-byte header). Selection returns each winner's already evaluated world xyz;
the displayed canonical cohort seeds the existing bounded tracking cache and
avoids a duplicate position gather. No graph-sized active-ID or position buffer
is copied to the CPU. The extra 12 bytes per winner add no storage binding or
node-count-dependent CPU pass.

## Experimental index/depth label reducer

`WebGpuIndexDepthLabelCandidateReducer` is explicitly instantiated by the
development harness; `LabelSystem` still defaults to the existing reducer.
The experiment borrows the same graph buffers and retains the same bounded
slots, compact output and staging buffers. It adds no graph-sized CPU mirror
or manually maintained application upload.

| Pass/resource | Storage bindings or format | Ownership and lifetime |
| --- | --- | --- |
| Node ID/depth raster | Seven read-only storage bindings: IDs, target/source positions, sizes, outlines, semantic and state inputs. Unused optional inputs bind the existing dummy. | Borrowed renderer buffers; four vertices per active node. |
| Raster camera | 32-byte uniform with camera up/position and 2D flag, plus existing 720-byte candidate params. | Reducer-owned, reused and updated per reduction. |
| Index image | `r32uint`, render attachment and sampled texture. | Reducer-owned, reused until extent changes or disposal. ID+1 encoding; zero background, existing invalid `0xffffffff` ID excluded. |
| Depth image | `depth32float`, render attachment and sampled texture. | Same lifetime/extent as index image. Spherical depth in 3D; disabled depth writes/comparison in 2D preserve render order. |
| Image score/stable-ID | Eight storage buffers, matching the existing score pass, plus the two sampled textures. | Two compute passes over image pixels; no CPU image scan or full-image download. |
| Priority score/stable-ID | Existing eight score bindings. | Two GPU scans when state/semantic priority is available; ordinary nodes exit before projection. Preserves priority nodes hidden by coarse depth. |
| Emit/readback | Existing eight emit bindings and 60-byte records. | One bounded output copy/map; includes interpolated world centers. |

At a 1280×720 CSS viewport the 256-wide target is 256×144 (nominal 288 KiB
for both textures); 512-wide is 512×288 (1.125 MiB). Extents are independent
of DPR. CPU metadata explicitly reports additional raster/priority passes.
Textures never leave the GPU in the candidate path. Nearest-surface selection
is an experimental eligibility policy and does not yet establish transparency
or subpixel-node parity with projection-only candidates.

The research-only `scripts/performance/safari-labels/experiments/shared-index-reducer.js`
variant borrows the existing `r32uint` picking texture, already resolved through
its depth attachment. It adds no raster target or pass. Its two image compute
passes retain eight storage bindings and sample one uint texture; priority scans
and compact output/readback are unchanged. The current sampling grid uses two
reserved uniform integers. It refuses tracked structural/style edits pending a
complete freshness contract and is not automatically selected by the renderer.

## Summary

| Section | Min | Max |
| --- | ---: | ---: |
| Graph Rendering: Nodes | 2 | 9 |
| Graph Rendering: Edges | 3 | 10 |
| Weighted Multipass: Accumulate | 3 | 10 |
| Weighted Multipass: Resolve | 0 | 0 |
| Density: Splat | 3 | 3 |
| Density: Composite | 0 | 0 |
| Picking Nodes | 2 | 8 |
| Picking Edges | 3 | 8 |
| Label Candidate Reduction: Score/ID | 8 | 8 |
| Label Candidate Reduction: Emit | 8 | 8 |

## GPU Layout Processing: WebGPU

The GPU-force layout preserves simulated positions and velocities on insertion. When capacity grows, the backend copies its dynamic buffers on the GPU. It initializes the new ID ranges in both simulation buffers and the display buffer, and clears their velocity rows. This uses the existing bindings.

These tables describe the storage-buffer inputs used by the GPU-force layout compute backend itself, not by graph rendering.

### Main Compute Pass

| Storage | What | Core | Activates When |
| --- | --- | --- | --- |
| `positionBuffer` | Current node positions. | Yes | Always in GPU-force WebGPU compute. |
| `velocityBuffer` | Current node velocities. | Yes | Always. |
| `scratchPositionBuffer` | Next-step node positions. | Yes | Always. |
| `scratchVelocityBuffer` | Next-step node velocities. | Yes | Always. |
| `activeIdsBuffer` | Active node ids used for sampling. | Yes | Always. |
| `nodeTopologyBuffer` | Three equal-capacity u32 planes containing active flags, adjacency starts, and adjacency counts. | Yes | Uploaded directly from the native packed view or the three existing JS views. |
| `neighborsBuffer` | Flattened adjacency ids. | Yes | Always. |
| `componentGravityScaleBuffer` | Per-node component gravity multiplier. | No | Non-UMAP GPU-force when active component gravity is enabled and component halo is inactive. |
| `componentHaloTargetBuffer` | Packed per-node component halo data: absolute simulation-space target in `xyz`, optional component gravity multiplier in `w`. | No | Non-UMAP GPU-force component halo is active. |
| `scalarWeightsBuffer` | Packed node mass and neighbor weights. | No | UMAP force model is active; uses the old binding slot where component gravity is absent. |
| `neighborEdgesBuffer` | Original sparse edge id for each flattened neighbor slot. | No | Non-UMAP GPU-force uses weighted attraction or strength normalization. |
| `scalarWeightsBuffer` | Packed node strength values followed by sparse edge weights. | No | Non-UMAP GPU-force uses weighted attraction or strength normalization. |

Total storages: min `7`, max `10`. Weighted linear uses nine slots, or ten with component forces. The force delegate checks the selected shader against the actual device limit before dispatch.

Chunked WebGPU layout scheduling reuses the same main-compute storage buffers.
It only changes the dispatched node-id range and delays the full
scratch-to-position swap until the current sweep completes.

Helios Network supplies WASM-backed topology when its packed force adjacency
is available. The layout uploads active IDs, masks, offsets, counts, neighbor
IDs, optional edge IDs, and UMAP scalars from scoped views. Neighbor order
follows the active edge sequence, including on selected subgraphs. The layout
can also run with the existing JavaScript builder on supported older network
packages. WebGL2 uses `R32UI` textures for integer topology and `R32F` textures
for the UMAP mass and neighbor weights. Each WebGL2 upload consumes full rows
and the used pixels of the final row directly from its source view.

### Linear Scalar Sanitization: WebGPU

| Storage | What | Core | Activates When |
| --- | --- | --- | --- |
| `scalarWeightsBuffer` | Packed node strength and edge weights. Complete Float32 views upload directly into separate ranges. This pass replaces NaN and infinity in place. | No | A weighted or strength-normalized linear topology synchronizes with Float32 inputs. |

The direct path clears missing ranges on the GPU and sanitizes once on topology
synchronization. Other numeric inputs keep the existing finite conversion to
Float32 before upload. The force shader reads the same packed scalar buffer in
both cases.

Cosmetic render-order changes reach the force buffers at the next layout step.
Paused renders retain the published positions and version on those changes.
Topology, selection, and relevant scalar edits still synchronize before the
renderer accesses graph views.

### Output Scale Pass

| Storage | What | Core | Activates When |
| --- | --- | --- | --- |
| `positionBuffer` | Current node positions. | Yes | Always in output-scale compute. |
| `outputPositionBuffer` | Scaled output positions. | Yes | Always. |

Total storages: min `2`, max `2`.

The position and velocity pairs swap simulation roles at the end of each sweep.
Each full sweep avoids two capacity-sized simulation copies, totaling 48 MB
at two million slots. Intermediate chunks publish their processed range from
the scratch positions. The completed sweep publishes the full range when
recentering is enabled. Rendering, interpolation, picking, and sparse readback
continue to use the same `outputPositionBuffer` between capacity changes. A
unit output scale uses a GPU copy for publication, while a nonunit scale uses
the output-scale pass.

### Recenter Pass

| Storage | What | Core | Activates When |
| --- | --- | --- | --- |
| Completed sweep position buffer | In-place node positions to recenter. | Yes | Recenter is enabled. |
| Completed sweep velocity buffer | In-place motion vectors used to estimate and damp rigid-body spin. | Yes | Parallel correction or rotation damping is enabled. |
| `activeIdsBuffer` | Active node ids used for centroid reduction. | Yes | Recenter is enabled. |
| `recenterPartialsBuffer` | Reusable `vec4<f32>` sums for up to 256 workgroups. Centroid and torque passes share it. | Yes | Parallel correction. |
| `recenterCorrectionBuffer` | Two `vec4<f32>` values for the translation shift and angular velocity. | Yes | Parallel correction. |

Fewer than 8,192 active nodes use one workgroup with two or three storages. At
8,192 active nodes or more, the correction uses five storages and three passes
for translation, with two more passes when damping rotation. The first-stage
reduction and application use grid-stride loops bounded by the device's
workgroup limit. The partial buffer grows to cover the current reduction width,
up to 4 KiB. The finish passes read
only the entries written by the current sweep.

### Selection Centroid Readback Pass

| Storage | What | Core | Activates When |
| --- | --- | --- | --- |
| `outputPositionBuffer` | Published GPU-layout positions for selected ids. | Yes | Large selected-node centroid readback is requested. |
| `centroidIdsBuffer` | Requested node ids to reduce. | Yes | Large selected-node centroid readback is requested. |
| `centroidPartialBuffer` | Per-workgroup xyz sums and counts copied to a small readback buffer. | Yes | Large selected-node centroid readback is requested. |

Total storages: min `3`, max `3`.

### Layout Summary: WebGPU

| Section | Min | Max |
| --- | ---: | ---: |
| Layout Compute: Main | 9 | 12 |
| Layout Compute: Output Scale | 2 | 2 |
| Layout Compute: Recenter | 2 | 5 |
| Layout Compute: Selection Centroid Readback | 3 | 3 |

## GPU Layout Providers: WebGPU

These are alternate GPU-side providers that can supply existing WebGPU storage slots. They reuse the normal binding locations, so they do not change the min/max counts above.

| Storage | What | Used By | Activates When |
| --- | --- | --- | --- |
| `positionBuffer` | GPU-layout node positions for the active `nodePositions` slot. | Graph nodes, graph edges, picking nodes, picking edges. | Sparse nodes expose `positionBuffer`. |
| `sourceWebGPUBuffer` | GPU-layout interpolation-source positions for `nodePositionsFrom`. | Graph nodes, graph edges. | Position interpolation is enabled and interpolation state exposes `sourceWebGPUBuffer`. |
| `shared.positionBuffer` | Shared active node positions consumed through graph sparse resources. | Density splat. | Graph shared sparse resources expose `positionBuffer`. |

## WebGL Texture-Backed Data Buffers

These are active logical data textures used like buffers in the WebGL2 paths. Render targets such as weighted accumulation textures, density output textures, colormap textures, swapchain textures, and depth textures are not listed here. Dormant preallocated GL texture objects that are not part of the current logical path are also not counted here.

Let `T = MAX_TEXTURE_SIZE`.

- Unless noted otherwise, each listed texture uses 1 texel per element and supports up to `T^2` elements.
- `edgeColors` uses 2 texels per edge and supports up to `floor(T^2 / 2)` edges.
- Layout rule: `width = min(count, T)`, `height = ceil(count / width)`.

Graph attribute texture uploads retain storage while the actual texture, context,
width/height, internal/external format, and scalar type remain compatible. Content
revision/view changes refresh via `texSubImage2D`; capacity or format changes use
`texImage2D`. Tiling and texel formats are unchanged. Complete rows use the current
source view, with at most a row or bounded zero block packed in reusable scratch.
Upload pixel-store state is restored, and unknown revisions refresh normally.
This policy applies to graph attribute uploads; tracker-owned textures keep their
existing upload path. Delegated GPU position textures bypass CPU uploads as before.

## WebGL Graph Rendering: Nodes

| Texture | What | Core | Activates When |
| --- | --- | --- | --- |
| `nodePositions` | Packed node xyz positions. | Yes | Always. |
| `nodePositionsFrom` | Interpolation source positions. | No | Position interpolation is enabled. |
| `nodeColors` | Per-node RGBA colors. | No | Node color is texture-backed. |
| `nodeSizes` | Per-node size values. | No | Node size is texture-backed. |
| `nodeStates` | Per-node state bitmasks. | No | Node state styling is texture-backed. |
| `nodeOutlineWidths` | Per-node outline widths. | No | Outline width is texture-backed. |
| `nodeOutlineColors` | Per-node outline colors. | No | Outline color is texture-backed. |
| `nodeRenderStyle` | One shape code per sparse node ID, shared by rendering and picking. | No | A node shape mapper is attribute-backed. |

Total textures: min `1`, max `8`.

## WebGL Graph Rendering: Edges

| Texture | What | Core | Activates When |
| --- | --- | --- | --- |
| `nodePositions` | Packed node xyz positions for endpoints. | Yes | Always. |
| `edgeEndpoints` | Source and target node ids per edge. | Yes | Always. |
| `nodePositionsFrom` | Interpolation source positions for endpoints. | No | Position interpolation is enabled. |
| `edgeColors` | Per-edge start and end RGBA colors. | No | Edge color uses edge-backed texture data; 2 texels per edge. |
| `edgeColorSource` | Node-backed edge color source. | No | Edge color comes from nodes instead of `edgeColors`. |
| `edgeWidths` | Per-edge width pairs. | No | Edge width comes from edges instead of `edgeWidthSource`. |
| `edgeWidthSource` | Node-backed edge width source. | No | Edge width comes from nodes instead of `edgeWidths`. |
| `edgeOpacities` | Per-edge opacity pairs. | No | Edge opacity comes from edges instead of `edgeOpacitySource`. |
| `edgeOpacitySource` | Node-backed edge opacity source. | No | Edge opacity comes from nodes instead of `edgeOpacities`. |
| `edgeEndpointSizes` | Per-edge endpoint-size pairs. | No | Endpoint size comes from edges instead of `edgeEndpointSizeSource`. |
| `edgeEndpointSizeSource` | Node-backed endpoint-size source. | No | Endpoint size comes from nodes instead of `edgeEndpointSizes`. |
| `edgeStates` | Per-edge state bitmasks. | No | Edge state styling is texture-backed. |
| `nodeStates` | Per-node state bitmasks for endpoint-aware edge styling. | No | Endpoint-state edge specialization is active. |

Total textures: min `2`, max `8`.

## WebGL Picking / Attribute Tracking: Nodes

Current node picking uses at most one tracked-value texture. It does not currently use `nodeEncoded` or `nodeTrackedFloat`.

| Texture | What | Core | Activates When |
| --- | --- | --- | --- |
| `nodePositions` | Packed node xyz positions. | Yes | Current sparse node picking path. |
| `nodeSizes` | Per-node size values. | No | Size-aware node picking is active. |
| `nodeOutlineWidths` | Per-node outline widths. | No | Outline-aware node picking is active. |
| `nodeStates` | Per-node state bitmasks. | No | State-aware node picking is active. |
| `nodeTrackedInt` | Integer tracked values. | No | Tracked node attribute mode is `int`. |
| `nodeTrackedUint` | Unsigned tracked values. | No | Tracked node attribute mode is `uint`. |
| `nodeRenderStyle` | One shape code per sparse node ID, shared by rendering and picking. | No | A node shape mapper is attribute-backed. |

Total textures: min `1`, max `6`.

## WebGL Picking / Attribute Tracking: Edges

Current edge picking uses at most one tracked-value texture. It does not currently use `edgeEncoded` or `edgeTrackedFloat`.

| Texture | What | Core | Activates When |
| --- | --- | --- | --- |
| `nodePositions` | Packed node xyz positions for endpoints. | Yes | Current sparse edge picking path. |
| `edgeEndpoints` | Source and target node ids per edge. | Yes | Current sparse edge picking path. |
| `edgeWidths` | Per-edge width pairs. | No | Quad widths come from edges instead of `nodeWidthSource`. |
| `nodeWidthSource` | Node-backed edge width source. | No | Quad widths come from nodes instead of `edgeWidths`. |
| `edgeEndpointSizes` | Per-edge endpoint-size pairs. | No | Trim sizes come from edges instead of `nodeEndpointSizeSource`. |
| `nodeEndpointSizeSource` | Node-backed endpoint-size source. | No | Trim sizes come from nodes instead of `edgeEndpointSizes`. |
| `edgeStates` | Per-edge state bitmasks. | No | State-aware edge picking is active. |
| `nodeStates` | Per-node state bitmasks for endpoint-aware edge picking. | No | Endpoint-state edge picking is active. |
| `edgeTrackedInt` | Integer tracked values. | No | Tracked edge attribute mode is `int`. |
| `edgeTrackedUint` | Unsigned tracked values. | No | Tracked edge attribute mode is `uint`. |

Total textures: min `2`, max `7`.

## WebGL Density

| Texture | What | Core | Activates When |
| --- | --- | --- | --- |
| `nodeIndicesTex` | Maps splat instances to node ids. | Yes | WebGL density splat path. |
| `nodeWeightsTex` | Per-node density weights. | Yes | WebGL density splat path. |
| `fallbackPositionsTex` | Fallback packed node xyz positions. | No | Shared graph position texture is unavailable. |

Total textures: min `2`, max `3`.

## Texture Limit Summary

| Packing | Limit |
| --- | ---: |
| 1 texel / element | `T^2` elements |
| 2 texels / element | `floor(T^2 / 2)` elements |

## Texture Count Summary

| Section | Min | Max |
| --- | ---: | ---: |
| WebGL Graph Rendering: Nodes | 1 | 8 |
| WebGL Graph Rendering: Edges | 2 | 8 |
| WebGL Picking / Attribute Tracking: Nodes | 1 | 6 |
| WebGL Picking / Attribute Tracking: Edges | 2 | 7 |
| WebGL Density | 2 | 3 |

## GPU Layout Processing: WebGL

On insertion, the WebGL2 force layout seeds the added rows with a point draw into its position, velocity and display textures. Two reusable vertex buffers carry the simulation and display seed coordinates for the current range. Texture growth copies existing rows on the GPU.

These tables describe the texture inputs used by the GPU-force layout texture-compute backend itself, not by graph rendering.

### Main Compute Pass

| Texture | What | Core | Activates When |
| --- | --- | --- | --- |
| `positionTextures[readIndex]` | Current node positions. | Yes | Always in GPU-force WebGL compute. |
| `velocityTextures[readIndex]` | Current node velocities. | Yes | Always. |
| `activeIdsTexture` | Active node ids used for sampling. | Yes | Always. |
| `activeMaskTexture` | Per-node active flags. | Yes | Always. |
| `neighborStartsTexture` | Per-node adjacency start offsets. | Yes | Always. |
| `neighborCountsTexture` | Per-node adjacency counts. | Yes | Always. |
| `neighborsTexture` | Flattened adjacency ids. | Yes | Always. |
| `componentGravityScaleTexture` | Per-node component gravity multiplier. | No | Non-UMAP GPU-force only; uploaded/fetched only when active component gravity is enabled. |
| `componentHaloTargetTexture` | Per-node absolute simulation-space component halo target. | No | Non-UMAP GPU-force component halo is active. |
| `nodeMassTexture` | Per-node mass values. | No | UMAP force model is active. |
| `neighborWeightsTexture` | Per-neighbor UMAP weights. | No | UMAP force model is active. |
| `neighborEdgesTexture` | Original sparse edge id for each flattened neighbor slot. | No | Non-UMAP GPU-force uses weighted attraction or strength normalization. |
| `scalarValuesTexture` | `R32F` node strength values followed by sparse edge weights. Complete Float32 views upload directly by row, and the shader replaces non-finite values at lookup. Other numeric inputs use the existing Float32 conversion. | No | Non-UMAP GPU-force uses weighted attraction or strength normalization. |

Total textures: min `8`, max `11`.

### Reduction Passes

#### Reduction Init

| Texture | What | Core | Activates When |
| --- | --- | --- | --- |
| `positionTextures[writeIndex]` | Positions to reduce. | Yes | Recenter is enabled. |
| `activeMaskTexture` | Active-node mask for centroid reduction. | Yes | Recenter is enabled. |

Total textures: min `2`, max `2`.

#### Reduction Combine

| Texture | What | Core | Activates When |
| --- | --- | --- | --- |
| `reductionTarget.texture` | Previous reduction level input. | Yes | Recenter is enabled and reduction has multiple levels. |

Total textures: min `1`, max `1`.

### Recenter Pass

| Texture | What | Core | Activates When |
| --- | --- | --- | --- |
| `positionTextures[writeIndex]` | Newly computed positions. | Yes | Recenter is enabled. |
| `velocityTextures[writeIndex]` | Newly computed velocities. | Yes | Recenter is enabled. |
| `centroidTexture` | Reduced centroid texture from the reduction pass. | Yes | Recenter is enabled. |
| `activeMaskTexture` | Active-node mask. | Yes | Recenter is enabled. |

Total textures: min `4`, max `4`.

### Layout Summary: WebGL

| Section | Min | Max |
| --- | ---: | ---: |
| Layout Compute: Main | 8 | 11 |
| Layout Compute: Reduction Init | 2 | 2 |
| Layout Compute: Reduction Combine | 1 | 1 |
| Layout Compute: Recenter | 4 | 4 |

## Postprocess resource lifetimes

Weighted-edge resolve, AO, and density use `WebGPUBindGroupCache` for bindings and default views of their owned textures. The binding-cache change alone preserved resource slots and shader declarations; the step 6 weighted attachment change is documented below.

The WebGPU AO prepass now owns only its full-resolution `depth24plus` target.
It has no color attachment or color fragment output. Dedicated node/edge depth
entry points preserve circle/discard coverage, spherical node depth, edge
geometry, state handling, interpolation, and contributor selection. Existing
vertex storage bindings are unchanged; no CPU geometry or depth copy is added.
The three AO compute/filter textures remain `rgba8unorm` at the selected quality
resolution. Removing the unused full-resolution RGBA/BGRA8 target avoids a nominal
4 bytes per pixel (3.52 MiB at 1280 × 720); driver allocation/compression may differ.

Visible 2D node pipelines now specialize by camera mode. Their vertex/fragment
interface omits four world-space `vec3` varyings plus radius, and their fragment
stage does not write explicit depth. Storage-buffer slots, sparse-ID addressing,
state inputs, label resources, and tracking depth remain unchanged. The 3D sphere
depth and AO depth-only entry points retain their existing arithmetic. WebGL's
2D color/depth programs use the corresponding specialization; tracking shaders
remain independent.

- Each fixed pass role retains at most two bind groups, allowing alternating GPU layout position buffers. Cache lookup compares actual device, layout, sampler, texture, and buffer identities. Buffer contents may change without rebuilding a group.
- Texture views follow their texture's identity. Resize, AO quality changes, colormap replacement, or export-induced attachment replacement create new views and bindings. Presentation surface textures are excluded.
- The small cache is independent of node and edge count. It does not copy graph data, add GPU readbacks, or retain WASM views. Layer teardown clears cached references; each existing resource owner remains responsible for destroying its GPU resources.
- WebGPU and WebGL upload caches track backing storage with weak numeric identities when callers request view-identity checks. Byte offset, byte length, content version, topology, and count govern reuse. Unknown content versions refresh data; replacing the backing buffer forbids a partial upload based on the previous storage.

## GPU Layout Providers: WebGL

These are alternate GPU-side providers that can supply existing WebGL texture slots. They reuse the normal texture units, so they do not change the min/max counts above.

| Texture | What | Used By | Activates When |
| --- | --- | --- | --- |
| `positionTexture` | GPU-layout node positions for the active `nodePositions` slot. | Graph nodes, graph edges, picking nodes, picking edges. | Sparse nodes expose `positionTexture`. |
| `sourceWebGLTexture` | GPU-layout interpolation-source positions for `nodePositionsFrom`. | Graph nodes, graph edges. | Position interpolation is enabled and interpolation state exposes `sourceWebGLTexture`. |
| `shared.textures.nodePositions` | Shared active node positions consumed through graph sparse resources. | Density splat. | Graph shared sparse resources expose `nodePositions`. |

## Weighted transparency attachment consolidation (step 6)

Weighted edges now accumulate `vec4(rgb * weight, weight)` into **one RGBA16F
attachment** on both backends. RGB and alpha both use additive ONE/ONE blending,
with a zero clear. Alpha is the **unclamped sum of weights**, not final opacity;
the resolve shader clamps only the final alpha. All existing tonemap/brightness
formulas, depth behavior, node composition, and floating-point precision remain.

| Resource/pass | Before | After |
| --- | --- | --- |
| WebGPU accumulation | RGBA16F color + R16F weight (RGBA16F allocation fallback) | RGBA16F color/weight |
| WebGL accumulation | RGBA16F color + RGBA16F weight | RGBA16F color/weight |
| WebGPU resolve bindings | sampler 0, color 1, weight 2 | sampler 0, color/weight 1 |
| WebGL resolve samplers | color texture unit 0, weight unit 1 | color/weight texture unit 0 |
| Resolve sampling | color RGB sample plus weight R sample | one RGBA sample, weight from A |

No storage/attribute buffer, graph-data upload, CPU weight array, invalidation
loop, or readback is added. Filters, color mappers, GPU layout, density, labels,
AO, and picking continue to use their existing data paths. Allocation, clear,
resize, and destruction now cover one weighted color texture. Depth resources
are unchanged. The retired physical weight texture no longer appears in the
reference-keyed resource map. For compatibility, the logical diagnostic
`render.weighted.webgpu.weight` remains in `getFramebufferInformation()` and
`getFramebufferVersions()`; its information includes `channel: 'a'` and
`aliasOf: 'render.weighted.webgpu.color'`. Do not count that alias as a second
allocation. These diagnostic objects are created only when explicitly queried.


## Automatic state ranges and shared WebGL sources (October 31)

`Helios.nodeState`/`edgeState` record logical row bounds during their existing sparse write loop. The private range journal retains only versions and at most 16 spans per attribute (at most 32 attributes per network); it holds no attribute values or WASM views. Exact predecessor versions, storage identity, offset/length, component/count layout, and unchanged topology are required for WebGPU partial writes. WebGL additionally requires retained format/dimensions and matching flipped-row state. Missing revisions, fragmented/dense edits, bulk mapper/direct updates, changed views or memory growth receive a complete refresh. Separate consumers may reuse the same published metadata; a lagging consumer refreshes completely.

The existing GPU state buffers and uint texture formats are unchanged. Bounds index original logical rows, including filtered views, never the packed active-index order. Existing index dirty ranges remain separate. Sparse state APIs require no new caller work; bulk colors continue using existing full updates.

WebGL node-derived edge color/width/opacity/endpoint-size sources may alias an existing texture only when physical storage contents, backing buffer/offset/length, version, logical count, components, scalar type and row orientation match. Physical metadata is authoritative when an owner changes a shared source. Each source keeps its own original handle for independent data; active and owned handles are deleted once. This avoids duplicate uploads/storage for identical sources but does not promise immediate reclamation of previously allocated independent storage. WebGPU already shares these sources through its existing resource cache.

## Demand-only shader variants and explicit prewarm (October 31)

Node/edge storage bindings, logical IDs and attribute layouts are unchanged.
Graph compilation now requests only drawn node roles, the selected edge geometry,
and enabled AO contributors. Weighted rendering does not also compile an unused
normal edge pipeline. WebGL selects programs inside the actual draw branch.

`Helios.prewarm({ edgeGeometries })` may explicitly prepare one or both geometries
for the last rendered configuration. No graph data or WASM views are retained:
only existing variant descriptors and small scalar settings are stored. One
coalesced job per layer compiles sequentially, at most two geometries and their
enabled normal/weighted and AO roles. GPU completion checks device generation;
weighted completion also checks its exact format/variant configuration. A
synchronous required pipeline wins a race without being overwritten. Device loss,
recreation or disposal prevents stale installation, and GPU shader caches are
cleared on disposal. There is no automatic speculative work.

Existing demanded-variant caches keep their feature-key retention policy; this
change does not introduce a global LRU or claim a universal cache-size cap.
Explicit preparation can add only the opposite geometries that the previous
renderer compiled eagerly. Pending work is bounded and does not accumulate a
queue across arbitrary configuration requests.

### GPU-force drag and pin constraints

A constrained node contributes one 16-byte record containing its unsigned logical ID and three floating-point display coordinates. A separate WebGPU compute pass reads those records and writes both position buffers, both velocity buffers and the published display buffer. This uses six storage bindings in that pass. A 32-byte uniform supplies the layout center, inverse output scale and affected row interval. The force and graph-rendering pipelines keep their original bindings.

WebGL2 reads the same records as point vertices and writes the existing position, velocity and display textures through multiple render targets. Both backends apply pins immediately on an edit and after layout integration and recentering. Each running step adds one WebGPU dispatch or two WebGL2 point draws over the held set. Stationary pins reuse the GPU records and bindings. Moving one pin in a stable held set uploads and draws one 16-byte row. WebGL2 retains its two framebuffer attachments across steps. Clearing the last pin frees the pin data, WebGPU uniform and bind-group references or WebGL2 vertex array and framebuffers. The shader is cached for the next drag. An unconstrained layout allocates none of these resources and executes no scatter pass.
