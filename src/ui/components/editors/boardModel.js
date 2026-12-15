/**
 * The pure part of the mapping board: which rows are shown, which can
 * connect, the colours of the connectors, where a cable to a row scrolled out
 * of view ends, and the bounds of the board's height.
 *
 * Specification: docs/ui/spec/10_editors.md, sections 4 and 5.
 *
 * Plain functions and data, no DOM.
 */
import { isNumericType } from '../data/attributes.js';

/** The smallest height of the lists, in pixels. */
export const BOARD_HEIGHT_MIN = 72;

/** The largest height of the lists, in pixels. */
export const BOARD_HEIGHT_MAX = 420;

/** How much ArrowUp and ArrowDown change the height on the grip, in pixels. */
export const BOARD_HEIGHT_STEP = 12;

/** The custom property of the board that holds the cable colour of the theme, for a channel without a colour of its own. */
export const BOARD_CABLE_PROPERTY = '--helios-mapping-board-cable';

/** The icon of each kind of attribute: `type-text`, `type-number`, `type-category` and `type-vector`. */
export const ATTRIBUTE_KIND_ICONS = /* @__PURE__ */ Object.freeze(/* @__PURE__ */ Object.fromEntries(/* @__PURE__ */ ['text', 'number', 'category', 'vector'].map((kind) => [kind, `type-${kind}`])));

/**
 * The kind of an attribute, as its row marks it: text, number, category or
 * vector.
 *
 * @public
 * @param {{ type?: string, dimension?: number, kind?: string }} attribute - An attribute as `listAttributes` describes it, or a host's `{ name, kind }`.
 * @returns {'text' | 'number' | 'category' | 'vector'} A `kind` the attribute gives itself wins; a String or a Javascript value is text, a Category or MultiCategory a category, a numeric type of dimension above 1 a vector, any other numeric type a number.
 */
export function attributeKind(attribute) {
  if (attribute?.kind && Object.hasOwn(ATTRIBUTE_KIND_ICONS, attribute.kind)) return attribute.kind;
  const type = attribute?.type ?? '';
  if (type === 'Category' || type === 'MultiCategory') return 'category';
  if (isNumericType(type)) return (attribute.dimension ?? 1) > 1 ? 'vector' : 'number';
  return 'text';
}

/**
 * Whether an attribute row is shown for a search: its name contains the
 * text, without regard to case or to the spaces around the text.
 *
 * @public
 * @param {string} name - The attribute's name.
 * @param {string} query - The search text.
 * @returns {boolean}
 */
export function matchesQuery(name, query) {
  const text = String(query ?? '').trim().toLowerCase();
  return !text || String(name ?? '').toLowerCase().includes(text);
}

/**
 * The colour of a channel's cable and connectors: the channel's colour
 * token, or the cable colour of the theme.
 *
 * @public
 * @param {{ colorToken?: string | null } | null} channel - A channel description.
 * @returns {string} A CSS colour written with `var()`, so that it follows the theme.
 */
export function channelColor(channel) {
  const token = channel?.colorToken;
  return token ? `var(${token}, var(${BOARD_CABLE_PROPERTY}))` : `var(${BOARD_CABLE_PROPERTY})`;
}

/**
 * The colours of the connectors. A connector has no colour of its own; a
 * connection gives its line and both of its connectors the channel's colour;
 * an attribute that feeds several visuals has the colour of each.
 *
 * @public
 * @param {{ id: string, colorToken?: string | null }[]} channels - The channels, in order.
 * @param {Record<string, string | null | undefined>} connections - Channel id to attribute name.
 * @param {(name: string) => boolean} [shown] - Whether an attribute has a row; a connection to an attribute without one gives no colour.
 * @returns {{ channels: Map<string, string>, attributes: Map<string, string[]> }} The colour of each connected channel, and the distinct colours of each connected attribute in the order of the channels.
 */
export function connectorColors(channels, connections, shown = () => true) {
  const byChannel = new Map();
  const byAttribute = new Map();
  for (const channel of channels) {
    const name = connections?.[channel.id];
    if (!name || !shown(name)) continue;
    const color = channelColor(channel);
    byChannel.set(channel.id, color);
    const list = byAttribute.get(name) ?? [];
    if (!list.includes(color)) list.push(color);
    byAttribute.set(name, list);
  }
  return { channels: byChannel, attributes: byAttribute };
}

/**
 * The fill of a connector that has several colours: a conic gradient with an
 * equal share for each.
 *
 * @public
 * @param {string[]} colors - At least two colours.
 * @returns {string} A CSS `conic-gradient(...)`.
 */
