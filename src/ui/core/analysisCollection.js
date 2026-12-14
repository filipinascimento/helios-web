/**
 * The `analysis` collection of a registry: the analysis methods a workspace
 * offers, and the runs of those methods on each network.
 *
 * The runs live here, beside the methods, so that they belong to the
 * workspace and its network and not to the element that shows them: a run
 * goes on when its panel is closed, and the panel shows it again when it is
 * opened. Each registry has its own collection, so the runs of one workspace
 * are not seen by another.
 *
 * Specification: docs/ui/spec/11_views_project_and_data.md, section 5.1;
 * docs/ui/spec/01_architecture.md, section 8.2.
 */
import { RegistryCollection } from './RegistryCollection.js';

/**
 * A parameter of an analysis method: one row of the Analyze view.
 * @typedef {object} AnalysisParameter
 * @property {string} key - The name of the value in the parameters `run` receives. `output` names the node attribute the method writes; `weight` names the edge weight it reads.
 * @property {string} label - The label of the row.
 * @property {'select' | 'number' | 'text' | 'toggle'} type - The control of the row.
 * @property {unknown} initial - The value the row starts at.
 * @property {Array<[unknown, string]> | ((context: { weights: string[], network: object }) => Array<[unknown, string] | string>)} [options] - The choices of a select.
 * @property {number} [min] - The least value of a number.
 * @property {number} [max] - The greatest value of a number.
 * @property {number} [step] - The step of a number.
 * @property {number} [sliderMax] - With it a number has a slider from `min` to this value.
 * @property {boolean} [advanced] - The row goes into the fold "Calculation settings".
 * @property {(params: Record<string, unknown>) => boolean} [when] - The row is hidden while it returns false.
 * @property {(params: Record<string, unknown>) => number} [limit] - A greatest value that depends on the other parameters.
 */

/**
 * What a method's `run` receives as its third argument.
 * @typedef {object} AnalysisContext
 * @property {AbortSignal} signal - Aborts when the run is cancelled.
 * @property {() => void} check - Throws an `AbortError` when the run was cancelled or its inputs changed.
 * @property {() => Promise<void>} yield - Waits the run's `yieldMs` (at least one turn of the event loop), so the page stays responsive.
 * @property {(current: number, total: number, unit?: string) => void} progress - Reports how far the run is.
 * @property {(key: string, params?: Record<string, unknown>) => string} [t] - The text of a string key, in the language of the view that started the run. An addition of the library: a method written for the mockup does not need it.
 */

/**
 * An analysis method: the mockup's `registerAnalysisMethod` contract.
 * @typedef {object} AnalysisMethod
 * @property {string} id - Unique in a registry.
 * @property {string} label - The name in the Method select.
 * @property {string} group - The option group in the Method select: `'Metrics'`, `'Communities'`.
 * @property {AnalysisParameter[]} parameters - The rows of the method.
 * @property {(network: object, params: Record<string, unknown>, context: AnalysisContext) => unknown} run - Runs the method; returns compact report data (the bins of a histogram, the largest groups), never a value per node. May return a promise.
 * @property {(result: unknown, options?: { t?: Function, document?: Document }) => Node[]} renderResult - Draws what `run` returned.
 * @property {(result: unknown, options: { t: (key: string, params?: Record<string, unknown>) => string }) => string} [summarize] - Sums up what `run` returned in one short line for the whole network ("Mean 2.4 · max 9", "4 communities · modularity 0.41"), for the Metrics list of the Network data view. It reads the result only: it computes nothing over the network. Without it the list shows the method without a value.
 * @property {Array<'color' | 'size'>} [channels] - The "Map to node …" actions the result offers. Default both.
 */

/**
 * Checks an analysis method before a registry stores it. The method is
 * stored as it is given, so a method written for the mockup keeps its own
 * members.
 *
 * @public
 * @param {AnalysisMethod} method
 * @returns {AnalysisMethod} The same object.
 * @throws {TypeError} When the method has no id, label, group, parameter list, `run` or `renderResult`, or has a `summarize` that is not a function.
 * @example
 * normalizeAnalysisMethod({ id: 'count', label: 'Node count', group: 'Metrics', parameters: [], run: (network) => network.nodeCount, renderResult: (n) => [document.createTextNode(String(n))] });
 */
