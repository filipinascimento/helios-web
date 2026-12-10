import { AttributeType } from 'helios-network';
import { bumpAttributeRange } from '../rendering/resources/AttributeUploadRanges.js';

const typeNames = new Map(Object.entries(AttributeType).map(([name, code]) => [
  code, name[0].toLowerCase() + name.slice(1),
]));

function prefixFor(scope) {
  if (scope === 'node') return 'Node';
  if (scope === 'edge') return 'Edge';
  throw new TypeError('Element scope must be node or edge');
}

export function hasElement(network, scope, id) {
  const prefix = prefixFor(scope);
  return Number.isSafeInteger(id) && id >= 0 && id < 0xffffffff && network[`has${prefix}Index`](id);
}

function fieldInfo(network, prefix, name) {
  if (typeof name !== 'string' || name.startsWith('_helios_')) return null;
  const info = network[`get${prefix}AttributeInfo`](name);
  if (!info) return null;
  const type = typeNames.get(info.type) ?? 'unknown';
  const editable = !['unknown', 'data', 'javascript', 'multiCategory'].includes(type)
    && !(type === 'string' && info.dimension !== 1);
  const field = { name, type, dimension: info.dimension, editable };
  if (type === 'category') field.choices = network[`get${prefix}AttributeCategoryDictionary`](name).entries;
  return field;
}

function readField(network, prefix, field, id) {
  const { name, type, dimension } = field;
  if (type === 'string') return network[`get${prefix}StringAttribute`](name, id);
  if (type === 'multiCategory') {
    const { start, end } = network[`get${prefix}MultiCategoryEntryRange`](name, id);
    return network.withBufferAccess(() => {
      const { ids, weights } = network[`get${prefix}MultiCategoryBuffers`](name);
      return Array.from(ids.subarray(start, end), (category, i) => weights
        ? { id: category, weight: weights[start + i] } : category);
    });
  }
  if (type === 'data' || type === 'javascript') {
    const value = network.withBufferAccess(() => network[`get${prefix}AttributeBuffer`](name).get(id));
    // Opaque objects can contain megabytes of data, cycles, functions or live
    // references. Describe the container without exposing mutable backing data.
    if (value == null || ['string', 'number', 'boolean', 'bigint'].includes(typeof value)) return value;
    if (ArrayBuffer.isView(value)) return value.constructor.name + ' (' + value.byteLength + ' bytes)';
    if (value instanceof ArrayBuffer) return 'ArrayBuffer (' + value.byteLength + ' bytes)';
    if (Array.isArray(value)) return 'Array (' + value.length + ' items)';
    return typeof value === 'function' ? 'Function' : 'Object';
  }
  if (!field.editable) return null;
  return network.withBufferAccess(() => {
    const { view } = network[`get${prefix}AttributeBuffer`](name);
    const at = i => type === 'boolean' ? Boolean(view[i]) : view[i];
    const offset = id * dimension;
    return dimension === 1 ? at(offset) : Array.from({ length: dimension }, (_, i) => at(offset + i));
  });
}

export function inspectNetworkElement(network, scope, id) {
  if (!hasElement(network, scope, id)) return null;
  const prefix = prefixFor(scope);
  const result = { scope, id, attributes: [] };
  if (scope === 'edge') {
    network.withBufferAccess(() => {
      const pairs = network.edgesView;
      result.source = pairs[2 * id];
      result.target = pairs[2 * id + 1];
    });
  }
  for (const name of network[`get${prefix}AttributeNames`]()) {
    const field = fieldInfo(network, prefix, name);
    if (!field) continue;
    field.value = readField(network, prefix, field, id);
    result.attributes.push(field);
  }
  return result;
}

function normalizeScalar(field, value) {
  const { type, name } = field;
  if (type === 'boolean' && typeof value === 'boolean') return Number(value);
  if (type === 'string' && typeof value === 'string') return value;
  if (type === 'bigInteger' || type === 'unsignedBigInteger') {
    if (typeof value === 'bigint' || Number.isSafeInteger(value)
      || (typeof value === 'string' && /^-?\d+$/.test(value))) {
      const integer = BigInt(value);
      const normalized = type === 'bigInteger' ? BigInt.asIntN(64, integer) : BigInt.asUintN(64, integer);
      if (normalized === integer) return integer;
    }
  } else if (Number.isFinite(value)) {
    if (type === 'double' || (type === 'float' && Number.isFinite(Math.fround(value)))) return value;
    if (Number.isInteger(value)) {
      if (type === 'category' && field.choices.some(choice => choice.id === value)) return value;
      if (type === 'integer' && value >= -0x80000000 && value <= 0x7fffffff) return value;
      if (type === 'unsignedInteger' && value >= 0 && value <= 0xffffffff) return value;
    }
  }
  throw new TypeError(`Invalid ${type} value for "${name}"`);
}

