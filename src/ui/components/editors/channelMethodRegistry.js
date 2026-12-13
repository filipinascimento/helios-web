/**
 * The methods of a channel: how an attribute becomes the values of a visual
 * channel. The five built-in methods (Scale, Color scale, Categories,
 * Ranges, Passthrough) and the methods a project registers.
 *
 * Specification: docs/ui/spec/10_editors.md, section 6, "Extending".
 *
 * A method is an entry of a collection. The collection belongs to its owner
 * (a workspace, a scope, a host), never to this module: a method registered
 * in one collection is not seen by another, except by one that inherits from
 * it. `createChannelMethods()` makes a root collection that holds the five
 * built-in methods; `createChannelMethods({ parent })` makes one that
 * inherits them and keeps its own registrations to itself.
 *
 * A method cannot add an engine type: the config it returns is one of the
 * types the engine's mapper accepts (`CHANNEL_ENGINE_TYPES`).
 */
import { RegistryCollection } from '../../core/RegistryCollection.js';
import { channelInfo } from './channels.js';
import { channelMethods, parseSource } from './channelSources.js';
import {
  DEFAULT_SCALE_PALETTE,
  attributeExtent,
  configFromDraft,
  connectDraft,
  draftFromConfig,
} from './channelDraft.js';
import { suggestRangeBoundary } from './assignments.js';
import { BUILTIN_CHANNEL_METHOD, CHANNEL_ENGINE_TYPES, normalizeChannelMethod } from '../../core/channelMethodSpec.js';

export { CHANNEL_ENGINE_TYPES, normalizeChannelMethod };

/**
 * @typedef {object} ChannelMethodContext
 * @property {object | null} helios - The engine.
 * @property {'node' | 'edge' | 'label'} scope - The channel's scope.
 * @property {string} channel - The channel's id.
 * @property {string} [source] - The source id the draft reads.
 * @property {import('./channelDraft.js').ChannelDraft} [from] - The draft the channel had before: its `fixed` is kept.
 * @property {AbortSignal} [signal] - Stops a scan of the network.
 * @property {unknown[]} [colors] - Colours for the categories of a colour channel, in turn.
 */

/**
 * @typedef {object} ChannelMethod
 * @property {string} id - The method's id, the `method` of its drafts.
 * @property {string} label - Its name, as shown in "Map with". A built-in method's is the English name.
 * @property {string} [labelKey] - The key of the name in the strings catalogue; a built-in method has one.
 * @property {string} engineType - The engine type its configs have: one of `CHANNEL_ENGINE_TYPES`.
 * @property {boolean} builtin - Whether it is one of the five built-in methods.
 * @property {(scope: string, channel: string, attribute: object | 'index' | null) => boolean} applies - Whether an attribute (as `sourceAttribute` describes it, or `'index'`) can drive the channel by this method.
 * @property {(context: object) => Node[]} [rows] - The setting rows of the method, below "Map with". The editor gives `{ draft, update(change, options), valueControl(value, onChange), row(label, control), t, el, helios, scope, channel, attribute }`; `update` takes a function that changes a copy of the draft. A built-in method returns `context.standardRows()`: the editor's own rows. Without it the method has no rows.
 * @property {(draft: object, context: ChannelMethodContext) => object} toConfig - The engine config of a draft of this method: a plain object whose `type` is `engineType`; or `{ error }`, a code of `DRAFT_ERRORS` or of the method's own, when the draft cannot be written.
 * @property {(config: object, context: ChannelMethodContext) => object | null} fromConfig - The draft of an engine config, or `null` when the config is not one this method wrote.
 * @property {(context: ChannelMethodContext) => (object | null | Promise<object | null>)} create - The draft a source starts with when this method is chosen for it.
 */

/**
 * The draft of a method when it is chosen for a source.
 * @param {ChannelMethodContext} context
 * @param {string} method
 * @returns {Promise<object | null>}
 */
