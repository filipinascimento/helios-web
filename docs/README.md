# Helios Web Documentation

Helios Web wraps the [`helios-network`](https://www.npmjs.com/package/helios-network) core in a renderer that prefers WebGPU and gracefully falls back to WebGL2. This directory collects library-focused documentation so the package can be consumed without digging through the source tree.

Learn how to [inspect attributes, edit a network and select nodes by area](./network-editing.md).

## Performance review

The [October 2026 rendering optimization review](./rendering-optimization-review-2026-10-19.md) identifies source-backed opportunities in shaders, geometry, uploads, picking, density, and ambient occlusion, with priorities and feature-preservation checks.

The [step-by-step implementation plan](./rendering-optimization-plan.md) defines GPU-first constraints, dependencies, detailed changes, and compatibility gates. The [before/after benchmark environment](../scripts/performance/README.md) compares explicit revisions with seeded workloads up to millions of nodes.

## Installation

```bash
npm install helios-network helios-web
```

The renderer expects an initialized `helios-network` instance. In many cases that network already lives elsewhere in your application, but the example below shows how to set one up from scratch.

## Basic Usage

```js
import HeliosNetwork from 'helios-network';
import { Helios, Mapper } from 'helios-web';

const network = await HeliosNetwork.create();
network.addNodes(5);

const helios = new Helios(network, {
  container: document.querySelector('#app'),
  layout: {
    type: 'gpu-force',
    options: {
      mode: '3d',
      // 'auto' switches WebGPU layout to chunked dispatch above 500k active nodes.
      layoutScheduling: 'auto',
    },
  },
});
await helios.ready;

const mapper = new Mapper({ mode: 'node', network });
mapper.channel('color').constant('#ff3366').done();
helios.mappers({ nodeMapper: mapper });
```

## Preventing Browser Scroll / Back Gestures

Over the graph, a mouse wheel or two-finger scroll uses the normal wheel zoom
sensitivity. A trackpad pinch follows finger magnification. Spreading to twice
the starting scale doubles the 2D zoom or halves the 3D camera distance, within
the camera limits. In 2D, zoom is anchored at the gesture location.

Helios suppresses wheel scroll chaining/bubbling on its own root element by default (`suppressBrowserGestures: true`) to avoid aggressive trackpad gestures leaking into page scroll or browser back/forward navigation.

If you need to opt out (for example, you want the page to scroll when the pointer is over the graph), pass:

```js
const helios = new Helios(network, { suppressBrowserGestures: false });
```

For full-screen apps, also disabling scroll + overscroll on the page is a good belt-and-suspenders option:

```css
html, body {
  overflow: hidden;
  overscroll-behavior: none;
}
```

Key entry points:

- `Helios` – prepares layers, connects the scheduler, kick-starts rendering
- `StaticLayout`, `WorkerLayout`, `D3Force3DLayout`, `GpuForceLayout` – ready-to-use layout implementations
- `GpuForceLayout` accepts `layoutScheduling: 'auto' | 'full' | 'chunked'`
  and `layoutChunkCount` for large-network WebGPU layout scheduling.
- `GpuForceLayout` accepts component-aware options for disconnected graphs:
  `componentForces: 'auto' | 'off' | 'halo'`, `componentHaloStrength`,
  `componentHaloRadiusScale`, `componentHaloRecenter`,
  `componentMetadataDebounceMs`, and `componentMetadataMaxSyncMs`. The default
  `auto` mode applies deterministic halo targets only when the active filtered
  graph has multiple components with a dominant largest component or many small
  components, and over-budget active-filter recomputes are debounced.
- `Mapper` – flexible mapping utility for visual channels; mapped values land in
  sparse attributes
- `HeliosUI` – the interface over the graph: the workspace of `helios-web/ui`,
  with its panels, docks and canvas toolbar. The engine builds it unless `ui` is
  `false`, or there is no `ui` option and `debug` is `false` (see
  [`docs/UI.md`](./UI.md)).
- `helios.states` – centralized live state, binding, default, override, and
  dirty-marker manager.
- `helios.storage` – optional durable/session sync layer over `helios.states`.
  Plain library use gets dummy storage; browser, remote, and custom managers can
  be passed through the `storage` constructor option. Browser storage owns native
  session save/list/load/delete; there is no separate `helios.session` facade.
- [`persistence-propagation-summary.md`](./persistence-propagation-summary.md)
  summarizes the current state/storage/session contract for `helios-cli` and
  Helios desktop integrations.
- Each row of the built-in panels is bound to a state key; its setting mark
  shows whether the key was set (see
  [settings and state](./ui/settings-and-state.md)).
- Debug instrumentation is available for profiling: Helios exposes
  `window.__helios` when `debug` is enabled (the default), and the demo app
  shows the Diagnostics of its Workspace panel with `?debugPanel=1`.
- Network I/O supports `.xnet`, `.zxnet`, `.bxnet`, lossy `.gml`, and
  graph-tool `.gt`/`.gt.zst` input; the main example enables drag/drop loading through
  `fileDrop: true`

By default, Helios uses the GPU force layout. The renderer default is `auto`,
which prefers WebGPU when available and falls back to WebGL2.

## Labels

Labels use a behavior-owned modular runtime. Configure the product policy through
the small `Helios.labels()` facade:

```js
helios.labels({
  mode: 'auto', // 'off' | 'auto' | 'selected-only'
  source: 'Name',
  maxVisible: 120,
  minScreenRadiusPx: 0,
  stability: 'balanced',       // 'stable' | 'balanced' | 'responsive'
  responsiveness: 'balanced',  // target sampling/convergence preset
});

// Equivalent ways to disable base labels:
helios.labels({ mode: 'off' });
helios.labels(null);
```

Label state styles inherit from the original label's font and colors. The library
defaults are:

| Label state | Font size | Weight |
| --- | --- | --- |
| Hovered | Original +2pt | Bold |
| Selected | Original +2pt | Bold |
| Highlighted | Original size | Bold |

Exactly one override applies: hovered, otherwise selected, otherwise highlighted.
Sizes and colors do not stack across states. Other attributes inherit directly
from the original label, including later changes to that style.

```js
helios.labels({
  hoverStyle: { fontSizeDeltaPt: 3, fontWeight: 'bold', fill: '#ffffff' },
  selectedStyle: { fontSizeDeltaPt: 2, fontWeight: 600, fill: '#ffcc33' },
  highlightedStyle: { fontWeight: 'bold', fill: '#88ccff' },
});

// Remove the entire hover override and inherit the original label style.
helios.labels({ hoverStyle: null });
// Remove only the selected size override, retaining its other overrides.
helios.labels({ selectedStyle: { fontSizeDeltaPt: null } });
```

Style objects patch the existing override. An individual `null` removes that
attribute; a whole-style `null` removes all overrides for that state. Supported
attributes are `fontSizeDeltaPt`, `fontSizePx`, `fontSizeScale`, `fontWeight`,
`fontFamily`, `fill`, `outlineColor`, and `outlineWidth`. Typographic points are
converted with `1pt = 96/72` CSS pixels. `fontSizePx`, when specified, sets an
absolute size and takes precedence over the delta. Styles can also be passed
through the constructor's `labels` option and are serialized with label settings.
Text measurement and collision bounds use the resolved font size and weight.

`maxChars` limits characters **per row**, and `maxRows` limits the number of
rows. Text wraps at word boundaries where possible; long identifiers and words
are split to respect the row width. Emoji and combining-character sequences
stay intact. Explicit newlines are preserved. If text exceeds the available
rows, the last row ends in an ellipsis within its character limit. With
`maxChars: 0`, automatic wrapping is disabled but explicit newlines and the row
limit still apply. For example, `node-1234` with `maxChars: 2, maxRows: 2` renders
as `no` / `d…`. Changing either limit updates regular and hover labels, and
increasing the limits restores text from the original source.

`selected-only` restricts regular labels to currently selected nodes. Switching
into this mode or deselecting a node removes ineligible labels immediately,
without waiting for stability dwell or a membership deadline. The bounded
resident lookup checks the full selection set, including IDs beyond the capped
candidate prefix. Hover remains a separate temporary label and can show an
unselected node in this mode.

Automatic mode prefers selected nodes, then highlighted nodes, then ordinary
nodes. A node with both state bits uses the selected tier. Within each tier,
rendered projected size and visibility determine priority, with stable-ID tie
breaking. The state preference holds even when a selected node is smaller.
Clipping, filtering, collision checks and the label budget still apply; priority
changes use the existing elapsed Scheduler dwell and transitions. Persistent
state changes update priorities without requiring camera movement.
For bounded CPU position sampling, selected and highlighted IDs are included
before the ordinary uniform sample. This uses a bounded cache rebuilt when
persistent state, topology/filter or sample capacity changes; layout and camera
updates reuse it. The WebGPU reducer reads priority directly from its existing
node-state buffer.

`LabelsBehavior` owns `LabelSystem` and its lifetime. `HeliosLabelHost` is the
only label module with broad Helios access; it exposes immutable, versioned
snapshots and narrow providers to independently testable candidate reduction,
incumbent observation, canonical selection, transition, placement, SVG
rendering, hover, and diagnostics modules. `Helios` retains only the public
facade, generic render/renderer/network lifecycle events, and figure-export
delegation.

Canonical selection is deterministic for the same camera, positions,
attributes, filtering, visual state, configuration, and identity epoch. It uses
quantized ranking with stable-ID tie breaking and does not depend on displayed
membership or input order. Ranking reads current rendered node size, outline,
state scale, semantic zoom, and perspective projection, so larger projected
nodes and otherwise-equal closer nodes are preferred. Membership hysteresis,
bounded churn and liveness
belong to the transition manager; slot continuity and collision clearances
belong to the placement tracker; the SVG renderer is passive. Ordinary labels
prefer horizontally centered positions above, then below their nodes. Side and
diagonal positions remain available when needed to avoid collisions or clipping;
the text itself uses centered SVG alignment in every slot. Hover is a forced
sparse overlay: an active node hover always renders one label, without consuming
the base budget or mutating/re-ranking canonical or transition membership. Its
screen rectangle is reserved transiently by masking conflicting ordinary labels
for that render only, so persistent base membership and placement do not change.
Cold asynchronous GPU positions use the picking-point anchor immediately while
one urgent bounded sparse observation is requested, including a newly re-entered
ID whose cached sample is stale. Once a projected node position is available,
the hover anchors to that center rather than the first mouse-entry pixel.
The newest asynchronous world sample is projected with the current camera even
when layout versions advance faster than readback; pointer-to-center distance
does not invalidate a large node's position. When the layout or camera moves under a stationary pointer,
Helios samples the updated picking target at the last pointer position. Hover
pauses during a drag or zoom and resumes when the gesture settles. Lifting a
finger after a touch gesture clears hover. Camera animations
and auto-fit/follow interpolation retain the live viewport dimensions after a
window or panel resize, including at completion. Captured pose dimensions must
not become stale hover-clamping or projection boundaries. See
[hover margin repair and validation](labels-hover-margin-repair-2026-09-08.md).

The data path is bounded for large graphs. Smaller CPU-visible scenes are
scanned inside `withBufferAccess(...)` without retaining WASM views; automatic
mode never performs that synchronous full scan above 65,536 active nodes. At
each target update, `LabelSystem` first tries the renderer-owned WebGPU reducer,
then the size-guarded exact CPU path, and then the bounded sparse fallback.
WebGPU reduction
borrows a backend-neutral graph-resource snapshot containing active IDs,
rendered position/interpolation resources, sizes, outlines, states, camera
geometry, and resource generations. It performs deterministic
screen-region/global reduction and reads back only a capped compact candidate
set.

The sparse fallback retains at most one already-bounded scene (currently capped
at 4,096 sampled nodes). Camera-only changes reproject that scene with the
newest camera and viewport without issuing another GPU readback or copying a
second position buffer. Position, structural, explicit scene, renderer/network,
stale-rendered-position, or incomplete-interpolation changes invalidate the
cache. Displayed-label following is independently sparse, and no full
position-buffer copy is kept in JavaScript.

Displayed-label geometry is projected through the current camera on every render.
For a moving WebGPU layout, sparse position sampling adapts to the active graph
size: up to 4,096 nodes uses an 8 ms interval, up to 32,768 uses 16 ms, and larger
or unknown-size graphs use 33 ms. The two smaller tiers await fresh asynchronous
GPU reads instead of consuming a cached sample from an earlier request. Actual
updates are limited by render cadence and GPU completion. CPU-visible and
synchronous WebGL positions continue to refresh on each rendered frame. All
paths retain the bounded tracked-ID cache and one in-flight read; completed
resident reads are preserved when canonical warmups finish before the next frame.
This changes geometry tracking only. Label admission, replacement, hysteresis,
and fades retain their elapsed Scheduler-time authorization, including during
interaction and after release. See the [tracking measurements](labels-adaptive-tracking-2026-09-08.md).

Category label dictionaries are cached by network, attribute schema, and
attribute version. Target refreshes resolve text only for the bounded candidate
IDs and do not rebuild a graph-scale category map unless its source changes.

During continuous moving layouts, a recently completed sparse target can have
the current camera/viewport but a bounded position-version lag. For a short
active-only window, its geometry may place a target-only challenger so label
membership cannot starve behind readback latency. That geometry is never treated
as canonical-current: it cannot settle a quiet scene, provide hard-invalid facts,
relocate retained labels, or drive multi-blocker clearing. Exact structural
versions, current active/text membership, collision checks, churn limits, and
re-entry limits still apply.

Visible-anchor tracking has a separate render-cadence fast path inspired by the
old tracker's useful behavior, but implemented through the new bounded observer.
Between canonical evaluations, a camera-only frame projects resident world
positions once with the newest camera and updates SVG transforms. When WebGL's
current rendered-position resource is synchronously readable, the bounded
resident read uses that same-frame resource and supersedes obsolete asynchronous
work. Slot
changes are discrete, so no label-only placement animation continues after
camera or layout motion stops. The fast path skips label-text/active-membership
queries, transition planning, and collision solving. Active transition frames
with no proposed membership action also bypass collision solving. Projection
scratch buffers, text nodes, and static SVG paint attributes are reused, so
tracking does not compete with an unnecessary full label pipeline every frame.
Selected-only mode keeps the bounded eligibility check active on camera-only
frames so selection changes cannot leave stale regular labels on screen.
The same fast path remains active while a hover label is shown; it resolves only
that one label's text and applies the transient `O(B)` collision mask.

All label timing comes from the Helios Scheduler: `Scheduler.now()` supplies
time, and at most one coalesced Scheduler wakeup is armed for the next target
or transition deadline. Render/layout ticks may refresh projected positions,
invalidate stale evidence, reset an evidence clock after material movement, or
report a hard disappearance; they never accumulate dwell, inherit eligibility,
or otherwise grant permission to show a different identity. Candidate absence
begins only when an evaluated canonical target
actually omits that identity; a long gap between frames is not an omission, and
production presets give an omitted challenger no stale dwell grace. Quiet exact-current
transitions reuse their bounded cached positions and update the label layer
directly; a camera, layout, hover, or input-version change retires that loop and
returns to a full render. Labels create no independent timer, interval, or RAF
loop.

Membership actions still require per-identity elapsed Scheduler-time dwell,
re-entry cooldown, valid placement and a fired Scheduler deadline. There is no
global replacements-per-second, actions-per-tick or FIFO-drain governor.

Retained-label collision evidence follows continuous overlap of the same pair,
even while its rectangles move together. Separation, stale geometry and identity
changes reset that evidence. After 240 ms, the pair can try local placement
repair. If at least 25% of the smaller rectangle remains overlapped for a further
480 ms, an obsolete member can become eligible for a paired replacement by a
mature, placeable current candidate. This prevents equal-size priority ties from
keeping a crowded historical label set indefinitely. Both canonical members
continue using local slot repair; marginal edge contacts cannot force replacement.

Collision-driven replacement eligibility applies during a running layout or
pointer/wheel interaction. Ending all such motion cancels that additional
eligibility instead of draining conflicts into a post-release population wave.
Programmatic fit animations retain their existing material-view adoption path.
Already committed fades finish normally. The newest exact quiet camera/position/
viewport target can still enable cached label-only convergence work.
See [the running-layout region repair](labels-region-repair-2026-09-08.md) for
reproduction, visual overlap measurements and continuity checks.
At a proven material endpoint, adoption waits for the youngest target-only
challenger's Scheduler-time admission deadline. The already collision-solved
exact target then owns placement geometry for one bounded transaction, including
true target-count surplus exits; ordinary entry clearance and sparse-observer
warmup cannot serialize that cohort over later frames.
There is no whole-field canonical supersession. Existing identities keep viable slots;
ordinary replacements remain paired opacity crossfades whose old and new SVG
labels stay at their own node anchors. Each graph identity owns a distinct SVG
text element; nodes are never recycled across identities. A valid incumbent remains when a challenger
does not clear the material-improvement margin. A finite dwell/lifetime deadline
remains scheduled even while a material challenger is hysteresis-held; a truly
immaterial fixed-margin mismatch has no future deadline and becomes quiescent
until scene geometry or scoring changes. Once bounded handoffs and fades finish,
a static scene becomes quiescent without ongoing placement motion.

Cached quiet Scheduler frames advance only fades and elapsed-time membership
service. They do not align the whole retained field to fresh canonical slots,
so releasing a drag, wheel gesture, or layout cannot start a synchronized wave
of label motion.

The durable list of originally reported failures, the corresponding acceptance
checks, and current WS/large-network evidence is maintained in
[`labels-reported-problems.md`](./labels-reported-problems.md).

Diagnostics are available from
`helios.getBehavior('labels').getDiagnostics()`. They use capped histories and
counters for reducer input/output, target coverage, occupancy, churn, transition
state, placement decisions, forced-hover rendering/reservation, asynchronous
freshness, and resource bounds. The
`.helios-label-layer` SVG group mirrors a bounded numeric/string subset as
`data-label-*` attributes for browser tests and live inspection.

A fresh view shows regular labels for selected nodes. Hovering can still reveal a name. To label nearby unselected nodes too, use `helios.labels({ mode: 'auto' })`. Selected, highlighted and hovered nodes use size multipliers of 1.2, 1.1 and 1.05 respectively.

### Breaking migration

This label redesign intentionally does not preserve the rejected controller API
or behavior. Legacy fine-grained controller and reason-based reselection knobs
have no compatibility adapter. Replace them with `mode`, `maxVisible`,
`minScreenRadiusPx`, and the product-level `stability` and `responsiveness`
presets shown above. `helios.labels(options)` is the only Helios-level label
configuration facade; the former `setLabels`, `enabled`, and `selectionMode`
aliases are intentionally removed.

String sources are persisted by name. If a function-valued source can change
its output without changing function identity, pass an incremented
`sourceVersion` in a subsequent `helios.labels(...)` call so the canonical input
version changes. Runtime canonical targets, transition/placement state, GPU
resources, pending work, diagnostics, and Scheduler handles are never persisted.

## Events

Helios uses the standard `EventTarget` API and provides two orthogonal helper methods:

- `helios.on(type, handler, options)` registers a listener and returns an unsubscribe function.
- `helios.listen(type[.namespace], handler, options)` is D3-style and chainable:
  - One handler per `(type, namespace)` key (rebinding replaces the prior `listen` handler for that key).
  - `helios.listen(type[.namespace], null)` removes the `listen` handler for that key.
  - `on()` and `listen()` never remove/replace each other’s handlers; on dispatch, both run (in DOM listener registration order).
  - Supports `AbortSignal` via `options.signal`.

Hover transitions have dedicated events when an application wants separate
enter and leave callbacks:

```js
helios.on(EVENTS.NODE_HOVER_IN, ({ detail }) => {
  showNodeTooltip(detail.index);
});

helios.on(EVENTS.NODE_HOVER_OUT, ({ detail }) => {
  hideNodeTooltip(detail.index);
});
```

The matching event strings are `node:hover:in`, `node:hover:out`,
`edge:hover:in`, and `edge:hover:out`. The existing `node:hover` and
`edge:hover` events remain available and include `detail.state` set to `in` or
`out`. Every actual hover transition emits both the existing combined event and
the corresponding split event.

## Node shapes

Open **Mappers → Nodes → Shape**. Choose **Constant** to use one shape throughout the graph. Choose a categorical node attribute to give each category its own shape, then click **Apply**.

For example, if the `group` attribute has category codes 0 and 1, this mapping draws diamonds for the first group and stars for the second. Other codes get circles.

```js
helios.nodeMapper.channel('shape')
  .from('group')
  .categorical([0, 1], ['diamond', 'star'])
  .default('circle')
  .done();
```

The available shapes are `circle`, `square`, `diamond`, `triangle`, `cross`, `star` and `wye` (Y). The default is a circle. Most shapes cover the same area as the circle at a given node size. Stars use 85% of the equal-area width and height to bring their tips closer to the node center. In 3D the fixed circle uses sphere depth. Mixed palettes use camera-facing glyphs.

Choose a numeric attribute to assign shapes by range. For example, this gives scores below 10 a circle, scores from 10 up to 50 a square, and scores of 50 or more a star.

```js
helios.nodeMapper.channel('shape')
  .from('score')
  .threshold([10, 50], ['circle', 'square', 'star'])
  .done();
```

Arrows and other trimmed edges use the reference circle radius at each end. On a star, for example, an arrowhead can sit inside a point or leave a small gap at an indentation.

On WebGPU, attribute-mapped shapes use one vertex storage buffer in the node draw. The low byte of each 32-bit word selects the shape. See the [GPU binding inventory](./webgpu-storage-buffers.md#graph-rendering-nodes) for the full layout.

For a quick preview of all seven shapes, choose **Constant → Cycle by node ID**. Existing calls to `helios.nodeShape('by-id')` still set the appearance used when there is no shape mapper.

[Open the mixed-shape example](https://dev.heliosweb.io/app/?dataset=edge-styles&mode=2d&session=0)

## Straight-edge styles

Open **Mappers → Edges → Decoration** and choose **Fixed value** for one style throughout the network. To set the fallback style in JavaScript, call `helios.edgeDecoration('dashed-arrow')`. The other fixed choices are `solid`, `dashed`, and `arrow`. Hover over the head to pick its edge. The gaps between dashes are transparent to the picker. As you zoom in and a stroke gets thicker, its dashes and gaps grow with it. Thin strokes keep a minimum repeat distance of 12 screen pixels.

Use **Arrowhead** and **Arrowhead Scale** in **Appearance → Edges** to change every arrow in the view. Choose a triangle (the default), a diamond, or a flat bar. Scale `1` uses the default size and `0` hides the head. Short edges cap the head size so there is still room for the shaft.

```js
import { EdgeArrowHead } from 'helios-web';

helios.edgeArrowHead(EdgeArrowHead.Diamond).edgeArrowScale(1.5);
```

The string `'diamond'` works too. To build a menu, iterate over `EDGE_ARROW_HEADS`. Other settings follow the same convention. See [named option values](./option-values.md).

[Open the four-edge test network](https://dev.heliosweb.io/app/?dataset=edge-styles&mode=2d&arrowHead=diamond&arrowScale=2) or [download its BXNET file](./examples/networks/mixed-edges.bxnet). From top to bottom the edges are solid, dashed, arrow, and dashed arrow. Change the head shape or scale to compare the bottom two rows.

To style edges by a relationship, choose the categorical edge attribute in **Mappers → Edges → Decoration**. Pick a style beside each category and click **Apply**. The four-edge example uses its `relationship` attribute this way. In JavaScript the domain contains the attribute’s category codes.

```js
helios.edgeMapper.channel('decoration').from('relationship')
  .categorical([1, 2], ['dashed', 'arrow']).default('solid').done();
```

The category table scrolls independently. For a long list, use **Find a category** to edit one assignment without losing the others.

To use a numeric attribute, choose **weight** in the four-edge example and select **Ranges**. Enter an upper bound in **Below**, choose the decoration for each row, then click **Apply**. Each boundary starts the next range. For example, a cutoff of `0.5` puts `0.5` in the second row. **Add range** splits the last interval. The × button removes a boundary.

```js
helios.edgeMapper.channel('decoration').from('weight')
  .threshold([0.3, 0.65], ['dashed', 'arrow', 'dashed-arrow']).done();
```

Missing and nonfinite values use the mapper’s default, which is solid for decoration.

For an attribute that already contains style codes, use `.from('styleCode').passthrough().done()`. The codes are 0 for solid, 1 for dashed, 2 for arrow and 3 for dashed arrow. Other codes draw solid edges.

Both mappings store their result in two bits of `_helios_visuals_edge_state` (`VISUAL_ATTRIBUTES.edgeState`). Bit 28 adds dashes and bit 29 adds an arrowhead. Selection and hover can change independently. To manage those two bits yourself, choose **Edge state flags** in the mapper or omit the passthrough source.

```js
helios.edgeMapper.channel('decoration').passthrough().done();
helios.edgeState(dashedEdges, Helios.EDGE_DECORATION_FLAGS.DASHED, { mode: 'add' });
helios.edgeState(directedEdges, Helios.EDGE_DECORATION_FLAGS.ARROW, { mode: 'add' });
```

[Explore the four edge styles](https://dev.heliosweb.io/app/?dataset=edge-styles&mode=2d) · [Try larger diamond heads](https://dev.heliosweb.io/app/?dataset=edge-styles&mode=2d&arrowHead=diamond&arrowScale=2)

## Parallel edges

When several edges join the same two nodes, the default straight line can hide their number and direction. Open **Appearance → Edges → Parallel edges** and choose **Straight offsets** to give each edge a lane. **Curved** bends the lanes farther apart near the middle. A single edge between two nodes stays straight in both modes.

```js
helios.edgeRouting('offset');
```

Pass `'curved'` to compare bends or `'off'` to return to the default. The equivalent named values are `EdgeRouting.Offset`, `EdgeRouting.Curved` and `EdgeRouting.Off`. Hover over individual shafts to pick an edge. The first pair in the example has two edges going one way and a third returning. The last pair has just one edge.

Enable **Show self-loops** under **Appearance → Edges**, or call `helios.edgeSelfLoops(true)`, to draw edges that return to their source. Loops at the same node spread around it and can be picked separately. Arrowheads point back to the node. Call `helios.edgeSelfLoops(false)` to turn them off (the default). This setting works with every parallel-edge routing mode. [Try two loops on one node](https://dev.heliosweb.io/app/?dataset=parallel-edges&routing=clockwise&loops=1&mode=2d&session=0).

Choose **Clockwise (directed)** or call `helios.edgeRouting(EdgeRouting.Clockwise)` to read direction from the bend itself. Follow the top row from left to right: the two outgoing edges arc above the nodes and the return edge arcs below them. The last row shows that a lone directed edge also bends. The same convention holds as you rotate a 3D view. On an undirected graph this option draws straight edges.

[Try straight offsets](https://dev.heliosweb.io/app/?dataset=parallel-edges&routing=offset&mode=2d&session=0) · [Try clockwise directed edges](https://dev.heliosweb.io/app/?dataset=parallel-edges&routing=clockwise&mode=2d&session=0) · [Try curved edges](https://dev.heliosweb.io/app/?dataset=parallel-edges&routing=curved&mode=2d&session=0)

## Renderer Convenience Accessors

Some common renderer/graph-layer “global” knobs are available directly on `Helios` as D3-style accessors:

- Getter: `helios.edgeWidthScale()`
- Setter (chainable): `helios.edgeWidthScale(1.0).edgeWidthBase(0)`
- Background/clear color: `helios.background('#0b1020')` (alias: `helios.clearColor(...)`)
- Scene dimension: `helios.mode()` / `await helios.setMode('3d')`
- Camera poses/transitions: `helios.cameraPose()` / `helios.setCameraPose(...)` / `await helios.transitionCamera(...)`
- Camera axes: `helios.cameraBasis()` returns `{ right, up, forward }`, the unit axes of the camera in world space, as new arrays (for converting a direction between world space and what the viewer sees)
- Camera automation: `helios.cameraControls({...})` / `helios.cameraTargetNodes([...])` / `helios.cameraFollowNodes([...])` / `helios.frameNetwork({ animate: true, resetOrientation: false })` including delegate-aware auto-fit, moving node-centroid follow, and 3D orbit axis control
- Double-click a node to follow it while the layout runs. The first click identifies the node even if it moves before the second click. Pan or zoom manually to stop following.
- Narrow position readback: `await helios.snapshotNodePosition(id)`, `await helios.snapshotNodePositions(ids)`, and `await helios.snapshotNodeCentroid(ids)` for selection/camera work without full delegate snapshots
- Clamp edge widths to endpoint node diameters after mapping/state styles: `helios.edgeWidthClampToNodeDiameter(true)` (default)
- Blend nodes with edge transparency modes: `helios.nodeBlendWithEdges(true)`
- Allow edges to write depth: `helios.edgeDepthWrite(true)` (best for solid edges)
- Enable reduced-cost interaction edges: `helios.edgeFastRendering(true)` (forces a lightweight thin-line edge path)
- Enable shader-specialized lighting: `helios.shadedEnabled(true)`, `helios.shadedNodes(true)`, `helios.shadedEdges(true)`
- Tune shaded lighting: `helios.shadedLightDirection([x, y, z])`, `helios.shadedLightColor(...)`, `helios.shadedDiffuseStrength(...)`, `helios.shadedAmbientTopColor(...)`, `helios.shadedAmbientBottomColor(...)`, `helios.shadedAmbientStrength(...)`, `helios.shadedSpecularColor(...)`, `helios.shadedSpecularStrength(...)`, `helios.shadedShininess(...)`
- Enable screen-space ambient occlusion: `helios.ambientOcclusionEnabled(true)`, `helios.ambientOcclusionNodes(true)`, `helios.ambientOcclusionEdges(true)`
- Tune ambient occlusion: `helios.ambientOcclusionMode('fast'|'smooth')`, `helios.ambientOcclusionQuality('low'|'medium'|'high'|'ultra')`, `helios.ambientOcclusionStrength(...)`, `helios.ambientOcclusionRadius(...)`, `helios.ambientOcclusionBias(...)`
- Tune Fast SSAO response: `helios.ambientOcclusionIntensityScale(...)`, `helios.ambientOcclusionIntensityShift(...)` (WebGPU and WebGL)
- Configure adaptive edge fallback: `helios.edgeAdaptiveQuality({...})` (disabled by default; when enabled, switches after repeated slow high-quality render durations during camera or layout activity, returns to high-quality edges after activity stops, and export still forces high-quality edges)
- Configure pointer hover styling separately from real group highlight: `helios.nodeHoverStyle(...)`, `helios.edgeHoverStyle(...)`; opt into legacy parity with `helios.hoverStyleFromHighlight(true)`, and tune source-managed highlight edge propagation with `helios.highlightConnectedEdges(...)`
- Interaction render ordering is enabled by default; use `interactionRenderOrder: false` or `helios.interactionRenderOrder(false)` to stop promoting hovered, highlighted, and selected active indices toward the end of the native draw order.

## Mapper docs

See [`docs/MAPPERS.md`](./MAPPERS.md) for channel mapping patterns, colormap helpers, and
the node-color ramp used in the main app.

## UI docs

See [`docs/UI.md`](./UI.md) for the interface: what the `ui` option builds, the presets, and a first example. The guides of the library `helios-web/ui` are in [`docs/ui/`](./ui/README.md): [the workspace](./ui/workspace.md), [panels and views](./ui/panels-and-views.md), [settings and state](./ui/settings-and-state.md), [components](./ui/components.md), [themes and styling](./ui/themes.md), [extending](./ui/extending.md), [documents](./ui/documents.md) and [migrating from 0.12](./ui/migrating.md).

## State docs

See [`docs/states.md`](./states.md) for the difference between the
`helios.states` state manager and the bitmask-based node/edge visual state
system (selected/highlighted/filtered/custom).

## Persistence docs

See [`docs/persistence.md`](./persistence.md) for storage manager setup, state
entry registration, UI panel schemas, sessions, and portable network state.

## Legends and Density Focus

Continuous color legends sample the complete native colormap independently of
their tick positions. Diverging ramps include the exact neutral midpoint, so the
legend preserves the same intermediate colors as the mapper picker and renderer.

Categorical node-color legends are interactive by default. Hovering a category
sets real `HIGHLIGHTED` state for matching nodes. Connected edges can opt into
the same real highlighted state with `helios.highlightConnectedEdges(true)`.
Clicking keeps that category highlighted, and Shift-click adds or removes
categories from the persistent legend highlight. Use
`legends({ legendClickAction: 'select' })` to make clicks update selection
instead. Hovered rows show a gray outline; active categories keep a theme-aware
gray outline. Disable this with `legends({ interactiveCategorical: false })`,
or tune hover and click separately with `legendHoverHighlight` and
`legendClickSelect`.

For assistive technology each legend that has a title is a group of that name
(`role="group"`, `aria-label`), on screen and in an exported SVG. A legend text
with an outline is drawn twice; the outline copy is `aria-hidden`, so the text
is read once.

To set the smoothing bandwidth and intensity together, pass them to `density()`. The same options work under `density` in the Helios constructor.

```js
helios.density({ enabled: true, property: 'Uniform', bandwidth: 10, weight: 25, qualityScale: 0.45 });
```

The density color scale sits at the bottom right by default. It stays against the plot margin when it fits below the quick controls. In shorter views, legends that overlap the toolbar move beside it. Docked panels still reserve their own space.

Density uses `interactionFilter: 'auto'` by default: selected nodes contribute
when any are selected, otherwise real highlighted nodes contribute when present,
otherwise the active/render-filtered graph contributes. Virtual `HOVER` does not
change density. Other modes are `off`, `selected`, `highlighted`, and
`selected-or-highlighted`.

## Backend and mode requirements

See [`docs/rendering-mode-requirements.md`](./rendering-mode-requirements.md) for indirect WebGPU/WebGL requirements, extension gates, and sizing limits.

## GPU Force layout internals

See [`docs/gpu-force-layout.md`](./gpu-force-layout.md) for the WebGPU force algorithm details (equations, parameters, GPU/CPU split, and delegate synchronization behavior).
The linear GPU-force defaults include the generated layout tuning model described there; explicit layout options still win, and `layout.options.tuningModel = false` disables it.
For a prose-first deep dive with full equation listing and pseudo algorithms, see [`docs/gpu-force-layout-prose.md`](./gpu-force-layout-prose.md).

## Comparing with legacy Helios Web

See [`docs/HELIOS_WEB_NEXT_VS_LEGACY.md`](./HELIOS_WEB_NEXT_VS_LEGACY.md) for a high-level summary of the biggest architectural differences and what Helios Web enables.

## Example Catalog

- [`docs/app`](./app/README.md) – full browser app with the `studio` interface, storage/session flows, and generated 10k-node Watts-Strogatz default network.
- [`docs/examples/basic`](./examples/basic/README.md) – smallest browser example for embedding a graph without the app UI.

To run the bundled example locally:

```bash
npm install
npm run dev
# open http://localhost:5173
```

The Vite dev server serves `index.html`, which bootstraps the main app under `docs/app`.

## Development Notes

- `npm run build` compiles the package into `dist/` for consumption via bundlers or CDN.
- The build targets WebGPU first; WebGL2 is activated automatically when necessary.
- Geometry buffers live directly on the `helios-network` object to avoid copies between layout, visuals, and renderer stages.

Use this directory as the canonical reference when publishing or sharing package usage instructions.

## Figure export

[Export editable SVG geometry, hybrid SVG, or PNG](figure-export.md).
