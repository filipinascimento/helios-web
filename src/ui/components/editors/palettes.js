/**
 * The palette catalogue: the palettes and colormaps a picker offers.
 *
 * The catalogue is the engine's, because the engine resolves a palette by its
 * key when it draws. The interface holds no palette of its own: a host gives
 * it the engine's `colormaps` export once, with `registerPalettes`.
 *
 * Specification: docs/ui/spec/10_editors.md, section 1.
 */
import { defaultRegistry } from '../../core/registry.js';
import { readColor } from '../controls/color.js';

/**
 * @typedef {object} PaletteEntry
 * @property {string} key - The key the engine knows the palette by: `'interpolateViridis'`, `'category18'`, `'CET_D1'`.
 * @property {string} label - The key without the prefixes `interpolate`, `scheme`, `CET_` and `cmasher_`.
 * @property {string} family - The group the engine lists it under: `'d3'`, `'CET'`, `'cmasher'`, `'helios'`.
 * @property {'sequential' | 'diverging' | 'categorical'} kind
 * @property {(count?: number) => string[]} colors - CSS colours, for a strip.
 * @property {(count?: number) => Array<number[] | string>} values - The same colours as a mapper configuration of the engine takes them: `[r, g, b, a]` with parts from 0 to 1.
 * @property {(name: string) => string | null} [keyOf] - Present on the entries of `registerPalettes`: the key the engine's catalogue resolves a name to, so that a nickname such as `viridis` finds `interpolateViridis`. It is the engine's own resolution (`colormaps.keyOf`), not a list kept here.
 */

const DIVERGING_KEYS = Object.freeze([
  'interpolateBrBG', 'interpolatePRGn', 'interpolatePiYG', 'interpolatePuOr', 'interpolateRdBu',
  'interpolateRdGy', 'interpolateRdYlBu', 'interpolateRdYlGn', 'interpolateSpectral',
  ...['copper', 'emergency', 'fusion', 'guppy', 'holly', 'iceburn', 'infinity', 'neutral', 'pride', 'prinsenvlag',
    'redshift', 'seasons', 'viola', 'voltage', 'waterlily', 'watermelon'].map((name) => `cmasher_${name}`),
]);

/** The key of the entry that stands for the colours the workspace uses now. */
export const CURRENT_PALETTE_KEY = 'current';

/** How many colours a strip samples. */
export const PALETTE_STRIP_COLORS = 12;

/**
 * Whether a palette runs between two hues through a neutral middle.
 * @public
 * @param {string} key
 * @returns {boolean}
 */
export function isDivergingPalette(key) {
  const text = String(key ?? '');
  return DIVERGING_KEYS.includes(text) || /^CET_D\d|(?:^|[-_:])Diverg/i.test(text);
}

/**
 * The name shown for a palette key.
 * @public
 * @param {string} key
 * @returns {string}
 */
export function paletteLabel(key) {
  return String(key ?? '').replace(/^(interpolate|scheme|CET_|cmasher_)/, '');
}

/**
 * Writes one colour as CSS. The engine gives `[r, g, b, a]` with parts from 0 to 1.
 * @param {string | number[]} color
 * @returns {string}
 */
export function paletteColorToCss(color) {
  if (typeof color === 'string') return color;
  const [r = 0, g = 0, b = 0, a = 1] = color ?? [];
  const part = (value) => Math.round(Math.min(1, Math.max(0, value)) * 255);
  return `rgb(${part(r)} ${part(g)} ${part(b)} / ${Math.min(1, Math.max(0, a))})`;
}

/**
 * One colour as the engine reads it in a mapper configuration: `[r, g, b, a]` with parts from 0 to 1. The
 * engine's own colours and hexadecimal text are read; any other text is returned as it is, since only a
 * browser can read it.
 * @public
 * @param {string | number[]} color
 * @returns {number[] | string}
 */
export function paletteColorToValue(color) {
  const read = readColor(color, 'rgb01');
  return read ? [read.r, read.g, read.b, read.a] : color;
}

