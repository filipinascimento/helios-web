/**
 * The channel model, part 3: the draft of a channel, read from and written
 * to the engine.
 *
 * Specification: docs/ui/spec/10_editors.md, section 3.4.
 *
 * A draft is a plain, serializable object: what a channel editor shows and
 * changes. The engine is the source of truth: `draftFromConfig` reads a draft
 * from `MappersBehavior.getChannelConfig`, `configFromDraft` writes the
 * config back, and `applyDraft` hands it to the engine. For every config the
 * 0.12 panel writes, `configFromDraft(draftFromConfig(c))` gives `c` again.
 *
 * Values of the network are read inside `network.withBufferAccess`, in slices
 * of 256 elements for at most 7 milliseconds a turn; a category dictionary
 * (which allocates) is read before. Nothing of the network is kept.
 */
import { elementIds } from '../data/elementIds.js';
import { edgeEnd, readChannel, channelInfo, EDGE_STATE_ATTRIBUTE, LABEL_AUTO_CONTRAST, NODE_VISUAL_SOURCES, SHAPE_CYCLE, unassignedSource } from './channels.js';
import {
  channelMethods,
  nodeMethods,
  parseSource,
  sourceAttribute,
  sourceAttributeName,
  sourceOf,
} from './channelSources.js';

/** The transforms of a scale, in the order an editor lists them. `percentile` needs the ranks, which the engine builds. */
export const DRAFT_TRANSFORMS = Object.freeze(['linear', 'log', 'log1p', 'logit', 'power', 'percentile']);

/** The conditions of an override, and the operator of the engine's rule (`__ui.op`) each writes. */
export const OVERRIDE_CONDITIONS = Object.freeze(/* @__PURE__ */ [
  ['=', 'eq'], ['<', 'lt'], ['≤', 'lte'], ['>', 'gt'], ['≥', 'gte'], ['NaN', 'nan'], ['Null', 'nullish'],
].map(([condition, op]) => Object.freeze({ condition, op })));

/** The orders of a category list (the 0.12 panel's `sortOrder`). */
export const CATEGORY_ORDERS = Object.freeze(['frequency', 'alphabetical', 'natural', 'manual']);

/**
 * Why `configFromDraft` refused a draft. Each code has the string
 * `channel.error.<code>` in the catalogue.
 */
export const DRAFT_ERRORS = Object.freeze([
  'channel', 'source', 'method', 'custom', 'categorize', 'categories', 'ranges', 'domain', 'percentile', 'value',
]);

/** The palette a new colour scale starts with. */
export const DEFAULT_SCALE_PALETTE = 'interpolateViridis';
/** The palette a new category list of a colour channel starts with. */
export const DEFAULT_CATEGORY_PALETTE = 'category18';
/** The value of a category that has none, on a colour channel: the engine's default (`DEFAULT_CATEGORICAL_COLOR`). */
export const DEFAULT_CATEGORY_COLOR = '#888888ff';
/** How many elements a scan reads in one buffer session. */
export const CHANNEL_SCAN_CHUNK = 256;
/** How long a scan works before it gives the page a turn, in milliseconds. */
export const CHANNEL_SCAN_BUDGET_MS = 7;
/** How many distinct strings `connectDraft` collects for the categories of a String attribute (as the 0.12 panel). */
export const CATEGORY_STRING_LIMIT = 256;

const METHOD_OF_TYPE = Object.freeze({
  linear: 'scale', colormap: 'color-scale', categorical: 'categories', threshold: 'ranges', passthrough: 'passthrough',
});
const TYPE_OF_METHOD = Object.freeze({
  scale: 'linear', 'color-scale': 'colormap', categories: 'categorical', ranges: 'threshold', passthrough: 'passthrough',
});
const SPLIT_CHANNELS = Object.freeze(['color', 'width', 'opacity']);
const DIRECTIONS = Object.freeze({ asc: 'ascending', desc: 'descending' });

/**
 * @typedef {object} ScaleDraft
 * @property {[number, number]} domain - The input interval.
 * @property {[number, number]} [range] - The output interval (a scale).
 * @property {string} [palette] - The colormap's key (a colour scale).
 * @property {'linear' | 'log' | 'log1p' | 'logit' | 'power' | 'percentile'} [transform] - Applied to the value before the scale.
 * @property {number} [exponent] - The exponent of the `power` transform (`transformPower`).
 * @property {boolean} [divergent] - A colour scale centred on zero.
 * @property {boolean} [clampMin] - Values below the domain take its first colour; otherwise they take `missing`.
 * @property {boolean} [clampMax] - Values above the domain take its last colour.
 * @property {number} [alpha] - The opacity of a colour scale.
 * @property {unknown} [missing] - The value of an element whose input is missing or out of the scale (`defaultValue`).
 * @property {{ condition: string, match: number, value: unknown }[]} overrides - Values that replace the scale's for some inputs (`rules`).
 */

