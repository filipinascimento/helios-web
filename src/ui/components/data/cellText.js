/**
 * The values of an attribute as text: what a cell of a table, a sample or an
 * inspector row shows.
 *
 * Specification: docs/ui/spec/09_data_and_charts.md, sections 1 and 3.1.
 *
 * The readers of this file view the memory of the network, which an
 * allocation can move. So: what allocates (a category dictionary) is read
 * before a buffer session, a reader is made and used inside one
 * `network.withBufferAccess` call, and it is never kept after it.
 */

/** How many components of a vector, or entries of a multi-category value, a table cell shows. */
export const CELL_COMPONENT_LIMIT = 8;

const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * A 32-bit float as text: the shortest decimal that is this float, so that
 * 0.1 reads "0.1" and not "0.10000000149011612".
 *
 * @param {number} value - A value read from a `Float32Array`.
 * @returns {string}
 */
export function floatText(value) {
  if (!Number.isFinite(value) || Number.isInteger(value)) return String(value);
  for (let digits = 1; digits <= 9; digits += 1) {
    const short = Number(value.toPrecision(digits));
    if (Math.fround(short) === value) return String(short);
  }
  return String(value);
}

/**
 * A value of a JavaScript or Data attribute as text.
 *
 * @param {unknown} value - What the attribute holds for an element.
 * @returns {string} `null` and `undefined` as the empty string, other primitives as text, a typed array as `Float32Array (48 bytes)`, an array as `Array (3 items)`, anything else `Object`.
 */
export function objectText(value) {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'object') return String(value);
  if (ArrayBuffer.isView(value)) return `${value.constructor.name} (${value.byteLength} bytes)`;
  return Array.isArray(value) ? `Array (${value.length} items)` : 'Object';
}

/**
 * The labels of a Category attribute, by the number each element stores.
 *
 * Reading the dictionary allocates: call this **before**
 * `network.withBufferAccess`, never inside it.
 *
 * @param {object} network - The network.
 * @param {'node' | 'edge' | 'network'} scope - The attribute's scope.
 * @param {string} name - The attribute's name.
 * @returns {Map<number, string>} Empty when the attribute has no dictionary.
 */
export function categoryLabels(network, scope, name) {
  const labels = new Map();
  const dictionary = network?.[`get${capital(scope)}AttributeCategoryDictionary`]?.(name);
  for (const entry of dictionary?.entries ?? []) labels.set(entry.id, entry.label);
  return labels;
}

/**
 * A reader of one attribute: gives the text of the value of an element.
 *
 * Call it **inside** `network.withBufferAccess`, use the reader there, and
 * do not keep it: it views memory that the next allocation can move.
 *
 * @param {object} network - The network.
 * @param {import('./attributes.js').AttributeDescription} attribute - The attribute, as `listAttributes` describes it.
 * @param {object} [options]
 * @param {number} [options.limit=8] - How many components of a vector, or entries of a multi-category value, are written before an ellipsis.
 * @param {Map<number, string> | null} [options.labels=null] - The labels of a Category attribute, from `categoryLabels`. Without them the stored number is written.
 * @returns {(id: number) => string} The text of the element's value. A string that was never set is the empty string.
 */
export function cellReader(network, attribute, { limit = CELL_COMPONENT_LIMIT, labels = null } = {}) {
  const { name, type, dimension, scope } = attribute;
  const api = capital(scope);
  if (type === 'MultiCategory') {
    const { offsets, ids, weights } = network[`get${api}MultiCategoryBuffers`](name);
    return (id) => {
      const start = offsets[id];
      const end = offsets[id + 1];
      const stop = Math.min(end, start + limit);
      let text = '';
      for (let index = start; index < stop; index += 1) {
        text += `${index > start ? ', ' : ''}${weights ? `${ids[index]} (${floatText(weights[index])})` : ids[index]}`;
      }
      return end - start > limit ? `${text}…` : text;
    };
  }
  const buffer = network[`get${api}AttributeBuffer`](name);
  if (type === 'String') return (id) => buffer.getString(id) || '';
  if (typeof buffer.get === 'function') return (id) => objectText(buffer.get(id));
  const { view } = buffer;
  const one = type === 'Boolean' ? (value) => String(Boolean(value))
    : type === 'Float' ? floatText
      : type === 'Category' && labels ? (value) => labels.get(value) ?? String(value)
        : String;
  if (dimension === 1) return (id) => one(view[id]);
  const shown = Math.min(dimension, limit);
  return (id) => {
    const at = id * dimension;
    let text = '';
    for (let index = 0; index < shown; index += 1) text += `${index ? ', ' : ''}${one(view[at + index])}`;
    return dimension > limit ? `${text}…` : text;
  };
}
