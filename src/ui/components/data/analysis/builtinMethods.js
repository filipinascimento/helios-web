/**
 * The seven analysis methods the library ships: degree, strength, local
 * clustering, eigenvector and betweenness centrality, dimensionality, and
 * Leiden communities. They are written to the mockup's contract, so a host
 * reads them as examples of its own methods.
 *
 * Every method calls the measure of `helios-network` the mockup calls. A
 * measure allocates before any view of the network's memory is taken, and
 * the values go to the output attribute inside the network: `run` returns
 * summaries only (the bins of a histogram, the largest groups). The stepped
 * methods (eigenvector, betweenness) do a bounded piece of work per turn,
 * check their run after each yield, and write the output attribute only once
 * they have finished, so a cancelled run leaves it as it was.
 *
 * Each method also sums its result up in one line (`summarize`), from what
 * its `run` returned and nothing else: the mean and the maximum of a node
 * measure, the greatest global dimension, the number of communities and the
 * modularity.
 *
 * Specification: docs/ui/spec/11_views_project_and_data.md, section 5.2.
 */
import { summarizeCommunities } from '../../charts/communities.js';
import { summarizeDimension } from '../../charts/dimension.js';
import { distribution } from '../../charts/distribution.js';
import { formatNumber } from '../../charts/numbers.js';
import { renderCommunities, renderDimension, renderDistribution } from '../../charts/renderResults.js';
import { resolveString } from '../../../core/strings.js';
import { STRINGS_EN } from '../../../core/strings.en.js';
import { attributeTypeName, describeAttribute } from '../attributes.js';
import { elementIds } from '../elementIds.js';

/** How long one step of a stepped method may take, in milliseconds. The page stays under 50 milliseconds per task. */
export const ANALYSIS_STEP_BUDGET_MS = 16;

// The English text of a key: the label a method carries for code written for the mockup.
const english = (key) => resolveString(STRINGS_EN, key);

// The text of a key in the run's language, else English.
const say = (context, key, params) => (typeof context?.t === 'function' ? context.t(key, params) : resolveString(STRINGS_EN, key, params));

// The helpers below build the table of methods and do nothing else. Each says so (`@__NO_SIDE_EFFECTS__`), so that
// a bundle that never reads the table drops it with the charts and controls it names.

// The code of a type name. The codes are read through the attribute helpers, the one place that knows them.
/* @__NO_SIDE_EFFECTS__ */
function typeCode(name) {
  for (let code = 0; code < 256; code += 1) if (attributeTypeName(code) === name) return code;
  throw new Error(`Helios UI: the attribute type "${name}" is unknown.`);
}

const FLOAT = typeCode('Float');

// --- parameters ----------------------------------------------------------------------
// Each label carries the string key it came from (`labelKey`), and each option a third entry with its key, so
// that the view shows them in the language of its scope. Neither is part of the mockup's contract.

/* @__NO_SIDE_EFFECTS__ */
const option = (value) => {
  const key = `analysis.option.${value || 'unweighted'}`;
  return [value, english(key), key];
};
/* @__NO_SIDE_EFFECTS__ */
const param = (key, type, initial, extra = {}) => ({ key, label: english(`analysis.param.${key}`), labelKey: `analysis.param.${key}`, type, initial, ...extra });
/* @__NO_SIDE_EFFECTS__ */
const choice = (key, values, initial) => param(key, 'select', initial, { options: values.map(option) });
/* @__NO_SIDE_EFFECTS__ */
const number = (key, initial, min, step = 1, extra = {}) => param(key, 'number', initial, { min, step, ...extra });
/* @__NO_SIDE_EFFECTS__ */
const toggle = (key, initial) => param(key, 'toggle', initial);
/* @__NO_SIDE_EFFECTS__ */
const text = (key, initial) => param(key, 'text', initial);
/* @__NO_SIDE_EFFECTS__ */
const advanced = (...fields) => fields.map((field) => ({ ...field, advanced: true }));
// Several lists of parameters as one, and a parameter that is shown only while `when` says so. A spread written in
// the table itself would count as an effect of the module.
/* @__NO_SIDE_EFFECTS__ */
const all = (...lists) => lists.flat();
/* @__NO_SIDE_EFFECTS__ */
const shownWhen = (field, when) => ({ ...field, when });

