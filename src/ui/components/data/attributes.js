/**
 * The attributes of a network: their names, types and colours.
 *
 * Specification: docs/ui/spec/09_data_and_charts.md, section 5.
 *
 * This is the one file of the interface that imports `helios-network`: it
 * reads the codes of the attribute types there, and every other file works
 * with the names this file gives them.
 */
import HeliosNetwork, { AttributeType } from 'helios-network';

/** The three scopes of an attribute, in the order the interface lists them. */
export const ATTRIBUTE_SCOPES = Object.freeze(['node', 'edge', 'network']);

/** How many colours an attribute's name can have: the tokens `--helios-ui-field-1` to `-7`. */
export const FIELD_COLOR_COUNT = 7;

const NAMES = /* @__PURE__ */ Object.freeze(/* @__PURE__ */ Object.fromEntries(/* @__PURE__ */ Object.entries(AttributeType).map(([name, code]) => [code, name])));

const CAPTIONS = Object.freeze({
  UnsignedInteger: 'U. Integer',
  BigInteger: 'Big Integer',
  UnsignedBigInteger: 'U. Big Integer',
  MultiCategory: 'Multi Category',
  Javascript: 'JavaScript',
});

const NUMERIC = Object.freeze(['Boolean', 'Float', 'Double', 'Integer', 'UnsignedInteger', 'BigInteger', 'UnsignedBigInteger']);

const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * @typedef {object} AttributeDescription
 * @property {string} name - The attribute's name.
 * @property {string} type - The name of its type: `'Float'`, `'Category'`, `'String'`…
 * @property {number} dimension - How many components a value has.
 * @property {'node' | 'edge' | 'network'} scope - What the attribute describes.
 */

/**
 * The name of an attribute type.
 *
 * @param {number | string} type - A code of `AttributeType`, or a name in upper or lower camel case (`'unsignedInteger'`, as the inspector reports it).
 * @returns {string} The name in upper camel case (`'UnsignedInteger'`), or `'Unknown'` for a code that is no type.
 */
export function attributeTypeName(type) {
  if (typeof type === 'string') return type ? capital(type) : 'Unknown';
  return NAMES[type] ?? 'Unknown';
}

/**
 * The caption of an attribute type, as the interface shows it.
 *
 * @param {number | string} type - A code of `AttributeType`, or a name in upper or lower camel case.
 * @param {number} [dimension=1] - The dimension of the attribute. Above 1 it is added: "Float × 3".
 * @returns {string} "U. Integer", "Big Integer", "U. Big Integer", "Multi Category", "JavaScript", or the name of the type.
 */
export function attributeTypeLabel(type, dimension = 1) {
  const name = attributeTypeName(type);
  const label = CAPTIONS[name] ?? name;
  return dimension > 1 ? `${label} × ${dimension}` : label;
}

/**
 * Whether a type holds numbers: a Boolean, a float or an integer of any width.
 *
 * @param {number | string} type - A code of `AttributeType`, or a name.
 * @returns {boolean}
 */
export function isNumericType(type) {
  return NUMERIC.includes(attributeTypeName(type));
}

/**
 * The attributes of one scope of a network.
 *
 * @param {object} network - The network (`helios.network`).
 * @param {'node' | 'edge' | 'network'} scope - Which attributes.
 * @param {object} [options]
 * @param {boolean} [options.internal=false] - `true` includes the attributes whose name starts with an underscore, which the library keeps for itself.
 * @returns {AttributeDescription[]} In the order the network lists them. Empty without a network, or for a scope that is none of the three.
 */
export function listAttributes(network, scope, { internal = false } = {}) {
  if (!network || !ATTRIBUTE_SCOPES.includes(scope)) return [];
  const api = capital(scope);
  const names = network[`get${api}AttributeNames`]?.() ?? [];
  const found = [];
  for (const name of names) {
    if (!internal && name.startsWith('_')) continue;
    const info = network[`get${api}AttributeInfo`]?.(name);
    if (!info) continue;
    found.push({ name, type: attributeTypeName(info.type), dimension: info.dimension, scope });
  }
  return found;
}

/**
 * One attribute of a network.
 *
 * @param {object} network - The network.
 * @param {'node' | 'edge' | 'network'} scope - The attribute's scope.
 * @param {string} name - The attribute's name.
 * @returns {AttributeDescription | null} `null` when the network has no such attribute.
 */
export function describeAttribute(network, scope, name) {
  if (!network || !ATTRIBUTE_SCOPES.includes(scope) || typeof name !== 'string' || !name) return null;
  const api = capital(scope);
  if (network[`has${api}Attribute`]?.(name) === false) return null;
  const info = network[`get${api}AttributeInfo`]?.(name);
  return info ? { name, type: attributeTypeName(info.type), dimension: info.dimension, scope } : null;
}

