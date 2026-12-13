/**
 * Colour math for the theme checks: parsing, compositing, relative luminance
 * and the WCAG contrast ratio. Pure functions; used by the contrast test, by the
 * surface material (to keep glass readable over any canvas) and by the gallery.
 */

const NAMED = Object.freeze({
  black: [0, 0, 0, 1],
  white: [255, 255, 255, 1],
  transparent: [0, 0, 0, 0],
});

function clamp01(value) {
  return Math.min(1, Math.max(0, value));
}

function parseChannel(text) {
  const value = String(text).trim();
  if (value.endsWith('%')) return (Number.parseFloat(value) / 100) * 255;
  return Number.parseFloat(value);
}

function parseAlpha(text) {
  if (text == null) return 1;
  const value = String(text).trim();
  if (value.endsWith('%')) return clamp01(Number.parseFloat(value) / 100);
  return clamp01(Number.parseFloat(value));
}

/**
 * Parses a CSS colour written as hex, `rgb()`/`rgba()` (comma or space syntax),
 * or one of `black`, `white`, `transparent`. An array of numbers is read as
 * channels in the range 0 to 1 when every channel is at most 1, else 0 to 255.
 * @param {string | number[]} input
 * @returns {[number, number, number, number] | null} `[r, g, b, a]` with r, g, b in 0 to 255 and a in 0 to 1, or `null`.
 */
export function parseColor(input) {
  if (Array.isArray(input) || ArrayBuffer.isView(input)) {
    const values = Array.from(input, Number);
    if (values.length < 3 || values.some((value) => !Number.isFinite(value))) return null;
    const unit = values.slice(0, 3).every((value) => value <= 1);
    const scale = unit ? 255 : 1;
    return [values[0] * scale, values[1] * scale, values[2] * scale, values.length > 3 ? clamp01(values[3]) : 1];
  }
  const text = String(input ?? '').trim().toLowerCase();
  if (!text) return null;
  if (NAMED[text]) return [...NAMED[text]];
  if (text.startsWith('#')) {
    const hex = text.slice(1);
    if (!/^[0-9a-f]+$/.test(hex)) return null;
    if (hex.length === 3 || hex.length === 4) {
      const [r, g, b, a = 'f'] = hex;
      return [Number.parseInt(r + r, 16), Number.parseInt(g + g, 16), Number.parseInt(b + b, 16), Number.parseInt(a + a, 16) / 255];
    }
    if (hex.length === 6 || hex.length === 8) {
      return [
        Number.parseInt(hex.slice(0, 2), 16),
        Number.parseInt(hex.slice(2, 4), 16),
        Number.parseInt(hex.slice(4, 6), 16),
        hex.length === 8 ? Number.parseInt(hex.slice(6, 8), 16) / 255 : 1,
      ];
    }
    return null;
  }
  const match = /^rgba?\(([^)]+)\)$/.exec(text);
  if (!match) return null;
  const [channels, slashAlpha] = match[1].split('/');
  const parts = channels.split(/[\s,]+/).filter(Boolean);
  if (parts.length < 3) return null;
  const rgb = parts.slice(0, 3).map(parseChannel);
  if (rgb.some((value) => !Number.isFinite(value))) return null;
  const alpha = parseAlpha(slashAlpha ?? parts[3]);
  if (!Number.isFinite(alpha)) return null;
  return [rgb[0], rgb[1], rgb[2], alpha];
}

/**
 * Draws a colour over an opaque or translucent backdrop.
 * @param {[number, number, number, number]} top
 * @param {[number, number, number, number]} under
 * @returns {[number, number, number, number]}
 */
export function composite(top, under) {
  const alpha = top[3] + under[3] * (1 - top[3]);
  if (alpha <= 0) return [0, 0, 0, 0];
  const mix = (index) => (top[index] * top[3] + under[index] * under[3] * (1 - top[3])) / alpha;
  return [mix(0), mix(1), mix(2), alpha];
}

/**
 * Relative luminance of a colour (WCAG 2), ignoring alpha.
 * @param {[number, number, number, number] | string} color - A CSS colour, or `[r, g, b, a]` with channels in 0 to 255.
 * @returns {number} 0 for black to 1 for white.
 */
export function relativeLuminance(color) {
  const rgba = typeof color === 'string' ? parseColor(color) : color;
  if (!rgba) return 0;
  const linear = (channel) => {
    const value = clamp01(channel / 255);
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(rgba[0]) + 0.7152 * linear(rgba[1]) + 0.0722 * linear(rgba[2]);
}

/**
 * WCAG contrast ratio of a foreground over a background. A translucent
 * foreground is composited over the background first; a translucent background
 * is composited over `canvas`.
 * @param {string | number[]} foreground
 * @param {string | number[]} background
 * @param {string | number[]} [canvas='#000000'] - What lies under a translucent background.
 * @returns {number} From 1 to 21.
 */
export function contrastRatio(foreground, background, canvas = '#000000') {
  const under = parseColor(canvas) ?? [0, 0, 0, 1];
  const back = composite(parseColor(background) ?? [0, 0, 0, 1], under);
  const front = composite(parseColor(foreground) ?? [0, 0, 0, 1], back);
  const a = relativeLuminance(front);
  const b = relativeLuminance(back);
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Resolves a token of a flat token table to a literal, following
 * `var(--helios-ui-name)` references (with an optional fallback).
 * @param {Record<string, string>} tokens - Token name without the prefix, to value.
 * @param {string} name
 * @param {Record<string, string>} [overrides] - Values that win over `tokens`.
 * @returns {string | null}
 */
export function resolveTokenValue(tokens, name, overrides = {}) {
  const seen = new Set();
  const lookup = (key) => (key in overrides ? overrides[key] : tokens[key]);
  const resolve = (value) => {
    if (value == null) return null;
    return String(value).replace(/var\(\s*--helios-ui-([a-z0-9-]+)\s*(?:,\s*([^)]+))?\)/gi, (whole, key, fallback) => {
      if (seen.has(key)) return fallback ?? '';
      seen.add(key);
      const inner = resolve(lookup(key));
      seen.delete(key);
      return inner ?? fallback ?? '';
    });
  };
  return resolve(lookup(name));
}