/* @__NO_SIDE_EFFECTS__ */
const direction = () => choice('direction', ['both', 'in', 'out'], 'both');
/* @__NO_SIDE_EFFECTS__ */
const weight = () => param('weight', 'select', '', { options: ({ weights }) => [option(''), ...weights] });
/* @__NO_SIDE_EFFECTS__ */
const output = (name) => text('output', name);
/* @__NO_SIDE_EFFECTS__ */
const yieldMs = () => number('yieldMs', 0, 0);
// The budget of a session's step. The mockup's 60 milliseconds would let one step pass the 50 milliseconds of a task.
/* @__NO_SIDE_EFFECTS__ */
const budget = (work) => advanced(number('timeoutMs', 40, 0), number('chunkBudget', work, 1), yieldMs());

const config = (p) => ({ direction: p.direction, edgeWeightAttribute: p.weight || null, outNodeAttribute: p.output || null });

/* @__NO_SIDE_EFFECTS__ */
function method(id, group, spec) {
  return { id, label: english(`analysis.${id}.label`), labelKey: `analysis.${id}.label`, group, ...spec };
}

// --- writing a result ------------------------------------------------------------------

/**
 * Writes the scores of a stepped method to its output attribute, defining a
 * scalar Float attribute when there is none. Called once, after the last
 * step, so a cancelled run never writes.
 * @param {object} network
 * @param {string} name - The output attribute; nothing is written when empty.
 * @param {{ valuesByNode: ArrayLike<number> }} result - What the last step of the measure returned.
 * @param {object} [context] - The run's context, for the language of an error.
 */
function writeScores(network, name, result, context) {
  if (!name) return;
  // Allocate first, view second: the attribute is defined before the buffer session.
  if (!network.hasNodeAttribute(name)) network.defineNodeAttribute(name, FLOAT, 1);
  const info = describeAttribute(network, 'node', name);
  if (info?.type !== 'Float' || info.dimension !== 1) throw new Error(say(context, 'analysis.error.outputType'));
  network.withBufferAccess(() => {
    const { view, bumpVersion } = network.getNodeAttributeBuffer(name);
    view.set(result.valuesByNode.subarray(0, view.length));
    bumpVersion();
  });
}

// The options of a session's run: its steps take at most `timeoutMs`, and it yields between them.
const sessionOptions = (p, context) => ({
  signal: context.signal,
  yieldMs: p.yieldMs,
  stepOptions: { timeoutMs: p.timeoutMs, chunkBudget: p.chunkBudget },
  onProgress: (info) => context.progress(info.progressCurrent, info.progressTotal),
});

// A step size that keeps each step inside the budget, from the time the last step took: at most twice as large as the
// last one, never above the limit the user set. A run starts with one unit, since the speed of a machine is not known.
function nextChunk(chunk, limit, elapsed) {
  const fitted = Math.floor(chunk * (ANALYSIS_STEP_BUDGET_MS / Math.max(0.5, elapsed)));
  return Math.max(1, Math.min(limit, chunk * 2, fitted));
}

const now = () => globalThis.performance?.now?.() ?? Date.now();

// --- the summaries of a result ---------------------------------------------------------------------
// One line for the whole network, from what `run` returned: the Metrics list of the Network data view shows it.

// The text of a key in the language of the caller (`options.t`), else English.
const tell = (options, key, params) => (typeof options?.t === 'function' ? options.t(key, params) : resolveString(STRINGS_EN, key, params));

// A histogram's result: its mean and its greatest value.
function summarizeDistributionText(result, options) {
  if (!result?.count) return tell(options, 'chart.empty');
  return tell(options, 'analysis.summary.distribution', { mean: formatNumber(result.mean), max: formatNumber(result.max) });
}

// A dimension profile: its greatest global value.
function summarizeDimensionText(result, options) {
  if (!Number.isFinite(result?.max)) return tell(options, 'chart.empty');
  return tell(options, 'analysis.summary.dimension', { max: formatNumber(result.max) });
}

