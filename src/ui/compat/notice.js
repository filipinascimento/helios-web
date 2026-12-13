/**
 * The notice of a deprecated 0.12 factory or class that stands alone: it has
 * no interface instance to ask, so it reads the page-wide setting
 * `HeliosUI.deprecations`.
 *
 * Specification: docs/ui/spec/14_compatibility.md, section 1, rule 4.
 */
import { deprecate, getDeprecations } from './deprecate.js';

/**
 * Says that a 0.12 name was used, once per name and page, as
 * `HeliosUI.deprecations` says: `'warn'` logs, `'silent'` does nothing,
 * `'throw'` throws.
 *
 * @param {string} name - The name as a host writes it: `createToggleControl()`.
 * @param {string} instead - What to use in its place: `<helios-switch>`.
 * @param {{ ignored?: boolean }} [options] - `ignored`: the call does nothing any more.
 * @returns {void}
 * @throws {Error} With `HeliosUI.deprecations = 'throw'`.
 * @example
 * notice('createToggleControl()', '<helios-switch>');
 */
export function notice(name, instead, options = {}) {
  deprecate(name, instead, { ...options, mode: getDeprecations() });
}
