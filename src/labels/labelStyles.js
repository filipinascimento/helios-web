/**
 * @typedef {object} LabelStyleOverride
 * @property {number|null} [fontSizeDeltaPt] Additive typographic points (1pt = 96/72 CSS px).
 * @property {number|null} [fontSizePx] Absolute CSS font size; takes precedence over the additive delta.
 * @property {number|null} [fontSizeScale] Override the original label's size scale.
 * @property {string|number|null} [fontWeight] CSS weight, e.g. 'normal', 'bold', or 600.
 * @property {string|null} [fontFamily] CSS font family.
 * @property {string|null} [fill] Text color.
 * @property {string|null} [outlineColor] Text outline color.
 * @property {number|null} [outlineWidth] Outline width in CSS pixels.
 */

export const DEFAULT_HOVER_LABEL_STYLE = Object.freeze({ fontSizeDeltaPt: 2, fontWeight: 'bold' });
export const DEFAULT_SELECTED_LABEL_STYLE = Object.freeze({ fontSizeDeltaPt: 2, fontWeight: 'bold' });
export const DEFAULT_HIGHLIGHTED_LABEL_STYLE = Object.freeze({ fontWeight: 'bold' });

const RANGES = { fontSizeDeltaPt: [-72, 72], fontSizePx: [6, 256], fontSizeScale: [0.25, 8], outlineWidth: [0, 32] };
const STRINGS = new Set(['fontFamily', 'fill', 'outlineColor']);

export function normalizeLabelFontWeight(value) {
  if (['normal', 'bold', 'bolder', 'lighter'].includes(value)) return value;
  const number = Number(value);
  return Number.isFinite(number) && number >= 1 && number <= 1000 ? String(number) : 'normal';
}

export function normalizeLabelStyle(value, previous = null) {
  if (value === null) return null;
  const result = { ...(previous ?? {}) };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return Object.freeze(result);
  for (const [key, raw] of Object.entries(value)) {
    if (!Object.hasOwn(RANGES, key) && !STRINGS.has(key) && key !== 'fontWeight') continue;
    if (raw === null) { delete result[key]; continue; }
    if (key === 'fontWeight') result[key] = normalizeLabelFontWeight(raw);
    else if (STRINGS.has(key)) {
      if (typeof raw === 'string' && raw.trim()) result[key] = raw.trim();
    } else if (Number.isFinite(Number(raw))) {
      const [min, max] = RANGES[key];
      result[key] = Math.min(max, Math.max(min, Number(raw)));
    }
  }
  return Object.freeze(result);
}

/** Resolve exactly one state override over the original label style. */
export function resolveLabelTextStyle(config = {}, candidate = {}) {
  const key = candidate.labelStyleKind === 'hover' ? 'hoverStyle'
    : candidate.semanticBand === 2 ? 'selectedStyle'
      : candidate.semanticBand === 1 ? 'highlightedStyle' : null;
  const defaults = key === 'hoverStyle' ? DEFAULT_HOVER_LABEL_STYLE
    : key === 'selectedStyle' ? DEFAULT_SELECTED_LABEL_STYLE : DEFAULT_HIGHLIGHTED_LABEL_STYLE;
  const override = key ? (config[key] === undefined ? defaults : config[key]) : null;
  const style = { ...config, ...(override ?? {}) };
  const baseSize = Math.max(6, 12 * Math.min(8, Math.max(0.25, Number(style.fontSizeScale ?? 1))));
  return {
    fontSizePx: Math.max(6, override?.fontSizePx != null ? Number(override.fontSizePx)
      : baseSize + Number(override?.fontSizeDeltaPt ?? 0) * 96 / 72),
    fontFamily: style.fontFamily,
    fontWeight: normalizeLabelFontWeight(style.fontWeight ?? 'normal'),
    fill: style.fill,
    outlineColor: style.outlineColor,
    outlineWidth: style.outlineWidth,
  };
}
