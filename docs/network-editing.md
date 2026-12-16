# Edit and inspect a network

Open **Inspector** in the Helios app, then click a node or edge. The panel shows the element’s ID and attributes. For an edge, it also shows the source and target. On a narrow screen, choose **Pick on graph**, then tap an element to return to its details.

## Change the graph

Turn on **Edit network** in the inspector. The editing tools appear in the top row beside the selection tools. Fit, layout and zoom are in the column below the Helios icon.

- Choose **Add node** and click once for each new node. In 3D, nodes start on the camera’s focus plane. A running layout can move them afterward.
- Choose **Add edge**, press on the source node, then drag to the target. A solid blue ring marks the source. When the pointer is over a node you can connect to, a dashed amber ring marks it and the line snaps to its center. Release to add the edge. Drop on empty space to cancel. The tool stays active so you can draw another edge. In a directed network the order sets the direction.
- Hold **Shift** with either tool active to switch its plus to a minus. Click a node with the node tool or an edge with the edge tool to remove it immediately. Release Shift to keep adding. Removing a node also removes its incident edges.
- Choose **Pointer** or press **Escape** to stop adding and return to navigation. This also cancels an unfinished edge.
- To change an attribute, inspect the element, edit the field, and apply the value. Categories offer the choices defined in the network. Numeric vectors expose one input per component.
- Select one or more nodes or edges to reveal **Delete selection** at the left end of the toolbar. Confirm to remove the selection together. This also works on touchscreens.

### Navigate while editing

Click **+** or **−** to zoom around the center of the visible graph, including after panning. You can also scroll or pinch over the graph with any tool selected. With **Move nodes**, **Add node**, or **Add edge** active, drag empty space to pan in 2D or rotate in 3D. **Rectangle selection** and **Lasso selection** use a one-pointer background drag to draw the selection.

You can scroll or use a trackpad pinch while dragging with the mouse. On a touchscreen, placing a second finger takes over from an unfinished edit or selection. A node being dragged returns to its starting position, and an unfinished edge or selection outline is discarded. The same tool stays selected after navigation.

### Graph cursors

Hover over a pickable node or edge to see a pointing hand. Drag the background to see a closed hand while panning, or a four-way cursor while rotating in 3D. The rectangle and lasso use a crosshair. With **Move nodes** active, the arrow turns into an open hand over a node and closes while you drag it. Hold Option or Alt to see the pin.

Set `interactionCursors: false` in the Helios constructor to disable cursor feedback from the start. To customize individual actions, pass a map of CSS cursors.

```js
const helios = new Helios(network, {
  container,
  interactionCursors: { moveNodes: 'default', hoverMoveNode: 'move', dragNodes: 'grabbing' },
});
```

You can also change these settings while the view is open. Each call replaces the previous options. Omitted actions use the defaults.

```js
helios.interactionCursors({ pan: 'move', hoverEdge: false });
```

Here a pan uses the CSS `move` cursor, and hovering an edge uses your page’s cursor. Set `helios.interactionCursors(false)` to use the page’s cursors throughout the graph. Call `helios.interactionCursors(true)` to restore the defaults. Both settings keep the gestures enabled.

| When | Configurable actions |
| --- | --- |
| Resting or picking | `idle`, `hoverNode`, `hoverEdge`, `pick` (inspector) |
| Navigating | `pan`, `rotate`, `zoomIn`, `zoomOut` |
| Selecting an area | `rectangle`, `lasso` |
| Move nodes over the background or an edge | `moveNodes` |
| Move nodes over a node | `hoverMoveNode` |
| Dragging or pinning nodes | `dragNodes`, `pinNodes` |
| Editing topology | `addNode`, `addEdge`, `drawEdge`, `removeNode`, `removeEdge` |

Hover feedback uses the view’s existing node and edge picking settings. Each Helios instance controls its own graph surfaces.

### Move and pin nodes

Choose **Move nodes**, the hand beside **Pointer**, then drag a node to its new position. You can move and pin nodes with **Edit network** off. To move a group, select nodes with the lasso or rectangle first, switch to **Move nodes**, and grab any node in the selection. The group keeps its shape. Grabbing a node outside the selection moves just that node.

While the layout runs, dragged nodes stay under your control and the rest of the graph can move. Release to let the layout take over again. Hold **Alt** (**Option** on Mac) during a drag to see a pushpin beside the pointer. Release the nodes while the pin is visible to lock them in place. An ordinary drag and release frees the same nodes. Escape cancels an unfinished drag and restores its starting positions and pins.

In 3D, the drag follows a plane parallel to the screen at the depth of the grabbed node. Rotate the camera and drag again to move along another plane. Pins belong to the current view and survive switching between the built-in layouts. Reopening the graph starts a new set of pins.

### Edit several nodes together

Select two or more nodes with the lasso or rectangle, then open **Inspector**. The heading shows how many nodes you’re inspecting. A field shows its value when the selected nodes agree and **Multiple values** when they differ.

Turn on **Edit network**, enter a value or choose a category, and click **Apply** beside that field. The edit applies to the selected nodes. For a vector, you can change one component and keep each node’s other components. Changing the selection discards unapplied edits.

## Select nodes by area

Click **Rectangle selection** or **Lasso selection** in the top row, then drag around the nodes. The gesture replaces the current node selection. Hold Shift to add nodes or Alt/Option to remove them. A click or tap without dragging clears the selected nodes and keeps any selected edges. Shift-click keeps the nodes selected. Click the active tool again or press Escape to resume normal navigation.

