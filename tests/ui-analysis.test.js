// The analysis methods and their runs: docs/ui/spec/11_views_project_and_data.md, sections 5.1 and 5.2
// (the contract, the seven built-in methods, the runner; check views-analyze-07 and the run rules of 5.3).
import assert from 'node:assert/strict';
import test from 'node:test';
import HeliosNetwork, { AttributeType } from 'helios-network';
import { AnalysisBook, AnalysisCollection, normalizeAnalysisMethod } from '../src/ui/core/analysisCollection.js';
import { UIRegistry, defaultRegistry } from '../src/ui/core/registry.js';
import { BUILTIN_ANALYSIS_METHODS, ANALYSIS_STEP_BUDGET_MS } from '../src/ui/components/data/analysis/builtinMethods.js';
import {
  analysisMethods, onAnalysisMethodsChanged, registerAnalysisMethod, registerBuiltinAnalysisMethods,
} from '../src/ui/components/data/analysis/registration.js';
import { analysisFingerprint, reportState, runAnalysis, weightNames } from '../src/ui/components/data/analysis/runner.js';

// What a run needs of a Helios instance: the network, its events, and a render request.
class Instance extends EventTarget {
  constructor(network) {
    super();
    this.network = network;
    this.renders = 0;
  }

  requestRender() { this.renders += 1; }

  replace(network) {
    this.network = network;
    this.dispatchEvent(new Event('network:replaced'));
  }
}

const close = (actual, expected, tolerance = 1e-6) => {
  assert.equal(actual.length, expected.length);
  actual.forEach((value, index) => assert.ok(Math.abs(value - expected[index]) <= tolerance, `${index}: ${value} is not ${expected[index]}`));
};

// The values of a node attribute, read in one session.
const read = (network, name) => network.withBufferAccess(() => {
  const view = network.getNodeAttributeBuffer(name).view;
  return Array.from(network.nodeIndices, (id) => view[id]);
}, { nodeIndices: true });

const methodOf = (id) => BUILTIN_ANALYSIS_METHODS.find((method) => method.id === id);

// The initial values of a method's parameters, with some replaced.
const paramsOf = (id, overrides = {}) => ({
  ...Object.fromEntries(methodOf(id).parameters.map((parameter) => [parameter.key, parameter.initial])),
  ...overrides,
});

async function path(count = 5) {
  const network = await HeliosNetwork.create({ directed: false, initialNodes: count });
  network.addEdges(Array.from({ length: count - 1 }, (_, index) => [index, index + 1]));
  return network;
}

// A seeded random network: the same in every run.
async function random(nodes, edges, seed = 7) {
  let state = seed;
  const next = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  const network = await HeliosNetwork.create({ directed: false, initialNodes: nodes });
  const pairs = [];
  for (let index = 1; index < nodes; index += 1) pairs.push([index, Math.floor(next() * index)]);
  while (pairs.length < edges) {
    const a = Math.floor(next() * nodes);
    const b = Math.floor(next() * nodes);
    if (a !== b) pairs.push([a, b]);
  }
  network.addEdges(pairs);
  return network;
}

// Runs a method as the view runs it, and gives the report and the run.
async function run(network, id, overrides = {}, options = {}) {
  const helios = options.helios ?? new Instance(network);
  const book = options.book ?? new AnalysisBook();
  const report = await runAnalysis({ helios, book, method: methodOf(id), params: paramsOf(id, overrides), ...options.extra });
  return { report, run: book.run(id), book, helios };
}

test('views-analyze contract: a method needs an id, a label, a group, parameters, run and renderResult', () => {
  const method = { id: 'count', label: 'Count', group: 'Metrics', parameters: [], run: () => 1, renderResult: () => [] };
  assert.equal(normalizeAnalysisMethod(method), method);
  for (const missing of ['id', 'label', 'group', 'parameters', 'run', 'renderResult']) {
    const broken = { ...method };
    delete broken[missing];
    assert.throws(() => normalizeAnalysisMethod(broken), TypeError, missing);
  }
  assert.throws(() => normalizeAnalysisMethod({ ...method, parameters: {} }), TypeError);
  const registry = new UIRegistry();
  assert.ok(registry.analysis instanceof AnalysisCollection);
  assert.throws(() => registry.analysis.register({ ...method, run: null }), TypeError);
  const remove = registry.analysis.register(method);
  assert.throws(() => registry.analysis.register(method), /already registered/);
  // The method is stored as it is given.
  assert.equal(registry.analysis.get('count'), method);
  remove();
  assert.equal(registry.analysis.has('count'), false);
});

