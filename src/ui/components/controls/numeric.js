/**
 * The arithmetic shared by the slider, the number field, the value control,
 * the interval and the vector field. No DOM.
 *
 * Specification: docs/ui/spec/03_controls.md, section 16.
 */

/** The number of positions of a logarithmic slider. */
export const LOG_POSITIONS = 1000;

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

/**
 * Reads a number from a property that may be empty.
 * @param {unknown} value
 * @returns {number | undefined} `undefined` for `null`, `undefined`, `''` and anything that is not a finite number.
 */
export function optionalNumber(value) {
  if (value === null || value === undefined || value === '') return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

/**
 * Resolves the hard and the soft range of a numeric control.
 * @param {{ min?: number, max?: number, softMin?: number, softMax?: number }} limits
 * @returns {{ min: number | undefined, max: number | undefined, softMin: number | undefined, softMax: number | undefined, slider: boolean }}
 *   `slider` is `false` when no finite soft range exists.
 */
export function resolveRange({ min, max, softMin, softMax } = {}) {
  const hardMin = optionalNumber(min);
  const hardMax = optionalNumber(max);
  let low = optionalNumber(softMin) ?? hardMin;
  let high = optionalNumber(softMax) ?? hardMax;
  // The soft range never leaves the hard one.
  if (finite(low) && finite(hardMin)) low = Math.max(low, hardMin);
  if (finite(high) && finite(hardMax)) high = Math.min(high, hardMax);
  const slider = finite(low) && finite(high) && high > low;
  return { min: hardMin, max: hardMax, softMin: low, softMax: high, slider };
}

/**
 * The step of a slider that was given none.
 * @param {number} softMin
 * @param {number} softMax
 * @returns {number}
 */
export function defaultStep(softMin, softMax) {
  return (softMax - softMin) / 200;
}

/**
 * Whether a step makes the control an integer control.
 * @param {unknown} step
 * @returns {boolean}
 */
export function isInteger(step) {
  return Number.isInteger(step) && step >= 1;
}

/**
 * Limits a value to a range. Either bound may be absent.
 * @param {number} value
 * @param {number} [min]
 * @param {number} [max]
 * @returns {number}
 */
export function clamp(value, min, max) {
  let out = value;
  if (finite(max) && out > max) out = max;
  if (finite(min) && out < min) out = min;
  return out;
}

/**
 * Whether a range can use the logarithmic scale.
 * @param {{ min: number, max: number }} range
 * @returns {boolean}
 */
export function canUseLog(range) {
  return finite(range.min) && finite(range.max) && range.min > 0 && range.max > range.min;
}

/**
 * Log needs a positive range. The signed transforms accept zero and negative values.
 * @param {number} value
 * @param {string} [scale]
 * @returns {number}
 */
export function axisValue(value, scale) {
  if (scale === 'log') return Math.log10(value);
  if (scale === 'sqrt') return Math.sign(value) * Math.sqrt(Math.abs(value));
  if (scale === 'square') return value * Math.abs(value);
  if (scale === 'symlog') return Math.sign(value) * Math.log1p(Math.abs(value));
  return value;
}

/**
 * The position of a value on a track, from 0 to 1.
 * @param {number} value
 * @param {{ min: number, max: number }} range - The ends of the track.
 * @param {'linear' | 'log' | 'sqrt' | 'square' | 'symlog'} [scale='linear']
 * @returns {number}
 */
export function toPosition(value, range, scale = 'linear') {
  const { min, max } = range;
  if (!(max > min) || !finite(value)) return 0;
  if (value <= min) return 0;
  if (value >= max) return 1;
  const axis = scale === 'log' && !canUseLog(range) ? 'linear' : scale;
  const start = axisValue(min, axis);
  const span = axisValue(max, axis) - start;
  const fraction = span ? (axisValue(value, axis) - start) / span : (value - min) / (max - min);
  return Math.min(1, Math.max(0, fraction));
}

/**
 * The value at a position of a track.
 * @param {number} fraction - From 0 to 1.
 * @param {{ min: number, max: number }} range
 * @param {'linear' | 'log' | 'sqrt' | 'square' | 'symlog'} [scale='linear']
 * @returns {number}
 */
export function fromPosition(fraction, range, scale = 'linear') {
  const { min, max } = range;
  const at = Math.min(1, Math.max(0, fraction));
  if (at === 0) return min;
  if (at === 1) return max;
  if (scale === 'log' && canUseLog(range)) {
    const start = axisValue(min, scale);
    return 10 ** (start + (axisValue(max, scale) - start) * at);
  }
  if (scale === 'sqrt' || scale === 'square' || scale === 'symlog') {
    const start = axisValue(min, scale);
    const t = start + (axisValue(max, scale) - start) * at;
    if (scale === 'square') return axisValue(t, 'sqrt');
    if (scale === 'sqrt') return axisValue(t, 'square');
    return Math.sign(t) * Math.expm1(Math.abs(t));
  }
  return min + (max - min) * at;
}

/**
 * Rounds to the nearest multiple of `step` for an integer control.
 * @param {number} value
 * @param {number} step
 * @param {boolean} integer
 * @returns {number}
 */
export function snap(value, step, integer) {
  if (!integer || !finite(step) || step <= 0) return value;
  return Math.round(value / step) * step;
}

/**
 * Rounds to the nearest multiple of `step`, measured from `origin`. Used for
 * the positions of a slider, so that its values are the ones the step names.
 * @param {number} value
 * @param {number} step
 * @param {number} [origin=0]
 * @returns {number}
 */
export function snapToStep(value, step, origin = 0) {
  if (!finite(step) || step <= 0) return value;
  return origin + Math.round((value - origin) / step) * step;
}

/**
 * Removes binary noise such as 0.30000000000000004.
 * @param {number} value
 * @returns {number}
 */
export function clean(value) {
  return finite(value) ? Number(value.toPrecision(10)) : value;
}

/**
 * The value one fine step away: what Shift with an arrow key gives.
 * @param {number} value
 * @param {1 | -1} sign
 * @param {{ min?: number, max?: number, softMin?: number, softMax?: number }} range - The hard range, and the soft range a logarithmic step is measured on.
 * @param {number} step
 * @param {'linear' | 'log' | 'sqrt' | 'square' | 'symlog'} scale
 * @param {boolean} integer
 * @returns {number}
 */
export function fineStep(value, sign, range, step, scale, integer) {
  let delta;
  const track = { min: range.softMin ?? range.min, max: range.softMax ?? range.max };
  if (integer) delta = 1;
  else if (scale === 'log' && canUseLog(track)) {
    delta = Math.max(Math.abs(value), track.min) * Math.expm1(Math.log(track.max / track.min) / LOG_POSITIONS) / 10;
  } else delta = step / 10;
  return clean(clamp(value + sign * delta, range.min, range.max));
}

/**
 * The value one step away: what an arrow key gives, or ten steps with
 * `count` 10 (PageUp and PageDown).
 * @param {number} value
 * @param {number} count - Signed number of steps.
 * @param {{ min?: number, max?: number, softMin?: number, softMax?: number }} range
 * @param {number} step
 * @param {'linear' | 'log' | 'sqrt' | 'square' | 'symlog'} scale
 * @returns {number}
 */
export function coarseStep(value, count, range, step, scale) {
  const track = { min: range.softMin ?? range.min, max: range.softMax ?? range.max };
  let next;
  if (scale === 'log' && canUseLog(track)) {
    next = Math.max(value, track.min) * (track.max / track.min) ** (count / LOG_POSITIONS);
  } else {
    next = value + count * step;
  }
  return clean(clamp(next, range.min, range.max));
}

/**
 * Shows a number with a number of significant digits and no trailing zeros.
 * @param {number} value
 * @param {number} [digits=4]
 * @param {boolean} [integer=false] - Keep integer fields in ordinary notation.
 * @returns {string}
 */
export function formatNumber(value, digits = 4, integer = false) {
  if (!finite(value)) return '';
  if (value === 0) return '0';
  const precision = Math.min(21, Math.max(1, Math.round(digits) || 4));
  if (!integer && (Math.abs(value) < 0.001 || Math.abs(value) >= 1e6)) {
    return Number(value.toPrecision(precision)).toExponential().replace('e+', 'e');
  }
  // Ordinary whole numbers keep all their digits.
  if (Number.isInteger(value)) return String(value);
  const text = Number(value.toPrecision(precision));
  return String(text);
}

/**
 * Reads a number from typed text. Accepts a decimal comma and a trailing unit.
 * @param {string} text
 * @param {string} [unit] - A unit that may follow the number.
 * @returns {number | undefined} `undefined` for text that is not a number.
 */
export function parseNumber(text, unit = '') {
  let source = String(text ?? '').trim();
  if (unit && source.toLowerCase().endsWith(unit.toLowerCase())) source = source.slice(0, -unit.length).trim();
  if (source === '') return undefined;
  if (/^[-+]?\d+,\d+$/.test(source)) source = source.replace(',', '.');
  if (!/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(source)) return undefined;
  const number = Number(source);
  return Number.isFinite(number) ? number : undefined;
}

/**
 * The step an arrow key uses in a number field with no step: one unit of the
 * last digit the field shows.
 * @param {number} value
 * @param {number} [digits=4]
 * @returns {number}
 */
export function lastDigitStep(value, digits = 4) {
  const text = formatNumber(value, digits);
  const [mantissa, exponent = '0'] = text.split('e');
  const decimals = mantissa.split('.')[1]?.length ?? 0;
  return 10 ** (Number(exponent) - decimals);
}
