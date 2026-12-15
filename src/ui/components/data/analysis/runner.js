/**
 * Running an analysis method: the context a method receives (`signal`,
 * `check`, `yield`, `progress`), the fingerprint that ties a run to its
 * inputs, and the results a network keeps.
 *
 * A run belongs to the network and to the workspace's registry (its
 * `AnalysisBook`), not to the element that started it: it goes on when the
 * Analyze panel is closed, and it is cancelled when the network is replaced
 * or parked, when nodes or edges are added or removed, when the edge weight
 * it reads changes, or when the user presses Cancel.
 *
 * Specification: docs/ui/spec/11_views_project_and_data.md, section 5.3, rules 3 to 7, 9 and 12.
 * The key `metrics.lastOutput` is the one the 0.12 Metrics panel wrote.
 */
import { resolveString } from '../../../core/strings.js';
import { STRINGS_EN } from '../../../core/strings.en.js';
import { listAttributes } from '../attributes.js';

/** The types of an edge attribute that can be a weight. */
export const WEIGHT_TYPES = Object.freeze(['Float', 'Double', 'Integer', 'UnsignedInteger']);

/** The state key a finished run with an output writes. */
export const LAST_RUN_KEY = 'analysis.lastRun';

/**
 * The state key of the attributes the last run wrote, as the 0.12 Metrics
 * panel kept it: `{ metric, attributes, updatedAt }`, of the network's scope
 * and saved with it. `helios.states.status('metrics')` reads it.
 */
export const LAST_OUTPUT_KEY = 'metrics.lastOutput';

/** The entry of `metrics.lastOutput`: the one the 0.12 Metrics panel registered. */
export const LAST_OUTPUT_ENTRY = Object.freeze({ type: 'object', default: null, scope: 'network', ui: Object.freeze({ debounceMs: 500 }) });

const englishT = (key, params) => resolveString(STRINGS_EN, key, params);
const now = () => globalThis.performance?.now?.() ?? Date.now();

/**
 * The edge attributes that can weigh a measure: of dimension 1 and of a
 * Float, Double, Integer or UnsignedInteger type, without the attributes the
 * engine keeps for itself.
 * @public
 * @param {object | null} network
 * @returns {string[]} Their names, in the order of the network.
 */
export function weightNames(network) {
  return listAttributes(network, 'edge').filter((attribute) => attribute.dimension === 1 && WEIGHT_TYPES.includes(attribute.type)).map((attribute) => attribute.name);
}

/**
 * What a run depends on: the versions of the node and edge topology, and the
 * version of the edge weight it reads. A run whose fingerprint changed is
 * stale.
 * @public
 * @param {object} network
 * @param {{ weight?: string }} params - The run's parameters.
 * @returns {string}
 */
export function analysisFingerprint(network, params) {
  const version = network.getTopologyVersions();
  const weight = params?.weight ? network.getEdgeAttributeVersion(params.weight) : 0;
  return `${version.node}/${version.edge}/${weight}`;
}

/**
 * Whether a result is still what the network holds.
 * @public
 * @param {object | undefined} helios - The Helios instance.
 * @param {object} report - A result of `runAnalysis`.
 * @returns {'current' | 'network' | 'attribute'} `network` after a change of topology or weight (or another network), `attribute` when the output attribute was written by something else or removed.
 */
export function reportState(helios, report) {
  const network = report?.network;
  if (!network || helios?.network !== network) return 'network';
  let same = false;
  try {
    same = analysisFingerprint(network, report.params) === report.stamp;
  } catch {
    same = false;
  }
  if (!same) return 'network';
  const output = report.params?.output;
  if (output && !(network.hasNodeAttribute(output) && network.getNodeAttributeVersion(output) === report.outputVersion)) return 'attribute';
  if (report.params?.saveLevels) {
    const levels = report.params.levels || 'dimension_levels';
    if (!network.hasNodeAttribute(levels) || network.getNodeAttributeVersion(levels) !== report.levelsVersion) return 'attribute';
  }
  return 'current';
}