/**
 * Whether an attribute can drive a colour or a size.
 *
 * @param {AttributeDescription} attribute
 * @returns {boolean} `true` for a node or edge attribute that is not internal and is either of dimension 1 with a numeric, String or Category type, or numeric with dimension 3 or 4 (nodes) or 4 or 8 (edges: a value for each end).
 */
export function isMappable(attribute) {
  if (!attribute || attribute.scope === 'network' || typeof attribute.name !== 'string' || attribute.name.startsWith('_')) return false;
  const type = attributeTypeName(attribute.type);
  const numeric = NUMERIC.includes(type);
  if (attribute.dimension === 1) return numeric || type === 'String' || type === 'Category';
  return numeric && (attribute.scope === 'node' ? [3, 4] : [4, 8]).includes(attribute.dimension);
}

/**
 * Which of the seven field colours a name has: the same in every session,
 * since it is a hash of the name.
 *
 * @param {string} name - The attribute's name.
 * @returns {number} From 1 to 7.
 */
export function fieldColorIndex(name) {
  let hash = 0;
  for (const character of String(name ?? '')) hash = (Math.imul(hash, 31) + character.codePointAt(0)) >>> 0;
  return (hash % FIELD_COLOR_COUNT) + 1;
}

/**
 * The colour of an attribute's name: one attribute, one colour, wherever the
 * interface shows it.
 *
 * @param {string} name - The attribute's name.
 * @returns {string} A reference to a token of the theme, `var(--helios-ui-field-N)`, so the colour follows the theme.
 */
export function fieldColor(name) {
  return `var(--helios-ui-field-${fieldColorIndex(name)})`;
}

/**
 * Marks an element as the name of an attribute: a dot of the attribute's
 * colour is drawn before its text. The dot is decoration; the name carries
 * the meaning.
 *
 * The dot is styled by `fieldStyles`, which every component of the library
 * that shows attribute names adopts.
 *
 * @template {HTMLElement} T
 * @param {T} element - The element that holds the name.
 * @param {string} name - The attribute's name.
 * @returns {T} The element.
 */
export function markField(element, name) {
  element.classList.add('helios-field');
  element.style.setProperty('--helios-ui-field-color', fieldColor(name));
  return element;
}

/**
 * The code of an attribute type, for the few places that define an
 * attribute: the networks the "Generate network" and "Import tables"
 * dialogs build.
 *
 * @param {string} name - The name of a type: `'Float'`, `'String'`, `'Category'`…
 * @returns {number} The code of `AttributeType`.
 * @throws {RangeError} For a name that is no type.
 */
export function attributeTypeCode(name) {
  const code = AttributeType[name];
  if (typeof code !== 'number') throw new RangeError(`Helios UI: "${name}" is not an attribute type.`);
  return code;
}

/**
 * Creates an empty network with the network library.
 *
 * @param {object} [options]
 * @param {boolean} [options.directed=false] - Whether the edges have a direction.
 * @returns {Promise<object>} A new `helios-network` instance. The caller owns it and disposes it when it is not used.
 */
export function createNetwork({ directed = false } = {}) {
  return HeliosNetwork.create({ directed: directed === true });
}

/**
 * The models of the network library's generators, as `generateNetwork` takes
 * them: `'WattsStrogatz'` calls `HeliosNetwork.generateWattsStrogatz`, and so on.
 */
export const NETWORK_GENERATOR_MODELS = Object.freeze(['WattsStrogatz', 'BarabasiAlbert', 'RandomGeometric', 'Waxman']);

/**
 * Generates a network with one of the network library's generators.
 *
 * @param {'WattsStrogatz' | 'BarabasiAlbert' | 'RandomGeometric' | 'Waxman'} model - Which generator.
 * @param {Record<string, unknown>} options - The options of that generator: `nodeCount` and `seed`, with
 * `rewiringProbability` (Watts–Strogatz), `edgesPerNewNode` (Barabási–Albert), `radius` (random geometric) or
 * `alpha` (Waxman).
 * @returns {Promise<object>} A new `helios-network` instance. The caller owns it.
 * @throws {RangeError} For a model that is not in `NETWORK_GENERATOR_MODELS`.
 */
export function generateNetwork(model, options) {
  if (!NETWORK_GENERATOR_MODELS.includes(model)) throw new RangeError(`Helios UI: "${model}" is not a network generator.`);
  return HeliosNetwork[`generate${model}`]({ ...options });
}

/**
 * The network attributes a network's name is kept in, in the order they are
 * looked for. The library writes `title` or `name`; `_studio_network_name` is
 * read from files the design preview wrote and never created.
 */