/**
 * @typedef {object} CategoriesDraft
 * @property {{ category: string | number, value: unknown }[]} entries - One value for each category, in the order of the list: a category id for a Category attribute, the text for a String one.
 * @property {unknown} [other] - The value of the categories that have none (`defaultValue`).
 * @property {string} [palette] - The palette the values were taken from.
 * @property {'frequency' | 'alphabetical' | 'natural' | 'manual'} [order] - How the list is sorted.
 * @property {number | null} [cap] - How many categories get a value of their own (`null`: all).
 * @property {[number, number]} [distribute] - The interval numeric values are spread over.
 * @property {'ascending' | 'descending'} [direction] - The direction of that spread.
 */

/**
 * @typedef {object} ChannelDraft
 * @property {'node' | 'edge' | 'label'} scope - The channel's scope.
 * @property {string} channel - The channel's id.
 * @property {string} source - The source id (see `channelSources.js`).
 * @property {'scale' | 'color-scale' | 'categories' | 'ranges' | 'passthrough'} [method] - How an attribute drives the channel.
 * @property {{ value?: unknown, split?: { source: unknown, target: unknown }, cycle?: boolean }} [fixed] - The fixed value. `split` gives the two ends of an edge their own value; `cycle` cycles the node shapes by id.
 * @property {ScaleDraft} [scale] - A scale or colour scale.
 * @property {CategoriesDraft} [categories] - A category list.
 * @property {{ bounds: number[], values: unknown[], missing?: unknown }} [ranges] - Intervals: the bounds, increasing, and one value more than bounds; `missing` for a missing input.
 * @property {'both' | 'source' | 'destination'} [endpoints] - Which ends of an edge a `node:` source reads.
 * @property {{ name?: string, description?: string, source?: string, type?: string }} [custom] - What a custom config says about itself.
 * @property {{ meta?: object }} [extra] - Parts of the config the model does not edit, carried through unchanged: the config's `meta` without the keys `categories` models.
 */

/**
 * Reads what the engine has for a channel into a draft.
 *
 * @public
 * @param {object | null} helios - The engine. Used only when the channel has no config: its `nodeShape()` and `edgeDecoration()` give the shape and decoration then.
 * @param {'node' | 'edge' | 'label'} scope - The channel's scope.
 * @param {string} channel - The channel's id.
 * @param {object | null} config - The channel's config, from `MappersBehavior.getChannelConfig` (or the serialized form of `getSerializedChannelConfig`); `null` when the channel has none.
 * @returns {ChannelDraft | null} A plain object; `null` for a channel the scope does not have. A config with functions reads as `source: 'custom'`.
 */
