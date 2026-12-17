import {
  NODE_POSITION_ATTRIBUTE, NODE_COLOR_ATTRIBUTE, NODE_SIZE_ATTRIBUTE,
  DEFAULT_NODE_COLOR, DEFAULT_NODE_SIZE,
} from '../../pipeline/constants.js';

// A single compact snapshot for the lifetime of the session. Picking and the
// vertex buffers use the same dense indices, even for sparse, filtered graphs.
export async function snapshotGraph(helios) {
  const network = helios._getRenderNetwork();
  const version = network.getTopologyVersions();
  function checkTopology() {
    if (!helios._destroyed && helios._getRenderNetwork() === network) {
      const current = network.getTopologyVersions();
      if (current.node === version.node && current.edge === version.edge) return;
    }
    throw new Error('The network changed. Reopen the immersive view.');
  }
  const delegated = helios._positionsConfig?.source === 'delegate';
  const positions = delegated ? await helios.snapshotDelegatePositions({ reason: 'xr' }) : null;
  if (delegated && !positions) throw new Error('The layout has no positions to display.');
  checkTopology();
  const flat = helios.mode() === '2d';
  const edges = helios.renderer.graphLayer.shouldRenderEdges();
  const graph = network.withBufferAccess(() => pack(network, positions, flat, edges));
  const selection = helios.behavior?.selection;
  const selected = { node: new Set(), edge: new Set() };
  for (const kind of ['node', 'edge']) {
    const ids = graph[kind];
    const existing = kind === 'node' ? selection?.state.selectedNodes : selection?.state.selectedEdges;
    if (existing?.size) ids.forEach((id, i) => { if (existing.has(id)) selected[kind].add(i); });
  }
  graph.selected = selected;
  graph.selectionVersion = 0;
  graph.toggle = ({ kind, index }) => {
    checkTopology();
    selection?.toggleSelection(kind, graph[kind][index]);
    const set = selected[kind];
    if (!set.delete(index)) set.add(index);
    graph.selectionVersion++;
  };
  return graph;
}

function pack(network, snapshot, flat, showEdges) {
  const positions = snapshot ?? network.getNodeAttributeBuffer(NODE_POSITION_ATTRIBUTE).view;
  const config = network.__heliosVisualConfig?.node;
  const color = config?.color?.mode === 'uniform' ? config.color.value : null;
  const size = config?.size?.mode === 'uniform' ? config.size.value : null;
  const colors = !color && network.getNodeAttributeInfo(NODE_COLOR_ATTRIBUTE)
    ? network.getNodeAttributeBuffer(NODE_COLOR_ATTRIBUTE).view : null;
  const sizes = size == null && network.getNodeAttributeInfo(NODE_SIZE_ATTRIBUTE)
    ? network.getNodeAttributeBuffer(NODE_SIZE_ATTRIBUTE).view : null;
  const ids = network.nodeIndices;
  const node = new Uint32Array(ids.length);
  const vertices = new Float32Array(ids.length * 4);
  const rgb = new Uint8Array(ids.length * 3);
  const dense = new Int32Array(network.nodeCapacity).fill(-1);
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  let count = 0;
  for (const id of ids) {
    const x = positions[id * 3], y = positions[id * 3 + 1], z = flat ? 0 : positions[id * 3 + 2];
    if (!Number.isFinite(x + y + z)) continue;
    node[count] = id;
    dense[id] = count;
    const offset = count * 4;
    vertices[offset] = x;
    vertices[offset + 1] = y;
    vertices[offset + 2] = z;
    const diameter = size ?? sizes?.[id] ?? DEFAULT_NODE_SIZE;
    vertices[offset + 3] = Math.min(0.03, Math.max(0.004, 0.012 * diameter / DEFAULT_NODE_SIZE));
    for (let k = 0; k < 3; k++) {
      low[k] = Math.min(low[k], vertices[offset + k]);
      high[k] = Math.max(high[k], vertices[offset + k]);
      const value = color?.[k] ?? colors?.[4 * id + k] ?? DEFAULT_NODE_COLOR[k];
      rgb[count * 3 + k] = Math.round(255 * Math.max(0, Math.min(1, value)));
    }
    count++;
  }
  if (!count) throw new Error('There are no positioned nodes to display.');
  // Fit the longest axis to one metre, retaining depth and aspect ratio.
  const span = Math.max(...high.map((v, i) => v - low[i])) || 1;
  for (let i = 0; i < count * 4; i += 4) {
    for (let k = 0; k < 3; k++) vertices[i + k] = (vertices[i + k] - (low[k] + high[k]) / 2) / span;
  }
  const idsToDraw = showEdges ? network.edgeIndices : [];
  const edge = new Uint32Array(idsToDraw.length);
  const indices = new Uint32Array(idsToDraw.length * 2);
  const endpoints = network.edgesView;
  let lines = 0;
  for (const id of idsToDraw) {
    const a = dense[endpoints[id * 2]], b = dense[endpoints[id * 2 + 1]];
    if (!(a >= 0 && b >= 0) || a === b) continue;
    edge[lines] = id;
    indices[2 * lines] = a;
    indices[2 * lines + 1] = b;
    lines++;
  }
  return {
    node: node.subarray(0, count), vertices: vertices.subarray(0, count * 4), rgb: rgb.subarray(0, count * 3),
    edge: edge.subarray(0, lines), indices: indices.subarray(0, lines * 2),
  };
}
