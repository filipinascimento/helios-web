import { HeliosToolbar } from '../../../src/ui/index.js';

// Tools as the canvas has them, with the state they would read from an instance kept here.
function viewTools() {
  const state = { fit: true, running: true };
  return [
    { id: 'view.dimension', group: 'view', label: 'Dimension: 2D', text: '2D', menuOrientation: 'horizontal', menu: () => [
      { id: '2d', type: 'radio', label: '2D', checked: true },
      { id: '3d', type: 'radio', label: '3D', checked: false },
    ] },
    // `watch: []`: nothing outside the tool changes what it shows; it is read again after each press.
    { id: 'view.fit', group: 'view', icon: 'fit', label: 'Fit network', pressed: () => state.fit, run: () => { state.fit = !state.fit; }, watch: [] },
    {
      id: 'view.layout', group: 'view',
      icon: () => (state.running ? 'pause' : 'play'),
      label: () => (state.running ? 'Pause layout' : 'Run layout'),
      run: () => { state.running = !state.running; },
      watch: [],
    },
    { id: 'view.zoom-in', group: 'view', icon: 'plus', label: 'Zoom in', run() {} },
    { id: 'view.zoom-out', group: 'view', icon: 'minus', label: 'Zoom out', run() {} },
  ];
}

// The pointer set: one of them is the pressed one, as the instance would say.
function pointerTools() {
  const state = { chosen: 'select.pointer' };
  const tool = (id, group, icon, label) => ({
    id, group, icon, label, exclusive: 'pointer', pressed: () => state.chosen === id, run: () => { state.chosen = id; }, watch: [],
  });
  return [
    tool('edit.add-node', 'edit', 'add-node', 'Add node'),
    tool('edit.add-edge', 'edit', 'add-edge', 'Add edge'),
    tool('select.lasso', 'select', 'lasso', 'Lasso'),
    tool('select.rectangle', 'select', 'rectangle', 'Rectangle'),
    tool('select.move', 'select', 'move-nodes', 'Move nodes'),
    tool('select.pointer', 'select', 'pointer', 'Pointer'),
  ];
}

/** Gallery entry of `HeliosToolbar`. */
export default {
  id: 'toolbar',
  title: 'Toolbar',
  component: HeliosToolbar,
  states: {
    row: {
      title: 'A row of tools in a frame: a text face, a toggle, a tool whose icon follows its state',
      build: ({ el }) => el(HeliosToolbar, { label: 'View', material: 'solid', content: viewTools() }),
    },
    column: {
      title: 'A column',
      build: ({ el }) => el(HeliosToolbar, { label: 'View', orientation: 'vertical', material: 'solid', content: viewTools() }),
    },
    groups: {
      title: 'Two groups with a line between them; one tool of the set is pressed',
      build: ({ el }) => el(HeliosToolbar, { label: 'Edit and select', material: 'solid', content: pointerTools() }),
    },
    compact: {
      title: 'Compact, without a frame, for a host\'s header',
      build: ({ el }) => el(HeliosToolbar, { label: 'View', size: 'compact', content: viewTools() }),
    },
    overflow: {
      title: 'Tools that do not fit are in the menu of "More"',
      build: ({ el }) => el('div', { style: { inlineSize: '150px' } },
        el(HeliosToolbar, { label: 'Edit and select', overflow: 'menu', material: 'solid', content: pointerTools() })),
    },
    disabled: {
      title: 'A tool that cannot run now, and one that is running',
      build: ({ el }) => el(HeliosToolbar, {
        label: 'Edit',
        material: 'solid',
        content: [
          { id: 'edit.delete', group: 'edit', icon: 'delete-selection', label: 'Delete selection', enabled: () => false, run() {}, watch: [] },
          { id: 'lab.export', group: 'edit', icon: 'export', label: 'Export', busy: () => true, run() {}, watch: [] },
          { id: 'view.fit', group: 'edit', icon: 'fit', label: 'Fit network', run() {} },
        ],
      }),
    },
  },
};
