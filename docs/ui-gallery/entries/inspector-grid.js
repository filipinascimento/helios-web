import { HeliosButton, HeliosInspectorGrid, HeliosScope } from '../../../src/ui/index.js';

// A few nodes and an edge, as `helios.inspectElement` describes them.
const GROUPS = [{ id: 0, label: 'Physics' }, { id: 1, label: 'Biology' }, { id: 2, label: 'Sociology' }];
const NODES = [
  { Name: 'Myriel', degree: 10, score: 0.25, group: 0, pinned: false, position: [1.5, -2], tags: [{ id: 2, weight: 0.5 }] },
  { Name: 'Napoleon', degree: 10, score: 0.75, group: 0, pinned: true, position: [3, 4], tags: [] },
  { Name: 'Cosette', degree: 4, score: 0.25, group: 1, pinned: false, position: [-1, 0.5], tags: [] },
  { Name: 'Fantine', degree: 10, score: 0.25, group: 0, pinned: false, position: [1.5, 6], tags: [] },
];
const EXTRA = Array.from({ length: 6 }, (_, index) => `measure ${index + 1}`);

function describe(id, wide) {
  const node = NODES[id];
  const attributes = [
    { name: 'Name', type: 'string', dimension: 1, editable: true, value: node.Name },
    { name: 'degree', type: 'unsignedInteger', dimension: 1, editable: true, value: node.degree },
    { name: 'score', type: 'float', dimension: 1, editable: true, value: node.score },
    { name: 'group', type: 'category', dimension: 1, editable: true, choices: GROUPS, value: node.group },
    { name: 'pinned', type: 'boolean', dimension: 1, editable: true, value: node.pinned },
    { name: 'position', type: 'float', dimension: 2, editable: true, value: node.position },
    { name: 'tags', type: 'multiCategory', dimension: 1, editable: false, value: node.tags },
  ];
  if (wide) for (const [index, name] of EXTRA.entries()) attributes.push({ name, type: 'double', dimension: 1, editable: true, value: index * 0.5 });
  return { scope: 'node', id, attributes };
}

// What the grid asks of an instance: the network, the selection, the elements and the editing switch.
function instance({ nodes = [], edges = [], editing = true, directed = true, wide = false } = {}) {
  const off = () => () => {};
  return {
    network: {
      directed,
      on: off,
      // The endpoint pairs, read inside a session: edge 40 goes from 12 to 7.
      withBufferAccess: (read) => read(),
      edgesView: { 80: 12, 81: 7 },
    },
    behavior: { selection: { state: { selectedNodes: new Set(nodes), selectedEdges: new Set(edges) } } },
    editing: () => editing,
    inspectElement(scope, id) {
      if (scope === 'edge') {
        return id === 40 ? { scope, id, attributes: [{ name: 'weight', type: 'float', dimension: 1, editable: true, value: 2 }] } : null;
      }
      return NODES[id] ? describe(id, wide) : null;
    },
    setElementAttribute() {},
    on: off,
  };
}

function grid({ el }, data, ...children) {
  const scope = el(HeliosScope, { helios: instance(data) }, el(HeliosInspectorGrid, {}, ...children));
  // A scope has no box of its own: the frame around it is what the gallery shows.
  return el('div', {}, scope);
}

/** Gallery entry of `HeliosInspectorGrid`. */
export default {
  id: 'inspector-grid',
  title: 'Inspector grid',
  component: HeliosInspectorGrid,
  width: 340,
  states: {
    default: { title: 'One node, editable', build: (context) => grid(context, { nodes: [0] }) },
    several: { title: 'Three nodes: values they do not share read "Multiple values"', build: (context) => grid(context, { nodes: [0, 1, 2] }) },
    vector: { title: 'Two nodes: a vector has a field per component, "Multiple values" where they differ', build: (context) => grid(context, { nodes: [0, 3] }) },
    readOnly: { title: 'Editing off: every value is text', build: (context) => grid(context, { nodes: [1], editing: false }) },
    edge: { title: 'One edge of a directed network', build: (context) => grid(context, { edges: [40], directed: true }) },
    search: { title: 'More than five attributes: the search field', build: (context) => grid(context, { nodes: [0], wide: true }) },
    empty: {
      title: 'Nothing to inspect, with actions in the empty slot',
      build: (context) => grid(context, {},
        context.el(HeliosButton, { slot: 'empty', label: 'Browse nodes' }),
        context.el(HeliosButton, { slot: 'empty', label: 'Browse edges' })),
    },
  },
};
