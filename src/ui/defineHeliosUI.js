/**
 * Registration of the library's custom elements.
 */
import { registerBuiltins } from './builtins.js';
import { defineElements } from './core/define.js';
import { HELIOS_UI_ELEMENTS } from './elements.js';

/**
 * Registers the library's custom elements, and the built-in controls and
 * components in the default registry (`registerBuiltins()`). Nothing is
 * registered when the library is imported: a page calls this once, and the
 * workspace shell calls it for itself.
 *
 * A page that needs a few components and a small bundle does not call this:
 * it defines each class with `defineElement(Class)`, and what it does not
 * import is left out of its bundle.
 *
 * @public
 * @param {object} [options]
 * @param {Array<Function | string>} [options.only] - Classes or tag names to register. Default: every element.
 * @param {CustomElementRegistry} [options.registry] - Default: the page's registry.
 * @returns {string[]} The tags that were used. A tag carries a suffix such as `-2` when another copy of the library had taken the plain one.
 * @example
 * import { defineHeliosUI } from 'helios-web/ui';
 * defineHeliosUI();
 * @example
 * // One control, and nothing else in the bundle.
 * import { defineElement, HeliosSwitch } from 'helios-web/ui';
 * defineElement(HeliosSwitch);
 */
export function defineHeliosUI({ only = null, registry = globalThis.customElements } = {}) {
  registerBuiltins();
  let classes = HELIOS_UI_ELEMENTS;
  if (only) {
    const wanted = new Set(only);
    classes = classes.filter((Class) => wanted.has(Class) || wanted.has(Class.tag));
    for (const item of only) {
      if (typeof item === 'function' && !classes.includes(item)) classes = [...classes, item];
    }
  }
  return defineElements(classes, registry);
}
