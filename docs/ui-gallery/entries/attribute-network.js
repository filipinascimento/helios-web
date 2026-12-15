import { HeliosScope } from '../../../src/ui/index.js';

// A few attributes of each scope, held in plain arrays: what the attribute
// picker and the attribute list read from a network, with no engine at all.
const ATTRIBUTES = Object.freeze({
  node: [
    { name: 'Field', type: 'Category', dimension: 1, values: [0, 0, 1, 2, 1, 0], labels: ['Networks', 'Physics', 'Biology'] },
    { name: 'Topic', type: 'String', dimension: 1, values: ['Small worlds', 'Scale free', '', 'Motifs', 'Cores', 'Rich club'] },
    { name: 'Degree', type: 'Float', dimension: 1, values: [3, 5, 2, 8, 1, 4] },
    { name: 'Rank', type: 'UnsignedInteger', dimension: 1, values: [6, 2, 5, 1, 4, 3] },
    { name: 'Position', type: 'Float', dimension: 2, values: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
  ],
  edge: [
    { name: 'Weight', type: 'Float', dimension: 1, values: [0.5, 1.5, 2.5, 3.5] },
  ],
  network: [
    { name: 'title', type: 'String', dimension: 1, values: ['Citations'] },
  ],
});

const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * A stand-in for a network: the methods of `helios-network` that the
 * attribute components call, over the arrays above.
 * @param {{ scopes?: string[], nodes?: number }} [options] - `scopes`: the scopes that have attributes; `nodes`: how many nodes there are.
 * @returns {object}
 */
export function sampleNetwork({ scopes = ['node', 'edge', 'network'], nodes = 6 } = {}) {
  const network = {
    nodeCount: nodes,
    edgeCount: 4,
    nodeIndices: Uint32Array.from({ length: nodes }, (_, index) => index),
    edgeIndices: Uint32Array.of(0, 1, 2, 3),
    // The ids, for what reads the elements in slices (elementIds.js): no element was removed.
    nodeValidRange: { start: 0, end: nodes },
    edgeValidRange: { start: 0, end: 4 },
    hasNodeIndex: (id) => id >= 0 && id < nodes,
    hasEdgeIndex: (id) => id >= 0 && id < 4,
    withBufferAccess: (fn) => fn(),
    on: () => () => {},
  };
  for (const scope of ['node', 'edge', 'network']) {
    const list = scopes.includes(scope) ? ATTRIBUTES[scope] : [];
    const find = (name) => list.find((attribute) => attribute.name === name);
    const api = capital(scope);
    network[`get${api}AttributeNames`] = () => list.map((attribute) => attribute.name);
    network[`get${api}AttributeInfo`] = (name) => {
      const attribute = find(name);
      return attribute ? { type: attribute.type, dimension: attribute.dimension } : null;
    };
    network[`has${api}Attribute`] = (name) => Boolean(find(name));
    network[`get${api}AttributeCategoryDictionary`] = (name) => ({ entries: (find(name)?.labels ?? []).map((label, id) => ({ id, label })) });
    network[`get${api}AttributeBuffer`] = (name) => {
      const attribute = find(name);
      if (attribute.type === 'String') return { getString: (id) => attribute.values[id] ?? '' };
      return { view: Float32Array.from(attribute.values) };
    };
  }
  return network;
}

/**
 * Places a component in a scope whose Helios instance shows a sample network.
 * @param {{ el: Function, settings: object }} context - What the gallery gives a state.
 * @param {HTMLElement} component
 * @param {object} [options] - Options of `sampleNetwork`.
 * @returns {HTMLElement}
 */
export function withNetwork({ el, settings }, component, options) {
  const helios = { network: sampleNetwork(options), on: () => () => {} };
  return el('div', null, el(HeliosScope, { helios, settings }, component));
}