export function mixedConnector(colors) {
  const share = 100 / colors.length;
  return `conic-gradient(${colors.map((color, index) => `${color} ${index * share}% ${(index + 1) * share}%`).join(', ')})`;
}

/**
 * Which side of a list a point is beyond, for a connector of a row that is
 * scrolled out of view.
 *
 * @public
 * @param {number} y - The connector's centre.
 * @param {number} top - The top of the list.
 * @param {number} bottom - The bottom of the list.
 * @returns {'above' | 'below' | null} `null` while the connector is in view.
 */
export function clippedSide(y, top, bottom) {
  if (y < top + 2) return 'above';
  if (y > bottom - 2) return 'below';
  return null;
}

/**
 * How far into the gutter a cable to a row out of view ends, so that such
 * cables spread along the gutter by their rank.
 *
 * @public
 * @param {number} gutter - The width of the gutter between the lists.
 * @param {number} rank - The order of the cable among the cables.
 * @param {number} count - How many cables there can be (the number of channels).
 * @returns {number} Pixels from the edge of the list.
 */
export function edgeOffset(gutter, rank, count) {
  return gutter * (0.08 + (0.28 * (rank + 0.5)) / Math.max(1, count));
}

/**
 * Where the end of a cable is: at its connector, or, for a row scrolled out of
 * view, at the edge of the list.
 *
 * Side by side, the end of a row out of view lies in the gutter, beyond the
 * inner edge of its list. With the lists stacked there is no gutter: the
 * cables run down a lane at the right of the connectors of both lists, and
 * the end lies in that lane, to the right of the connector.
 *
 * @public
 * @param {{ x: number, y: number }} connector - The centre of the row's connector.
 * @param {{ top: number, bottom: number, left: number, right: number }} list - The box of the row's list.
 * @param {{ fromAttributes: boolean, gutter: number, rank: number, count: number, stacked?: boolean }} options - Which list, the width of the gutter (stacked: of the lane, from the connector to the right edge of the list), the cable's rank, the number of channels, and whether the lists are stacked.
 * @returns {{ x: number, y: number, side?: 'above' | 'below' }}
 */
export function cableEnd(connector, list, { fromAttributes, gutter, rank, count, stacked = false }) {
  const side = clippedSide(connector.y, list.top, list.bottom);
  if (!side) return { x: connector.x, y: connector.y };
  const offset = edgeOffset(gutter, rank, count);
  let x = fromAttributes ? list.right + offset : list.left - offset;
  if (stacked) x = connector.x + offset;
  return {
    side,
    x,
    y: side === 'above' ? list.top + 1.5 : list.bottom - 1.5,
  };
}

/**
 * Which end of a cable a press takes: the one nearer to the press.
 *
 * @public
 * @param {{ x: number, y: number }} point - Where the cable was pressed.
 * @param {{ x: number, y: number }} a - The attribute end.
 * @param {{ x: number, y: number }} b - The channel end.
 * @returns {'attribute' | 'channel'}
 */
export function nearerEnd(point, a, b) {
  return Math.hypot(point.x - a.x, point.y - a.y) < Math.hypot(point.x - b.x, point.y - b.y) ? 'attribute' : 'channel';
}

/**
 * A height of the lists, within the bounds.
 *
 * @public
 * @param {number} value - Pixels.
 * @returns {number} From `BOARD_HEIGHT_MIN` to `BOARD_HEIGHT_MAX`.
 */
export function clampBoardHeight(value) {
  return Math.max(BOARD_HEIGHT_MIN, Math.min(BOARD_HEIGHT_MAX, Number(value) || 0));
}

/**
 * The state of each row while one end is held (armed or dragged): the rows
 * of the other list that can take it are available, the others are
 * incompatible.
 *
 * @public
 * @param {{ attribute?: string | null, channel?: string | null }} held - The attribute or the channel that is held; both empty when nothing is.
 * @param {string[]} attributes - The attribute names.
 * @param {string[]} channels - The channel ids.
 * @param {(channel: string, attribute: string) => boolean} canConnect - Whether a cable is allowed.
 * @returns {{ attributes: Map<string, 'available' | 'incompatible'>, channels: Map<string, 'available' | 'incompatible'> }} Only the rows of the other list are in their map.
 */
export function rowStates(held, attributes, channels, canConnect) {
  const out = { attributes: new Map(), channels: new Map() };
  if (held?.attribute) {
    for (const id of channels) out.channels.set(id, canConnect(id, held.attribute) ? 'available' : 'incompatible');
  } else if (held?.channel) {
    for (const name of attributes) out.attributes.set(name, canConnect(held.channel, name) ? 'available' : 'incompatible');
  }
  return out;
}