A node is selected when the gesture contains one of its visible pixels in the picking buffer. The current filters, camera, and picking resolution matter. In 3D, a node completely hidden behind another node cannot be selected by drawing around it.

## Add editing to an embedded view

The framework lets you expose inspection, editing, and area controls independently. For a small directed graph, start with a page containing a sized element with the ID `graph`.

```js
import HeliosNetwork, { AttributeType } from 'helios-network';
import { Helios } from 'helios-web';

const network = await HeliosNetwork.create({ directed: true });
network.defineNodeAttribute('label', AttributeType.String);
network.defineEdgeAttribute('weight', AttributeType.Float);

const helios = new Helios(network, {
  container: document.querySelector('#graph'),
  ui: { preset: 'studio' },
});
await helios.ready;

helios.ui.open('inspect', { tab: 'inspect', place: 'right' });
```

The Inspector tab shows the **Edit network** switch and follows `helios.editing()`. For a read-only inspector pass `params: { editable: false }` to `open`: the switch is not shown and every value is text. For an editor that starts with editing enabled, pass `editing: true` to the Helios constructor. The canvas toolbar of the workspace has the lasso and the rectangle; `tools: { select: false }` takes the selection tools away.

While the Inspector tab can be seen, a click on a node or an edge shows it there without selecting it, whatever the picking scopes are; **Select** selects it. To do the same without the tab, hold the picking yourself:

```js
import { EVENTS } from 'helios-web';

const release = helios.retainInspectorPicking();
const stop = helios.on(EVENTS.INSPECTOR_PICK, ({ detail }) => {
  // kind is 'node', 'edge' or null (nothing was hit); index is the element, or -1.
  if (detail.kind) console.log(helios.inspectElement(detail.kind, detail.index));
});
// later
stop();
release();
```

`ui.createInspectorPanel({ editable: true })` of 0.12 still works and is deprecated: see [Migrating from the 0.12 interface](ui/migrating.md).

## Edit from JavaScript

```js
helios.editing(true);
const source = helios.addNode({ position: [-20, 0] });
const target = helios.addNode({ position: [20, 0] });
const edge = helios.addEdge(source, target);

// These fields were defined when we created the network.
helios.setElementAttribute('node', source, 'label', 'Start');
helios.setElementAttribute('edge', edge, 'weight', 0.75);
console.log(helios.inspectElement('edge', edge));

// Start with no selected nodes, then remove just this edge.
helios.behavior.selection.selectNodes([], { mode: 'replace' });
helios.behavior.selection.selectEdges([edge], { mode: 'replace' });
const removed = helios.deleteSelection();
console.log(removed); // { nodes: 0, edges: 1 }
```

`deleteSelection()` acts on the current node **and** edge selections and returns the actual removal counts, including incident edges. A programmatic caller decides whether to ask for confirmation. Use `helios.editing(false)` to turn off these editing commands. Reading attributes and changing the selection work with editing off.

### Choose the graph tool

The toolbar's **Add node**, **Add edge**, **Move nodes** and **Pointer** buttons set one value that you can also read and set yourself:

```js
helios.editingTool();            // 'pointer', 'add-node', 'add-edge' or 'move-nodes'
helios.editingTool('add-edge');  // the next drag on the graph draws an edge
helios.on('editing:tool', ({ detail }) => {
  // detail.tool is the chosen tool; detail.removes is true while Shift turns an add tool into a remove tool
  myButton.setAttribute('aria-pressed', String(detail.tool === 'add-edge'));
});
helios.editingTool('pointer');   // back to navigation; Escape does the same
```

`add-node` and `add-edge` throw while editing is off. `move-nodes` works in either mode. `helios.editingToolRemoves()` returns the same value as `detail.removes`. The rectangle and lasso are tools of the selection: choose one with `helios.behavior.selection.areaTool('lasso')`, and set the graph tool to `pointer` when you do, so that a drag has one meaning.

To zoom from a button of your own, call `helios.zoomBy(1.25)` or `helios.zoomBy(0.8)`. The point at the centre of the view stays in place.

To follow selection changes across the view, listen for `selection:changed`. The event’s `detail.state.selectedNodes` and `detail.state.selectedEdges` are sets of network IDs. Read them in the handler to get the current selection.

You can also query nodes in a rectangle without changing the selection, or apply a polygon to it. Coordinates are CSS pixels measured from the top-left corner of the graph viewport.

```js
const ids = await helios.getNodeIndicesInArea({ rectangle: [10, 20, 150, 140] });
await helios.behavior.selection.selectArea({
  polygon: [[10, 20], [150, 30], [100, 140]],
}, { mode: 'add' });
```

## Change the backing network directly

`helios.network` is the graph that the view draws. Its public mutation methods notify attached views. For example, `helios.network.removeEdges([edgeId])` updates the graph even when the layout is paused. Multiple notifications in one synchronous batch share a visual refresh.

For a raw numeric attribute write, take the WASM view inside `withBufferAccess`, then notify the network after writing. Here `weight` is an existing scalar edge attribute.

```js
network.withBufferAccess(() => {
  network.getEdgeAttributeBuffer('weight').view[edgeId] = 0.5;
});
network.bumpEdgeAttributeVersion('weight');
```

Use `setElementAttribute` for single-row edits when possible. It validates the field and supplies the row ID for visual updates. For the underlying graph API, see [Helios Network](https://github.com/filipinascimento/helios-network).