export const NETWORK_NAME_ATTRIBUTES = Object.freeze(['title', 'name', '_studio_network_name']);

/** The name attributes the library may create, when none of them holds a text. */
const WRITABLE_NAME_ATTRIBUTES = Object.freeze(['title', 'name']);

// Whether a network attribute exists and holds text.
function isStringNetworkAttribute(network, name) {
  if (network.hasNetworkAttribute?.(name) === false) return false;
  const info = network.getNetworkAttributeInfo?.(name);
  return Boolean(info) && attributeTypeName(info.type) === 'String';
}

/**
 * The network attribute that holds a network's name: the first of `title`,
 * `name` and `_studio_network_name` that is a String attribute; else the
 * first of `title` and `name` that does not exist, where a name would be
 * written.
 *
 * @param {object | null} network - The network (`helios.network`).
 * @returns {{ name: string, exists: boolean } | null} The attribute's name, and whether it exists already; `null` without a network, or when `title` and `name` both exist with another type.
 */
export function networkNameAttribute(network) {
  if (!network) return null;
  const found = NETWORK_NAME_ATTRIBUTES.find((name) => isStringNetworkAttribute(network, name));
  if (found) return { name: found, exists: true };
  const names = network.getNetworkAttributeNames?.() ?? [];
  const free = WRITABLE_NAME_ATTRIBUTES.find((name) => !names.includes(name) && network.hasNetworkAttribute?.(name) !== true);
  return free ? { name: free, exists: false } : null;
}

/**
 * A network's name, as `networkNameAttribute` finds it.
 *
 * @param {object | null} network - The network.
 * @returns {string} The text of the name attribute; `''` when there is none or it holds nothing.
 */
export function readNetworkName(network) {
  const attribute = networkNameAttribute(network);
  if (!attribute?.exists) return '';
  return String(network.getNetworkStringAttribute(attribute.name) ?? '');
}

/**
 * Writes a network's name into the attribute `networkNameAttribute` finds,
 * as a String network attribute (`network.networkAttribute(name, text, { type: 'string' })`).
 * It allocates: no view of the network's memory may be held across the call.
 *
 * @param {object} network - The network.
 * @param {string} text - The name.
 * @returns {string | null} The name of the attribute written, or `null` when the network has no attribute a name can be written to.
 */
export function writeNetworkName(network, text) {
  const attribute = networkNameAttribute(network);
  if (!attribute) return null;
  network.networkAttribute(attribute.name, String(text ?? ''), { type: 'string' });
  return attribute.name;
}

// A single optional String travels with the network. Keys use the Attributes
// tab's scope.name identifiers. Names may themselves contain dots.
const DESCRIPTIONS = '_helios_attribute_descriptions';

export function isDescriptionStore(attribute) {
  return attribute?.scope === 'network' && attribute.name === DESCRIPTIONS;
}

// Never overwrite an existing attribute of another type or an unknown format.
function readDescriptions(network) {
  if (!network.hasNetworkAttribute(DESCRIPTIONS)) return {};
  const info = network.getNetworkAttributeInfo(DESCRIPTIONS);
  if (info.type !== AttributeType.String || info.dimension !== 1) return null;
  const raw = network.getNetworkStringAttribute(DESCRIPTIONS);
  if (!raw) return {};
  try {
    const data = JSON.parse(raw);
    return data && typeof data === 'object' && !Array.isArray(data)
      && Object.values(data).every((value) => typeof value === 'string') ? data : null;
  } catch {
    return null;
  }
}

/** The inline note, an empty string for no note or null for unavailable metadata. */
export function readAttributeDescription(network, attribute) {
  if (isDescriptionStore(attribute)) return null;
  const data = readDescriptions(network);
  return data ? data[`${attribute.scope}.${attribute.name}`] ?? '' : null;
}

/** Write one note while editing. The network allocates when its String changes. */
export function writeAttributeDescription(helios, attribute, text) {
  if (!helios.editing() || isDescriptionStore(attribute)) return;
  const { network } = helios;
  const data = readDescriptions(network);
  if (!data) return;
  const key = `${attribute.scope}.${attribute.name}`;
  const value = text.trim() ? text : '';
  if ((data[key] ?? '') === value) return;
  if (value) data[key] = value;
  else delete data[key];
  if (Object.keys(data).length) {
    network.networkAttribute(DESCRIPTIONS, JSON.stringify(data), { type: 'string' });
  } else {
    network.removeNetworkAttribute(DESCRIPTIONS);
  }
  // Browser storage ignores internal engine attributes. This one is user data.
  helios.storage?.markNetworkDirty?.('network-edited');
}
