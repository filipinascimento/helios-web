/**
 * The values of the inspector grid: how a value reads, when two values are
 * the same, and how typed text becomes a value of an attribute's type.
 *
 * Specification: docs/ui/spec/09_data_and_charts.md, section 8, behaviour 2 to 5.
 *
 * The types are the names `helios.inspectElement` reports, in lower camel
 * case (`'unsignedInteger'`); a name in upper camel case is read the same.
 */

// Types whose components are written as numbers.
const NUMBER_TYPES = Object.freeze(['float', 'double', 'integer', 'unsignedInteger', 'category']);

// Types whose components are written as 64-bit integers.
const BIG_TYPES = Object.freeze(['bigInteger', 'unsignedBigInteger']);

const lower = (type) => {
  const text = String(type ?? '');
  return text.charAt(0).toLowerCase() + text.slice(1);
};

/**
 * Whether two values of an attribute are the same: the same number or text,
 * vectors with the same components, weighted categories with the same id and
 * weight.
 *
 * @public
 * @param {unknown} a - A value as `helios.inspectElement` gives it.
 * @param {unknown} b - Another.
 * @returns {boolean} `true` when the grid shows them as one value.
 */
export function inspectorValuesMatch(a, b) {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((value, index) => inspectorValuesMatch(value, b[index]));
  }
  if (a && b && typeof a === 'object' && typeof b === 'object' && 'id' in a && 'id' in b) {
    return Object.is(a.id, b.id) && Object.is(a.weight, b.weight);
  }
  return false;
}

/**
 * The text of a value: a category's label, a vector's components joined by
 * a comma and a space, a weighted category as `id (weight)`.
 *
 * @public
 * @param {unknown} value - A value as `helios.inspectElement` gives it.
 * @param {{ type?: string, choices?: { id: number, label: string }[] }} [attribute] - The attribute's descriptor; a category's label is read from its `choices`.
 * @returns {string} The text; empty for no value.
 */
export function inspectorValueText(value, attribute = {}) {
  if (lower(attribute.type) === 'category' && !Array.isArray(value)) {
    const choice = attribute.choices?.find((entry) => entry.id === value);
    if (choice) return String(choice.label);
  }
  if (Array.isArray(value)) return value.map((entry) => inspectorValueText(entry)).join(', ');
  if (value && typeof value === 'object' && 'id' in value) return `${value.id} (${value.weight})`;
  return value == null ? '' : String(value);
}

/**
 * What a value cell holds.
 *
 * @public
 * @param {{ type?: string, editable?: boolean, dimension?: number }} attribute - The attribute's descriptor.
 * @param {boolean} editable - Whether the grid edits values.
 * @returns {'select' | 'text' | 'vector' | 'none'} A select for a category and a boolean, a text field per component (`'vector'`) for an editable attribute of more than one component, a text field for any other editable attribute, and text (`'none'`) when the grid or the attribute does not edit.
 */
export function inspectorControlKind(attribute, editable) {
  if (!editable || attribute?.editable !== true) return 'none';
  const type = lower(attribute.type);
  if (type === 'category' || type === 'boolean') return 'select';
  return attribute.dimension > 1 ? 'vector' : 'text';
}

function parseComponent(text, type) {
  const trimmed = text.trim();
  if (NUMBER_TYPES.includes(type)) return { ok: true, value: trimmed === '' ? Number.NaN : Number(trimmed) };
  if (BIG_TYPES.includes(type)) return { ok: true, value: /^-?\d+$/.test(trimmed) ? BigInt(trimmed) : trimmed };
  if (type === 'boolean') {
    if (trimmed === 'true') return { ok: true, value: true };
    if (trimmed === 'false') return { ok: true, value: false };
    return { ok: false };
  }
  return { ok: true, value: text };
}

/**
 * Reads typed text, or the value of a select, as a value of an attribute's
 * type: a number for numeric and category types, a 64-bit integer for the big
 * integer types, a boolean for `true` and `false`, the text for a string, and
 * the components, separated by commas, for a vector.
 *
 * A number that is not one (`NaN`) is returned as it is: the engine refuses
 * it when it is written, and the grid shows that refusal.
 *
 * @public
 * @param {unknown} input - The text of a field, or the value of a select.
 * @param {string} type - The attribute's type name.
 * @param {number} [dimension=1] - The number of components.
 * @returns {{ ok: true, value: unknown } | { ok: false }} `ok` is `false` for a vector with the wrong number of components and for a boolean that is neither `true` nor `false`; the grid then shows the value it showed before.
 */
export function parseInspectorValue(input, type, dimension = 1) {
  const name = lower(type);
  const text = input == null ? '' : String(input);
  if (!(dimension > 1)) return parseComponent(text, name);
  const parts = text.split(',');
  if (parts.length !== dimension) return { ok: false };
  const value = [];
  for (const part of parts) {
    const parsed = parseComponent(part, name);
    if (!parsed.ok) return { ok: false };
    value.push(parsed.value);
  }
  return { ok: true, value };
}