/**
 * Runs a method on the network of a Helios instance, and records its
 * progress, its message and its result in the network's book. Nothing
 * happens while the method already runs on this network.
 *
 * The method receives `(network, params, context)`; `context.yield()` waits
 * `params.yieldMs` (at least one turn), `context.check()` throws an
 * `AbortError` once the run was cancelled or its fingerprint changed. A
 * cancelled run writes "Canceled" and records no result.
 *
 * @public
 * @param {object} options
 * @param {object} options.helios - The Helios instance: `network`, events `network:replaced`, and `requestRender()`.
 * @param {import('../../../core/analysisCollection.js').AnalysisBook} options.book - The analyses of the network, from `registry.analysis.book(network)`.
 * @param {import('../../../core/analysisCollection.js').AnalysisMethod} options.method - The method.
 * @param {Record<string, unknown>} options.params - The values of its parameters.
 * @param {(key: string, params?: Record<string, unknown>) => string} [options.t] - The texts of the messages. Default: English.
 * @param {{ has(name: string): boolean, subscribe(listener: Function): () => void } | null} [options.capabilities] - The run is cancelled when the capability `network` goes: the network was parked.
 * @param {object | null} [options.settings] - The settings store: `analysis.lastRun` and `metrics.lastOutput` are written there after a run with an output, each when its key is registered.
 * @returns {Promise<object | null>} The result recorded, or `null` (cancelled, failed, already running, or a network without nodes).
 */
export async function runAnalysis({ helios, book, method, params, t = englishT, capabilities = null, settings = null }) {
  const network = helios?.network ?? null;
  if (!network || !book || !method) return null;
  const run = book.run(method.id);
  if (run.controller) return null;
  if (!network.nodeCount) {
    run.message = t('view.analyze.noNodes');
    book.notify();
    return null;
  }
  const controller = new AbortController();
  const { signal } = controller;
  const listening = new AbortController();
  const stop = () => controller.abort();
  const options = { signal: listening.signal };
  helios.addEventListener?.('network:replaced', stop, options);
  network.addEventListener?.('topology:changed', stop, options);
  if (params.weight) {
    network.addEventListener?.('attribute:changed', (event) => {
      const detail = event?.detail ?? {};
      if (detail.scope === 'edge' && detail.name === params.weight) stop();
    }, options);
  }
  if (capabilities?.subscribe) {
    const unsubscribe = capabilities.subscribe(() => {
      if (!capabilities.has('network')) stop();
    });
    listening.signal.addEventListener('abort', unsubscribe, { once: true });
  }
  run.controller = controller;
  run.message = t('view.analyze.calculating');
  run.fraction = null;
  book.notify();
  const started = now();
  const wait = () => new Promise((resolve) => { setTimeout(resolve, Math.max(0, Number(params.yieldMs) || 0)); });
  let before = '';
  const check = () => {
    if (signal.aborted || helios.network !== network || analysisFingerprint(network, params) !== before) {
      controller.abort();
      throw new DOMException('Analysis canceled', 'AbortError');
    }
  };
  let report = null;
  try {
    before = analysisFingerprint(network, params);
    await wait();
    check();
    const result = await method.run(network, params, {
      signal,
      check,
      yield: wait,
      t,
      progress(current, total, unit) {
        if (signal.aborted) return;
        const count = Number(total);
        run.fraction = count > 0 ? Math.min(1, Number(current) / count) : null;
        run.message = count > 0
          ? t('view.analyze.progressCount', { current: Math.min(Number(current), count), total: count, unit: unit ?? '' }).trim()
          : t('view.analyze.calculating');
        book.notify();
      },
    });
    check();
    const output = typeof params.output === 'string' ? params.output : '';
    const levels = params.saveLevels ? params.levels || 'dimension_levels' : null;
    const parts = [];
    if (output) parts.push(t('view.analyze.wrote', { attribute: output }));
    parts.push(t('view.analyze.duration', { ms: Math.round(now() - started) }));
    report = {
      method,
      result,
      params: { ...params },
      network,
      stamp: before,
      outputVersion: output && network.hasNodeAttribute(output) ? network.getNodeAttributeVersion(output) : null,
      levelsVersion: levels && network.hasNodeAttribute(levels) ? network.getNodeAttributeVersion(levels) : null,
      message: parts.join(' · '),
    };
    run.message = report.message;
    run.reports.set(output, report);
    book.shown = report;
    if ((output || params.saveLevels) && settings?.entry?.(LAST_RUN_KEY)) {
      settings.set(LAST_RUN_KEY, { method: method.id, attribute: output, time: Date.now() }, { source: 'ui' });
    }
    // The attributes the run wrote, as 0.12 kept them; the network has new values to save.
    const written = [...new Set([output, levels].filter(Boolean))];
    if (written.length && settings?.entry?.(LAST_OUTPUT_KEY)) {
      const reason = `metrics:${method.id}`;
      settings.set(LAST_OUTPUT_KEY, { metric: method.id, attributes: written, updatedAt: Date.now() }, { source: 'ui', reason, debounceMs: 500 });
      helios.storage?.markNetworkDirty?.(reason);
    }
    helios.requestRender?.();
  } catch (error) {
    run.message = signal.aborted ? t('view.analyze.canceled') : String(error?.message ?? error);
  } finally {
    listening.abort();
    run.controller = null;
    run.fraction = null;
    book.notify();
  }
  return report;
}
