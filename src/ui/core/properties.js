/**
 * Declared properties of a Helios element: merging declarations through the
 * class chain, accessors that schedule an update, and conversion to and from
 * attributes.
 *
 * Specification: docs/ui/spec/01_architecture.md, section 3.
 */

/**
 * The declaration of one reactive property, an entry of a class's `static properties` table.
 * @typedef {object} PropertyDeclaration
 * @property {Function} [type] - `String` (the default), `Number`, `Boolean`, `Object`, `Array` or `Function`.
 * @property {string | boolean} [attribute] - The attribute it is read from: a name, `true` for the kebab-case name, `false` for none. Default: the kebab-case name for `String`, `Number` and `Boolean`, none otherwise.
 * @property {boolean} [reflect] - Whether a change is written back to the attribute.
 * @property {unknown} [default] - The value of a new element.
 * @property {readonly string[]} [values] - The values a `String` property accepts; another value sets the default.
 * @property {(a: unknown, b: unknown) => boolean} [equals] - Whether two values are the same, so that setting one does not update. Default: `Object.is`.
 * @property {(value: unknown, instance: object) => unknown} [convert] - Brings a value into its range as it is set.
 */
/**
 * A `static properties` table: the declarations of a class's reactive properties, by name.
 * @typedef {Readonly<Record<string, PropertyDeclaration>>} PropertyDeclarations
 */

const DECLARATIONS = Symbol('helios.properties');
const ACCESSORS = Symbol('helios.accessors');
const VALUES = Symbol('helios.values');
const REFLECTING = Symbol('helios.reflecting');
const EXPLICIT = Symbol('helios.explicit');
const INTERNAL = Symbol('helios.internal');

const SCALAR = Object.freeze([String, Number, Boolean]);

/**
 * Converts a property name to its default attribute name: `defaultValue` to `default-value`.
 * @param {string} name
 * @returns {string}
 */
export function toKebabCase(name) {
  return String(name).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
}

function normalize(name, declaration = {}) {
  const type = declaration.type ?? String;
  const scalar = SCALAR.includes(type);
  let attribute = declaration.attribute;
  if (attribute === undefined) attribute = scalar ? toKebabCase(name) : false;
  if (attribute === true) attribute = toKebabCase(name);
  return Object.freeze({
    name,
    type,
    attribute: attribute || null,
    reflect: declaration.reflect ?? (scalar && Boolean(attribute)),
    default: declaration.default,
    values: Array.isArray(declaration.values) ? Object.freeze([...declaration.values]) : null,
    equals: typeof declaration.equals === 'function' ? declaration.equals : Object.is,
    convert: typeof declaration.convert === 'function' ? declaration.convert : null,
  });
}

/**
 * The declared properties of a class, with its ancestors' merged in.
 * @param {Function} Class
 * @returns {Map<string, { name: string, type: Function, attribute: string | null, reflect: boolean, default: unknown, values: readonly string[] | null, equals: (a: unknown, b: unknown) => boolean, convert: ((value: unknown, instance: object) => unknown) | null }>}
 */
export function collectProperties(Class) {
  if (Object.hasOwn(Class, DECLARATIONS)) return Class[DECLARATIONS];
  const parent = Object.getPrototypeOf(Class);
  const merged = new Map(typeof parent === 'function' && parent !== Function.prototype && parent.prototype ? collectProperties(parent) : []);
  if (Object.hasOwn(Class, 'properties')) {
    for (const [name, declaration] of Object.entries(Class.properties ?? {})) {
      merged.set(name, normalize(name, declaration));
    }
  }
  Object.defineProperty(Class, DECLARATIONS, { value: merged });
  return merged;
}

function coerce(declaration, value) {
  if (value === undefined || value === null) return value;
  switch (declaration.type) {
    case Boolean:
      return Boolean(value);
    case Number: {
      if (typeof value === 'number') return value;
      const number = Number(value);
      return Number.isNaN(number) ? declaration.default : number;
    }
    case String: {
      const text = String(value);
      if (declaration.values && !declaration.values.includes(text)) return declaration.default;
      return text;
    }
    default:
      return value;
  }
}

function defineAccessors(Class) {
  if (Object.hasOwn(Class, ACCESSORS)) return;
  Object.defineProperty(Class, ACCESSORS, { value: true });
  const parent = Object.getPrototypeOf(Class);
  if (typeof parent === 'function' && parent.prototype && Object.hasOwn(parent, 'properties')) defineAccessors(parent);
  if (!Object.hasOwn(Class, 'properties')) return;
  const declarations = collectProperties(Class);
  for (const name of Object.keys(Class.properties ?? {})) {
    const declaration = declarations.get(name);
    Object.defineProperty(Class.prototype, name, {
      configurable: true,
      enumerable: true,
      get() {
        return this[VALUES]?.get(name);
      },
      set(value) {
        if (!this[INTERNAL]) this[EXPLICIT].add(name);
        const typed = coerce(declaration, value);
        // A declaration may bring a value into its range, or read an old spelling, as it is set.
        const next = declaration.convert ? declaration.convert(typed, this) : typed;
        const previous = this[VALUES].get(name);
        if (declaration.equals(previous, next)) return;
        this[VALUES].set(name, next);
        this.requestUpdate?.(name, previous);
      },
    });
  }
}