export function draftFromConfig(helios, scope, channel, config) {
  const info = channelInfo(scope, channel);
  if (!info) return null;
  if (config?.type === 'edgeEndpoints') {
    const child = config.value.both ?? config.value[edgeEnd(channel).end];
    if (child) return draftFromConfig(helios, scope, channel, child);
  }
  const base = { scope, channel };
  if (!config) {
    if (scope === 'node' && channel === 'shape') return fixedDraft(base, helios?.nodeShape?.() ?? info.fallback);
    if (scope === 'edge' && channel === 'decoration') {
      const value = helios?.edgeDecoration?.() ?? info.fallback;
      return value === 'state-bits' ? { ...base, source: 'state-flags' } : fixedDraft(base, value);
    }
    const source = unassignedSource(scope, channel);
    return source === 'fixed' ? fixedDraft(base, clone(info.fallback)) : { ...base, source };
  }
  const source = sourceOf(config, scope, channel);
  if (source === 'custom') {
    const meta = config.meta && typeof config.meta === 'object' ? config.meta : {};
    return compact({
      ...base,
      source,
      custom: compact({ name: text(meta.name), description: text(meta.description), source: text(meta.source), type: text(config.type ?? config.mode) }),
    });
  }
  if (source === 'fixed') return fixedDraft(base, clone(config.value));
  const { kind } = parseSource(source);
  if (kind === 'node' && ['nodeAttribute', 'nodeToEdge', 'passthrough'].includes(config.type ?? config.mode)) {
    return { ...base, source, method: 'passthrough', endpoints: endpointsOf(config.endpoints) };
  }
  if (!['attribute', 'visual', 'index', 'node'].includes(kind) || source === 'state-flags') return { ...base, source };
  const method = METHOD_OF_TYPE[config.type ?? config.mode];
  const meta = config.meta && typeof config.meta === 'object' ? clone(config.meta) : undefined;
  const draft = { ...base, source, method };
  if (kind === 'node') draft.endpoints = endpointsOf(config.endpoints);
  if (method === 'scale' || method === 'color-scale') {
    const color = method === 'color-scale';
    const clamp = config.clamp;
    draft.scale = compact({
      domain: clone(config.domain),
      range: color ? undefined : clone(config.range),
      palette: color ? config.colormap : undefined,
      transform: config.transformType === 'quantile' ? 'percentile' : config.transformType,
      exponent: config.transformPower,
      divergent: color && config.divergent === true ? true : undefined,
      clampMin: color && clamp != null ? (typeof clamp === 'object' ? clamp.min !== false : clamp !== false) : undefined,
      clampMax: color && clamp != null ? (typeof clamp === 'object' ? clamp.max !== false : clamp !== false) : undefined,
      alpha: color ? config.alpha : undefined,
      missing: clone(config.defaultValue),
      overrides: (config.rules ?? []).map((rule) => compact({
        condition: OVERRIDE_CONDITIONS.find((entry) => entry.op === (rule.__ui.op ?? 'eq'))?.condition ?? '=',
        match: rule.__ui.rhs,
        value: clone(rule.value),
      })),
    });
  } else if (method === 'categories') {
    const categorical = meta?.categorical && typeof meta.categorical === 'object' ? meta.categorical : null;
    const domain = Array.isArray(config.domain) ? config.domain : [];
    const range = Array.isArray(config.range) ? config.range : [];
    draft.categories = compact({
      entries: domain.map((category, index) => ({ category, value: clone(range[index]) })),
      other: clone(config.defaultValue),
      palette: categorical?.palette,
      order: categorical?.sortOrder,
      cap: categorical && 'maxCategories' in categorical ? categorical.maxCategories : undefined,
      distribute: clone(categorical?.numericRange),
      direction: categorical?.numericDirection ? DIRECTIONS[categorical.numericDirection] ?? categorical.numericDirection : undefined,
    });
    if (categorical) {
      for (const key of ['palette', 'sortOrder', 'maxCategories', 'numericRange', 'numericDirection']) delete categorical[key];
      if (!Object.keys(categorical).length) delete meta.categorical;
    }
  } else if (method === 'ranges') {
    draft.ranges = compact({ bounds: clone(config.domain ?? []), values: clone(config.range ?? []), missing: clone(config.defaultValue) });
  }
  if (meta && Object.keys(meta).length) draft.extra = { meta };
  return draft;
}

/**
 * Builds the engine config of a draft.
 *
 * The config is serializable: an override is written as the panel's rule,
 * `{ __ui: { op, rhs, out }, value }`; `applyDraft` adds the predicate the
 * engine evaluates. A field the draft does not have is not written.
 *
 * @public
 * @param {{ network?: object } | null} helios - The engine. With a network the draft's method is checked against the attribute's type; without one it is not.
 * @param {ChannelDraft} draft - The draft.
 * @returns {{ config: object | null, layout?: true } | { error: string }} `config: null, layout: true` for the node position from the layout (the engine has no position mapper then). `error` is one of `DRAFT_ERRORS`: a channel or source the scope lacks, a method the attribute does not offer, a custom config, a String attribute of nodes or edges (`categorize`: the engine reads categories only after the attribute is categorized), a category list without categories, ranges whose bounds are not increasing or whose values are not one more, a domain that is not two finite numbers, a percentile of a label from anything but the index, a value a choice channel does not have.
 */
