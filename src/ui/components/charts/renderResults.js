/**
 * The result displays of the analysis methods, under the names the mockup
 * gave them, so that methods written for it keep working.
 *
 * Specification: docs/ui/spec/09_data_and_charts.md, rules 10.1.5 and 10.1.6;
 * docs/ui/spec/15_extending_and_reuse.md, recipe 10.
 */
import { createElement } from '../../core/HeliosElement.js';
import { resolveString } from '../../core/strings.js';
import { STRINGS_EN } from '../../core/strings.en.js';
import { HeliosCommunityChart } from './HeliosCommunityChart.js';
import { HeliosHistogram } from './HeliosHistogram.js';
import { HeliosProfileChart } from './HeliosProfileChart.js';
import { HeliosStatList } from './HeliosStatList.js';

/**
 * @typedef {object} RenderOptions
 * @property {(key: string, params?: Record<string, unknown>) => string} [t] - The text of a string key: the names of the stats and of the series. Default: the English catalogue. The chart elements take their own captions from the strings of the scope they are placed in.
 * @property {Document} [document] - The document the elements are made in. Default: the global `document`.
 */

function settle(options) {
  const t = typeof options?.t === 'function' ? options.t : (key, params) => resolveString(STRINGS_EN, key, params);
  const doc = options?.document ?? globalThis.document;
  return { t, make: (Class, props) => createElement(doc, Class, props) };
}

/**
 * Draws a distribution: a histogram, and beside it the stats Nodes, Mean and
 * Maximum, then the result's own `extra` pairs.
 *
 * @public
 * @param {import('./distribution.js').Distribution & { extra?: Array<[string, unknown]> }} result - What `distribution` returned, with optional extra `[name, value]` pairs for the stat list.
 * @param {RenderOptions} [options]
 * @returns {HTMLElement[]} `[histogram, stats]`, or `[histogram]` alone (which says "No finite values") when `count` is 0.
 * @example
 * registerAnalysisMethod({ id: 'degree', run: (network) => distribution(network.measureDegree().values), renderResult: renderDistribution });
 */
export function renderDistribution(result, options = {}) {
  const { t, make } = settle(options);
  const histogram = make(HeliosHistogram, { summary: result });
  if (!(result?.count > 0)) return [histogram];
  const items = [
    [t('chart.stat.nodes'), result.count],
    [t('chart.stat.mean'), result.mean],
    [t('chart.stat.maximum'), result.max],
    ...(Array.isArray(result.extra) ? result.extra : []),
  ];
  return [histogram, make(HeliosStatList, { items })];
}

/**
 * Draws the dimension by graph distance: a profile chart of the global and
 * the mean per-node dimension, and beside it the stats Global maximum and
 * Nodes.
 *
 * @public
 * @param {import('./dimension.js').DimensionSummary} result - What `summarizeDimension` returned.
 * @param {RenderOptions} [options]
 * @returns {HTMLElement[]} `[chart, stats]`.
 * @example
 * const [chart, stats] = renderDimension(summarizeDimension(session.finalize(outputs)));
 */
export function renderDimension(result, options = {}) {
  const { t, make } = settle(options);
  const chart = make(HeliosProfileChart, {
    series: [
      { id: 'global', label: t('chart.dimension.global'), values: result?.global ?? [] },
      { id: 'local', label: t('chart.dimension.local'), values: result?.local ?? [], dashed: true },
    ],
    xMax: Number(result?.level),
  });
  const stats = make(HeliosStatList, {
    items: [
      [t('chart.stat.globalMaximum'), result?.max],
      [t('chart.stat.nodes'), result?.nodes],
    ],
  });
  return [chart, stats];
}

/**
 * Draws a partition: the stats Communities and Modularity, and under them the
 * sizes of the largest groups.
 *
 * @public
 * @param {import('./communities.js').CommunitySummary} result - What `summarizeCommunities` returned.
 * @param {RenderOptions} [options]
 * @returns {HTMLElement[]} `[stats, chart]`.
 * @example
 * const [stats, chart] = renderCommunities(summarizeCommunities(network, 'community', result));
 */
export function renderCommunities(result, options = {}) {
  const { t, make } = settle(options);
  const stats = make(HeliosStatList, {
    items: [
      [t('chart.stat.communities'), result?.groups],
      [t('chart.stat.modularity'), result?.modularity],
    ],
  });
  return [stats, make(HeliosCommunityChart, { summary: result })];
}