export function writeElementAttribute(network, scope, id, name, value) {
  if (!hasElement(network, scope, id)) throw new RangeError(`Unknown ${scope} ID ${id}`);
  const prefix = prefixFor(scope);
  const field = fieldInfo(network, prefix, name);
  if (!field?.editable) throw new TypeError(`Unknown or read-only ${scope} attribute "${name}"`);
  const values = field.dimension === 1 ? [value] : value;
  if ((!Array.isArray(values) && !ArrayBuffer.isView(values)) || values.length !== field.dimension) {
    throw new TypeError(`"${name}" requires ${field.dimension} components`);
  }
  // Validate the entire row before modifying the WASM buffer.
  const normalized = Array.from(values, entry => normalizeScalar(field, entry));
  if (field.type === 'string') {
    network[`set${prefix}StringAttribute`](name, id, normalized[0]);
    return;
  }
  network.withBufferAccess(() => {
    const { view } = network[`get${prefix}AttributeBuffer`](name);
    view.set(normalized, id * field.dimension);
  });
  bumpAttributeRange(network, scope, name, id, id + 1);
}

// Compare only selected rows. Once every component differs, later rows cannot
// change what the inspector displays. Keep WASM views inside their access scope.
export function inspectSelectedNodes(network, ids) {
  const first = ids[0];
  const item = inspectNetworkElement(network, 'node', first);
  if (!item) return null;
  for (const field of item.attributes) {
    const { name, type, dimension } = field;
    const mixed = field.mixed = Array(dimension).fill(false);
    if (type === 'string') {
      mixed[0] = ids.some(id => id !== first && network.getNodeStringAttribute(name, id) !== field.value);
    } else if (type === 'multiCategory') {
      network.withBufferAccess(() => {
        const { offsets, ids: categories, weights } = network.getNodeMultiCategoryBuffers(name);
        const start = offsets[first];
        const length = offsets[first + 1] - start;
        mixed[0] = ids.some(id => {
          const from = offsets[id];
          if (offsets[id + 1] - from !== length) return true;
          for (let i = 0; i < length; i++) {
            if (categories[start + i] !== categories[from + i] ||
                (weights && !Object.is(weights[start + i], weights[from + i]))) return true;
          }
          return false;
        });
      });
    } else if (type === 'javascript' || type === 'data') {
      network.withBufferAccess(() => {
        const buffer = network.getNodeAttributeBuffer(name);
        const initial = buffer.get(first);
        mixed[0] = ids.some(id => id !== first && !Object.is(buffer.get(id), initial));
      });
    } else if (field.editable) {
      network.withBufferAccess(() => {
        const { view } = network.getNodeAttributeBuffer(name);
        let common = dimension;
        for (let row = 1; row < ids.length && common; row++) {
          for (let c = 0; c < dimension; c++) {
            if (!mixed[c] && !Object.is(view[first * dimension + c], view[ids[row] * dimension + c])) {
              mixed[c] = true;
              common--;
            }
          }
        }
      });
    }
  }
  return item;
}

// Only components the user touched are written. All IDs and new values are
// validated before changing the graph, and a numeric edit sends one notification.
export function writeSelectedNodeAttribute(network, ids, name, values, components) {
  const field = fieldInfo(network, 'Node', name);
  if (!field?.editable) throw new TypeError('Unknown or read-only node attribute "' + name + '"');
  const changes = Array.from(components, c => {
    if (!Number.isInteger(c) || c < 0 || c >= field.dimension) throw new RangeError('Unknown attribute component');
    return [c, normalizeScalar(field, values[c])];
  });
  if (!changes.length || !ids.length) return;
  let start = Infinity;
  let end = 0;
  for (const id of ids) {
    if (!hasElement(network, 'node', id)) throw new RangeError('Unknown node ID ' + id);
    start = Math.min(start, id);
    end = Math.max(end, id + 1);
  }
  if (field.type === 'string') {
    for (const id of ids) network.setNodeStringAttribute(name, id, changes[0][1]);
    return;
  }
  network.withBufferAccess(() => {
    const { view } = network.getNodeAttributeBuffer(name);
    for (const id of ids) {
      for (const [c, value] of changes) view[id * field.dimension + c] = value;
    }
  });
  bumpAttributeRange(network, 'node', name, start, end, ids);
}