export function configFromDraft(helios, draft) {
  const info = channelInfo(draft?.scope, draft?.channel);
  if (!info) return { error: 'channel' };
  const { scope, channel, source } = draft;
  const { kind, name } = parseSource(source);
  const color = info.kind === 'color';
  const allowed = {
    fixed: true,
    custom: true,
    layout: info.kind === 'position',
    'label-settings': scope === 'label',
    contrast: scope === 'label' && channel === 'outlineColor',
    'node-color': scope === 'label' && color,
    'state-flags': scope === 'edge' && channel === 'decoration',
    node: scope === 'edge' && channel !== 'decoration' && Boolean(name),
    visual: scope === 'node' && Boolean(NODE_VISUAL_SOURCES[name]),
    attribute: Boolean(name),
    index: true,
  };
  if (!allowed[kind]) return { error: 'source' };
  if (kind === 'custom') return { error: 'custom' };
  if (kind === 'layout') return { config: null, layout: true };
  if (kind === 'label-settings') return { config: { type: 'constant', value: null } };
  if (kind === 'contrast') return { config: { type: 'constant', value: LABEL_AUTO_CONTRAST } };
  if (kind === 'node-color') return { config: { type: 'passthrough', attributes: 'color' } };
  if (kind === 'state-flags') return { config: { type: 'passthrough', attributes: EDGE_STATE_ATTRIBUTE } };
  if (kind === 'node' && (!draft.method || draft.method === 'passthrough')) {
    return { config: { type: 'nodeAttribute', nodeAttribute: name, endpoints: endpointsOf(draft.endpoints), attributes: [`@node.${name}`] } };
  }
  if (kind === 'fixed') {
    const fixed = draft.fixed ?? {};
    let value = clone(fixed.value);
    if (channel === 'shape' && fixed.cycle) value = SHAPE_CYCLE;
    else if (scope === 'edge' && SPLIT_CHANNELS.includes(channel) && fixed.split) value = { source: clone(fixed.split.source), target: clone(fixed.split.target) };
    if (info.choices && !(channel === 'shape' && value === SHAPE_CYCLE) && !hasChoice(info, value)) return { error: 'value' };
    return { config: { type: 'constant', value } };
  }
  const attribute = kind === 'node' ? name : sourceAttributeName(source);
  const described = helios?.network ? sourceAttribute(helios.network, scope, source) : null;
  const method = draft.method;
  if (!TYPE_OF_METHOD[method]) return { error: 'method' };
  if (described && !(kind === 'node' ? nodeMethods(channel, described) : channelMethods(scope, channel, described)).includes(method)) return { error: 'method' };
  if (described?.type === 'String' && scope !== 'label') return { error: 'categorize' };
  const extra = draft.extra ?? {};
  const meta = extra.meta ? clone(extra.meta) : undefined;
  const config = { type: TYPE_OF_METHOD[method], attributes: attribute };
  if (kind === 'node') Object.assign(config, { nodeAttribute: name, endpoints: endpointsOf(draft.endpoints) });
  if (method === 'scale' || method === 'color-scale') {
    const scale = draft.scale ?? {};
    if (!finitePair(scale.domain)) return { error: 'domain' };
    if (scope === 'label' && scale.transform === 'percentile' && attribute !== '$index') return { error: 'percentile' };
    const colorScale = method === 'color-scale';
    Object.assign(config, {
      domain: [...scale.domain],
      ...(colorScale ? { colormap: scale.palette ?? DEFAULT_SCALE_PALETTE } : { range: clone(scale.range) }),
      transformType: scale.transform,
      transformPower: scale.exponent,
    });
    if (colorScale) {
      if (scale.divergent) config.divergent = true;
      if (scale.clampMin != null || scale.clampMax != null) {
        const min = scale.clampMin !== false;
        const max = scale.clampMax !== false;
        config.clamp = min === max ? min : { min, max };
      }
      config.alpha = scale.alpha;
    }
    config.defaultValue = clone(scale.missing);
    const overrides = scale.overrides ?? [];
    if (overrides.length) {
      config.rules = overrides.map((override) => {
        const op = OVERRIDE_CONDITIONS.find((entry) => entry.condition === override.condition)?.op ?? 'eq';
        return { __ui: compact({ op, rhs: override.match, out: clone(override.value) }), value: clone(override.value) };
      });
    }
    if (meta) config.meta = meta;
  } else if (method === 'categories') {
    const categories = draft.categories ?? {};
    const entries = categories.entries ?? [];
    if (!entries.length) return { error: 'categories' };
    if (info.choices && ![...entries.map((entry) => entry.value), ...(categories.other === undefined ? [] : [categories.other])].every((value) => hasChoice(info, value))) {
      return { error: 'value' };
    }
    config.domain = entries.map((entry) => entry.category);
    config.range = entries.map((entry) => clone(entry.value));
    config.defaultValue = clone(categories.other);
    const categorical = compact({
      ...(meta?.categorical ?? {}),
      palette: categories.palette,
      sortOrder: categories.order,
      maxCategories: categories.cap,
      numericRange: clone(categories.distribute),
      numericDirection: categories.direction ? (categories.direction === 'descending' ? 'desc' : 'asc') : undefined,
    });
    const nextMeta = { ...meta };
    if (Object.keys(categorical).length) nextMeta.categorical = categorical;
    if (Object.keys(nextMeta).length) config.meta = nextMeta;
  } else if (method === 'ranges') {
    const ranges = draft.ranges ?? {};
    const bounds = ranges.bounds ?? [];
    const values = ranges.values ?? [];
    const increasing = bounds.every((bound, index) => Number.isFinite(bound) && (index === 0 || bounds[index - 1] < bound));
    if (!increasing || values.length !== bounds.length + 1) return { error: 'ranges' };
    if (info.choices && ![...values, ...(ranges.missing === undefined ? [] : [ranges.missing])].every((value) => hasChoice(info, value))) return { error: 'value' };
    Object.assign(config, { domain: [...bounds], range: clone(values), defaultValue: clone(ranges.missing) });
    if (meta) config.meta = meta;
  } else if (meta) {
    config.meta = meta;
  }
  const child = compact(config);
  if (kind === 'node' && !edgeEnd(channel).end) {
    return { config: { type: 'edgeEndpoints', value: { both: child } } };
  }
  return { config: child };
}

