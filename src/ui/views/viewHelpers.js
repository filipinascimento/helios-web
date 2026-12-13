/**
 * Pure helpers the 0.12 panels exported and the library's tests import:
 * the sparkline of the layout panel and the palette rules of the mappers
 * panel. Logic only, no DOM.
 *
 * Specification: docs/ui/spec/14_compatibility.md, section 9.
 */

function formatHistoryValue(value, scale = 'linear') {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  if (scale === 'log') {
    return Math.log10(Math.max(1e-6, numeric));
  }
  return numeric;
}

function resolveHistoryBound(bound) {
  const raw = typeof bound === 'function' ? bound() : bound;
  const numeric = Number(raw);
  return Number.isFinite(numeric) ? numeric : null;
}

/**
 * The SVG path of a sparkline: the samples spread over the width, scaled to
 * the height between the bounds (else between the least and the greatest
 * sample). One sample gives a single point; none gives an empty path.
 *
 * @public
 * @param {unknown[]} samples - The values, oldest first; those that are not finite numbers are skipped.
 * @param {number} width
 * @param {number} height
 * @param {'linear' | 'log'} [scale='linear'] - `'log'` draws the base-10 logarithm (values below 1e-6 count as 1e-6).
 * @param {{ min?: number | (() => number), max?: number | (() => number) } | null} [bounds] - Fixed ends of the scale, or functions that return them.
 * @returns {string} Path data: `M x y L x y …`.
 * @example
 * buildSparklinePath([1, 3, 2], 120, 24);   // 'M 0.00 24.00 L 60.00 0.00 L 120.00 12.00'
 */
export function buildSparklinePath(samples, width, height, scale = 'linear', bounds = null) {
  const values = samples
    .map((sample) => Number(sample))
    .filter((sample) => Number.isFinite(sample));
  if (!values.length) return '';

  const transformed = values
    .map((sample) => formatHistoryValue(sample, scale))
    .filter((sample) => Number.isFinite(sample));
  if (!transformed.length) return '';

  const boundMin = resolveHistoryBound(bounds?.min);
  const boundMax = resolveHistoryBound(bounds?.max);
  const min = Number.isFinite(boundMin)
    ? formatHistoryValue(boundMin, scale)
    : Math.min(...transformed);
  const max = Number.isFinite(boundMax)
    ? formatHistoryValue(boundMax, scale)
    : Math.max(...transformed);
  const span = Math.max(1e-9, max - min);
  if (transformed.length === 1) {
    const normalized = span <= 1e-9 ? 0.5 : Math.max(0, Math.min(1, (transformed[0] - min) / span));
    const y = height - (normalized * height);
    return `M 0 ${y.toFixed(2)}`;
  }
  return transformed.map((value, index) => {
    const x = (index / Math.max(1, transformed.length - 1)) * width;
    const normalized = span <= 1e-9 ? 0.5 : Math.max(0, Math.min(1, (value - min) / span));
    const y = height - (normalized * height);
    return `${index === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`;
  }).join(' ');
}

/**
 * The group a palette of the 0.12 catalogue is listed under: its source.
 * @public
 * @param {unknown} source - `'d3'`, `'cmasher'`, `'CET'`, `'helios'`…
 * @returns {string} The source, or `'other'` when it is empty.
 */
export function resolveCategoricalPaletteCatalogGroup(source) {
  const normalized = String(source ?? '').trim();
  return normalized || 'other';
}

/**
 * Whether a palette is offered for categories: every palette, or only the
 * schemes (lists of separate colours) when schemes are preferred.
 * @public
 * @param {{ isScheme?: boolean } | null | undefined} entry
 * @param {boolean} preferScheme
 * @returns {boolean}
 */
export function shouldShowCategoricalPaletteEntry(entry, preferScheme) {
  return !preferScheme || entry?.isScheme === true;
}

/**
 * The palette a categorical mapping starts with: `category18` when the list
 * has it, else its first scheme, else `category18`.
 * @public
 * @param {Array<{ key: string, isScheme?: boolean }>} [entries]
 * @returns {string}
 */
export function resolveCategoricalDefaultPalette(entries = []) {
  return entries.find((entry) => entry?.key === 'category18')?.key
    || entries.find((entry) => entry?.isScheme)?.key
    || 'category18';
}
