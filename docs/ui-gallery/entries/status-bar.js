import { HeliosScope, HeliosStatusBar } from '../../../src/ui/index.js';

// What the bar reads from an instance. Nothing here changes it.
function instance({ nodes = 77, edges = 254, selected = 0, running = false } = {}) {
  const state = {
    selectedNodes: new Set(Array.from({ length: selected }, (_, index) => index)),
    selectedEdges: new Set(),
  };
  return {
    network: { nodeCount: nodes, edgeCount: edges, on: () => () => {} },
    behaviors: { get: (name) => (name === 'selection' ? { state } : null) },
    scheduler: { getLayoutState: () => (running ? 'running' : 'stopped') },
    on: () => () => {},
  };
}

// The document of a workspace, as far as the save item reads it.
function documents(state, modified = null) {
  const target = new EventTarget();
  target.state = state;
  target.current = () => ({ id: 'demo', name: 'Research topics', saved: modified ? { modified } : null });
  target.save = async () => {};
  return target;
}

/**
 * A status bar in a scope.
 * @param {{ el: Function }} context - What the gallery gives a state.
 * @param {{ data?: object, state?: string | null, props?: object, width?: number }} [options]
 * @returns {HTMLElement}
 */
function bar({ el }, { data = {}, state = 'saved', props = {}, width = 0 } = {}) {
  const scope = el(HeliosScope, {
    helios: instance(data),
    capabilities: { helios: true, network: true, selection: true },
    documents: state ? documents(state, state === 'saved' ? Date.UTC(2026, 0, 12, 14, 30) : null) : null,
  }, el(HeliosStatusBar, props));
  // A scope has no box of its own: the frame around it is what the gallery shows.
  return el('div', { style: width ? { inlineSize: `${width}px` } : {} }, scope);
}

/** Gallery entry of `HeliosStatusBar`. */
export default {
  id: 'status-bar',
  title: 'Status bar',
  component: HeliosStatusBar,
  states: {
    default: {
      title: 'The counts, the selection and the save state, in a line',
      build: (context) => bar(context, { data: { selected: 3 } }),
    },
    vertical: {
      title: 'As at the foot of the navigation rail: one fact under the other',
      build: (context) => bar(context, { props: { orientation: 'vertical' }, width: 157 }),
    },
    unsaved: {
      title: 'Changes that are not saved: a disk in the colour of what is going on',
      build: (context) => bar(context, { state: 'dirty' }),
    },
    draft: {
      title: 'A recovery draft holds the changes',
      build: (context) => bar(context, { state: 'draft' }),
    },
    saving: {
      title: 'While a save runs',
      build: (context) => bar(context, { state: 'saving' }),
    },
    error: {
      title: 'The last save failed: the button asks to try again',
      build: (context) => bar(context, { state: 'error' }),
    },
    stacked: {
      title: 'In a narrow place the word stands under the icon, as in the collapsed rail',
      build: (context) => bar(context, { props: { content: ['save'], saveFace: 'stacked' }, width: 61 }),
    },
    layout: {
      title: 'With the layout item, and without documents: no save item',
      build: (context) => bar(context, { state: null, data: { running: true, nodes: 12840, edges: 96311 }, props: { content: ['counts', 'selection', 'layout'] } }),
    },
    custom: {
      title: 'An item of the host beside the built-in ones',
      build: (context) => bar(context, { props: { content: ['counts', { id: 'lab.sample', render: () => 'Sample 4 of 12' }, 'save'] } }),
    },
  },
};