// A partition: the number of communities, and the modularity when the method gave one.
function summarizeCommunitiesText(result, options) {
  const count = Number(result?.groups) || 0;
  const parts = [tell(options, 'analysis.summary.communities', { count, value: count.toLocaleString() })];
  if (Number.isFinite(result?.modularity)) parts.push(tell(options, 'analysis.summary.modularity', { value: formatNumber(result.modularity) }));
  return parts.join(' · ');
}

// --- the methods ---------------------------------------------------------------------------

/* @__NO_SIDE_EFFECTS__ */
const distributionMethod = (id, parameters, run) => method(id, 'Metrics', { parameters, run, renderResult: renderDistribution, summarize: summarizeDistributionText });

const degree = distributionMethod('degree', [direction(), output('degree')],
  (network, p) => distribution(network.measureDegree(config(p)).values));

const strength = distributionMethod('strength',
  [weight(), direction(), choice('measure', ['sum', 'average', 'minimum', 'maximum'], 'sum'), output('strength')],
  (network, p) => distribution(network.measureStrength({ ...config(p), measure: p.measure }).values));

const clustering = distributionMethod('clustering',
  [
    choice('variant', ['unweighted', 'onnela', 'newman'], 'unweighted'),
    shownWhen(weight(), (p) => p.variant !== 'unweighted'),
    direction(),
    output('clustering'),
  ],
  (network, p, context) => {
    if (p.variant !== 'unweighted' && !p.weight) throw new Error(say(context, 'analysis.error.weightRequired'));
    return distribution(network.measureLocalClusteringCoefficient({
      ...config(p),
      variant: p.variant,
      edgeWeightAttribute: p.variant === 'unweighted' ? null : p.weight,
    }).values);
  });

const eigenvector = distributionMethod('eigenvector',
  all(
    [weight(), direction(), output('eigenvector_centrality')],
    advanced(
      number('maxIterations', 256, 1),
      number('tolerance', 1e-6, 0, 1e-6),
      number('chunkIterations', 16, 1),
      yieldMs(),
    ),
  ),
  async (network, p, context) => {
    let result = null;
    let completed = 0;
    let chunk = 1;
    while (completed < p.maxIterations) {
      context.check();
      const started = now();
      // Only the scores of the last step cross a yield: the engine continues from them.
      result = network.measureEigenvectorCentrality({
        ...config(p),
        outNodeAttribute: null,
        maxIterations: Math.min(chunk, p.maxIterations - completed),
        tolerance: p.tolerance,
        initialValues: result?.valuesByNode,
        executionMode: 'single-thread',
      });
      completed += Math.max(1, result.iterations);
      chunk = nextChunk(chunk, p.chunkIterations, now() - started);
      context.progress(completed, p.maxIterations, say(context, 'analysis.unit.iterations'));
      if (result.converged || completed >= p.maxIterations) break;
      await context.yield();
    }
    context.check();
    writeScores(network, p.output, result, context);
    return {
      ...distribution(result.values),
      extra: [
        [say(context, 'analysis.extra.eigenvalue'), result.eigenvalue],
        [say(context, 'analysis.extra.iterations'), completed],
        [say(context, 'analysis.extra.converged'), say(context, result.converged ? 'analysis.extra.yes' : 'analysis.extra.no')],
      ],
    };
  });

const betweenness = distributionMethod('betweenness',
  all(
    [weight(), toggle('normalize', true), output('betweenness_centrality')],
    advanced(number('sourceChunk', 64, 1), yieldMs()),
  ),
  async (network, p, context) => {
    let result = null;
    let processed = 0;
    let chunk = 1;
    // The sources are taken in the order of their ids. The order the network is drawn in changes while the run
    // yields, when a node is selected or hovered: by position, one node would be a source twice and another never
    // (elementIds.js).
    const ids = elementIds(network, 'node');
    const total = ids.count;
    let next = ids.start;
    while (processed < total && next < ids.end) {
      context.check();
      const started = now();
      // Only this chunk of node ids crosses a yield, and no view is held: the measure allocates.
      const sources = new Uint32Array(Math.min(chunk, total - processed));
      let filled = 0;
      for (; next < ids.end && filled < sources.length; next += 1) {
        if (!ids.has(next)) continue;
        sources[filled] = next;
        filled += 1;
      }
      if (filled < sources.length) throw new Error(say(context, 'analysis.error.sources'));
      result = network.measureBetweennessCentrality({
        ...config(p),
        outNodeAttribute: null,
        sourceNodes: sources,
        normalize: p.normalize,
        accumulate: Boolean(result),
        initialValues: result?.valuesByNode,
        executionMode: 'single-thread',
      });
      if (result.processedSources !== sources.length) throw new Error(say(context, 'analysis.error.sources'));
      processed += result.processedSources;
      chunk = nextChunk(chunk, p.sourceChunk, now() - started);
      context.progress(processed, total, say(context, 'analysis.unit.sources'));
      if (processed < total) await context.yield();
    }
    context.check();
    if (!result) return distribution([]);
    writeScores(network, p.output, result, context);
    return { ...distribution(result.values), extra: [[say(context, 'analysis.extra.sources'), processed]] };
  });

