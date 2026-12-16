/**
 * The channel model, part 2: the sources a channel takes its value from, and
 * the methods by which an attribute can drive it.
 *
 * Specification: docs/ui/spec/10_editors.md, sections 3.2 and 3.3.
 *
 * Plain functions, no DOM. A source has a string id:
 *
 * | Id | Source | Engine config |
 * | --- | --- | --- |
 * | `fixed` | a fixed value | `type: 'constant'` |
 * | `attribute:<name>` | an attribute of the scope (node attributes for labels) | by method |
 * | `index` | the element's index | an attribute named `$index` |
 * | `visual:<name>` | a visual of the node (`color`, `size`, `outline`, `outlineColor`, `position`) | the alias as attribute |
 * | `node:<name>` | a node attribute read at the ends of an edge | `nodeAttribute` or a child of `edgeEndpoints` |
 * | `separate` | two independent ends in the compact view | `edgeEndpoints` |
 * | `layout` | the layout (node position) | no position mapper; the layout runs |
 * | `state-flags` | the dash and arrow bits of the edge state (edge decoration) | `type: 'passthrough'` of `EDGE_STATE_ATTRIBUTE` |
 * | `label-settings` | the label settings (label channels) | `type: 'constant'`, `value: null` |
 * | `node-color` | the node's colour (label colours) | `type: 'passthrough'` of `color` |
 * | `contrast` | black or white against the text (label outline colour) | `type: 'constant'`, `value: 'auto-contrast'` |
 * | `custom` | a config that holds functions | shown, not editable |
 */
import { STRINGS_EN } from '../../core/strings.en.js';
import { describeAttribute, isNumericType, listAttributes } from '../data/attributes.js';
import { channelInfo, EDGE_STATE_ATTRIBUTE, LABEL_AUTO_CONTRAST, NODE_VISUAL_SOURCES } from './channels.js';

/* @__NO_SIDE_EFFECTS__ */
const method = (id, engineType) => ({ id, engineType, label: STRINGS_EN[`channel.method.${id}`], labelKey: `channel.method.${id}` });

/**
 * The methods by which an attribute drives a channel, and the engine type
 * each writes (`MapperType`).
 *
 * @type {readonly { id: 'scale' | 'color-scale' | 'categories' | 'ranges' | 'passthrough', engineType: string, label: string, labelKey: string }[]}
 */
export const MAPPING_METHODS = Object.freeze(/* @__PURE__ */ [
  method('scale', 'linear'),
  method('color-scale', 'colormap'),
  method('categories', 'categorical'),
  method('ranges', 'threshold'),
  method('passthrough', 'passthrough'),
].map(Object.freeze));

/** The engine types that are not an attribute method: the types of the special sources. */
const SPECIAL_SOURCES = Object.freeze(['fixed', 'index', 'layout', 'state-flags', 'label-settings', 'node-color', 'contrast', 'custom', 'separate']);

/** The description of the index source: an Integer of dimension 1. */
const INDEX_SOURCE = Object.freeze({ name: '$index', type: 'Integer', dimension: 1, index: true });

/**
 * @typedef {object} SourceAttribute
 * @property {string} [name] - The attribute's name, as the engine config names it (`'$index'` for the index, the alias for a visual).
 * @property {string} type - The name of its type: `'Float'`, `'Category'`, `'String'`…
 * @property {number} dimension - How many components a value has.
 * @property {boolean} [index] - `true` for the index source.
 */

/**
 * How an attribute can drive a channel; an empty list means that a cable
 * between them is not allowed.
 *
 * Follows the mockup's `types` (style-views.js lines 121 to 148): position
 * takes a numeric attribute of dimension 3 as passthrough; a String or
 * Category of dimension 1 drives any other channel by categories; shape and
 * decoration take ranges of a numeric attribute of dimension 1 (not of a
 * Boolean, and not of the index), and decoration also its passthrough;
 * weight and style take nothing numeric; a colour channel takes a colour
 * scale of a numeric attribute of dimension 1 and the passthrough of
 * dimension 3 or 4 (nodes, labels) or 4 or 8 (edges); a number channel takes
 * a scale and the passthrough of dimension 1, and on edges the passthrough of
 * dimension 2 (one value per end).
 *
 * A String attribute is offered for categories, but node and edge mappers
 * of the engine read only its stored numbers: `configFromDraft` refuses it
 * (`categorize`) until the attribute is categorized. Labels read strings.
 *
 * @public
 * @param {'node' | 'edge' | 'label'} scope - The channel's scope.
 * @param {string} channel - The channel's id.
 * @param {SourceAttribute | 'index' | null} attribute - The attribute, as `listAttributes` describes it, or `'index'`.
 * @returns {Array<'scale' | 'color-scale' | 'categories' | 'ranges' | 'passthrough'>} The methods, the preferred first.
 */