/**
 * Makes the entry of one palette of the engine.
 * @public
 * @param {string} key
 * @param {{ isScheme?: boolean, scheme(count?: number): Array<string | number[]> }} descriptor - The engine's descriptor.
 * @param {string} [family]
 * @param {((name: string) => string | null) | null} [keyOf] - The engine's resolution of a name to a key (`colormaps.keyOf`), kept on the entry as `keyOf`.
 * @returns {PaletteEntry}
 */
export function paletteEntry(key, descriptor, family = '', keyOf = null) {
  return Object.freeze({
    key,
    ...(typeof keyOf === 'function' ? { keyOf } : {}),
    family,
    label: paletteLabel(key),
    kind: descriptor?.isScheme ? 'categorical' : (isDivergingPalette(key) ? 'diverging' : 'sequential'),
    colors: (count = PALETTE_STRIP_COLORS) => (descriptor?.scheme?.(count) ?? []).map(paletteColorToCss),
    values: (count = PALETTE_STRIP_COLORS) => (descriptor?.scheme?.(count) ?? []).map(paletteColorToValue),
  });
}

/**
 * Makes the entry of a fixed list of colours, such as the colours a workspace
 * uses now.
 * @public
 * @param {string} key
 * @param {string} label
 * @param {Array<string | number[]>} colors
 * @param {{ family?: string, kind?: 'sequential' | 'diverging' | 'categorical' }} [options] - `kind`: `categorical` (the default) for separate colours, `sequential` or `diverging` for the stops of a ramp.
 * @returns {PaletteEntry}
 */
export function colorListPalette(key, label, colors, { family = '', kind = 'categorical' } = {}) {
  const list = (colors ?? []).map(paletteColorToCss);
  const values = (colors ?? []).map(paletteColorToValue);
  return Object.freeze({ key, label, family, kind, colors: () => list, values: () => values.map((value) => (Array.isArray(value) ? [...value] : value)) });
}

/**
 * The entries of the engine's `colormaps` export.
 * @public
 * @param {Record<string, Record<string, object>>} colormaps - Families of descriptors, as `helios-web` exports them.
 * @returns {PaletteEntry[]}
 */
export function paletteEntries(colormaps) {
  const entries = [];
  // The engine's names: `colormaps.keyOf` resolves a nickname as a mapper configuration does.
  const keyOf = typeof colormaps?.keyOf === 'function' ? colormaps.keyOf : null;
  for (const [family, maps] of Object.entries(colormaps ?? {})) {
    for (const [key, descriptor] of Object.entries(maps ?? {})) entries.push(paletteEntry(key, descriptor, family, keyOf));
  }
  return entries;
}

/**
 * Gives the interface the engine's palettes. Call it once, with the
 * `colormaps` export of `helios-web`. Palettes that are already registered
 * under the same key are replaced. The entries also record how the engine
 * resolves a name (its nicknames: `viridis`, `d3:RdBu`, `tableau10`), so that
 * `paletteKey` finds the registered palette of a mapper configuration that
 * names a colormap by a nickname.
 *
 * @public
 * @param {Record<string, Record<string, object>>} colormaps
 * @param {import('../../core/registry.js').UIRegistry} [registry] - Default: the registry every workspace inherits from.
 * @returns {() => void} Removes them.
 * @example
 * import { colormaps } from 'helios-web';
 * import { registerPalettes } from 'helios-web/ui';
 * registerPalettes(colormaps);
 */
export function registerPalettes(colormaps, registry = defaultRegistry) {
  const removers = paletteEntries(colormaps).map((entry) => registry.palettes.set(entry.key, entry));
  return () => removers.forEach((remove) => remove());
}

/**
 * The palettes a registry knows, in the order they were registered.
 * @public
 * @param {import('../../core/registry.js').UIRegistry} [registry]
 * @returns {PaletteEntry[]}
 */
export function paletteCatalog(registry = defaultRegistry) {
  return registry.palettes.list();
}