/**
 * Prepares an instance: gives every declared property its default, and moves a
 * value that was set before the element was defined onto the accessor.
 * @param {object} instance
 */
export function installAccessors(instance) {
  const Class = instance.constructor;
  let cursor = Class;
  while (typeof cursor === 'function' && cursor.prototype) {
    defineAccessors(cursor);
    cursor = Object.getPrototypeOf(cursor);
  }
  const declarations = collectProperties(Class);
  const values = new Map();
  Object.defineProperty(instance, VALUES, { value: values });
  Object.defineProperty(instance, EXPLICIT, { value: new Set() });
  Object.defineProperty(instance, INTERNAL, { value: false, writable: true });
  const early = [];
  for (const [name, declaration] of declarations) {
    values.set(name, declaration.default);
    if (Object.hasOwn(instance, name)) {
      early.push([name, instance[name]]);
      delete instance[name];
    }
  }
  for (const [name, value] of early) instance[name] = value;
}

/**
 * Writes a property from a changed attribute. A write that came from
 * reflection is ignored.
 * @param {object} instance
 * @param {string} attribute
 * @param {string | null} value
 */
export function attributeToProperty(instance, attribute, value) {
  if (instance[REFLECTING] === attribute) return;
  for (const declaration of collectProperties(instance.constructor).values()) {
    if (declaration.attribute !== attribute) continue;
    let next;
    if (declaration.type === Boolean) {
      // Presence is true, and "false" is false, so that a property that defaults to true can be turned off in markup.
      next = value === null ? Boolean(declaration.default) : value !== 'false';
    } else if (value === null) {
      next = declaration.default;
    } else if (declaration.type === Number) {
      const number = value.trim() === '' ? Number.NaN : Number(value);
      next = Number.isNaN(number) ? declaration.default : number;
    } else if (declaration.type === Array) {
      // A property that holds an array reads its attribute as JSON.
      try {
        next = JSON.parse(value);
      } catch {
        console.warn(`Helios UI: the attribute ${attribute}="${value}" of <${instance.localName}> is not valid JSON.`);
        next = declaration.default;
      }
    } else if (declaration.type === Object) {
      // A property that holds any value reads JSON when the text is JSON (a number, an array), and the text itself otherwise.
      try {
        next = JSON.parse(value);
      } catch {
        next = value;
      }
    } else {
      next = value;
    }
    instance[declaration.name] = next;
    return;
  }
}

/**
 * Writes the attribute of a reflecting property after an update. A property
 * that still has its default and no attribute is left alone, so that markup
 * stays free of default values.
 * @param {object} instance
 * @param {string} name
 */
export function propertyToAttribute(instance, name) {
  const declaration = collectProperties(instance.constructor).get(name);
  if (!declaration?.reflect || !declaration.attribute || typeof instance.setAttribute !== 'function') return;
  const value = instance[VALUES].get(name);
  const attribute = declaration.attribute;
  let text;
  if (declaration.type === Boolean) text = value ? '' : (declaration.default === true ? 'false' : null);
  else if (value === undefined || value === null || (declaration.type === Number && Number.isNaN(value))) text = null;
  else text = String(value);
  const current = instance.getAttribute(attribute);
  if (current === text) return;
  if (current === null && declaration.equals(value, declaration.default)) return;
  instance[REFLECTING] = attribute;
  try {
    if (text === null) instance.removeAttribute(attribute);
    else instance.setAttribute(attribute, text);
  } finally {
    instance[REFLECTING] = null;
  }
}

/**
 * Whether a property was set from outside: assigned by the host, or given as
 * an attribute. A value the component gave itself (from a state entry, or
 * from a user action) does not count.
 * @param {object} instance
 * @param {string} name
 * @returns {boolean}
 */
export function isExplicit(instance, name) {
  return instance[EXPLICIT]?.has(name) ?? false;
}

/**
 * Sets a property on behalf of the component itself, without marking it as
 * set by the host.
 * @param {object} instance
 * @param {string} name
 * @param {unknown} value
 */
export function setInternal(instance, name, value) {
  const before = instance[INTERNAL];
  instance[INTERNAL] = true;
  try {
    instance[name] = value;
  } finally {
    instance[INTERNAL] = before;
  }
}

/**
 * Forgets that a property was set by the host, so that the component may
 * derive it again.
 * @param {object} instance
 * @param {string} name
 */
export function clearExplicit(instance, name) {
  instance[EXPLICIT]?.delete(name);
}