test('views-analyze contract: the built-in methods, in two groups of 6 and 1, in the default registry and inherited per workspace', () => {
  assert.deepEqual(BUILTIN_ANALYSIS_METHODS.map((method) => [method.id, method.label, method.group]), [
    ['degree', 'Degree', 'Metrics'],
    ['strength', 'Strength', 'Metrics'],
    ['clustering', 'Local clustering', 'Metrics'],
    ['eigenvector', 'Eigenvector centrality', 'Metrics'],
    ['betweenness', 'Betweenness centrality', 'Metrics'],
    ['dimension', 'Dimensionality', 'Metrics'],
    ['community', 'Leiden', 'Communities'],
  ]);
  for (const method of BUILTIN_ANALYSIS_METHODS) {
    assert.equal(normalizeAnalysisMethod(method), method);
    assert.ok(Object.isFrozen(method));
    for (const parameter of method.parameters) assert.ok(['select', 'number', 'text', 'toggle'].includes(parameter.type), `${method.id}.${parameter.key}`);
  }
  assert.deepEqual(methodOf('community').channels, ['color']);
  assert.deepEqual(methodOf('betweenness').parameters.filter((parameter) => parameter.advanced).map((parameter) => parameter.label), ['Sources per step', 'Yield (ms)']);
  assert.deepEqual(methodOf('dimension').parameters.filter((parameter) => !parameter.advanced).map((parameter) => [parameter.key, parameter.initial]),
    [['method', 'leastsquares'], ['maxLevel', 12], ['output', 'dimension_max']]);

  const base = new UIRegistry();
  registerBuiltinAnalysisMethods(base);
  registerBuiltinAnalysisMethods(base);
  assert.equal(base.analysis.list().length, 7);
  const one = new UIRegistry({ parent: base });
  const two = new UIRegistry({ parent: base });
  const added = { id: 'count', label: 'Count', group: 'Metrics', parameters: [], run: () => 1, renderResult: () => [] };
  let heard = 0;
  const stop = onAnalysisMethodsChanged(() => { heard += 1; }, { registry: one });
  const remove = registerAnalysisMethod(added, one);
  assert.equal(heard, 1);
  assert.ok(analysisMethods(one).some((method) => method.id === 'count'));
  assert.ok(!analysisMethods(two).some((method) => method.id === 'count'));
  remove();
  assert.equal(heard, 2);
  stop();
  // The default registry is where `registerAnalysisMethod` writes without a registry.
  assert.equal(typeof defaultRegistry.analysis.book, 'function');
});

test('views-analyze contract: each registry keeps its own book per network', async () => {
  const network = await path();
  const other = await path();
  const one = new UIRegistry();
  const two = new UIRegistry();
  assert.equal(one.analysis.book(network), one.analysis.book(network));
  assert.notEqual(one.analysis.book(network), one.analysis.book(other));
  assert.notEqual(one.analysis.book(network), two.analysis.book(network));
  assert.equal(one.analysis.book(null), null);
  const book = one.analysis.book(network);
  const runs = book.run('degree');
  assert.deepEqual([runs.controller, runs.message, runs.fraction, runs.reports.size], [null, '', null, 0]);
  let told = 0;
  const stop = book.subscribe(() => { told += 1; });
  book.notify();
  stop();
  book.notify();
  assert.equal(told, 1);
  network.delete?.();
  other.delete?.();
});