/**
 * Writes a draft to the engine, as the 0.12 panel's Apply does: the config
 * goes to `MappersBehavior.setChannelConfig` (with the predicate of each
 * override); the layout source starts the layout, and any other source of
 * the node position stops it; after the node outline or its colour changes,
 * the renderer is told whether outlines come from attributes.
 *
 * @public
 * @param {object} helios - The engine: `helios.behavior.mappers` (or `helios.useBehavior('mappers')`) receives the config; `startLayout`, `stopLayout`, `nodeOutlineUseAttributes`, `nodeOutlineColor` and the render requests are called when present.
 * @param {ChannelDraft} draft - The draft.
 * @returns {{ applied: boolean, error?: string, layout?: true }} `applied` is `false` with an `error` from `configFromDraft`, or without one when the engine has no mappers behaviour or refused the config.
 */
export function applyDraft(helios, draft) {
  const result = configFromDraft(helios, draft);
  if (result.error) return { applied: false, error: result.error };
  const { scope, channel } = draft;
  if (scope === 'node' && channel === 'position') {
    if (result.layout) {
      helios?.startLayout?.();
      return { applied: true, layout: true };
    }
    helios?.stopLayout?.('ui:mappers');
  }
  const mappers = helios?.behavior?.mappers ?? helios?.useBehavior?.('mappers') ?? null;
  if (typeof mappers?.setChannelConfig !== 'function') return { applied: false };
  const config = result.config;
  const mapped = config.type === 'edgeEndpoints' ? config.value.both : config;
  if (mapped.rules) mapped.rules = mapped.rules.map((rule) => ({ ...rule, when: rulePredicate(rule.__ui) }));
  const { base, end } = edgeEnd(channel);
  let write = config;
  if (end) {
    const other = end === 'source' ? 'target' : 'source';
    const previous = readChannel(mappers, scope, base + (other === 'source' ? 'From' : 'To'))
      ?? { type: 'constant', value: channelInfo(scope, base).fallback };
    write = { type: 'edgeEndpoints', value: { [end]: config, [other]: previous } };
  }
  const applied = mappers.setChannelConfig(scope, base, write) === true;
  if (!applied) return { applied };
  if (scope !== 'label') helios?.scheduler?.requestGeometry?.();
  helios?.scheduler?.requestRender?.();
  helios?.requestRender?.();
  if (scope === 'node' && channel === 'outlineColor' && config.type === 'constant') helios?.nodeOutlineColor?.(config.value);
  if (scope === 'node' && (channel === 'outline' || channel === 'outlineColor')) {
    const constant = (name) => mappers.getChannelConfig?.('node', name)?.type === 'constant';
    helios?.nodeOutlineUseAttributes?.(!(constant('outline') && constant('outlineColor')));
  }
  return { applied };
}