export function channelMethods(scope, channel, attribute) {
  const info = channelInfo(scope, channel);
  const source = attribute === 'index' ? INDEX_SOURCE : attribute;
  if (!info || !source) return [];
  const type = source.type;
  const dimension = source.dimension ?? 1;
  const numeric = isNumericType(type);
  if (info.kind === 'position') return numeric && dimension === 3 ? ['passthrough'] : [];
  if ((type === 'String' || type === 'Category') && dimension === 1) return ['categories'];
  if (!numeric) return [];
  if (channel === 'shape' || channel === 'decoration') {
    if (dimension !== 1 || source.index) return [];
    return [...(type !== 'Boolean' ? ['ranges'] : []), ...(channel === 'decoration' ? ['passthrough'] : [])];
  }
  if (info.kind === 'choice') return [];
  const color = info.kind === 'color';
  const direct = color
    ? (scope === 'edge' ? [4, 8] : [3, 4]).includes(dimension)
    : dimension === 1 || (scope === 'edge' && dimension === 2);
  return [...(dimension === 1 ? [color ? 'color-scale' : 'scale'] : []), ...(direct ? ['passthrough'] : [])];
}

/**
 * The mapper source id of a board row, including the virtual index.
 * @param {string} name - The name on the board.
 * @returns {string} The source id for a channel draft.
 */
export function boardSourceId(name) {
  if (name.startsWith('@node.')) return `node:${name.slice(6)}`;
  return name === '$index' ? 'index' : `attribute:${name}`;
}

export function nodeMethods(channel, attribute) {
  const info = channelInfo('edge', channel);
  if (!info || !attribute || channel === 'decoration') return [];
  if (attribute.type === 'Float') {
    if (info.kind === 'color' && attribute.dimension === 4) return ['passthrough'];
    if (info.kind === 'number' && attribute.dimension === 1) return ['passthrough', 'scale'];
  }
  if (attribute.dimension !== 1) return [];
  return channelMethods('edge', channel, attribute).filter((id) => id !== 'passthrough');
}

/**
 * Splits a source id.
 *
 * @public
 * @param {string} source - A source id.
 * @returns {{ kind: string, name?: string }} `kind` is the id itself for a special source, or `'attribute'`, `'visual'` or `'node'` with the `name` after the colon. An id of no known form gives `{ kind: 'unknown' }`.
 */
export function parseSource(source) {
  const text = String(source ?? '');
  if (SPECIAL_SOURCES.includes(text)) return { kind: text };
  const match = /^(attribute|visual|node):(.+)$/.exec(text);
  return match ? { kind: match[1], name: match[2] } : { kind: 'unknown' };
}

/**
 * The attribute behind a source, as `channelMethods` takes it.
 *
 * @public
 * @param {object | null} network - The network (`helios.network`), for `attribute:` and `node:` sources.
 * @param {'node' | 'edge' | 'label'} scope - The scope of the channel.
 * @param {string} source - A source id.
 * @returns {SourceAttribute | null} `null` for a source that is no attribute, or an attribute the network lacks.
 */
export function sourceAttribute(network, scope, source) {
  const { kind, name } = parseSource(source);
  if (kind === 'index') return INDEX_SOURCE;
  if (kind === 'visual') return NODE_VISUAL_SOURCES[name] ? { name, ...NODE_VISUAL_SOURCES[name] } : null;
  if (kind === 'node') return name === '$index' ? INDEX_SOURCE : describe(network, 'node', name);
  if (kind === 'attribute') return describe(network, scope === 'label' ? 'node' : scope, name);
  return null;
}

/**
 * The engine config's attribute name for a source of an attribute.
 *
 * @public
 * @param {string} source - A source id.
 * @returns {string | null} `'$index'`, the attribute's or the visual's name, or `null` for any other source.
 */