const dimension = method('dimension', 'Metrics', {
  parameters: all(
    [
      choice('method', ['leastsquares', 'central', 'backward', 'forward'], 'leastsquares'),
      number('maxLevel', 12, 1),
      output('dimension_max'),
    ],
    advanced(
      number('order', 2, 1, 1, { limit: (p) => (p.method === 'leastsquares' ? 32 : p.method === 'central' ? 4 : 6) }),
      toggle('saveLevels', false),
      shownWhen(text('levels', 'dimension_levels'), (p) => p.saveLevels),
      shownWhen(choice('encoding', ['vector', 'string'], 'vector'), (p) => p.saveLevels),
      shownWhen(number('precision', 6, 0, 1, { max: 12 }), (p) => p.saveLevels && p.encoding === 'string'),
    ),
    budget(200),
  ),
  async run(network, p, context) {
    const outputs = {
      outNodeMaxDimensionAttribute: p.output || null,
      outNodeDimensionLevelsAttribute: p.saveLevels ? p.levels || 'dimension_levels' : null,
      dimensionLevelsEncoding: p.encoding,
      dimensionLevelsStringPrecision: p.precision,
    };
    if (outputs.outNodeDimensionLevelsAttribute && outputs.outNodeDimensionLevelsAttribute === p.output) {
      throw new Error(say(context, 'analysis.error.separateAttributes'));
    }
    const session = network.createDimensionSession({
      ...outputs,
      maxLevel: p.maxLevel,
      method: p.method,
      order: p.order,
      captureNodeDimensionProfiles: p.saveLevels,
    });
    try {
      await session.run(sessionOptions(p, context));
      context.check();
      return summarizeDimension(session.finalize(outputs));
    } finally {
      session.dispose();
    }
  },
  renderResult: renderDimension,
  summarize: summarizeDimensionText,
});

const community = method('community', 'Communities', {
  channels: ['color'],
  parameters: all(
    [number('resolution', 1, 0, 0.1, { sliderMax: 4 }), weight(), output('community')],
    advanced(number('seed', 1, 0), number('maxLevels', 32, 1), number('maxPasses', 8, 1)),
    budget(20000),
  ),
  async run(network, p, context) {
    if (!p.output) throw new Error(say(context, 'analysis.error.communityOutput'));
    const session = network.createLeidenSession({
      edgeWeightAttribute: p.weight || null,
      resolution: p.resolution,
      seed: p.seed,
      maxLevels: p.maxLevels,
      maxPasses: p.maxPasses,
      outNodeCommunityAttribute: p.output,
    });
    // The worker runs the steps; runWorker also disposes the session.
    const result = await session.runWorker(sessionOptions(p, context));
    context.check();
    return summarizeCommunities(network, p.output, result);
  },
  renderResult: renderCommunities,
  summarize: summarizeCommunitiesText,
});

/**
 * The built-in analysis methods, in the order of the Method select: six in
 * the group Metrics, one in Communities. Each is a frozen object of the
 * mockup's contract; its labels are the English texts of the catalogue,
 * and `labelKey` (on the method and each parameter) names the string key
 * the view shows in the language of its scope.
 * @public
 */
export const BUILTIN_ANALYSIS_METHODS = Object.freeze(/* @__PURE__ */ [degree, strength, clustering, eigenvector, betweenness, dimension, community].map((entry) => Object.freeze(entry)));
