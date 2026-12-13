/**
 * The numbers of the charts: the values beside a chart and the labels of its
 * axes.
 *
 * Specification: docs/ui/spec/09_data_and_charts.md, rule 10.1.4.
 */
import { resolveString } from '../../core/strings.js';
import { STRINGS_EN } from '../../core/strings.en.js';

/**
 * A number with four significant digits, in the format of the reader's locale:
 * the values a chart gives as text and the numbers of a stat list.
 *
 * @public
 * @param {unknown} value - The number. Anything that is not a finite number is shown as missing.
 * @param {object} [options]
 * @param {string} [options.missing] - The text of a missing value. Default: the string `value.missing` of the English catalogue ("—").
 * @returns {string} For example `"1,235"` for 1234.5 and `"0.3333"` for 1/3 in English.
 * @example
 * formatNumber(1234.5);                     // "1,235"
 * formatNumber(Number.NaN, { missing: '' }); // ""
 */
export function formatNumber(value, { missing } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return missing ?? resolveString(STRINGS_EN, 'value.missing');
  return Number(value.toPrecision(4)).toLocaleString(undefined, { maximumSignificantDigits: 4 });
}

/**
 * The label of an axis: three significant digits, or an exponent form below
 * 0.001 and from 10,000 (`1e-4`, `2.5e+5`). Zero is `"0"`.
 *
 * @public
 * @param {number} value - The value at the tick.
 * @returns {string} The label; an empty string for a value that is not a finite number.
 * @example
 * formatTick(0.123456); // "0.123"
 * formatTick(250000);   // "2.5e+5"
 * formatTick(0.0001);   // "1e-4"
 */
export function formatTick(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '';
  const size = Math.abs(value);
  return size && (size < 0.001 || size >= 10000)
    ? value.toExponential(1).replace('.0e', 'e')
    : String(Number(value.toPrecision(3)));
}