async function createBuiltinDraft({ helios = null, scope, channel, source, from, signal, colors } = {}, method) {
  const network = helios?.network ?? null;
  const info = channelInfo(scope, channel);
  if (!info || !source) return null;
  const keep = from?.fixed ? { fixed: structuredClone(from.fixed) } : {};
  const kind = parseSource(source).kind;
  // The model builds the first method of a source, and every draft of a node attribute or of categories.
  if (kind === 'node' || method === 'categories') return connectDraft(helios, scope, channel, source, { signal, from, colors });
  const draft = { scope, channel, source, method, ...keep };
  if (method === 'passthrough') return draft;
  const extent = await attributeExtent(network, scope, source, { signal });
  if (signal?.aborted) return null;
  const [low, high] = extent ?? [0, 1];
  if (method === 'scale') {
    draft.scale = { domain: [low, high], range: [...(info.range ?? [0, 1])], transform: 'linear', exponent: 1, overrides: [] };
  } else if (method === 'color-scale') {
    draft.scale = {
      domain: [low, high], palette: DEFAULT_SCALE_PALETTE, transform: 'linear', exponent: 1, clampMin: true, clampMax: true, alpha: 1, overrides: [],
    };
  } else if (method === 'ranges') {
    const values = (info.choices ?? []).slice(0, 2).map((choice) => choice.value);
    draft.ranges = { bounds: [suggestRangeBoundary(low, high)], values, missing: info.fallback };
  }
  return draft;
}

/**
 * @param {string} id
 * @param {string} engineType
 * @param {string} label
 * @returns {ChannelMethod}
 */
function builtin(id, engineType, label) {
  return Object.freeze({
    id,
    label,
    labelKey: `channel.method.${id}`,
    engineType,
    builtin: true,
    [BUILTIN_CHANNEL_METHOD]: true,
    applies: (scope, channel, attribute) => channelMethods(scope, channel, attribute).includes(id),
    rows: (context) => context.standardRows(),
    toConfig: (draft, context = {}) => {
      const result = configFromDraft(context.helios ?? null, draft);
      return result.error ? { error: result.error } : result.config;
    },
    fromConfig: (config, { helios = null, scope, channel } = {}) => {
      const draft = draftFromConfig(helios, scope, channel, config);
      return draft?.method === id ? draft : null;
    },
    create: (context) => createBuiltinDraft(context, id),
  });
}

/**
 * The five built-in methods, in the order "Map with" lists them.
 * @public
 * @type {readonly ChannelMethod[]}
 */
export const BUILTIN_CHANNEL_METHODS = Object.freeze([
  builtin('scale', 'linear', 'Scale'),
  builtin('color-scale', 'colormap', 'Color scale'),
  builtin('categories', 'categorical', 'Categories'),
  builtin('ranges', 'threshold', 'Ranges'),
  builtin('passthrough', 'passthrough', 'Passthrough'),
]);

/**
 * Makes a collection of channel methods. Without a parent it holds the five
 * built-in methods; with one it inherits the parent's methods and keeps its
 * own registrations to itself. Its owner keeps it: a workspace, a scope, or
 * the host that gives it to a channel editor (`editor.methods`).
 *
 * @public
 * @param {{ parent?: RegistryCollection<ChannelMethod> | null }} [options]
 * @returns {RegistryCollection<ChannelMethod>}
 * @example
 * const methods = createChannelMethods();
 * registerChannelMethod(methods, quantileBreaks);
 * editor.methods = methods;
 */
export function createChannelMethods({ parent = null } = {}) {
  return new RegistryCollection('channelMethods', {
    parent,
    prepare: normalizeChannelMethod,
    entries: parent ? [] : BUILTIN_CHANNEL_METHODS.map((method) => [method.id, method]),
  });
}

/**
 * Registers the built-in methods in the `channelMethods` collection of a
 * registry. Methods that are already there are kept. `registerBuiltins()`
 * does this for the default registry.
 *
 * @public
 * @param {import('../../core/registry.js').UIRegistry} registry
 * @returns {import('../../core/registry.js').UIRegistry}
 */
export function registerBuiltinChannelMethods(registry) {
  const collection = registry?.channelMethods;
  if (typeof collection?.register !== 'function') throw new TypeError('Helios UI: registerBuiltinChannelMethods needs a registry.');
  for (const method of BUILTIN_CHANNEL_METHODS) {
    if (!collection.has(method.id)) collection.register(method);
  }
  return registry;
}

/**
 * Adds a method to a collection. "Map with" offers it for the attributes it
 * applies to, the editor shows its rows, and a config it wrote reads back as
 * a draft of it.
 *
 * @public
 * @param {RegistryCollection<ChannelMethod>} collection - A collection made by `createChannelMethods`.
 * @param {Partial<ChannelMethod>} spec - The method (see `normalizeChannelMethod`).
 * @param {{ replace?: boolean }} [options] - `replace: true` replaces a method of the same id.
 * @returns {() => void} Removes the method.
 * @throws {TypeError} When `collection` is not a collection, or the method is not valid.
 * @example
 * registerChannelMethod(methods, {
 *   id: 'quantile-breaks', label: 'Quantile breaks', engineType: 'threshold',
 *   applies: (scope, channel, attribute) => channel === 'shape' && attribute?.dimension === 1,
 *   toConfig: (draft) => ({ type: 'threshold', attributes: draft.source.slice(10), domain: draft.bounds, range: draft.values, meta: { method: 'quantile-breaks' } }),
 *   fromConfig: (config, { scope, channel }) => (config.meta?.method === 'quantile-breaks'
 *     ? { scope, channel, source: `attribute:${config.attributes}`, method: 'quantile-breaks', bounds: config.domain, values: config.range } : null),
 * });
 */
