import { BUILTIN_TOOLS, HeliosCanvasToolbar, HeliosScope, UIRegistry, defaultRegistry } from '../../../src/ui/index.js';

// What the toolbar reads from an instance: how much is selected. Nothing here changes it.
function instance(selected) {
  const state = {
    selectedNodes: new Set(Array.from({ length: selected }, (_, index) => index)),
    selectedEdges: new Set(),
  };
  return {
    network: {},
    behaviors: { get: (name) => (name === 'selection' ? { state } : null) },
    on: () => () => {},
  };
}

// The tools of the canvas, with the state an instance would keep kept here.
function tools({ editing }) {
  const state = { pointer: 'demo.pointer', fit: true, running: true };
  const pointer = (id, group, order, icon, label) => ({
    id, group, order, icon, label, exclusive: 'pointer', pressed: () => state.pointer === id, run: () => { state.pointer = id; }, watch: [],
  });
  return [
    ...(editing ? [
      { id: 'demo.delete', group: 'edit', order: 10, icon: 'delete-selection', label: 'Delete selection', run() {} },
      pointer('demo.add-node', 'edit', 20, 'add-node', 'Add node'),
      pointer('demo.add-edge', 'edit', 30, 'add-edge', 'Add edge'),
    ] : []),
    pointer('demo.lasso', 'select', 10, 'lasso', 'Lasso'),
    pointer('demo.rectangle', 'select', 20, 'rectangle', 'Rectangle'),
    pointer('demo.move', 'select', 30, 'move-nodes', 'Move nodes'),
    pointer('demo.pointer', 'select', 40, 'pointer', 'Pointer'),
    { id: 'demo.dimension', group: 'view', order: 10, label: 'Dimension: 2D', text: '2D', menuOrientation: 'horizontal', menu: () => [
      { id: '2d', type: 'radio', label: '2D', checked: true },
      { id: '3d', type: 'radio', label: '3D', checked: false },
    ] },
    { id: 'demo.fit', group: 'view', order: 20, icon: 'fit', label: 'Fit network', pressed: () => state.fit, run: () => { state.fit = !state.fit; }, watch: [] },
    {
      id: 'demo.layout', group: 'view', order: 30,
      icon: () => (state.running ? 'pause' : 'play'),
      label: () => (state.running ? 'Pause layout' : 'Run layout'),
      run: () => { state.running = !state.running; },
      watch: [],
    },
    { id: 'demo.zoom-in', group: 'view', order: 40, icon: 'plus', label: 'Zoom in', run() {} },
    { id: 'demo.zoom-out', group: 'view', order: 50, icon: 'minus', label: 'Zoom out', run() {} },
  ];
}

/**
 * A box as the canvas area of an application, with the toolbar at its top right.
 * @param {{ el: Function }} context - What the gallery gives a state.
 * @param {{ width?: number, height?: number, editing?: boolean, selected?: number, props?: object }} [options]
 * @returns {HTMLElement}
 */
function canvas({ el }, { width = 420, height = 280, editing = false, selected = 0, props = {} } = {}) {
  // The tools of the demo in place of the built-in ones, which need an engine.
  const registry = new UIRegistry({ parent: defaultRegistry });
  for (const tool of BUILTIN_TOOLS) registry.tools.unregister(tool.id);
  for (const tool of tools({ editing })) registry.tools.register(tool);
  return el('div', {
    class: 'gallery-canvas',
    style: {
      position: 'relative',
      inlineSize: `${width}px`,
      blockSize: `${height}px`,
      overflow: 'hidden',
      border: '1px dashed var(--helios-ui-border)',
      borderRadius: '6px',
    },
  }, el(HeliosScope, {
    registry,
    helios: instance(selected),
    capabilities: { helios: true, network: true, selection: true, editing },
  }, el(HeliosCanvasToolbar, props)));
}

/** Gallery entry of `HeliosCanvasToolbar`. */
export default {
  id: 'canvas-toolbar',
  title: 'Canvas toolbar',
  component: HeliosCanvasToolbar,
  states: {
    default: {
      title: 'The row of select tools, the corner with the Helios mark, the column of view tools',
      build: (context) => canvas(context),
    },
    editing: {
      title: 'With the edit tools, and the chip that says how much is selected',
      build: (context) => canvas(context, { editing: true, selected: 3 }),
    },
    plain: {
      title: 'Without the corner button: the row and the column meet in a plain corner',
      build: (context) => canvas(context, { props: { corner: false } }),
    },
    custom: {
      title: 'A corner of the host: its own icon, name and items',
      build: (context) => canvas(context, {
        props: { corner: { label: 'Lab menu', icon: 'network', items: [
          { id: 'handbook', label: 'Lab handbook', href: 'https://example.org/handbook' },
          { id: 'about', label: 'About this view', run() {} },
        ] } },
      }),
    },
    narrow: {
      title: 'In a narrow place the row wraps to further lines, under itself and to the left',
      build: (context) => canvas(context, { width: 190, editing: true, selected: 1200 }),
    },
    short: {
      title: 'In a short place the column scrolls',
      build: (context) => canvas(context, { height: 150 }),
    },
  },
};
