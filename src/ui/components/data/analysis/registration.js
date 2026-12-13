/**
 * Registering analysis methods: the mockup's functions, over the `analysis`
 * collection of a registry, and the built-in methods.
 *
 * Specification: docs/ui/spec/11_views_project_and_data.md, section 5.1;
 * docs/ui/spec/15_extending_and_reuse.md, recipe 10.
 */
import { defaultRegistry } from '../../../core/registry.js';
import { BUILTIN_ANALYSIS_METHODS } from './builtinMethods.js';

/**
 * Registers an analysis method in a registry: by default the one every
 * workspace inherits from, so that the method appears in the Analyze view of
 * every workspace. A workspace's own methods go to `ui.analysis.register(method)`.
 *
 * @public
 * @param {import('../../../core/analysisCollection.js').AnalysisMethod} method - `{ id, label, group, parameters, run, renderResult, channels? }`.
 * @param {import('../../../core/registry.js').UIRegistry} [registry] - Default: the default registry.
 * @returns {() => void} Removes the method, if it is still the one that was registered.
 * @throws {TypeError} When a member of the contract is missing.
 * @throws {Error} When the id is taken in that registry.
 * @example
 * import { registerAnalysisMethod, distribution, renderDistribution } from 'helios-web/ui';
 * registerAnalysisMethod({
 *   id: 'degree-power', label: 'Degree to a power', group: 'Metrics',
 *   parameters: [{ key: 'power', label: 'Exponent', type: 'number', initial: 2, min: 1, max: 4, step: 1 }],
 *   run(network, { power }) { return distribution(Array.from(network.measureDegree().values, (value) => value ** power)); },
 *   renderResult: renderDistribution,
 * });
 */
export function registerAnalysisMethod(method, registry = defaultRegistry) {
  return registry.analysis.register(method);
}

/**
 * The analysis methods of a registry, in the order of the Method select.
 * @public
 * @param {import('../../../core/registry.js').UIRegistry} [registry] - Default: the default registry.
 * @returns {object[]}
 */
export function analysisMethods(registry = defaultRegistry) {
  return registry.analysis.list();
}

/**
 * Calls `listener()` after a method was registered or removed.
 * @public
 * @param {() => void} listener
 * @param {{ signal?: AbortSignal, registry?: import('../../../core/registry.js').UIRegistry }} [options] - `signal` ends the listening; `registry` defaults to the default registry.
 * @returns {() => void} Ends the listening.
 */
export function onAnalysisMethodsChanged(listener, { signal, registry = defaultRegistry } = {}) {
  if (signal?.aborted) return () => {};
  const stop = registry.analysis.subscribe(() => listener());
  signal?.addEventListener('abort', stop, { once: true });
  return stop;
}

/**
 * Registers the seven built-in methods in a registry. Methods that are
 * already there are kept. `defineHeliosUI()` does this for the default
 * registry.
 * @public
 * @param {import('../../../core/registry.js').UIRegistry} [registry] - Default: the default registry.
 * @returns {import('../../../core/registry.js').UIRegistry}
 */
export function registerBuiltinAnalysisMethods(registry = defaultRegistry) {
  for (const method of BUILTIN_ANALYSIS_METHODS) {
    if (!registry.analysis.has(method.id)) registry.analysis.register(method);
  }
  return registry;
}
