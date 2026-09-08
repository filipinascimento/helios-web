# Component-aware GPU force layout plan

This note replans the GPU force layout component-halo work after testing the
Advogato trust network from Netzschleuder. The goal is to fix the case where
singletons and tiny disconnected components form a distant cloud instead of a
roughly isotropic halo around the main connected component.

Scope:

- GPU force layouts only: `GpuForceLayout` and `GpuForcePositionDelegate`.
- No changes to UMAP behavior in this pass.
- No changes to `d3-force3d`.
- All component calculations are over active layout nodes and active layout
  edges, so render+layout filters are respected.
- `componentForces: 'off'` must preserve the old path as closely as possible.

## Current finding

Advogato is a good pathological test:

- nodes: 6,541
- directed edges: 51,127
- weak connected components: 1,443
- largest component: 5,042 nodes
- second largest component: 3 nodes
- singleton components: 1,386

The imported `_pos` layout starts nearly isotropic: the small components are
already distributed around the main component. The current GPU force pass then
creates the split: the main component and the small-component cloud move toward
opposite sides.

The cause is architectural. The current "Force halo" path is not a true halo
force. It only changes the scalar gravity multiplier per node:

- largest component receives stronger center gravity
- singletons receive weaker center gravity
- no component centroid is tracked during the force step
- no ring target exists
- no component-to-component force exists
- recentering uses the active-node mean, not the largest component centroid

That means many singletons still behave like independent repulsive particles.
They can collectively counterbalance the main component and produce a one-sided
cloud. Increasing sample churn may reduce persistent sample bias, but it does
not solve the missing component-level objective.

## Recommendation

Implement a real component halo specialization for the linear GPU force model.
The first production version should use component centroids and deterministic
halo targets, not only scalar gravity.

The intended behavior:

- the largest active component is the visual anchor near `center`
- small components orbit the largest component on deterministic rings/shells
- singletons and pairs are distributed by component-level placement, not by
  unstructured node-node repulsion alone
- internal node-level forces still run inside each component
- filter changes update component metadata over the filtered active graph
- large graphs avoid per-frame CPU graph traversal and avoid CPU-GPU readback

## Implementation strategy

Use a ladder with explicit gates.

### Phase 0 - Repro and metrics

Add a diagnostic benchmark harness before changing defaults.

Datasets:

- Advogato trust network from Netzschleuder, downloaded locally by the developer
  when running the benchmark, not committed unless the license/size policy is
  explicitly accepted.
- Synthetic giant-plus-singletons graph matching Advogato's component profile.
- Synthetic giant-plus-pairs graph.
- Several medium disconnected components.
- All-singletons graph.
- Filtered graph where removing bridge nodes or bridge edges splits one
  connected graph into many components.
- Weird shapes: long path, lollipop, barbell, grid-with-holes, star-plus-paths,
  rings, and directed asymmetric input treated as weak components.

Metrics:

- largest component centroid distance from `center`
- distance between largest component centroid and small-component mean centroid
- Rayleigh resultant length of small-component angles around the largest
  component, lower is more isotropic
- covariance axis ratio of small-component centroids
- mean and percentile halo radius
- component bounding-circle overlap estimate
- final layout bounds and camera-fit stability
- topology/component sync time
- per-frame layout step time
- extra GPU resource memory

Acceptance target for Advogato-like graphs:

- largest component remains near `center`
- small-component mean stays near the largest component centroid
- Rayleigh score stays low after cooling, rather than rising into the one-sided
  cloud regime
- no exploding bounds or layout drift

### Phase 1 - Active component metadata

Keep component labeling in the GPU layout delegate initially, because the
delegate already has the active topology after layout filters.

Input:

- `activeIds`
- `activeMask`
- active edge list / `edgesView`
- `nodeCapacity`
- filtered layout network state

Output:

- `componentIds[nodeId]`
- `componentSizes[componentId]`
- `componentRanks[componentId]`, sorted by descending size
- `nodeComponentRank[nodeId]`
- `nodeComponentSize[nodeId]`
- `componentCount`
- `largestComponentId`
- `largestComponentSize`
- `singletonComponentCount`