export function sourceAttributeName(source) {
  const { kind, name } = parseSource(source);
  if (kind === 'index') return '$index';
  return kind === 'attribute' || kind === 'visual' ? name : null;
}

/**
 * @typedef {object} SourceDescription
 * @property {string} id - The source id.
 * @property {string} label - Its English name.
 * @property {string} labelKey - The key of the name in the string catalogue (`channel.source.<id>`), or of its pattern for an attribute of the nodes (`channel.source.node`, parameter `name`); an attribute's name is its own label.
 * @property {'special' | 'attribute' | 'visual' | 'node'} group - What it is.
 * @property {string[]} methods - The methods it offers for the channel (empty for a special source).
 */

/**
 * The sources a channel can take its value from, in the order of the mockup
 * (style-views.js lines 224 to 245): "Layout" for position, "Label settings"
 * for labels, then "Fixed value", the index and the attributes (with the
 * node visuals, for node channels) that have a method, "Edge state flags",
 * "Node color" and "Contrast with text", and last the node attributes
 * an edge channel can read at its ends.
 *
 * @public
 * @param {{ network?: object } | null} helios - The engine; its network gives the attributes. Without one only the special sources are listed.
 * @param {'node' | 'edge' | 'label'} scope - The scope of the channel.
 * @param {string} channel - The channel's id.
 * @param {object} [options]
 * @param {boolean} [options.internal=false] - Include compatible underscore-prefixed attributes of the board's scope.
 * @returns {SourceDescription[]} Empty for a channel the scope does not have.
 */
export function listSources(helios, scope, channel, { internal = false } = {}) {
  const info = channelInfo(scope, channel);
  if (!info) return [];
  const network = helios?.network ?? null;
  const attributeScope = scope === 'label' ? 'node' : scope;
  const names = listAttributes(network, attributeScope, { internal }).map((entry) => entry.name);
  const local = scope === 'node' ? [...new Set([...names, ...Object.keys(NODE_VISUAL_SOURCES)])] : names;
  const out = [];
  const special = (id) => out.push({ id, label: STRINGS_EN[`channel.source.${id}`], labelKey: `channel.source.${id}`, group: 'special', methods: [] });
  if (scope === 'label') special('label-settings');
  if (info.kind === 'position') special('layout');
  special('fixed');
  for (const name of ['$index', ...local]) {
    const id = name === '$index' ? 'index'
      : (scope === 'node' && NODE_VISUAL_SOURCES[name] ? `visual:${name}` : `attribute:${name}`);
    const methods = channelMethods(scope, channel, sourceAttribute(network, scope, id));
    if (!methods.length) continue;
    if (id === 'index') out.push({ id, label: STRINGS_EN['channel.source.index'], labelKey: 'channel.source.index', group: 'special', methods });
    else out.push({ id, label: name, labelKey: '', group: id.startsWith('visual:') ? 'visual' : 'attribute', methods });
  }
  if (channel === 'decoration') special('state-flags');
  if (scope === 'label' && info.kind === 'color') special('node-color');
  if (scope === 'label' && channel === 'outlineColor') special('contrast');
  if (scope === 'edge' && channel !== 'decoration') {
    const nodeNames = [...new Set([...listAttributes(network, 'node', { internal }).map((entry) => entry.name), ...Object.keys(NODE_VISUAL_SOURCES)])];
    if (internal) nodeNames.unshift('$index');
    for (const name of nodeNames) {
      const attribute = sourceAttribute(network, scope, `node:${name}`);
      const methods = nodeMethods(channel, attribute);
      if (!methods.length) continue;
      out.push({
        id: `node:${name}`,
        label: STRINGS_EN['channel.source.node'].replace('{name}', name === '$index' ? STRINGS_EN['channel.source.index'] : name),
        labelKey: 'channel.source.node',
        group: 'node',
        methods,
      });
    }
  }
  return out;
}

/**
 * The source of an engine config, for the board.
 *
 * @public
 * @param {object | null} config - A channel config, as `MappersBehavior.getChannelConfig` or `getSerializedChannelConfig` gives it; `null` when the channel has none.
 * @param {'node' | 'edge' | 'label'} [scope='node'] - The channel's scope: it tells a node visual from the node colour of a label.
 * @param {string} [channel=''] - The channel's id.
 * @returns {string} A source id (see the table at the top of this file).
 */