test('views-analyze-12: each built-in method sums its result up in one line, from what its run returned', async () => {
  const sum = (id, result, options) => methodOf(id).summarize(result, options);
  for (const method of BUILTIN_ANALYSIS_METHODS) assert.equal(typeof method.summarize, 'function', method.id);
  // The results of real runs. The summary reads the result only: a copy of it, away from the network, gives the same text.
  const line = await path();
  const texts = {};
  for (const id of ['degree', 'clustering', 'eigenvector', 'betweenness']) {
    const { report } = await run(line, id);
    texts[id] = sum(id, structuredClone(report.result), {});
    assert.equal(sum(id, report.result), texts[id], id);
  }
  assert.equal(texts.degree, 'Mean 1.6 · max 2');
  assert.match(texts.clustering, /^Mean 0 · max 0$/);
  assert.match(texts.eigenvector, /^Mean 0\.\d+ · max 0\.\d+$/);
  assert.equal(texts.betweenness, 'Mean 0.3333 · max 0.6667');
  line.defineEdgeAttribute('weight', AttributeType.Float, 1);
  line.withBufferAccess(() => {
    const view = line.getEdgeAttributeBuffer('weight').view;
    Array.from(line.edgeIndices).forEach((id, index) => { view[id] = index + 1; });
  }, { edgeIndices: true });
  const strength = await run(line, 'strength', { weight: 'weight' });
  assert.equal(sum('strength', strength.report.result), 'Mean 4 · max 7');
  const dimension = await run(line, 'dimension', { maxLevel: 3 });
  assert.equal(sum('dimension', dimension.report.result), 'Global max 0.4252');
  const pair = await HeliosNetwork.create({ directed: false, initialNodes: 6 });
  pair.addEdges([[0, 1], [1, 2], [2, 0], [3, 4], [4, 5], [5, 3], [2, 3]]);
  const community = await run(pair, 'community');
  assert.equal(sum('community', community.report.result), '2 communities · modularity 0.3571');
  // One community, a partition without a modularity, and results without values.
  assert.equal(sum('community', { groups: 1, top: [] }), '1 community');
  assert.equal(sum('degree', { count: 0, bins: [] }), 'No finite values');
  assert.equal(sum('dimension', { global: [], local: [], max: -Infinity, nodes: 0, level: 0 }), 'No finite values');
  // The texts are in the caller's language.
  const asked = [];
  const t = (key, params) => { asked.push(key); return `${key}:${JSON.stringify(params ?? {})}`; };
  assert.equal(sum('degree', { count: 2, min: 1, max: 3, mean: 2, bins: [1, 1] }, { t }), 'analysis.summary.distribution:{"mean":"2","max":"3"}');
  assert.equal(sum('community', { groups: 3, modularity: 0.5, top: [] }, { t }), 'analysis.summary.communities:{"count":3,"value":"3"} · analysis.summary.modularity:{"value":"0.5"}');
  assert.deepEqual(asked, ['analysis.summary.distribution', 'analysis.summary.communities', 'analysis.summary.modularity']);
  // `summarize` is optional; when it is given it is a function.
  const method = { id: 'count', label: 'Count', group: 'Metrics', parameters: [], run: () => 1, renderResult: () => [] };
  assert.equal(normalizeAnalysisMethod({ ...method, summarize: (count) => `${count}` }).summarize(4), '4');
  assert.throws(() => normalizeAnalysisMethod({ ...method, summarize: 'mean' }), TypeError);
});

test('the edge weights are the numeric edge attributes of dimension 1', async () => {
  const network = await path();
  network.defineEdgeAttribute('weight', AttributeType.Float, 1);
  network.defineEdgeAttribute('count', AttributeType.UnsignedInteger, 1);
  network.defineEdgeAttribute('vector', AttributeType.Float, 2);
  network.defineEdgeAttribute('name', AttributeType.String, 1);
  network.defineEdgeAttribute('_internal', AttributeType.Float, 1);
  assert.deepEqual(weightNames(network), ['weight', 'count']);
  const options = methodOf('strength').parameters.find((parameter) => parameter.key === 'weight').options({ weights: weightNames(network), network });
  assert.deepEqual(options.map((entry) => (Array.isArray(entry) ? entry.slice(0, 2) : entry)), [['', 'Unweighted'], 'weight', 'count']);
});

test('degree: the values on a path of five nodes, written to the output attribute', async () => {
  const network = await path();
  const { report, run: runs, helios } = await run(network, 'degree');
  assert.deepEqual(read(network, 'degree'), [1, 2, 2, 2, 1]);
  assert.deepEqual(report.result, { count: 5, min: 1, max: 2, mean: 1.6, bins: [2, 0, 3] });
  assert.match(report.message, /^Wrote degree · \d+ ms$/);
  assert.equal(runs.message, report.message);
  assert.equal(runs.reports.get('degree'), report);
  assert.equal(report.outputVersion, network.getNodeAttributeVersion('degree'));
  assert.equal(helios.renders, 1);
  assert.equal(reportState(helios, report), 'current');
  const directed = await HeliosNetwork.create({ directed: true, initialNodes: 3 });
  directed.addEdges([[0, 1], [0, 2]]);
  await run(directed, 'degree', { direction: 'in', output: 'degree_in' });
  assert.deepEqual(read(directed, 'degree_in'), [0, 1, 1]);
});

