/**
 * The summary a profile chart draws for the dimension of a network by graph
 * distance.
 *
 * Specification: docs/ui/spec/09_data_and_charts.md, section 10.3.
 */

/**
 * @typedef {object} DimensionSummary
 * @property {number[]} global - The dimension of the network at each graph distance, from 0. A value that is not finite has no point.
 * @property {number[]} local - The mean of the nodes' own dimensions at each graph distance, from 0.
 * @property {number} max - The greatest finite value of `global`; `-Infinity` when it has none.
 * @property {number} nodes - How many nodes were measured.
 * @property {number} level - The greatest graph distance measured: the end of the x axis.
 */

/**
 * Summarises the result of a dimension measurement for a profile chart.
 *
 * The measurement gives one value per integer graph distance, starting at
 * distance 0, so the summary keeps a few dozen numbers, never a value per
 * node. The two profiles are copied into plain arrays, so the summary holds
 * no view of the network's memory and can be stored with a result.
 *
 * @public
 * @param {object} result - What the dimension session of `helios-network` returns when it is finalised.
 * @param {ArrayLike<number>} result.globalDimension - The dimension of the network at each graph distance.
 * @param {ArrayLike<number>} result.averageNodeDimension - The mean dimension of the nodes at each graph distance.
 * @param {number} result.selectedCount - How many nodes were measured.
 * @param {number} result.maxLevel - The greatest graph distance measured.
 * @returns {DimensionSummary} `{ global, local, max, nodes, level }`.
 * @example
 * const summary = summarizeDimension(session.finalize(outputs));
 * chart.series = [{ id: 'global', label: 'Global', values: summary.global }];
 */
export function summarizeDimension(result) {
  const global = Array.from(result?.globalDimension ?? [], Number);
  const local = Array.from(result?.averageNodeDimension ?? [], Number);
  let max = -Infinity;
  for (const value of global) if (Number.isFinite(value) && value > max) max = value;
  return { global, local, max, nodes: result?.selectedCount, level: result?.maxLevel };
}
