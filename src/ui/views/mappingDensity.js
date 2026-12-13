/**
 * The Density tab of the Mapping & style view: what it chooses among, and
 * which palette is the one the layer shows. Plain data and functions, no DOM.
 *
 * Specification: docs/ui/spec/12_views_appearance_and_output.md, section 2.5.
 */
import { isNumericType, listAttributes } from '../components/data/attributes.js';
import { paletteCatalog } from '../components/editors/palettes.js';

/** The prefix of the engine's density keys: `density.<option>`. */
export const DENSITY_PREFIX = 'density.';

/** The property that weighs every node the same, and the one that weighs it by its degree: the engine's names. */
export const DENSITY_UNIFORM = 'Uniform';
export const DENSITY_DEGREE = 'Degree';

/** The comparison that compares with nothing: the engine's name. */
export const DENSITY_NONE = 'None';

/** The resolutions offered, as shares of the canvas, with the denominator that names each (the 0.12 panel's presets). */
export const DENSITY_RESOLUTIONS = Object.freeze([
  Object.freeze([0.05, 20]),
  Object.freeze([0.1, 10]),
  Object.freeze([0.2, 5]),
  Object.freeze([0.25, 4]),
  Object.freeze([1 / 3, 3]),
  Object.freeze([0.5, 2]),
  Object.freeze([1, 1]),
]);

/**
 * The key of one density option.
 * @param {string} option - An option of `helios.density()`: `'bandwidth'`, `'colormap'`…
 * @returns {string} `density.<option>`.
 */
export function densityKey(option) {
  return `${DENSITY_PREFIX}${option}`;
}

/**
 * What can weigh a node in the density: Uniform, Degree, then the numeric
 * node attributes of dimension 1 in natural order, without the engine's own.
 * @param {object | null | undefined} network - The network, or nothing.
 * @returns {string[]} Values of the option `property` (and of `compareProperty` besides None).
 */
export function densityProperties(network) {
  const names = listAttributes(network ?? null, 'node')
    .filter((attribute) => (attribute.dimension ?? 1) === 1 && isNumericType(attribute.type))
    .map((attribute) => attribute.name)
    .filter((name) => name !== DENSITY_UNIFORM && name !== DENSITY_DEGREE)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return [DENSITY_UNIFORM, DENSITY_DEGREE, ...names];
}

/**
 * Whether a density configuration compares with a second property, and how.
 * @param {{ compareProperty?: string, comparisonMode?: string } | null | undefined} config - What `helios.density()` returns.
 * @returns {{ compared: boolean, logRatio: boolean }} `logRatio` only with a comparison.
 */
export function densityComparison(config) {
  const target = typeof config?.compareProperty === 'string' ? config.compareProperty.trim() : '';
  const compared = target !== '' && target !== DENSITY_NONE;
  return { compared, logRatio: compared && config?.comparisonMode === 'logRatio' };
}

/**
 * The option that holds the palette the Palette row edits: the log ratio
 * palette in a comparison by log ratio, the diverging palette while
 * "Diverging palettes" is on, else the sequential palette.
 * @param {{ compareProperty?: string, comparisonMode?: string } | null | undefined} config - What `helios.density()` returns.
 * @param {boolean} diverging - Whether "Diverging palettes" is on.
 * @returns {'colormap' | 'divergingColormap' | 'logRatioColormap'}
 */
export function densityPaletteOption(config, diverging) {
  if (densityComparison(config).logRatio) return 'logRatioColormap';
  return diverging ? 'divergingColormap' : 'colormap';
}

// A colormap name as the engine resolves it (`resolveColormap`): without case, without `d3:`, and with
// `cmasher:` written as the catalogue writes it, `cmasher_`.
const resolvedName = (name) => String(name ?? '').trim().toLowerCase().replace(/^d3:\s*/, '').replace(/^cmasher:\s*/, 'cmasher_');

/**
 * The palette of a registry that a colormap name of the engine names. The
 * engine accepts a name in more than one spelling (`cmasher:prinsenvlag`
 * for the palette `cmasher_prinsenvlag`); the palette is the one it resolves
 * the name to.
 * @param {import('../core/registry.js').UIRegistry | null | undefined} registry - The registry whose palettes are searched.
 * @param {string} name - A colormap name, as a density option holds it.
 * @returns {import('../components/editors/palettes.js').PaletteEntry | null} `null` when the registry has no such palette.
 */
export function findPalette(registry, name) {
  if (!registry?.palettes || typeof name !== 'string' || !name.trim()) return null;
  const entries = paletteCatalog(registry);
  const exact = entries.find((entry) => entry.key === name);
  if (exact) return exact;
  const wanted = resolvedName(name);
  return entries.find((entry) => resolvedName(entry.key) === wanted) ?? null;
}

/**
 * The colour of a palette where the density is zero: its first colour, or
 * for a diverging palette its middle one (the 0.12 panel samples a diverging
 * colormap at 0.5).
 * @param {import('../components/editors/palettes.js').PaletteEntry | null} entry - The palette.
 * @param {boolean} diverging - Whether the palette is used as a diverging one.
 * @returns {number[] | null} `[r, g, b, a]` with parts from 0 to 1, or `null` when the palette gives no colour.
 */
export function zeroColor(entry, diverging) {
  const values = typeof entry?.values === 'function' ? entry.values(diverging ? 3 : 2) : [];
  const value = diverging ? values[1] : values[0];
  if (!Array.isArray(value) || value.length < 3 || !value.slice(0, 3).every(Number.isFinite)) return null;
  return [value[0], value[1], value[2], Number.isFinite(value[3]) ? value[3] : 1];
}
