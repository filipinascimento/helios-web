/**
 * The summary a community chart draws: the sizes of the largest groups.
 *
 * Specification: docs/ui/spec/09_data_and_charts.md, section 10.4.
 */

/** How many groups a community summary keeps. */
export const COMMUNITY_TOP = 6;

/**
 * @typedef {object} CommunitySummary
 * @property {number} groups - How many groups there are.
 * @property {number} [modularity] - The modularity of the partition, when the method gave one.
 * @property {Array<{ id: number | bigint, size: number }>} top - The largest groups, at most six, the largest first; of two groups of the same size the one with the lower id comes first.
 */

/**
 * Counts the nodes of each group of a partition and keeps the six largest.
 *
 * The attribute is read in one pass inside `network.withBufferAccess`: the
 * counts are kept per group in a `Map`, since a network may have one group
 * per node, and no view of the network's memory outlives the call.
 *
 * @public
 * @param {object} network - The network (`helios.network`), with `getNodeAttributeInfo`, `withBufferAccess`, `getNodeAttributeBuffer` and `nodeIndices`.
 * @param {string} attribute - The node attribute that holds the group of each node: an integer, or a category code.
 * @param {{ communityCount?: number, modularity?: number }} [result] - What the community method returned. `communityCount` is the number of groups; without it the number of distinct values counted is used.
 * @returns {CommunitySummary} `{ groups, modularity, top }`, a plain object that can be stored with a result.
 * @throws {Error} When the network has no node attribute of that name.
 * @example
 * const result = network.leidenModularity({ outNodeCommunityAttribute: 'community' });
 * chart.summary = summarizeCommunities(network, 'community', result);
 */
export function summarizeCommunities(network, attribute, result = {}) {
  // Allocate first, view second: looking the attribute up may allocate, so it is done before the session.
  if (!network.getNodeAttributeInfo(attribute)) throw new Error(`summarizeCommunities: the network has no node attribute "${attribute}".`);
  const counts = new Map();
  network.withBufferAccess(() => {
    const values = network.getNodeAttributeBuffer(attribute).view;
    const ids = network.nodeIndices;
    for (let index = 0; index < ids.length; index += 1) {
      const group = values[ids[index]];
      counts.set(group, (counts.get(group) ?? 0) + 1);
    }
  }, { nodeIndices: true });
  // Only the largest groups are kept for display.
  const top = [];
  for (const [id, size] of counts) {
    let at = top.findIndex((item) => size > item.size || (size === item.size && id < item.id));
    if (at === -1) at = top.length;
    if (at < COMMUNITY_TOP) {
      top.splice(at, 0, { id, size });
      if (top.length > COMMUNITY_TOP) top.pop();
    }
  }
  return { groups: result?.communityCount ?? counts.size, modularity: result?.modularity, top };
}