Semantics:

- weak connected components
- only active nodes participate
- active isolated nodes become singleton components
- inactive nodes receive sentinel/default metadata and do not affect layout

Performance:

- run at topology/filter sync time, not every layout frame
- reuse scratch typed arrays
- avoid new large allocations when existing scratch capacity is enough
- if `componentForces: 'off'`, skip component metadata unless another feature
  explicitly needs it
- for one-component graphs, avoid uploading additional component resources
  beyond what the old path needed

This is easy enough for the first implementation because the current code
already computes active topology. The main cost is an additional union-find pass
over active edges, unless we merge it into topology construction.

### Phase 2 - Component centroids without readback

A true halo force needs component centroids. Do not read GPU positions back to
CPU each frame.

Start with topology-time or initialization-time centroids:

- compute component centroids from the current CPU-side packed positions during
  topology payload preparation
- use them to calculate component shifts and halo targets
- upload compact per-node correction data or per-component target data

Then add optional low-cadence centroid refresh only if metrics show the static
targets are insufficient:

- refresh at most every 250-1000 ms while layout is running
- skip refresh during user interaction if layout is paused
- never block a frame waiting for GPU readback
- prefer GPU-side reduction later if a dynamic centroid force is needed

For v1, avoid per-frame dynamic centroid calculations. The Advogato diagnostic
suggests deterministic component-level targets are the missing piece.

### Phase 3 - Largest-component recentering

When component halo is active, recenter on the largest component centroid rather
than the mean of all active nodes.

Reason:

- active-node mean is a compromise between the main component and thousands of
  small components
- this compromise is exactly what lets the main component and singleton cloud
  appear on opposite sides
- the visual objective is "main component near center, halo around it"

Implementation options:

1. CPU path:
   - use the current packed positions at topology sync / initialization
   - shift all active positions so largest component centroid is `center`
   - no per-frame CPU work

2. GPU path:
   - add a largest-component centroid reduction pass
   - subtract that centroid from active positions
   - more accurate during motion, but more complex and backend-specific

Recommendation:

- start with CPU initialization-time largest-component recentering
- evaluate whether drift returns after many iterations
- only then consider a low-cadence GPU or CPU centroid refresh

### Phase 4 - Component halo targets

Add deterministic halo targets for each non-main component.

Target assignment:

- largest component target: `center`
- non-main components: golden-angle rings around the largest component
- radius depends on:
  - main component estimated radius
  - component rank
  - component size
  - total active count
  - configured `radius` and `outputScale`
- 3D mode uses a shallow shell or layered rings, not arbitrary deep scatter

Force model:

- add a weak component-level correction toward the component target
- apply it to each node as the same component correction vector
- keep normal edge springs inside components
- keep sampled node repulsion, but allow later tuning so singleton-heavy graphs
  do not get dominated by node-level gas pressure

Data shape options:

1. Per-node halo correction vector:
   - easiest shader path
   - memory: 2 or 3 float32 values per node
   - no component-id table lookup in shader
   - acceptable for v1 if enabled only when component halo is active

2. Per-component target table plus per-node component id:
   - lower memory when component count is much smaller than node count
   - requires additional fetch and backend support
   - better long-term design

3. Computed target from component rank in shader:
   - low memory
   - harder to keep consistent across WebGPU/WebGL2 and less flexible

Recommendation:

- implement v1 with the smallest reliable backend-compatible path
- if per-node correction vector is chosen, keep `componentForces: 'off'` free
  from that upload
- if a new WebGPU storage buffer or WebGL texture-backed data resource is
  added, update `docs/webgpu-storage-buffers.md`

### Phase 5 - Reconsider scalar component gravity

The current scalar gravity scales are not enough and can worsen the split.

Options:

- keep scalar component gravity off in the new halo mode and rely on component
  target correction
- keep main gravity stronger but do not make singleton gravity extremely weak
- replace center gravity for small components with a radial band force:
  - too close to main component: push outward
  - too far from target ring: pull inward
  - angular placement comes from halo target/correction