test('strength: the sum, the average and the maximum of the weights', async () => {
  const network = await path(4);
  network.defineEdgeAttribute('weight', AttributeType.Float, 1);
  network.withBufferAccess(() => {
    const view = network.getEdgeAttributeBuffer('weight').view;
    Array.from(network.edgeIndices).forEach((id, index) => { view[id] = index + 1; });
  }, { edgeIndices: true });
  await run(network, 'strength', { weight: 'weight' });
  assert.deepEqual(read(network, 'strength'), [1, 3, 5, 3]);
  await run(network, 'strength', { weight: 'weight', measure: 'average', output: 'mean_strength' });
  assert.deepEqual(read(network, 'mean_strength'), [1, 1.5, 2.5, 3]);
  await run(network, 'strength', { weight: 'weight', measure: 'maximum', output: 'max_strength' });
  assert.deepEqual(read(network, 'max_strength'), [1, 2, 3, 3]);
});

test('local clustering: a triangle with a pendant node; a weighted variant without a weight says so', async () => {
  const network = await HeliosNetwork.create({ directed: false, initialNodes: 4 });
  network.addEdges([[0, 1], [1, 2], [2, 0], [0, 3]]);
  const { report } = await run(network, 'clustering');
  close(read(network, 'clustering'), [1 / 3, 1, 1, 0]);
  assert.equal(report.result.count, 4);
  const failed = await run(network, 'clustering', { variant: 'onnela', output: 'weighted' });
  assert.equal(failed.report, null);
  assert.equal(failed.run.message, 'Choose an edge weight for the weighted variant.');
  assert.equal(network.hasNodeAttribute('weighted'), false);
  const weight = methodOf('clustering').parameters.find((parameter) => parameter.key === 'weight');
  assert.equal(weight.when({ variant: 'unweighted' }), false);
  assert.equal(weight.when({ variant: 'newman' }), true);
});

test('eigenvector centrality: equal on a complete graph, with the eigenvalue among the stats', async () => {
  const network = await HeliosNetwork.create({ directed: false, initialNodes: 4 });
  network.addEdges([[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]]);
  const { report } = await run(network, 'eigenvector');
  close(read(network, 'eigenvector_centrality'), [0.5, 0.5, 0.5, 0.5]);
  assert.deepEqual(report.result.extra.map(([name]) => name), ['Eigenvalue', 'Iterations', 'Converged']);
  assert.ok(Math.abs(report.result.extra[0][1] - 3) < 1e-6);
  assert.equal(report.result.extra[2][1], 'Yes');
  // On a path the stepped iteration gives the engine's direct result.
  const line = await random(60, 120);
  const stepped = await run(line, 'eigenvector', { chunkIterations: 3, maxIterations: 400, tolerance: 1e-9 });
  const direct = line.measureEigenvectorCentrality({ maxIterations: 400, tolerance: 1e-9 });
  close(read(line, 'eigenvector_centrality'), Array.from(direct.values), 1e-4);
  assert.ok(stepped.report.result.count === 60);
});

test('views-analyze-07: betweenness in steps equals the engine\'s direct result within a millionth', async () => {
  const network = await path();
  const small = await run(network, 'betweenness');
  close(read(network, 'betweenness_centrality'), [0, 0.5, 2 / 3, 0.5, 0]);
  assert.deepEqual(small.report.result.extra, [['Sources', 5]]);

  const big = await random(400, 1200);
  const progress = [];
  const book = new AnalysisBook();
  book.subscribe(() => progress.push(book.run('betweenness').message));
  const stepped = await run(big, 'betweenness', { sourceChunk: 7 }, { book });
  assert.ok(stepped.report);
  const direct = big.measureBetweennessCentrality({ normalize: true });
  const saved = read(big, 'betweenness_centrality');
  let delta = 0;
  Array.from(direct.nodeIndices).forEach((id, index) => { delta = Math.max(delta, Math.abs(direct.valuesByNode[id] - saved[index])); });
  assert.ok(delta <= 1e-6, `largest difference ${delta}`);
  // Progress counts the sources, and the last message is what the run wrote.
  assert.ok(progress.includes('400 / 400 sources'), progress.slice(-3).join(' | '));
  assert.ok(progress.some((message) => /^\d+ \/ 400 sources$/.test(message) && message !== '400 / 400 sources'));
  assert.match(progress.at(-1), /^Wrote betweenness_centrality · \d+ ms$/);
  assert.ok(ANALYSIS_STEP_BUDGET_MS < 50);
});