/**
 * The predicate of an override, as the engine and the 0.12 panel evaluate
 * it (`buildMapperRulePredicate`): `eq`, `lt`, `lte`, `gt` and `gte` compare
 * a finite input with `rhs`, `nan` matches NaN and `nullish` a missing input.
 *
 * @public
 * @param {{ op?: string, rhs?: number }} spec - The rule's `__ui`.
 * @returns {(inputs: unknown) => boolean} A predicate of the rule's input (a value, an array whose first entry is the value, or an object whose first property is).
 */
export function rulePredicate(spec = {}) {
  const op = spec?.op ?? 'eq';
  const rhs = spec?.rhs != null ? Number(spec.rhs) : undefined;
  return (inputs) => {
    let raw = inputs;
    if (Array.isArray(raw) || ArrayBuffer.isView(raw)) raw = raw[0];
    else if (raw && typeof raw === 'object') raw = raw[Object.keys(raw)[0]];
    if (op === 'nullish') return raw == null;
    if (op === 'nan') return raw != null && Number.isNaN(Number(raw));
    const value = Number(raw);
    if (!Number.isFinite(value) || rhs == null) return false;
    if (op === 'eq') return value === rhs;
    if (op === 'lt') return value < rhs;
    if (op === 'lte') return value <= rhs;
    if (op === 'gt') return value > rhs;
    if (op === 'gte') return value >= rhs;
    return false;
  };
}

/**
 * The draft a new cable creates: the attribute's first method, a domain from
 * its extent, the default palette or the channel's starting range. The fixed
 * value of the draft the channel had is kept, for `disconnectDraft`.
 *
 * The extent and the categories are read in slices; the promise settles
 * after the last one.
 *
 * @public
 * @param {{ network?: object } | null} helios - The engine.
 * @param {'node' | 'edge' | 'label'} scope - The channel's scope.
 * @param {string} channel - The channel's id.
 * @param {string} source - A source id (`attribute:<name>`, `index`, `visual:<name>`, `node:<name>`), or an attribute's bare name.
 * @param {object} [options]
 * @param {AbortSignal} [options.signal] - Stops the scan; the promise then gives `null`.
 * @param {ChannelDraft} [options.from] - The channel's draft before the cable: its `fixed` is kept.
 * @param {unknown[]} [options.colors] - The colours the categories of a colour channel take, in turn (hexadecimal strings or `[r, g, b, a]`, as the engine reads them). Without them every category takes the value of the others until a palette is applied.
 * @returns {Promise<ChannelDraft | null>} `null` when the attribute cannot drive the channel or the signal aborted.
 */
export async function connectDraft(helios, scope, channel, source, { signal, from, colors } = {}) {
  const info = channelInfo(scope, channel);
  if (!info) return null;
  const id = parseSource(source).kind === 'unknown' ? `attribute:${source}` : source;
  const network = helios?.network ?? null;
  const keep = from?.fixed ? { fixed: clone(from.fixed) } : {};
  const { kind, name } = parseSource(id);
  if (kind === 'node' && scope !== 'edge') return null;
  const attribute = sourceAttribute(network, scope, id);
  const method = (kind === 'node' ? nodeMethods(channel, attribute) : channelMethods(scope, channel, attribute))[0];
  if (!method) return null;
  const draft = { scope, channel, source: id, method, ...keep };
  if (kind === 'node') draft.endpoints = 'both';
  if (method === 'scale' || method === 'color-scale') {
    const extent = await attributeExtent(network, scope, id, { signal });
    if (signal?.aborted) return null;
    const domain = extent ?? [0, 1];
    draft.scale = method === 'scale'
      ? { domain, range: [...(info.range ?? [0, 1])], transform: 'linear', exponent: 1, overrides: [] }
      : { domain, palette: DEFAULT_SCALE_PALETTE, transform: 'linear', exponent: 1, clampMin: true, clampMax: true, alpha: 1, overrides: [] };
  } else if (method === 'ranges') {
    const extent = await attributeExtent(network, scope, id, { signal });
    if (signal?.aborted) return null;
    const [low, high] = extent ?? [0, 1];
    const midpoint = low / 2 + high / 2;
    const rounded = Number(midpoint.toPrecision(7));
    const values = info.choices.slice(0, 2).map((choice) => choice.value);
    draft.ranges = { bounds: [rounded > low && rounded < high ? rounded : midpoint], values, missing: info.fallback };
  } else if (method === 'categories') {
    const found = await attributeCategories(network, kind === 'node' || scope === 'label' ? 'node' : scope, name, attribute.type, { signal });
    if (signal?.aborted || !found) return null;
    const isColor = info.kind === 'color';
    const other = isColor ? DEFAULT_CATEGORY_COLOR : clone(info.fallback);
    const count = found.length;
    const valueAt = (index) => {
      if (isColor) return colors?.length ? clone(colors[index % colors.length]) : other;
      if (info.choices) return info.choices[index % info.choices.length].value;
      const [low, high] = info.range ?? [0, 1];
      return count <= 1 ? low : low + ((high - low) * index) / (count - 1);
    };
    draft.categories = compact({
      entries: found.map((category, index) => ({ category, value: valueAt(index) })),
      other,
      palette: isColor ? DEFAULT_CATEGORY_PALETTE : undefined,
      order: 'frequency',
      cap: null,
      distribute: info.kind === 'number' ? [...(info.range ?? [0, 1])] : undefined,
      direction: info.kind === 'number' ? 'ascending' : undefined,
    });
  }
  return draft;
}

