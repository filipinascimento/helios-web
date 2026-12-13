/**
 * Option lists: of a settings entry (`ui.options`), and of the mode switch,
 * the segmented control, the select and the check list. No DOM.
 */

/**
 * @typedef {object} ControlOption
 * @property {unknown} value
 * @property {string} label
 * @property {string} [icon]
 * @property {string} [hint]
 * @property {string} [ariaLabel] - The accessible name of the option, where it must say more than the label: "Auto labels" for a segment that reads "Auto". It contains the label. Used by the segmented control.
 * @property {boolean} [disabled]
 * @property {string} [group]
 */

/**
 * Brings the forms an option list may take to one: `[value, label]` pairs,
 * `{ value, label }` objects and plain values.
 * @param {unknown} options
 * @returns {ControlOption[]}
 */
export function normalizeOptions(options) {
  if (!Array.isArray(options)) return [];
  return options.map((option) => {
    if (Array.isArray(option)) return { value: option[0], label: String(option[1] ?? option[0]) };
    if (option && typeof option === 'object') {
      const { value, label, ...rest } = option;
      return { ...rest, value, label: String(label ?? value) };
    }
    return { value: option, label: String(option) };
  });
}

/**
 * The index of the option that holds a value. Values are compared as they
 * are, then as text, so that the number 4 finds the option `'4'` and back.
 * @param {ControlOption[]} options
 * @param {unknown} value
 * @returns {number} -1 when no option holds the value.
 */
export function optionIndex(options, value) {
  let index = options.findIndex((option) => Object.is(option.value, value));
  if (index < 0 && value !== null && value !== undefined) {
    const text = String(value);
    index = options.findIndex((option) => String(option.value) === text);
  }
  return index;
}

/**
 * Orders a set of checked values as the options are ordered.
 * @param {ControlOption[]} options
 * @param {unknown[]} values
 * @returns {unknown[]}
 */
export function orderByOptions(options, values) {
  const list = Array.isArray(values) ? values : [];
  return options.filter((option) => optionIndex(list.map((value) => ({ value })), option.value) >= 0).map((option) => option.value);
}