/**
 * The registered key of a palette name: the name itself when a palette is
 * registered under it, else the key the engine resolves the name to (a
 * nickname such as `viridis` gives `interpolateViridis`) when that key is
 * registered. The engine's names come with `registerPalettes`.
 * @public
 * @param {string} name - A key or a nickname, as a mapper configuration holds it.
 * @param {import('../../core/registry.js').UIRegistry} [registry]
 * @returns {string | null} The registered key, or `null` when no registered palette has that name.
 * @example
 * paletteKey('viridis'); // 'interpolateViridis'
 */
export function paletteKey(name, registry = defaultRegistry) {
  const text = typeof name === 'string' ? name.trim() : '';
  if (!text || !registry?.palettes) return null;
  if (registry.palettes.has(text)) return text;
  const resolver = registry.palettes.list().find((entry) => typeof entry.keyOf === 'function');
  const key = resolver?.keyOf(text) ?? null;
  return key && registry.palettes.has(key) ? key : null;
}

/**
 * The key of the entry of a list that a name selects: the entry with that key,
 * else the entry the engine resolves the name to (see `paletteKey`).
 * @public
 * @param {string} name
 * @param {PaletteEntry[]} entries
 * @returns {string | null}
 */
export function paletteKeyIn(name, entries) {
  const text = typeof name === 'string' ? name.trim() : '';
  if (!text || !entries?.length) return null;
  if (entries.some((entry) => entry.key === text)) return text;
  const resolver = entries.find((entry) => typeof entry.keyOf === 'function');
  const key = resolver?.keyOf(text) ?? null;
  return key && entries.some((entry) => entry.key === key) ? key : null;
}

/**
 * The entries a picker of one kind offers: `sequential` leaves the schemes
 * out, `diverging` keeps only the diverging ones, `categorical` and `any`
 * offer all.
 * @public
 * @param {PaletteEntry[]} entries
 * @param {'any' | 'sequential' | 'diverging' | 'categorical'} [kind]
 * @returns {PaletteEntry[]}
 */
export function palettesOfKind(entries, kind = 'any') {
  if (kind === 'sequential') return entries.filter((entry) => entry.kind !== 'categorical');
  if (kind === 'diverging') return entries.filter((entry) => entry.kind === 'diverging');
  return entries.slice();
}

/**
 * The palette a channel starts with when it has none: `category18` for
 * categories, `interpolateRdBu` for a diverging scale, `interpolateViridis`
 * otherwise; when the list does not have it, the first entry.
 * @public
 * @param {'any' | 'sequential' | 'diverging' | 'categorical'} kind
 * @param {PaletteEntry[]} entries
 * @returns {string} A key, or `''` for an empty list.
 */
export function defaultPaletteKey(kind, entries) {
  const wanted = kind === 'categorical' ? 'category18' : (kind === 'diverging' ? 'interpolateRdBu' : 'interpolateViridis');
  if (entries.some((entry) => entry.key === wanted)) return wanted;
  return entries[0]?.key ?? '';
}

/**
 * Whether an entry matches a search: every word is in its label, key or
 * family, without regard to case.
 * @public
 * @param {PaletteEntry} entry
 * @param {string[]} words - In lower case.
 * @returns {boolean}
 */
export function paletteMatches(entry, words) {
  const text = `${entry.label} ${entry.key} ${entry.family ?? ''}`.toLowerCase();
  return words.every((word) => text.includes(word));
}

/**
 * The CSS background of a strip: a gradient through the colours, hard steps
 * for a scheme, one flat colour for a single colour.
 * @public
 * @param {string[]} colors
 * @param {boolean} [steps]
 * @returns {string}
 */
export function paletteBackground(colors, steps = false) {
  if (!colors?.length) return 'transparent';
  if (colors.length === 1) return colors[0];
  const stops = steps
    ? colors.map((color, index) => `${color} ${(100 * index) / colors.length}% ${(100 * (index + 1)) / colors.length}%`)
    : colors;
  return `linear-gradient(90deg, ${stops.join(', ')})`;
}