test('dimensionality: the global and per-node profiles up to the maximum distance', async () => {
  const network = await path();
  const { report } = await run(network, 'dimension', { maxLevel: 3 });
  assert.equal(report.result.level, 3);
  assert.equal(report.result.nodes, 5);
  assert.equal(report.result.global.length, 4);
  assert.equal(report.result.local.length, 4);
  assert.ok(Math.abs(report.result.max - 0.4252) < 1e-3);
  assert.ok(network.hasNodeAttribute('dimension_max'));
  const profile = await run(network, 'dimension', { saveLevels: true, levels: 'profile' });
  assert.equal(reportState({ network }, profile.report), 'current');
  network.bumpNodeAttributeVersion('profile');
  assert.equal(reportState({ network }, profile.report), 'attribute');
  const same = await run(network, 'dimension', { saveLevels: true, levels: 'dimension_max' });
  assert.equal(same.run.message, 'Use separate attributes for the maximum and the distance profile.');
  const order = methodOf('dimension').parameters.find((parameter) => parameter.key === 'order');
  assert.deepEqual(['leastsquares', 'central', 'backward'].map((method) => order.limit({ method })), [32, 4, 6]);
});

test('Leiden: two triangles joined by an edge are two communities', async () => {
  const network = await HeliosNetwork.create({ directed: false, initialNodes: 6 });
  network.addEdges([[0, 1], [1, 2], [2, 0], [3, 4], [4, 5], [5, 3], [2, 3]]);
  const { report } = await run(network, 'community');
  assert.equal(report.result.groups, 2);
  assert.ok(Math.abs(report.result.modularity - 5 / 14) < 1e-9);
  assert.deepEqual(report.result.top.map((group) => group.size), [3, 3]);
  const values = read(network, 'community');
  assert.equal(new Set(values.slice(0, 3)).size, 1);
  assert.equal(new Set(values.slice(3)).size, 1);
  assert.notEqual(values[0], values[3]);
  const empty = await run(network, 'community', { output: '' });
  assert.equal(empty.run.message, 'Enter an output attribute for community membership.');
});

test('a run on a network without nodes says to add nodes; a method that throws shows its message', async () => {
  const network = await HeliosNetwork.create({ directed: false, initialNodes: 0 });
  const { report, run: runs } = await run(network, 'degree');
  assert.equal(report, null);
  assert.equal(runs.message, 'Add nodes before running an analysis.');
  const helios = new Instance(await path());
  const book = new AnalysisBook();
  const method = { id: 'broken', label: 'Broken', group: 'Metrics', parameters: [], run() { throw new Error('No luck'); }, renderResult: () => [] };
  assert.equal(await runAnalysis({ helios, book, method, params: {} }), null);
  assert.equal(book.run('broken').message, 'No luck');
});

