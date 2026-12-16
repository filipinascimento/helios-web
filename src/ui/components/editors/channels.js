/**
 * The channel model, part 1: the visual channels of nodes, edges and labels.
 *
 * Specification: docs/ui/spec/10_editors.md, section 3.1.
 *
 * Plain data and functions, no DOM. Every description is deeply frozen. The
 * channels are those `MappersBehavior` accepts (its `MAPPER_CHANNEL_ENTRIES`),
 * in the order of the specification; the values of the discrete channels are
 * the engine's (`NODE_SHAPES`, `EDGE_DECORATIONS`, `LABEL_STYLE_VALUES`).
 */
import { STRINGS_EN } from '../../core/strings.en.js';

/** The three scopes of a mapping, in the order the interface lists them. */
export const CHANNEL_SCOPES = Object.freeze(['node', 'edge', 'label']);

/**
 * The visuals of a node that a node channel can read, with the type and
 * dimension the engine stores them with (`Mapper.js`, `CHANNEL_DEFS.node`).
 * The key is the alias a mapper config names (`attributes: 'size'`); the
 * engine resolves it to the internal attribute in `internal`.
 */
export const NODE_VISUAL_SOURCES = /* @__PURE__ */ deepFreeze({
  color: { type: 'Float', dimension: 4, internal: '_helios_visuals_color' },
  size: { type: 'Float', dimension: 1, internal: '_helios_visuals_size' },
  outline: { type: 'Float', dimension: 1, internal: '_helios_visuals_outline_width' },
  outlineColor: { type: 'Float', dimension: 4, internal: '_helios_visuals_outline_color' },
  position: { type: 'Float', dimension: 3, internal: '_helios_visuals_position' },
});

/** The edge attribute whose bits 28 and 29 hold a dashed shaft and an arrow (`EDGE_STATE_ATTRIBUTE`). */
export const EDGE_STATE_ATTRIBUTE = '_helios_visuals_edge_state';

/** The constant value of the label outline colour that contrasts with the text (`LabelOutlineColor.AutoContrast`). */
export const LABEL_AUTO_CONTRAST = 'auto-contrast';

/** The constant value of a node shape that cycles the shapes by node id (`NodeShape.ById`). */
export const SHAPE_CYCLE = 'by-id';

/* @__NO_SIDE_EFFECTS__ */
const choices = (key, values) => values.map((value) => ({ value, label: STRINGS_EN[`channel.${key}.${value}`] ?? value }));

const SHAPES = choices('shape', ['circle', 'square', 'diamond', 'triangle', 'cross', 'star', 'wye']);
const DECORATIONS = choices('decoration', ['solid', 'dashed', 'arrow', 'dashed-arrow']);
const WEIGHTS = choices('weight', ['normal', 'bold', '100', '200', '300', '400', '500', '600', '700', '800', '900']);
const STYLES = choices('style', ['normal', 'italic']);

// id, kind, token suffix, starting fixed value, starting range of a scale, choices.
const ROWS = {
  node: [
    ['color', 'color', 'color', [0.9, 0.2, 1, 1]],
    ['size', 'number', 'size', 8, [1, 20]],
    ['opacity', 'number', 'opacity', 1, [0, 1]],
    ['shape', 'choice', 'shape', 'circle', null, SHAPES],
    ['outline', 'number', 'outline', 0.1, [0, 10]],
    ['outlineColor', 'color', 'outline-color', [0, 0, 0, 1]],
    ['position', 'position', 'position', [0, 0, 0]],
  ],
  edge: [
    ['color', 'color', 'color', [0.4, 0.4, 0.9, 0.5]],
    ['width', 'number', 'size', 1, [0.5, 6]],
    ['opacity', 'number', 'opacity', 1, [0, 1]],
    ['decoration', 'choice', 'decoration', 'solid', null, DECORATIONS],
  ],
  label: [
    ['color', 'color', 'color', '#ffffff'],
    ['size', 'number', 'size', 12, [10, 24]],
    ['weight', 'choice', 'weight', 'normal', null, WEIGHTS],
    ['style', 'choice', 'style', 'normal', null, STYLES],
    ['outline', 'number', 'outline', 0, [0, 4]],
    ['outlineColor', 'color', 'outline-color', '#000000'],
  ],
};

/**
 * @typedef {object} ChannelChoice
 * @property {string} value - The value the engine takes: `'circle'`, `'dashed-arrow'`, `'bold'`, `'700'`…
 * @property {string} label - Its English name (`channel.<channel>.<value>` in the string catalogue).
 */

