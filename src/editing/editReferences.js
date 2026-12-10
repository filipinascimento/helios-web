// A node removal reports its IDs and the number of incident edges it removed.
// Only consult WASM for cascaded edges whose IDs were absent from the event.
function removedMembers(selected, ids, exists) {
  if (!selected?.size) return [];
  const removed = [];
  if (ids && ids.length <= selected.size) {
    for (const id of ids) if (selected.has(id)) removed.push(id);
  } else {
    for (const id of selected) if (!exists(id)) removed.push(id);
  }
  return removed;
}

export function reconcileRemoved(helios, network, scope, detail) {
  const nodeIds = scope === 'node' ? detail.indices : [];
  const edgeIds = scope === 'edge' ? detail.indices : detail.oldEdgeCount === detail.edgeCount ? [] : null;
  const removedNodes = selected => removedMembers(selected, nodeIds, id => network.hasNodeIndex(id));
  const removedEdges = selected => removedMembers(selected, edgeIds, id => network.hasEdgeIndex(id));

  const selection = helios.behaviors?.get?.('selection');
  if (selection) {
    const nodes = removedNodes(selection.state.selectedNodes);
    const edges = removedEdges(selection.state.selectedEdges);
    if (nodes.length) selection.selectNodes(nodes, { mode: 'remove', preserveBinding: true });
    if (edges.length) selection.selectEdges(edges, { mode: 'remove', preserveBinding: true });
  }

  const highlighted = helios._highlightUnion;
  if (highlighted) {
    const nodes = removedNodes(highlighted.nodes);
    const edges = removedEdges(highlighted.edges);
    if (nodes.length || edges.length) {
      for (const group of [...helios._highlightSources.values(), highlighted]) {
        for (const id of nodes) group.nodes.delete(id);
        for (const id of edges) group.edges.delete(id);
      }
      helios.emit('highlight:change', {
        nodes: Array.from(highlighted.nodes), edges: Array.from(highlighted.edges),
        addedNodes: [], addedEdges: [], removedNodes: nodes, removedEdges: edges,
      });
    }
  }

  const camera = helios._cameraControlConfig;
  if (scope === 'node' && camera?.targetNodeIndices?.length) {
    const remaining = camera.targetNodeIndices.filter(id => network.hasNodeIndex(id));
    if (remaining.length < camera.targetNodeIndices.length) {
      helios.cameraControls({
        targetNodeIndices: remaining.length ? remaining : null,
        followTarget: camera.followTarget && remaining.length > 0,
      }, { source: 'network-edit', trackOverride: false });
      if (!remaining.length) helios._stopCameraControlPoseInterpolation();
    }
  }

  const picking = helios._picking;
  const hover = picking?.hover;
  if ((hover?.kind === 'node' && !network.hasNodeIndex(hover.index))
    || (hover?.kind === 'edge' && !network.hasEdgeIndex(hover.index))) helios._resetHover('network-edit');
  else if (picking?._inFlight) {
    picking._hoverRequestVersion += 1;
    picking._rerun = true;
  }
  // Programmatic hover overrides can exist independently of pointer picking.
  const props = helios.renderer?.graphLayer;
  const node = props?.hoveredNodeIndex ?? helios._pendingGraphLayerProps?.get('hoveredNodeIndex');
  const edge = props?.hoveredEdgeIndex ?? helios._pendingGraphLayerProps?.get('hoveredEdgeIndex');
  if (node != null && node !== 0xffffffff && !network.hasNodeIndex(node)) helios.hoverNodeState(null, 'HOVER');
  if (edge != null && edge !== 0xffffffff && !network.hasEdgeIndex(edge)) helios.hoverEdgeState(null, 'HOVER');
}

export function highlightNewEdges(helios, network, ids) {
  const highlighted = helios._highlightUnion;
  if (!helios._highlightConnectedEdges || !highlighted?.nodes.size) return;
  const edges = [];
  network.withBufferAccess(() => {
    const endpoints = network.edgesView;
    for (const id of ids) {
      if (highlighted.nodes.has(endpoints[id * 2]) || highlighted.nodes.has(endpoints[id * 2 + 1])) edges.push(id);
    }
  });
  if (!edges.length) return;
  helios.edgeState(edges, 'HIGHLIGHTED', { mode: 'add' });
  for (const id of edges) highlighted.edges.add(id);
  helios.emit('highlight:change', {
    nodes: Array.from(highlighted.nodes), edges: Array.from(highlighted.edges),
    addedNodes: [], removedNodes: [], addedEdges: edges, removedEdges: [],
  });
}
