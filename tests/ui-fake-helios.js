// A stand-in for a Helios instance in the Node tests of the tools and the commands.

/**
 * An instance as the tools and the commands read it: the editing tool, the area tool, the selection, the camera,
 * the layout and the mode. `calls` lists what was called.
 * @param {{ editing?: boolean, selection?: boolean, earlyMode?: boolean }} [options] - `earlyMode`: the mode changes at the start of a switch, not at its end.
 */
export function fakeHelios({ editing = true, selection = true, earlyMode = false } = {}) {
  const calls = [];
  const state = { tool: 'pointer', removes: false, area: 'off', autoFit: true, layout: 'running', mode: '2d', editing, animation: false };
  const selected = { selectedNodes: new Set(), selectedEdges: new Set() };
  const behavior = {
    state: selected,
    areaTool(tool) {
      if (!arguments.length) return state.area;
      state.area = tool;
      calls.push(['areaTool', tool]);
      return this;
    },
    clearSelection() {
      selected.selectedNodes.clear();
      selected.selectedEdges.clear();
      calls.push(['clearSelection']);
    },
  };
  const helios = {
    calls,
    state,
    selected,
    behaviors: { get: (id) => (id === 'selection' && selection ? behavior : null), has: (id) => id === 'selection' && selection },
    editing: () => state.editing,
    editingTool(tool) {
      if (!arguments.length) return state.tool;
      if ((tool === 'add-node' || tool === 'add-edge') && !state.editing) throw new Error('Network editing is disabled');
      state.tool = tool;
      calls.push(['editingTool', tool]);
      return this;
    },
    editingToolRemoves: () => state.removes,
    mode: () => state.mode,
    async setMode(mode) {
      if (mode === state.mode) return this;
      calls.push(['setMode', mode]);
      if (earlyMode) state.mode = mode;
      await new Promise((resolve) => setTimeout(resolve, 5));
      state.mode = mode;
      return this;
    },
    cameraControls(patch) {
      if (!arguments.length) return { autoFit: state.autoFit, animation: state.animation };
      calls.push(['cameraControls', patch]);
      if ('autoFit' in patch) state.autoFit = patch.autoFit;
      return this;
    },
    requestFrameNetwork(options) { calls.push(['requestFrameNetwork', options]); },
    zoomBy(factor) { calls.push(['zoomBy', factor]); return true; },
    scheduler: { getLayoutState: () => state.layout },
    startLayout() { state.layout = 'running'; calls.push(['startLayout']); return this; },
    stopLayout() { state.layout = 'stopped'; calls.push(['stopLayout']); return this; },
    deleteSelection() { calls.push(['deleteSelection']); },
  };
  return helios;
}