export function sourceOf(config, scope = 'node', channel = '') {
  const kind = channelInfo(scope, channel)?.kind;
  if (!config) {
    if (scope === 'label') return 'label-settings';
    return kind === 'position' ? 'layout' : 'fixed';
  }
  if (config.type === 'edgeEndpoints') return config.value.both ? sourceOf(config.value.both, scope, channel) : 'separate';
  if (!isEditableConfig(config)) return 'custom';
  if (scope === 'edge' && config.nodeAttribute) return `node:${nodeAttributeOf(config)}`;
  const type = config.type ?? config.mode;
  if (type === 'layout') return 'layout';
  if (type === 'constant') {
    if (scope === 'label' && config.value == null) return 'label-settings';
    if (scope === 'label' && channel === 'outlineColor' && config.value === LABEL_AUTO_CONTRAST) return 'contrast';
    return 'fixed';
  }
  if (type === 'nodeAttribute' || type === 'nodeToEdge') return `node:${nodeAttributeOf(config) || (kind === 'color' ? 'color' : 'size')}`;
  const name = singleAttribute(config);
  if (type === 'passthrough' && channel === 'decoration' && (name == null || name === EDGE_STATE_ATTRIBUTE)) return 'state-flags';
  if (name === '$index') return 'index';
  if (scope === 'edge' && /^@nodes?\./.test(name)) return `node:${name.replace(/^@nodes?\./, '')}`;
  if (scope === 'label' && name === 'color' && type === 'passthrough' && kind === 'color') return 'node-color';
  if (scope === 'node' && NODE_VISUAL_SOURCES[name]) return `visual:${name}`;
  return `attribute:${name}`;
}

/**
 * Whether the editor can read and write a config: it has a known type, at
 * most one source attribute, a named colormap, no function of its own (a
 * `transform` the engine built from `transformType` and the predicate of a
 * rule the panel described in `__ui` do not count), and rules only on a
 * scale or a colour scale.
 *
 * @public
 * @param {object | null} config - A channel config.
 * @returns {boolean} `false` for a config the editor must show as custom and never write back.
 */
export function isEditableConfig(config) {
  if (!config || typeof config !== 'object') return false;
  const type = config.type ?? config.mode;
  if (config.unsupported === true || config.serializable === false) return false;
  if (typeof config.scale === 'function') return false;
  if (typeof config.transform === 'function' && !config.transformType) return false;
  const rules = Array.isArray(config.rules) ? config.rules : [];
  if (rules.some((rule) => !rule?.__ui || typeof rule.__ui !== 'object' || rule.value === undefined || rule.unsupported)) return false;
  if (rules.length && type !== 'linear' && type !== 'colormap') return false;
  if (['layout', 'constant', 'nodeAttribute', 'nodeToEdge'].includes(type)) return true;
  const attributes = config.attributes ?? config.from;
  const list = Array.isArray(attributes) ? attributes : (attributes == null ? [] : [attributes]);
  if (list.length > 1 || list.some((entry) => typeof entry !== 'string')) return false;
  if (type === 'colormap') return typeof config.colormap === 'string' && list.length === 1;
  if (type === 'passthrough') return true;
  return ['linear', 'categorical', 'threshold'].includes(type) && list.length === 1;
}

/**
 * The one attribute a config reads.
 * @param {object} config
 * @returns {string | undefined}
 */
function singleAttribute(config) {
  const attributes = config.attributes ?? config.from;
  return Array.isArray(attributes) ? attributes[0] : (attributes ?? undefined);
}

/**
 * The node attribute an edge config of type `nodeAttribute` or `nodeToEdge` reads.
 * @param {object} config
 * @returns {string}
 */
export function nodeAttributeOf(config) {
  if (typeof config.nodeAttribute === 'string' && config.nodeAttribute) return config.nodeAttribute;
  return String(singleAttribute(config) ?? '').replace(/^@nodes?\./, '');
}

/**
 * @param {object | null} network
 * @param {'node' | 'edge'} scope
 * @param {string} name
 * @returns {SourceAttribute | null}
 */
function describe(network, scope, name) {
  // The engine resolves these names to the node's visuals before any attribute (`VISUAL_ATTRIBUTE_MAP`).
  if (scope === 'node' && NODE_VISUAL_SOURCES[name]) return { name, ...NODE_VISUAL_SOURCES[name] };
  return describeAttribute(network, scope, name);
}
