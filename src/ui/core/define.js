/**
 * Registration of custom elements. Nothing is registered when a module is
 * imported: a host calls `defineHeliosUI()`, or the shell does.
 *
 * Specification: docs/ui/spec/01_architecture.md, section 4.
 */

let warnedAboutSecondCopy = false;

/**
 * The tag a class is registered under: its own tag, or the suffixed tag it
 * received when another copy of the library had taken the plain one.
 * @param {Function} Class
 * @returns {string | null}
 */
export function definedTagOf(Class) {
  return Object.hasOwn(Class, 'definedTag') ? Class.definedTag : null;
}

/**
 * Registers an element class and returns the tag that was used.
 *
 * When the tag is taken by another class, the page holds two copies of the
 * library (or an older version of it): the class is registered as `tag-2`,
 * `tag-3` and so on, and one warning is logged.
 *
 * @param {Function} Class - A concrete subclass of `HeliosElement` with `static tag`.
 * @param {CustomElementRegistry} [registry] - Default: the page's registry. Without one (Node) the tag is returned and nothing is registered.
 * @returns {string}
 */
export function defineElement(Class, registry = globalThis.customElements) {
  const tag = Class?.tag;
  if (typeof tag !== 'string' || !tag.includes('-')) {
    throw new TypeError(`Helios UI: ${Class?.name ?? 'the class'} has no static tag.`);
  }
  if (Object.hasOwn(Class, 'abstract') && Class.abstract) {
    throw new TypeError(`Helios UI: ${Class.name} is abstract and cannot be defined.`);
  }
  if (!registry) return tag;
  const known = definedTagOf(Class);
  if (known && registry.get(known) === Class) return known;
  const existing = registry.get(tag);
  if (existing === Class) {
    Object.defineProperty(Class, 'definedTag', { value: tag, configurable: true });
    return tag;
  }
  let name = tag;
  if (existing) {
    name = null;
    for (let index = 2; index <= 9; index += 1) {
      const candidate = `${tag}-${index}`;
      const holder = registry.get(candidate);
      if (holder === Class) return candidate;
      if (!holder) { name = candidate; break; }
    }
    if (!name) throw new Error(`Helios UI: every name from ${tag} to ${tag}-9 is taken.`);
    if (!warnedAboutSecondCopy) {
      warnedAboutSecondCopy = true;
      console.warn('Helios UI: a second copy of the library is on this page. Its elements are registered with a suffix.');
    }
  }
  registry.define(name, Class);
  Object.defineProperty(Class, 'definedTag', { value: name, configurable: true });
  return name;
}

/**
 * Registers each class of a list. Abstract classes are skipped.
 * @param {Iterable<Function>} classes
 * @param {CustomElementRegistry} [registry]
 * @returns {string[]} The tags that were used.
 */
export function defineElements(classes, registry = globalThis.customElements) {
  const tags = [];
  for (const Class of classes) {
    if (!Class?.tag || (Object.hasOwn(Class, 'abstract') && Class.abstract)) continue;
    tags.push(defineElement(Class, registry));
  }
  return tags;
}