export function registerChannelMethod(collection, spec, options) {
  if (typeof collection?.register !== 'function') throw new TypeError('Helios UI: registerChannelMethod needs a collection made by createChannelMethods().');
  return collection.register(spec, options);
}

/**
 * Every method of a collection: the built-in ones first, in their order,
 * then the registered ones in the order they were registered.
 *
 * @public
 * @param {RegistryCollection<ChannelMethod> | null} [collection] - Without one: the built-in methods.
 * @returns {ChannelMethod[]}
 */
export function listChannelMethods(collection = null) {
  const list = typeof collection?.list === 'function' ? collection.list() : [...BUILTIN_CHANNEL_METHODS];
  const order = (method) => (method.builtin ? BUILTIN_CHANNEL_METHODS.findIndex((entry) => entry.id === method.id) : BUILTIN_CHANNEL_METHODS.length);
  return list.map((method, index) => [method, index]).sort((a, b) => (order(a[0]) - order(b[0])) || (a[1] - b[1])).map(([method]) => method);
}

/**
 * The methods by which an attribute can drive a channel, in the order "Map
 * with" lists them.
 *
 * @public
 * @param {RegistryCollection<ChannelMethod> | null} collection - Without one: the built-in methods.
 * @param {'node' | 'edge' | 'label'} scope - The channel's scope.
 * @param {string} channel - The channel's id.
 * @param {object | 'index' | null} attribute - The attribute, as `sourceAttribute` describes it, or `'index'`.
 * @returns {ChannelMethod[]}
 */
export function applicableChannelMethods(collection, scope, channel, attribute) {
  if (!attribute) return [];
  return listChannelMethods(collection).filter((method) => {
    try {
      return method.applies(scope, channel, attribute) === true;
    } catch {
      return false;
    }
  });
}

/**
 * The draft of an engine config: a registered method's, when one says it
 * wrote the config, otherwise the built-in model's (`draftFromConfig`).
 *
 * @public
 * @param {RegistryCollection<ChannelMethod> | null} collection - Without one: the built-in methods.
 * @param {ChannelMethodContext} context - `helios`, `scope` and `channel`.
 * @param {object | null} config - The channel's config, from `getChannelConfig`.
 * @returns {object | null} The draft; `null` for a channel the scope does not have.
 */
export function draftOfConfig(collection, { helios = null, scope, channel } = {}, config) {
  if (config && typeof config === 'object') {
    const type = config.type ?? config.mode;
    for (const method of listChannelMethods(collection)) {
      if (method.builtin || method.engineType !== type) continue;
      const draft = method.fromConfig(config, { helios, scope, channel });
      if (draft && draft.method === method.id) return { ...draft, scope, channel };
    }
  }
  return draftFromConfig(helios, scope, channel, config);
}

/**
 * The draft the engine would read back after a draft is written: the draft
 * itself for a built-in method; for a registered one, the model's draft of
 * the config the method builds, which `applyDraft` writes.
 *
 * @public
 * @param {RegistryCollection<ChannelMethod> | null} collection - Without one: the built-in methods.
 * @param {object | null} helios - The engine.
 * @param {object} draft - The draft.
 * @returns {{ draft: object, config?: object } | { error: string }} `error` when the method refuses the draft, or builds a config of another engine type.
 */
export function engineDraftOf(collection, helios, draft) {
  const method = draft?.method ? listChannelMethods(collection).find((entry) => entry.id === draft.method) : null;
  if (!method || method.builtin) return { draft };
  let config;
  try {
    config = method.toConfig(structuredClone(draft), { helios, scope: draft.scope, channel: draft.channel });
  } catch {
    return { error: 'method' };
  }
  if (!config || typeof config !== 'object') return { error: 'method' };
  if (typeof config.error === 'string') return { error: config.error };
  if ((config.type ?? config.mode) !== method.engineType) return { error: 'method' };
  const read = draftFromConfig(helios, draft.scope, draft.channel, config);
  return read ? { draft: read, config } : { error: 'method' };
}
