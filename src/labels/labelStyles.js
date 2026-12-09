import { color as parseColor } from 'd3-color';
import { LabelOutlineColor } from '../apiValues.js';
import { prefersWhiteContrast } from '../colors/contrast.js';

/** @typedef {LabelsBehaviorOptions & { mode: import('../apiValues.js').LabelMode }} LabelsBehaviorState */

/**
 * Options accepted by Helios.labels() and the labels behavior.
 * @typedef {object} LabelsBehaviorOptions
 * @property {import('../apiValues.js').LabelMode} [mode] Nodes eligible for regular labels.
 * @property {string|((node: number, network: import('helios-network').default) => unknown)|null} [source] Node attribute or callback that supplies the text.
 * @property {number} [sourceVersion] Increment after changing the output of an existing callback.
 * @property {string[]} [fallbackSources] Attribute names to try when the source has no text.
 * @property {number} [maxVisible] Maximum number of regular labels.
 * @property {number} [minScreenRadiusPx] Smallest node radius eligible for a label, in CSS pixels.
 * @property {import('../apiValues.js').LabelPreset} [stability] How readily visible labels retain their places.
 * @property {import('../apiValues.js').LabelPreset} [responsiveness] How quickly labels adapt after the view changes.
 * @property {number} [fontSizeScale] Multiplier for the base font size.
 * @property {string|number} [fontWeight] CSS font weight.
 * @property {string} [fontFamily] CSS font family.
 * @property {LabelStyleOverride|null} [hoverStyle] Style applied to a hovered label. Null clears the override.
 * @property {LabelStyleOverride|null} [selectedStyle] Style applied to selected labels.
 * @property {LabelStyleOverride|null} [highlightedStyle] Style applied to highlighted labels.
 * @property {string} [fill] Text color.
 * @property {string} [outlineColor] CSS outline color or 'auto-contrast' to choose black or white from the final text fill.
 * @property {number} [outlineWidth] Text outline width in CSS pixels.
 * @property {number} [offsetPx] Distance from the node contour in CSS pixels.
 * @property {number} [maxChars] Text length limit.
 * @property {number} [maxRows] Maximum number of text rows.
 */

/**
 * @typedef {object} LabelStyleOverride
 * @property {number|null} [fontSizeDeltaPt] Additive typographic points (1pt = 96/72 CSS px).
 * @property {number|null} [fontSizePx] Absolute CSS font size; takes precedence over the additive delta.
 * @property {number|null} [fontSizeScale] Override the original label's size scale.
 * @property {string|number|null} [fontWeight] CSS weight, e.g. 'normal', 'bold', or 600.
 * @property {'normal'|'italic'|null} [fontStyle] CSS font style.
 * @property {string|null} [fontFamily] CSS font family.
 * @property {string|null} [fill] Text color.
 * @property {string|null} [outlineColor] CSS outline color or 'auto-contrast' to follow the override's text fill.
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
    if (!Object.hasOwn(RANGES, key) && !STRINGS.has(key) && key !== 'fontWeight' && key !== 'fontStyle') continue;
    if (raw === null) { delete result[key]; continue; }
    if (key === 'fontStyle') {
      if (raw === 'normal' || raw === 'italic') result.fontStyle = raw;
    } else if (key === 'fontWeight') result[key] = normalizeLabelFontWeight(raw);
    else if (STRINGS.has(key)) {
      if (typeof raw === 'string' && raw.trim()) result[key] = raw.trim();
    } else if (Number.isFinite(Number(raw))) {
      const [min, max] = RANGES[key];
      result[key] = Math.min(max, Math.max(min, Number(raw)));
    }
  }
  return Object.freeze(result);
}

export function resolveLabelOutlineColor(outline, fill) {
  if (outline !== LabelOutlineColor.AutoContrast) return outline;
  const css = fill ?? '#f4f7ff';
  const parsed = parseColor(css);
  // A contextual CSS color (e.g. var(--ink) or currentColor) must be
  // evaluated in the element's own style context.
  if (!parsed) return `contrast-color(${css})`;
  const { r, g, b } = parsed.rgb().clamp();
  return prefersWhiteContrast(r / 255, g / 255, b / 255) ? '#ffffff' : '#000000';
}

/** Resolve exactly one state override over the original label style. */
export function resolveLabelTextStyle(config = {}, candidate = {}, mapped = null) {
  const key = candidate.labelStyleKind === 'hover' ? 'hoverStyle'
    : candidate.semanticBand === 2 ? 'selectedStyle'
      : candidate.semanticBand === 1 ? 'highlightedStyle' : null;
  const defaults = key === 'hoverStyle' ? DEFAULT_HOVER_LABEL_STYLE
    : key === 'selectedStyle' ? DEFAULT_SELECTED_LABEL_STYLE : DEFAULT_HIGHLIGHTED_LABEL_STYLE;
  const override = key ? (config[key] === undefined ? defaults : config[key]) : null;
  const style = { ...config, ...mapped, ...override };
  const baseSize = Math.max(6, (mapped?.fontSizePx ?? 12) * Math.min(8, Math.max(0.25, Number(style.fontSizeScale ?? 1))));
  return {
    fontSizePx: Math.max(6, override?.fontSizePx != null ? Number(override.fontSizePx)
      : baseSize + Number(override?.fontSizeDeltaPt ?? 0) * 96 / 72),
    fontFamily: style.fontFamily,
    fontStyle: style.fontStyle ?? 'normal',
    fontWeight: normalizeLabelFontWeight(style.fontWeight ?? 'normal'),
    fill: style.fill,
    outlineColor: resolveLabelOutlineColor(style.outlineColor, style.fill),
    outlineWidth: style.outlineWidth,
  };
}