/**
 * @typedef {object} ChannelDescription
 * @property {'node' | 'edge' | 'label'} scope - The scope of the channel.
 * @property {string} id - The channel's name in the engine: `'color'`, `'size'`, `'outlineColor'`…
 * @property {string} label - Its English name.
 * @property {string} labelKey - The key of the name in the string catalogue, for `t()`.
 * @property {'color' | 'number' | 'choice' | 'position'} kind - What its values are.
 * @property {ChannelChoice[]} [choices] - The values of a `choice` channel, in order.
 * @property {string} colorToken - The CSS custom property of its colour on the mapping board.
 * @property {unknown} fallback - The fixed value a channel starts with when nothing is known: the engine's defaults where it has them.
 * @property {[number, number]} [range] - The output range a new scale of a `number` channel starts with (the 0.12 panel's `suggestRangeForChannel`).
 */

const CHANNELS = /* @__PURE__ */ deepFreeze(/* @__PURE__ */ Object.fromEntries(/* @__PURE__ */ Object.entries(ROWS).map(([scope, rows]) => [
  scope,
  rows.map(([id, kind, token, fallback, range, list]) => ({
    scope,
    id,
    label: STRINGS_EN[`channel.${scope}.${id}`],
    labelKey: `channel.${scope}.${id}`,
    kind,
    ...(list ? { choices: list } : {}),
    colorToken: `--helios-ui-channel-${token}`,
    fallback,
    ...(range ? { range } : {}),
  })),
])));

/**
 * The channels of a scope, in the order the interface lists them.
 *
 * @public
 * @param {'node' | 'edge' | 'label'} scope - Which channels.
 * @returns {readonly ChannelDescription[]} Frozen descriptions. Empty for a scope that is none of the three.
 * @example
 * listChannels('edge').map((channel) => channel.id); // ['color', 'width', 'opacity', 'decoration']
 */
export function listChannels(scope) {
  return CHANNELS[scope] ?? Object.freeze([]);
}

/**
 * One channel.
 *
 * @public
 * @param {'node' | 'edge' | 'label'} scope - The channel's scope.
 * @param {string} channel - Its id.
 * @returns {ChannelDescription | null} `null` when the scope has no such channel.
 */
export function channelInfo(scope, channel) {
  return listChannels(scope).find((entry) => entry.id === channel)
    ?? (scope === 'edge' ? EDGE_ENDS.find((entry) => entry.id === channel) : null) ?? null;
}

const EDGE_ENDS = /* @__PURE__ */ deepFreeze(CHANNELS.edge.flatMap((entry) => {
  if (entry.id === 'decoration') return [entry];
  return ['From', 'To'].map((suffix) => {
    const id = entry.id + suffix;
    const labelKey = `channel.edge.${id}`;
    return { ...entry, id, labelKey, label: STRINGS_EN[labelKey] };
  });
}));

export function boardChannels(scope, split) {
  return scope === 'edge' && split ? EDGE_ENDS : listChannels(scope);
}

export function edgeEnd(channel) {
  const match = /^(color|width|opacity)(From|To)$/.exec(channel);
  return match ? { base: match[1], end: match[2] === 'From' ? 'source' : 'target' } : { base: channel, end: null };
}

// Read the same child in the editor, on the board and when preserving the opposite end.
export function readChannel(mappers, scope, channel) {
  const { base, end } = edgeEnd(channel);
  const config = mappers?.getChannelConfig?.(scope, base) ?? null;
  if (config?.type === 'edgeEndpoints') return config.value.both ?? config.value[end] ?? config;
  if (end && config?.type === 'constant' && config.value?.[end] != null) {
    return { type: 'constant', value: config.value[end] };
  }
  return config;
}

/**
 * The source a channel falls back to when its cable is removed: "Label
 * settings" for a label channel, "Layout" for the node position, a fixed
 * value for every other channel.
 *
 * @public
 * @param {'node' | 'edge' | 'label'} scope - The channel's scope.
 * @param {string} channel - The channel's id.
 * @returns {'label-settings' | 'layout' | 'fixed'} A source id (see `listSources`).
 */
export function unassignedSource(scope, channel) {
  if (scope === 'label') return 'label-settings';
  return scope === 'node' && channel === 'position' ? 'layout' : 'fixed';
}

/**
 * Freezes an object and everything it holds.
 * @template T
 * @param {T} value
 * @returns {T}
 */
function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const entry of Object.values(value)) deepFreeze(entry);
  }
  return value;
}