test('views-analyze-08: a run is cancelled by a change of topology, of its weight, by Cancel, by parking and by another network, and leaves its output as it was', async () => {
  const network = await random(300, 900);
  await run(network, 'betweenness');
  let version = network.getNodeAttributeVersion('betweenness_centrality');
  const helios = new Instance(network);
  const book = new AnalysisBook();
  const start = (extra = {}, overrides = {}) => runAnalysis({ helios, book, method: methodOf('betweenness'), params: paramsOf('betweenness', { sourceChunk: 4, ...overrides }), ...extra });

  // Topology.
  let running = start();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.ok(book.run('betweenness').controller);
  // A second start while it runs does nothing.
  assert.equal(await start(), null);
  network.addNodes(1);
  assert.equal(await running, null);
  assert.equal(book.run('betweenness').message, 'Canceled');
  // Adding a node grows every node attribute: from here the version is the one after the change.
  version = network.getNodeAttributeVersion('betweenness_centrality');

  // Cancel.
  running = start();
  await new Promise((resolve) => setTimeout(resolve, 5));
  book.cancel();
  assert.equal(await running, null);
  assert.equal(book.run('betweenness').message, 'Canceled');
  assert.equal(network.getNodeAttributeVersion('betweenness_centrality'), version);

  // Parking: the capability `network` goes.
  const listeners = new Set();
  const capabilities = { network: true, has(name) { return name === 'network' && this.network; }, subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); } };
  running = start({ capabilities });
  await new Promise((resolve) => setTimeout(resolve, 5));
  capabilities.network = false;
  for (const listener of listeners) listener({ changed: ['network'] });
  assert.equal(await running, null);
  assert.equal(listeners.size, 0);
  assert.equal(network.getNodeAttributeVersion('betweenness_centrality'), version);

  // The weight it reads.
  network.defineEdgeAttribute('weight', AttributeType.Float, 1);
  network.withBufferAccess(() => { network.getEdgeAttributeBuffer('weight').view.fill(1); });
  running = start({}, { weight: 'weight' });
  await new Promise((resolve) => setTimeout(resolve, 5));
  network.bumpEdgeAttributeVersion('weight');
  assert.equal(await running, null);
  assert.equal(book.run('betweenness').message, 'Canceled');

  // Another network.
  running = start();
  await new Promise((resolve) => setTimeout(resolve, 5));
  helios.replace(await path());
  assert.equal(await running, null);
  assert.equal(book.run('betweenness').message, 'Canceled');
  assert.equal(network.getNodeAttributeVersion('betweenness_centrality'), version);
});

test('rule 7: a result knows whether it is current', async () => {
  const network = await path();
  network.defineEdgeAttribute('weight', AttributeType.Float, 1);
  const helios = new Instance(network);
  const { report } = await run(network, 'strength', { weight: 'weight' }, { helios });
  const stamp = analysisFingerprint(network, report.params);
  assert.equal(report.stamp, stamp);
  assert.equal(reportState(helios, report), 'current');
  network.bumpNodeAttributeVersion('strength');
  assert.equal(reportState(helios, report), 'attribute');
  network.bumpEdgeAttributeVersion('weight');
  assert.equal(reportState(helios, report), 'network');
  const again = await run(network, 'degree', {}, { helios });
  network.addNodes(1);
  assert.equal(reportState(helios, again.report), 'network');
  const later = await run(network, 'degree', {}, { helios });
  helios.replace(await path());
  assert.equal(reportState(helios, later.report), 'network');
});

test('rule 12: analysis.lastRun is written after a run with an output, when the key is registered', async () => {
  const network = await path();
  const values = new Map();
  const settings = { entry: (key) => (key === 'analysis.lastRun' ? {} : null), set: (key, value) => values.set(key, value) };
  await run(network, 'degree', { output: 'deg' }, { extra: { settings } });
  const last = values.get('analysis.lastRun');
  assert.equal(last.method, 'degree');
  assert.equal(last.attribute, 'deg');
  assert.equal(typeof last.time, 'number');
  values.clear();
  await run(network, 'degree', { output: '' }, { extra: { settings } });
  assert.equal(values.size, 0);
});

test('a method of the mockup runs unchanged, with the progress it reports', async () => {
  const network = await path(16);
  const helios = new Instance(network);
  const book = new AnalysisBook();
  const steps = [];
  book.subscribe(() => steps.push([book.run('nodes').fraction, book.run('nodes').message]));
  const method = {
    id: 'nodes',
    label: 'Node count',
    group: 'Metrics',
    parameters: [{ key: 'factor', label: 'Factor', type: 'number', initial: 1, min: 1 }],
    async run(net, p, ctx) {
      ctx.progress(1, 2, 'parts');
      await ctx.yield();
      ctx.check();
      ctx.progress(2, 0);
      return net.nodeCount * p.factor;
    },
    renderResult: (n) => [`${n} nodes`],
  };
  const report = await runAnalysis({ helios, book, method, params: { factor: 3 } });
  assert.equal(report.result, 48);
  assert.match(report.message, /^\d+ ms$/);
  assert.deepEqual(steps.slice(0, 3), [[null, 'Calculating…'], [0.5, '1 / 2 parts'], [null, 'Calculating…']]);
  assert.equal(book.shown, report);
  assert.equal(book.run('nodes').reports.get(''), report);
});
