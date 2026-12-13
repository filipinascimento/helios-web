/**
 * Small value helpers moved from the 0.12 `utils/` folder: attribute names,
 * colour text and clamping. Logic only.
 */

/**
 * Whether an attribute name is one a user sees: a text that does not start
 * with `_` (the engine's own attributes do).
 * @public
 * @param {unknown} name
 * @returns {boolean}
 * @example
 * isPublicAttributeName('degree');      // true
 * isPublicAttributeName('_position');   // false
 */
export function isPublicAttributeName(name) {
  if (typeof name !== 'string') return false;
  if (name.startsWith('_')) return false;
  return true;
}

// `#rgb`, `#rrggbb` or `#rrggbbaa` as three numbers from 0 to 1, or null.
function hexToRgb01(value) {
  if (typeof value !== 'string') return null;
  const raw = value.trim().replace(/^#/, '');
  if (!/^[0-9a-f]{3,8}$/i.test(raw)) return null;
  const expand = (c) => `${c}${c}`;
  let r; let g; let b;
  if (raw.length === 3) {
    r = parseInt(expand(raw[0]), 16);
    g = parseInt(expand(raw[1]), 16);
    b = parseInt(expand(raw[2]), 16);
  } else if (raw.length >= 6) {
    r = parseInt(raw.slice(0, 2), 16);
    g = parseInt(raw.slice(2, 4), 16);
    b = parseInt(raw.slice(4, 6), 16);
  } else {
    return null;
  }
  if (![r, g, b].every(Number.isFinite)) return null;
  return [r / 255, g / 255, b / 255];
}

/**
 * A colour as `#rrggbbaa`: the colour of a hex text with the given opacity.
 * @public
 * @param {string} hex6 - `#rgb` or `#rrggbb` (a longer text keeps its first six digits).
 * @param {number} [alpha01=1] - The opacity, from 0 to 1.
 * @returns {string} `'#000000ff'` for a text that is not a colour.
 * @example
 * toHex8('#f80', 0.5);   // '#ff880080'
 */
export function toHex8(hex6, alpha01 = 1) {
  const rgb = hexToRgb01(hex6);
  if (!rgb) return '#000000ff';
  const a = Math.round(Math.max(0, Math.min(1, Number(alpha01))) * 255);
  const aa = a.toString(16).padStart(2, '0');
  const raw = String(hex6).trim();
  const base = raw.startsWith('#') ? raw.slice(1) : raw;
  const normalized = base.length === 3
    ? base.split('').map((c) => `${c}${c}`).join('')
    : base.slice(0, 6).padEnd(6, '0');
  return `#${normalized}${aa}`;
}

/**
 * A number within limits.
 * @public
 * @param {unknown} value
 * @param {{ min?: number | null, max?: number | null }} [limits] - Either may be left out.
 * @returns {number | null} `null` for a value that is `null`, `undefined` or not a finite number.
 * @example
 * clampNumber('12', { max: 10 });   // 10
 */
export function clampNumber(value, { min = null, max = null } = {}) {
  if (value == null) return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const clampedMin = min == null ? n : Math.max(Number(min), n);
  const clampedMax = max == null ? clampedMin : Math.min(Number(max), clampedMin);
  if (!Number.isFinite(clampedMax)) return null;
  return clampedMax;
}