/**
 * The draft of a channel whose cable was removed: its unassigned source
 * (label settings, the layout, or a fixed value), keeping the fixed value
 * the channel had before it was connected.
 *
 * @public
 * @param {'node' | 'edge' | 'label'} scope - The channel's scope.
 * @param {string} channel - The channel's id.
 * @param {ChannelDraft} [previous] - The channel's draft: its `fixed`, if any, is kept.
 * @returns {ChannelDraft | null} `null` for a channel the scope does not have.
 */
export function disconnectDraft(scope, channel, previous) {
  const info = channelInfo(scope, channel);
  if (!info) return null;
  const source = unassignedSource(scope, channel);
  const fixed = previous?.fixed ? clone(previous.fixed) : (source === 'fixed' ? { value: clone(info.fallback) } : undefined);
  return compact({ scope, channel, source, fixed });
}

/**
 * The extent of a numeric attribute of dimension 1, read in slices, as the
 * 0.12 panel computes it: an integer type is widened to whole numbers, and a
 * single value `v` gives `[v, v + 1]`. Index uses the first and last active ids.
 *
 * @public
 * @param {object | null} network - The network.
 * @param {'node' | 'edge' | 'label'} scope - The channel's scope (labels read node attributes).
 * @param {string} source - A source id: `attribute:<name>`, `visual:<name>`, `node:<name>` or `index`.
 * @param {object} [options]
 * @param {AbortSignal} [options.signal] - Stops the scan; the promise then gives `null`.
 * @returns {Promise<[number, number] | null>} `null` for no finite value, an attribute that is not numeric of dimension 1, or an aborted scan.
 */
export async function attributeExtent(network, scope, source, { signal } = {}) {
  if (!network) return null;
  const { kind, name } = parseSource(source);
  const elements = kind === 'node' || scope !== 'edge' ? 'node' : 'edge';
  if (kind === 'index' || (kind === 'node' && name === '$index')) {
    const { start, end, count } = elementIds(network, elements);
    return count ? [start, Math.max(start + 1, end - 1)] : null;
  }
  const attribute = sourceAttribute(network, scope, source);
  if (!attribute || attribute.dimension !== 1 || !['Boolean', 'Float', 'Double', 'Integer', 'UnsignedInteger', 'BigInteger', 'UnsignedBigInteger'].includes(attribute.type)) return null;
  const internal = kind === 'visual' || (kind === 'node' && NODE_VISUAL_SOURCES[name]) || (scope !== 'edge' && NODE_VISUAL_SOURCES[name])
    ? NODE_VISUAL_SOURCES[name].internal
    : name;
  let min = Infinity;
  let max = -Infinity;
  const done = await scanValues(network, elements, internal, (value) => {
    const number = Number(value);
    if (!Number.isFinite(number)) return;
    if (number < min) min = number;
    if (number > max) max = number;
  }, signal);
  if (!done || !Number.isFinite(min) || !Number.isFinite(max)) return null;
  if (attribute.type !== 'Float' && attribute.type !== 'Double') {
    const low = Math.floor(min);
    const high = Math.ceil(max);
    return low === high ? [low, low + 1] : [low, high];
  }
  return min === max ? [min, min + 1] : [min, max];
}

/**
 * The categories of a Category or String attribute, the most frequent first
 * (ties by label): ids for a Category, texts for a String (at most
 * `CATEGORY_STRING_LIMIT`, empty and `__NA__` texts left out).
 * @param {object | null} network
 * @param {'node' | 'edge'} scope
 * @param {string} name
 * @param {string} type
 * @param {{ signal?: AbortSignal }} options
 * @returns {Promise<Array<number | string> | null>}
 */