Recommendation:

- do not treat the current scalar gravity as the core fix
- use it only as a secondary stabilizer after halo targets are in place

### Phase 6 - Optional component-component repulsion

Component-to-component repulsion makes sense, but it should operate on component
centroids, not all node pairs.

Avoid exact `O(componentCount^2)` every frame. It is fine for Advogato's 1,443
components as an occasional CPU prototype, but not for 500k all-singleton
graphs.

Scalable alternatives:

- deterministic ring slots plus local jitter
- sampled component repulsion
- grid/spatial hash over component targets
- CPU component relaxation at topology/filter time
- low-cadence component relaxation while layout is running

Recommendation:

- v1: no dynamic exact component-component repulsion
- v2: sampled component centroid repulsion if halo targets still overlap
- keep behind an explicit experimental setting until performance is proven

## Filter behavior and incremental updates

The layout always operates on active nodes, so component metadata should also be
active-only.

When filters change, there are two cases:

1. Nodes/edges are removed from the active layout graph.
2. Nodes/edges are added back to the active layout graph.

Can we reuse previous connected-component information?

Partially, but the value is limited for arbitrary interactive filters.

Easy incremental case:

- edge or node additions can merge existing components quickly with union-find
- this is cheap if the previous component labels are still valid

Hard incremental case:

- removals can split a component
- standard union-find cannot support deletions
- fully dynamic connectivity exists, but it is complex and not worth adding to
  the JS layout path for v1

Practical recommendation:

- keep a cached component result keyed by the active topology/filter versions
- if a filter interaction is still moving, debounce/throttle recomputation
- when recomputation is due, rebuild active components from scratch using the
  current active topology
- optionally reuse previous arrays as scratch storage, but not previous labels
  as authoritative after removals
- for additions-only changes, we may later add a fast merge path, but do not
  build v1 around it

Throttle policy:

- for small/medium graphs: compute synchronously during topology payload build
- for large graphs: debounce while sliders are changing
- target a component metadata budget, for example 8-16 ms synchronous work
- if the budget is exceeded, keep the previous halo metadata for a frame or
  fall back to no halo correction until the debounced recompute completes
- do not allocate or copy full network arrays on every slider event

Possible `helios-network` improvement:

- expose a native active-view component labeling API later
- input should be active node/edge selectors or the filtered view already used
  by layout
- output should be compact component ids/sizes in WASM-backed buffers
- this would avoid JS-side large graph traversal and make reuse safer

This is not required for the first GPU-layout implementation, but it is the
right long-term owner if component labels become useful beyond layout.

## Cost model

Expected costs for v1:

- topology-time union-find over active edges: `O(activeNodes + activeEdges)`
- component centroid/target preparation: `O(activeNodes + componentCount)`
- per-frame shader overhead: one optional correction vector addition or target
  fetch when halo is active
- no CPU-GPU readback in the normal frame loop
- no per-frame component traversal on CPU

Memory options:

- component id per node: 4 bytes/node if needed by shader
- gravity scale per node: 4 bytes/node if retained
- halo correction vector per node: 8 bytes/node in 2D or 12 bytes/node in 3D
- component target table: 8-12 bytes/component if using component-level fetch

Risk for large networks:

- a 500k-node graph can tolerate one or two extra compact per-node buffers, but
  not repeated JS materialization or per-frame CPU work
- a 1M all-singleton graph makes `componentCount ~= nodeCount`, so exact
  component-component work is not acceptable
- filter sliders can trigger many active topology changes, so debounce and
  cache invalidation are required

Performance gates:

- `componentForces: 'off'`: no meaningful overhead versus old path
- one-component graph: no meaningful per-frame overhead
- 500k active nodes / 1M active edges: component sync should be benchmarked and
  chunked or deferred if it exceeds the budget
- WebGPU and WebGL2 both must stay bounded; no WebGPU-only behavior unless the
  option clearly states that

## Public options

Current public option names can remain, but the semantics should change:

```js
{
  componentForces: 'auto', // 'off' | 'auto' | 'halo'
  componentMode: 'weak',
  componentSeeding: false,
  componentGravity: true,
  componentMainGravityScale: 1.0,
  componentSingletonGravityScale: 1.0,
  componentHaloStrength: 0.02,
  componentHaloRadiusScale: 1.0,
  componentHaloRecenter: true,
  componentMetadataDebounceMs: 120,
  componentMetadataMaxSyncMs: 16
}
```

Notes:

- `off` is the escape hatch and should avoid extra work.
- `auto` activates only when the active graph has multiple components and a
  dominant largest component or a high singleton/small-component ratio.
- `halo` forces the specialization for debugging or user control.
- toggling force options must not reseed positions unless the option explicitly
  asks for seeding.
- UMAP should ignore this specialization for now.
- d3-force3d should not be changed.

If these are public API, update source annotations/JSDoc and regenerate
declarations. Do not hand-edit `src/index.d.ts`.

## Testing plan

Unit tests:

- active component labels for unfiltered graphs
- active component labels with render+layout node filters
- active component labels with render+layout edge filters
- bridge-node filtering splits a graph
- bridge-edge filtering splits a graph
- active singleton nodes become singleton components
- inactive nodes do not create components
- directed/asymmetric input is treated as weakly connected
- cache invalidates on topology/filter changes
- cache does not invalidate on unrelated style changes
- `componentForces: 'off'` avoids component uploads/resources
- UMAP options do not receive the halo specialization

Layout metric tests:

- Advogato-like synthetic graph does not split into opposite main/cloud sides
- largest component remains near center after cooling
- small-component Rayleigh score improves versus baseline
- one-component graph matches old behavior within tolerance
- all-singletons graph remains bounded and does not explode
- component halo does not reinitialize positions when toggled as a force option

GPU/backend tests:

- WebGPU path accepts the new metadata/correction resource
- WebGL2 path accepts the equivalent texture/resource path
- no blank frames, NaNs, or exploding bounds
- headed WebGPU screenshot/sampling for a singleton-heavy graph

Performance tests:

- component sync timing at 100k, 250k, 500k, and 1M active nodes
- repeated filter slider changes with debounce enabled
- per-frame layout timing with component forces off
- per-frame layout timing with component halo auto-enabled
- memory use of added buffers/textures

Suggested verification commands after implementation:

```sh
node --test tests/gpuForceLayout.test.js
node --test tests/layoutBehavior.test.js
npm test
npm run build
npm run test:e2e
npm run test:e2e:webgpu
```

Large synthetic and Advogato checks should be separate benchmark commands, not
normal unit tests.

## Rollout plan

1. Add/extend the benchmark harness and synthetic Advogato-like fixture.
2. Tighten component metadata tests for active filtered graphs.
3. Add largest-component initialization recentering behind component halo mode.
4. Add deterministic component halo target generation.
5. Add the GPU/WebGL correction resource and shader term for linear GPU force.
6. Re-evaluate scalar component gravity; reduce or neutralize the old singleton
   weak-gravity behavior if it conflicts with halo targets.
7. Add debounce/throttle for filter-driven component recomputation.
8. Test Advogato, weird synthetic shapes, and large synthetic graphs.
9. Document the new semantics and option behavior.
10. Only after v1 metrics pass, consider sampled component-component repulsion.

## Implementation recommendation

This is feasible, but the fix should not be "increase churn" or "only change
gravity." The first implementation should be:

- active-only connected components
- largest-component centering for halo mode
- deterministic component halo targets
- a weak component-level correction force in the GPU linear force shader
- no UMAP or d3-force3d changes
- no per-frame CPU component traversal
- no CPU-GPU readback
- debounce/throttle component recomputation while filters are actively changing

This should fix Advogato-like layouts without adding meaningful per-frame cost
when disabled, and with bounded extra cost when enabled.

## Next-phase plan: group-aware hierarchical GPU layout

The current component-aware implementation is a useful first step, but the
longer-term model should be a general `group` or `cluster` integer node field
that the layout can use to partition force work. The default group source can be
the active weakly connected component id, but the same contract should later
accept community ids or any user-provided integer node attribute.

