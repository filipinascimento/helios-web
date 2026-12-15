/**
 * The ids of the active elements of a scope, for a read that takes more
 * than one turn.
 *
 * `network.nodeIndices` and `network.edgeIndices` are the order the network
 * is drawn in. The engine moves a selected, highlighted or hovered element
 * to the end of that order, and the versions of the topology do not change
 * when it does. So a read that goes through one of those lists by position,
 * in slices over several turns, reads one element twice and skips another
 * when the pointer moves over the network between two slices. The ids do not
 * move: a read in slices goes from `start` to `end` and asks `has(id)`.
 *
 * A read in one buffer session may still use the lists: nothing can move an
 * element inside a session.
 *
 * Specification: docs/ui/spec/09_data_and_charts.md, section 1.
 */

/**
 * @typedef {object} ElementIds
 * @property {number} start - The first id of an element; 0 when there is none.
 * @property {number} end - One past the last id of an element.
 * @property {number} count - How many elements there are.
 * @property {boolean} whole - Every id from `start` to `end` is an element (nothing was removed in between).
 * @property {(id: number) => boolean} has - Whether an id is an element. Always true when `whole`; else it asks the network, which it may do inside a buffer session.
 */

/**
 * Describes the ids of a scope. Call it before any view is taken (the
 * network may have to work the range out), and again when the topology
 * version of the scope changed.
 *
 * @param {object} network - The network, with `nodeCount`, `nodeValidRange` and `hasNodeIndex` (and the same for edges).
 * @param {'node' | 'edge'} scope - Whose ids.
 * @returns {ElementIds}
 */
export function elementIds(network, scope) {
  const nodes = scope !== 'edge';
  const count = network[nodes ? 'nodeCount' : 'edgeCount'] ?? 0;
  const range = count ? network[nodes ? 'nodeValidRange' : 'edgeValidRange'] : { start: 0, end: 0 };
  const whole = range.end - range.start === count;
  const ask = nodes ? 'hasNodeIndex' : 'hasEdgeIndex';
  return {
    start: range.start,
    end: range.end,
    count,
    whole,
    has: whole ? () => true : (id) => network[ask](id),
  };
}
