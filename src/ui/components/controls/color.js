/**
 * Conversions between the colour forms a colour field stores. No DOM.
 *
 * Specification: docs/ui/spec/03_controls.md, section 13.
 */

/** @typedef {'hex' | 'rgb01' | 'rgb255'} ColorFormat */

const clamp01 = (value) => Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
const byte = (value) => Math.round(clamp01(value) * 255);
const pair = (value) => byte(value).toString(16).padStart(2, '0');

/**
 * Reads a colour in any of the three forms.
 * @param {unknown} value - `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, or an array of three or four numbers.
 * @param {ColorFormat} [format='hex'] - How to read an array: `'rgb255'` uses 0 to 255 for the colour channels, anything else 0 to 1. Alpha is always 0 to 1.
 * @returns {{ r: number, g: number, b: number, a: number, hasAlpha: boolean } | null} Channels from 0 to 1, or `null` for a value that is not a colour.
 */
export function readColor(value, format = 'hex') {
  if (typeof value === 'string') {
    const text = value.trim();
    const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])([0-9a-f])?$/i.exec(text);
    if (short) {
      const [r, g, b, a] = short.slice(1).map((digit) => (digit === undefined ? undefined : parseInt(digit + digit, 16) / 255));
      return { r, g, b, a: a ?? 1, hasAlpha: a !== undefined };
    }
    const long = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})?$/i.exec(text);
    if (!long) return null;
    const [r, g, b, a] = long.slice(1).map((digits) => (digits === undefined ? undefined : parseInt(digits, 16) / 255));
    return { r, g, b, a: a ?? 1, hasAlpha: a !== undefined };
  }
  if (Array.isArray(value) || ArrayBuffer.isView(value)) {
    if (value.length < 3) return null;
    const scale = format === 'rgb255' ? 255 : 1;
    const channels = [value[0], value[1], value[2]].map((channel) => clamp01(Number(channel) / scale));
    const hasAlpha = value.length >= 4;
    return { r: channels[0], g: channels[1], b: channels[2], a: hasAlpha ? clamp01(Number(value[3])) : 1, hasAlpha };
  }
  return null;
}

/**
 * Writes a colour in one of the three forms. An array is always a new array.
 * @param {{ r: number, g: number, b: number, a?: number }} color - Channels from 0 to 1.
 * @param {ColorFormat} format
 * @param {boolean} [withAlpha=false]
 * @returns {string | number[]}
 */
export function writeColor(color, format, withAlpha = false) {
  const alpha = clamp01(color.a ?? 1);
  if (format === 'rgb01') {
    const out = [clamp01(color.r), clamp01(color.g), clamp01(color.b)];
    if (withAlpha) out.push(alpha);
    return out;
  }
  if (format === 'rgb255') {
    const out = [byte(color.r), byte(color.g), byte(color.b)];
    if (withAlpha) out.push(alpha);
    return out;
  }
  return `#${pair(color.r)}${pair(color.g)}${pair(color.b)}${withAlpha ? pair(alpha) : ''}`;
}

/**
 * The `#rrggbb` text of a colour, without alpha: what a native colour input takes.
 * @param {{ r: number, g: number, b: number }} color
 * @returns {string}
 */
export function colorToHex(color) {
  return `#${pair(color.r)}${pair(color.g)}${pair(color.b)}`;
}

/**
 * Whether two colours are the same to within half a step of an 8-bit
 * channel, so that a conversion to hexadecimal and back changes nothing.
 * @param {unknown} a
 * @param {unknown} b
 * @param {ColorFormat} [format='hex']
 * @returns {boolean}
 */
export function colorsEqual(a, b, format = 'hex') {
  const first = readColor(a, format);
  const second = readColor(b, format);
  if (!first || !second) return first === second && Object.is(a, b);
  const tolerance = 0.5 / 255 + 1e-12;
  return Math.abs(first.r - second.r) <= tolerance
    && Math.abs(first.g - second.g) <= tolerance
    && Math.abs(first.b - second.b) <= tolerance
    && Math.abs(first.a - second.a) <= tolerance;
}