This section intentionally supersedes the idea that every node should carry its
own scalar component gravity. A per-node `w` gravity scale was only a packing and
compatibility shortcut for the earlier linear-force shader shape. It should not
be the general group model. If group-specific force tuning is still needed, store
it once per group in a small group table, not once per node.

### Recommended model

Add a layout-owned group metadata layer:

- `nodeGroupId`: dense active group id for each active node.
- `groupMeta`: per-group integer metadata such as active-node start, count,
  original label, flags, and singleton status.
- `groupMass`: per-group scalar mass, usually active node count or a weighted
  active count.
- `groupCentroid`: per-group current centroid, derived from node positions.
- `groupRadius`: per-group approximate visual or force radius.
- `groupTarget`: per-group target centroid after inter-group placement.

The public option should be source-oriented, for example:

```js
layout: {
  groupAttribute: "component", // default: active weak connected components
  groupForces: "auto"          // "off" | "auto" | "on"
}
```

The important rule is that raw labels from the network should be remapped to
dense active group ids after filters are applied. That keeps GPU indexing compact
and makes later group-level dispatch predictable.

### Force decomposition

Use two coupled layouts instead of one global node-node force field:

1. Intra-group node layout
   - Edge attraction remains node-local.
   - Repulsion and negative samples are drawn only from nodes in the same group.
   - Negative samples must use `groupStarts/groupCounts/groupNodeIds` or an
     equivalent group-local sampling structure. A rejection sampler against a
     global node list is acceptable only for debugging because it performs badly
     when group sizes are uneven.

2. Inter-group centroid placement
   - Treat each group as a supernode with mass and radius.
   - Apply centroid repulsion or overlap correction between groups.
   - Translate each group's nodes by the centroid offset, or apply a weak pull
     from each node toward `groupTarget + localOffset`.

3. Singleton handling
   - Do not run an all-to-all singleton repulsion pass for large singleton
     counts.
   - Use a cheaper placement rule first: rings/shells around dense groups,
     spatial grid slots, sampled singleton batches, or a binned occupancy field.
   - Escalate to sampled centroid repulsion only when singleton counts are small
     enough or when visual overlap metrics fail.

This does mean the layout is a specialization, but it is a useful one: it
matches disconnected components today and can later match communities or other
semantic partitions.

### GPU feasibility

This can be done on the GPU, but it should be split into phases.

The intra-group force pass is straightforward if the GPU has compact group-local
node ranges:

- sorted active node ids by group, or
- a dense `groupNodeIds` array plus `groupStarts/groupCounts`.

Then each node shader invocation can sample neighbors or negative samples from
its own group without CPU intervention. Multiple groups can be present in the
same dispatch. The dispatch does not need one workgroup per cluster; the key
constraint is that the sampled candidate ids come from the same dense group
range.

The inter-group pass is also feasible:

- For small group counts, an `O(groups^2)` centroid repulsion pass is simple.
- For large group counts, use a grid, spatial hash, sampled centroid pairs, or a
  Barnes-Hut-like approximation.
- Per-group centroid and radius can be computed with GPU reductions on WebGPU.
  WebGL2 can emulate this with textures, but the implementation cost is higher.

The first production version should be WebGPU-first. Keeping WebGL2 parity is
possible, but requiring it in the first pass would slow down the design and
force less natural buffer layouts.

### Expected performance

This should be faster for large networks when the graph is meaningfully
partitioned and the sampler is truly group-local. The effective repulsion search
space becomes the sum of group-local costs instead of a global node pool, and the
visual layout avoids wasting work on disconnected or unrelated node pairs.

It will not be faster in every case:

- One giant component or one giant community has almost no partitioning benefit.
- Many tiny groups shift the cost from intra-group forces to centroid/singleton
  placement.
- Highly uneven groups can still be dominated by the largest group.
- A rejection sampler over global nodes can erase most of the speedup.

The benchmark target should therefore report both runtime and quality by graph
shape:

