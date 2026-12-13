/**
 * The entries of the registry collection `generators`: the models the
 * "Generate network" dialog offers.
 *
 * Specification: docs/ui/spec/13_shell_and_documents.md, section 8
 * ("Generate network").
 */

/** The controls a generator parameter can have: those of an analysis method's parameter. */
const PARAMETER_TYPES = Object.freeze(['select', 'number', 'text', 'toggle']);

/**
 * A parameter of a generator: one row of the "Generate network" dialog. The
 * shape of an analysis method's parameter (`AnalysisParameter` of
 * `core/analysisCollection.js`), with two additions.
 * @typedef {import('./analysisCollection.js').AnalysisParameter & {
 *   labelKey?: string,
 *   rangeKey?: string,
 * }} GeneratorParameter
 * `labelKey` is a string key for the label, used when the catalogue has it;
 * `rangeKey` is the string key of the message shown when a number is outside
 * `min` to `max`, or is not whole while `step` is a whole number (its
 * parameters are `{ label, min, max }`). Without it the dialog shows
 * `generator.range`.
 */

/**
 * What a generator's `generate` receives as its second argument.
 * @typedef {object} GeneratorContext
 * @property {AbortSignal} signal - Aborts when the dialog closes before the network is made.
 * @property {(key: string, params?: Record<string, unknown>) => string} t - The text of a string key, in the language of the dialog.
 */

/**
 * A model of the "Generate network" dialog.
 * @typedef {object} NetworkGenerator
 * @property {string} id - Unique in a registry.
 * @property {string} label - The name in the Model select.
 * @property {string} [labelKey] - A string key for the name, used when the catalogue has it.
 * @property {ReadonlyArray<GeneratorParameter>} parameters - The rows of the model, in order. A row whose `key` is the
 * same in two models keeps its value when the model changes (the built-in models share `nodes` and `seed`).
 * @property {(values: Record<string, unknown>, context: GeneratorContext) => (object | Promise<object>)} generate -
 * Makes the network from the values of the rows (numbers for number rows, booleans for toggles, trimmed text for
 * text rows). Returns a new `helios-network` instance, which the caller then owns; the dialog gives it start
 * positions when it has none. Throws (or rejects) with an error whose message is shown in the dialog.
 */

/**
 * Checks a generator before a registry stores it, and returns a frozen copy
 * of it (its parameter list and each parameter frozen too).
 *
 * @public
 * @param {NetworkGenerator} spec
 * @returns {Readonly<NetworkGenerator>} The frozen copy.
 * @throws {TypeError} When the spec has no id or label, its parameters are not a list of `{ key, label, type }`
 * with a known type and distinct keys, or it has no `generate` function.
 * @example
 * registry.generators.register(normalizeGenerator({
 *   id: 'lab.ring', label: 'Ring',
 *   parameters: [{ key: 'nodes', label: 'Nodes', type: 'number', initial: 12, min: 3, max: 1000, step: 1 }],
 *   generate: ({ nodes }) => makeRing(nodes),
 * }));
 */
export function normalizeGenerator(spec) {
  if (!spec || typeof spec !== 'object') throw new TypeError('Helios UI: a network generator must be an object.');
  const name = typeof spec.id === 'string' && spec.id ? `"${spec.id}"` : 'a network generator';
  if (typeof spec.id !== 'string' || !spec.id) throw new TypeError('Helios UI: a network generator needs an id.');
  if (typeof spec.label !== 'string' || !spec.label) throw new TypeError(`Helios UI: the network generator ${name} needs a label.`);
  if (!Array.isArray(spec.parameters)) throw new TypeError(`Helios UI: the network generator ${name} needs a list of parameters.`);
  if (typeof spec.generate !== 'function') throw new TypeError(`Helios UI: the network generator ${name} needs a generate(values, context) function.`);
  const keys = new Set();
  const parameters = spec.parameters.map((param, index) => {
    if (!param || typeof param.key !== 'string' || !param.key) {
      throw new TypeError(`Helios UI: parameter ${index + 1} of the network generator ${name} needs a key.`);
    }
    if (keys.has(param.key)) throw new TypeError(`Helios UI: the network generator ${name} has two parameters "${param.key}".`);
    keys.add(param.key);
    if (typeof param.label !== 'string' || !param.label) {
      throw new TypeError(`Helios UI: the parameter "${param.key}" of the network generator ${name} needs a label.`);
    }
    if (!PARAMETER_TYPES.includes(param.type)) {
      throw new TypeError(`Helios UI: the parameter "${param.key}" of the network generator ${name} has the type "${param.type}"; use ${PARAMETER_TYPES.join(', ')}.`);
    }
    return Object.freeze({ ...param });
  });
  return Object.freeze({ ...spec, parameters: Object.freeze(parameters) });
}