async function attributeCategories(network, scope, name, type, { signal } = {}) {
  if (!network) return [];
  const api = scope === 'edge' ? 'Edge' : 'Node';
  const counts = new Map();
  const labels = new Map();
  if (type === 'Category') {
    // The dictionary allocates: it is read before any buffer session.
    const dictionary = network[`get${api}AttributeCategoryDictionary`]?.(name);
    for (const entry of dictionary?.entries ?? []) {
      labels.set(entry.id, String(entry.label));
      counts.set(entry.id, 0);
    }
  }
  const done = await scanValues(network, scope, name, (value) => {
    if (type === 'String' && (typeof value !== 'string' || !value || value === '__NA__')) return;
    if (type === 'String' && !counts.has(value) && counts.size >= CATEGORY_STRING_LIMIT) return;
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }, signal, type === 'String');
  if (!done) return null;
  const label = (key) => labels.get(key) ?? String(key);
  return [...counts.keys()].sort((a, b) => (counts.get(b) - counts.get(a)) || label(a).localeCompare(label(b)));
}

/**
 * Visits the value of every element, in slices of `CHANNEL_SCAN_CHUNK` in
 * one buffer session each, for `CHANNEL_SCAN_BUDGET_MS` a turn.
 * @param {object} network
 * @param {'node' | 'edge'} scope
 * @param {string} name - The stored attribute's name.
 * @param {(value: unknown) => void} visit
 * @param {AbortSignal} [signal]
 * @param {boolean} [strings] - Read texts (`getString`) instead of the view.
 * @returns {Promise<boolean>} `false` when the signal aborted.
 */
async function scanValues(network, scope, name, visit, signal, strings = false) {
  const api = scope === 'edge' ? 'Edge' : 'Node';
  // In the order of the ids: the order the network is drawn in changes between two turns when an element is selected
  // or hovered (elementIds.js).
  const ids = elementIds(network, scope);
  const count = ids.end;
  let from = ids.start;
  while (from < count) {
    if (signal?.aborted) return false;
    const deadline = performance.now() + CHANNEL_SCAN_BUDGET_MS;
    do {
      const stop = Math.min(count, from + CHANNEL_SCAN_CHUNK);
      network.withBufferAccess(() => {
        const buffer = network[`get${api}AttributeBuffer`](name);
        if (strings) { for (; from < stop; from += 1) if (ids.has(from)) visit(buffer.getString(from)); }
        else for (; from < stop; from += 1) if (ids.has(from)) visit(buffer.view[from]);
      });
    } while (from < count && performance.now() < deadline);
    if (from < count) await new Promise((resolve) => { setTimeout(resolve, 0); });
  }
  return !signal?.aborted;
}

/**
 * @param {object} base
 * @param {unknown} value
 * @returns {ChannelDraft}
 */
function fixedDraft(base, value) {
  if (base.scope === 'node' && base.channel === 'shape' && value === SHAPE_CYCLE) return { ...base, source: 'fixed', fixed: { cycle: true } };
  if (base.scope === 'edge' && SPLIT_CHANNELS.includes(base.channel) && value && typeof value === 'object' && !Array.isArray(value) && 'source' in value) {
    return { ...base, source: 'fixed', fixed: { split: { source: value.source, target: value.target } } };
  }
  return { ...base, source: 'fixed', fixed: compact({ value }) };
}

function endpointsOf(value) {
  if (value === 'source' || value === 'from') return 'source';
  if (value === 'destination' || value === 'target' || value === 'to') return 'destination';
  return 'both';
}

function hasChoice(info, value) {
  return info.choices.some((choice) => choice.value === value);
}

function finitePair(value) {
  return Array.isArray(value) && value.length === 2 && value.every((entry) => Number.isFinite(entry));
}

function text(value) {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

/**
 * A copy of a value with plain objects and arrays copied, typed arrays made
 * arrays, and functions left out.
 * @template T
 * @param {T} value
 * @returns {T}
 */
function clone(value) {
  if (Array.isArray(value) || ArrayBuffer.isView(value)) return Array.from(value, clone);
  if (!value || typeof value !== 'object') return value;
  const out = {};
  for (const [key, entry] of Object.entries(value)) if (typeof entry !== 'function') out[key] = clone(entry);
  return out;
}

/**
 * An object without its `undefined` properties.
 * @template T
 * @param {T} object
 * @returns {T}
 */
function compact(object) {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined));
}