- one giant connected graph
- one giant graph plus many singletons
- all singletons
- many similarly sized components
- stochastic block/community graphs
- the real `/Users/filipinascimentosilva/Downloads/network.gt.zst` example

Useful metrics:

- layout step time
- group metadata build time
- bytes uploaded to GPU after filter/group changes
- overlap score between group bounding circles
- Rayleigh/uniformity score for singleton placement
- final visible bounds and NaN/explosion checks

### Buffer ownership and packing

Current `helios-web` behavior is not yet the ideal direct-WASM layout path. The
layout reads core network buffers and attributes from WASM-backed views inside
`withBufferAccess(...)`, but the GPU topology payload is derived on the JS side:
active ids, active masks, neighbor CSR arrays, component ids, component ranks,
component sizes, halo targets, and related scratch arrays are layout-owned
typed arrays that are then uploaded to GPU buffers.

That is acceptable for v1, but the group-aware version should avoid rebuilding
or duplicating large derived payloads on every visual change. Rebuild only when
one of these versions changes:

- graph topology
- node or edge visibility filter
- selected group attribute
- group attribute values
- edge weights used by the force model

The better long-term API is a versioned WASM/native layout view that can produce
GPU-ready buffers after all allocation-prone work is finished. JS would then take
views inside `withBufferAccess(...)` and upload them immediately.

Candidate packed buffers:

- `activeIds`: `u32`, active node id by active layout index.
- `nodeLayoutMeta`: logical `u32x4`, for example active mask, neighbor start,
  neighbor count, dense group id.
- `neighbors`: `u32`, active neighbor ids or active layout indices.
- `neighborEdgeMeta`: optional edge id or packed weight index.
- `groupMeta`: logical `u32x4`, for example group node start, count, original
  label id, flags.
- `groupScalars`: `f32x4`, for example mass, radius, optional tuning value,
  reserved.
- `groupTarget`: `f32x4`, target centroid xyz plus reserved/alignment field.

Do not pack unrelated high-churn and low-churn data together. For example,
positions and velocities change every layout tick, while `nodeGroupId`,
neighbors, and group membership only change when topology/filter/group labels
change. Packing these together would increase uploads and synchronization work.

### Proposed phases

Phase A: contract and instrumentation

- Add plan-level tests for group label remapping under filters.
- Add metrics for group count, singleton count, largest-group share, and group
  payload bytes.
- Document that scalar per-node component gravity is legacy compatibility, not
  the future grouping model.

Phase B: WebGPU group-local sampling prototype

- Build dense active group ranges in JS using current topology snapshots.
- Change negative samples and non-edge repulsion samples to come from the same
  group.
- Keep inter-group placement as the existing halo target path.
- Benchmark against the current component-aware layout.

Phase C: native/WASM layout-view generator

- Move active group remapping, active adjacency CSR, and group ranges into
  `helios-network`.
- Expose versioned buffer views so JS uploads without persistent duplicate
  ownership.
- Preserve the allocate-first, view-second rule around WASM memory growth.

Phase D: GPU group centroid/radius reduction

- Compute group centroid, mass, and approximate radius on WebGPU.
- Add a group-level centroid placement pass.
- Apply centroid offsets back to nodes without CPU readback.

Phase E: singleton and large-group specialization

- Add singleton placement heuristics.
- Add a large-group fallback when one group dominates.
- Add approximate inter-group repulsion for very large group counts.

Phase F: WebGL2 parity decision

- Either port the stable subset to WebGL2 texture buffers, or keep the
  hierarchical group-aware acceleration as a WebGPU-only optimization while
  retaining the current WebGL2 force layout as the fallback.

### Open questions

- Should the first group-aware implementation be allowed to be WebGPU-only?
- Should filters recompute groups dynamically, or should the original loaded
  component ids remain stable unless the user explicitly requests active
  regrouping?
- Should the initial goal prioritize faster layout steps, less overlap between
  components, or less JS-side topology rebuild cost?
- Should communities be treated as a user-provided attribute only at first, with
  component ids remaining the default automatic grouping?