export function normalizeAnalysisMethod(method) {
  if (
    !method?.id
    || !method.label
    || !method.group
    || !Array.isArray(method.parameters)
    || typeof method.run !== 'function'
    || typeof method.renderResult !== 'function'
  ) {
    throw new TypeError('An analysis method needs an id, label, group, parameters, run and renderResult.');
  }
  if (method.summarize !== undefined && typeof method.summarize !== 'function') {
    throw new TypeError('The summarize of an analysis method is a function.');
  }
  return method;
}

/**
 * The runs of one method on one network.
 * @typedef {object} AnalysisRun
 * @property {AbortController | null} controller - Set while the method runs.
 * @property {string} message - The feedback of the method: progress, "Canceled", an error, or what the last run wrote.
 * @property {number | null} fraction - How far the run is, from 0 to 1; `null` when it cannot tell.
 * @property {Map<string, object>} reports - The results of the method, one per output attribute (`''` for a method without one).
 */

/**
 * What a workspace keeps of the analyses of one network: the runs of each
 * method, the result that is shown, and who wants to hear of a change.
 * Made by `AnalysisCollection.book(network)`; a network that is no longer
 * used takes its book with it.
 *
 * @public
 */
export class AnalysisBook {
  #listeners = new Set();

  /** The runs by method id. @type {Map<string, AnalysisRun>} */
  runs = new Map();

  /** The result the Analyze view shows, or `null`. @type {object | null} */
  shown = null;

  /**
   * The runs of a method, made when first asked for.
   * @param {string} id - A method id.
   * @returns {AnalysisRun}
   */
  run(id) {
    let run = this.runs.get(id);
    if (!run) {
      run = { controller: null, message: '', fraction: null, reports: new Map() };
      this.runs.set(id, run);
    }
    return run;
  }

  /** Whether a method of this network is running. @returns {boolean} */
  get running() {
    for (const run of this.runs.values()) if (run.controller) return true;
    return false;
  }

  /** Cancels every run on this network. */
  cancel() {
    for (const run of this.runs.values()) run.controller?.abort();
  }

  /**
   * Calls `listener()` after a run started, made progress, ended, or a result was shown.
   * @param {() => void} listener
   * @returns {() => void} Ends the listening.
   */
  subscribe(listener) {
    if (typeof listener !== 'function') return () => {};
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Tells the listeners that something changed. */
  notify() {
    for (const listener of [...this.#listeners]) listener();
  }
}

/**
 * The `analysis` collection of a registry. Besides the methods of every
 * collection it keeps, for each network, the runs of its methods
 * (`book(network)`).
 *
 * @public
 * @extends {RegistryCollection<AnalysisMethod>}
 * @example
 * const remove = ui.analysis.register({
 *   id: 'count', label: 'Node count', group: 'Metrics', parameters: [],
 *   run: (network) => network.nodeCount,
 *   renderResult: (count) => [document.createTextNode(`${count} nodes`)],
 * });
 */
export class AnalysisCollection extends RegistryCollection {
  #books = new WeakMap();

  /**
   * @param {{ parent?: RegistryCollection<AnalysisMethod> | null }} [options]
   */
  constructor({ parent = null } = {}) {
    super('analysis', { parent, prepare: normalizeAnalysisMethod });
  }

  /**
   * The analyses of a network in this registry: made when first asked for,
   * and kept for as long as the network is.
   * @param {object} network - A network (`helios.network`).
   * @returns {AnalysisBook | null} `null` without a network.
   */
  book(network) {
    if (!network || typeof network !== 'object') return null;
    let book = this.#books.get(network);
    if (!book) {
      book = new AnalysisBook();
      this.#books.set(network, book);
    }
    return book;
  }

  /**
   * Cancels every run on a network: what a workspace does when it parks the
   * network.
   * @param {object} network
   */
  cancel(network) {
    if (network && typeof network === 'object') this.#books.get(network)?.cancel();
  }
}
