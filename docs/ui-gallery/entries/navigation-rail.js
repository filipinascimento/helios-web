import {
  CommandCollection, HeliosNavigationRail, HeliosScope, MemorySettings, RAIL_ACTIONS, RAIL_EXPANDED_KEY, UIRegistry, defaultRegistry, provide,
} from '../../../src/ui/index.js';

/** Panels as an application registers them: four groups, the home panel first. */
export const RAIL_PANELS = [
  { id: 'workspace', name: 'Workspace', shortName: 'Home', group: 'Project', icon: 'workspace', render() {} },
  { id: 'data', name: 'Network data', shortName: 'Data', group: 'Data', icon: 'data', render() {} },
  { id: 'inspect', name: 'Inspect & select', shortName: 'Inspect', group: 'Data', icon: 'inspect', render() {} },
  { id: 'analyze', name: 'Analyze', group: 'Data', icon: 'analyze', render() {} },
  { id: 'mapping', name: 'Appearance', shortName: 'Style', group: 'View', icon: 'mapping', render() {} },
  { id: 'layout', name: 'Layout', group: 'View', icon: 'layout-run', render() {} },
  { id: 'scene', name: 'Scene', group: 'View', icon: 'scene', render() {} },
  { id: 'export', name: 'Export', group: 'Output', icon: 'export', render() {} },
];

// What the status bar at the foot reads from an instance.
function instance() {
  const state = { selectedNodes: new Set([1, 2, 3]), selectedEdges: new Set() };
  return {
    network: { nodeCount: 77, edgeCount: 254, on: () => () => {} },
    behaviors: { get: (name) => (name === 'selection' ? { state } : null) },
    scheduler: { getLayoutState: () => 'stopped' },
    on: () => () => {},
  };
}

// The document of a workspace, as far as the save item reads it.
function documents(state) {
  const target = new EventTarget();
  target.state = state;
  target.current = () => ({ id: 'demo', name: 'Research topics', saved: null });
  target.save = async () => {};
  return target;
}

// What a workspace tells the rail: which panel is in focus and which are open. Opening one here moves the focus.
function arrangementOf(focus, open) {
  const listeners = new Set();
  const model = {
    focus,
    open: new Set(open),
    isOpen: (id) => model.open.has(id),
    openKeys: () => [...model.open],
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    show(id) {
      model.open.add(id);
      model.focus = id;
      for (const listener of [...listeners]) listener({ type: 'open', key: id });
    },
  };
  return model;
}

/**
 * A rail in a box, with what a workspace gives it: panels, commands, an arrangement, a document.
 * @param {{ el: Function, scope: HTMLElement }} context - What the gallery gives a state.
 * @param {object} [options]
 * @param {boolean} [options.expanded] - The settings key `ui.rail.expanded`.
 * @param {string | null} [options.focus] - The panel in focus.
 * @param {string[]} [options.open] - The open panels.
 * @param {boolean} [options.network] - Whether a network is open.
 * @param {string | null} [options.saved] - The save state, or `null` for a host without documents.
 * @param {object} [options.props] - Properties of the rail.
 * @param {boolean} [options.strip] - A strip along the bottom of a phone.
 * @param {number} [options.height]
 * @param {object[]} [options.panels]
 * @returns {HTMLElement}
 */
export function railBox({ el }, {
  expanded = false, focus = 'data', open = ['data', 'scene'], network = true, saved = 'saved', props = {}, strip = false, height = 640, panels = RAIL_PANELS,
} = {}) {
  const registry = new UIRegistry({ parent: defaultRegistry });
  for (const panel of panels) registry.panels.register(panel);
  const settings = new MemorySettings();
  settings.register(RAIL_EXPANDED_KEY, { type: 'boolean', default: expanded });
  const arrangement = arrangementOf(focus, open);
  const commands = new CommandCollection();
  commands.set({ id: 'panel.open', run: (argument) => { arrangement.show(argument.id); } });
  for (const id of ['arrange.open', 'network.open', 'workspace.save']) commands.set({ id, run() {} });
  commands.set({ id: 'network.save', enabled: () => network, run() {} });
  const rail = el(HeliosNavigationRail, strip ? { orientation: 'horizontal', ...props } : props);
  const scope = el(HeliosScope, {
    registry,
    settings,
    commands,
    helios: instance(),
    capabilities: { helios: true, network, selection: true, files: true },
    documents: saved ? documents(saved) : null,
  }, rail);
  provide(scope, 'arrangement', arrangement);
  return el('div', {
    class: 'gallery-rail',
    style: {
      position: 'relative',
      display: 'flex',
      flexDirection: strip ? 'column' : 'row',
      justifyContent: strip ? 'flex-end' : 'flex-start',
      inlineSize: strip ? '390px' : 'max-content',
      blockSize: `${strip ? 120 : height}px`,
      overflow: 'hidden',
      border: '1px dashed var(--helios-ui-border)',
      borderRadius: '6px',
    },
  }, scope);
}

/** Gallery entry of `HeliosNavigationRail`. */
export default {
  id: 'navigation-rail',
  title: 'Navigation rail',
  component: HeliosNavigationRail,
  states: {
    default: {
      title: 'Collapsed: an icon over a short name. Network data is in focus, Scene is open too',
      build: (context) => railBox(context),
    },
    expanded: {
      title: 'Expanded: the names, and the counts above the save state',
      build: (context) => railBox(context, { expanded: true }),
    },
    empty: {
      title: 'No network is open: only the home panel can be opened, and there is nothing to save as a file',
      build: (context) => railBox(context, { expanded: true, network: false, focus: 'workspace', open: ['workspace'], saved: 'dirty' }),
    },
    strip: {
      title: 'A strip along the bottom of a phone: the panel buttons scroll sideways, the first one stays',
      build: (context) => railBox(context, { strip: true }),
    },
    short: {
      title: 'A short window: the column scrolls as a whole, with a hint',
      build: (context) => railBox(context, { height: 300 }),
    },
    host: {
      title: 'A host: its own mark, some of the panels, an action of its own, and no status',
      build: (context) => railBox(context, {
        expanded: true,
        saved: null,
        props: {
          brand: { icon: 'network', label: 'Lab' },
          panelFilter: (panel) => panel.group !== 'Output',
          actions: [...RAIL_ACTIONS, { id: 'lab.snapshot', command: 'arrange.open', icon: 'figure', label: 'Save a snapshot', shortLabel: 'Snapshot' }],
          showStatus: false,
        },
      }),
    },
    plain: {
      title: 'No mark, and no documents: the fold button, the panels and Arrange',
      build: (context) => railBox(context, { saved: null, props: { brand: false, actions: [] }, height: 480 }),
    },
  },
};
