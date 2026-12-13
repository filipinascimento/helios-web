/**
 * Notices of the deprecated layer.
 *
 * Specification: docs/ui/spec/14_compatibility.md, section 1, rule 4.
 */
import { warnOnce } from '../core/dev.js';

/** What a use of a deprecated name can do: log one notice, nothing, or throw. */
export const DEPRECATION_MODES = Object.freeze(['warn', 'silent', 'throw']);

// The page-wide behaviour, which `HeliosUI.deprecations` reads and writes.
const setting = { mode: 'warn' };

/**
 * What a use of a deprecated 0.12 name does in this page: `HeliosUI.deprecations`.
 * @returns {'warn' | 'silent' | 'throw'}
 */
export function getDeprecations() {
  return setting.mode;
}

/**
 * Sets what a use of a deprecated 0.12 name does in this page.
 * @param {'warn' | 'silent' | 'throw'} mode
 * @throws {RangeError} For another value.
 */
export function setDeprecations(mode) {
  if (!DEPRECATION_MODES.includes(mode)) throw new RangeError(`Helios UI: HeliosUI.deprecations is 'warn', 'silent' or 'throw', not ${JSON.stringify(mode)}.`);
  setting.mode = mode;
}

/** Where a host reads how to move from a 0.12 name to its replacement. */
export const MIGRATION_URL = 'https://heliosweb.io/docs/ui/migrating';

/**
 * Says that a 0.12 name was used. The same name is reported once per page.
 *
 * @param {string} name - The name as a host writes it: `panel.setDock()`.
 * @param {string} instead - What to use in its place: `ui.arrangement.move(id, place)`. Empty when nothing replaces it.
 * @param {object} [options]
 * @param {'warn' | 'silent' | 'throw'} [options.mode] - Default: `HeliosUI.deprecations`.
 * @param {boolean} [options.ignored=false] - The call does nothing any more; the notice says so.
 * @throws {Error} With the mode `'throw'`.
 * @example
 * deprecate('panel.setDock()', 'ui.arrangement.move(id, place)', { mode: HeliosUI.deprecations });
 */
export function deprecate(name, instead, { mode = setting.mode, ignored = false } = {}) {
  if (mode === 'silent') return;
  const parts = [`[helios-web] ${name} is deprecated and will be removed in 1.0.`];
  if (ignored) parts.push('It does nothing in this version.');
  if (instead) parts.push(`Use ${instead}.`);
  parts.push(`See ${MIGRATION_URL}`);
  const message = parts.join(' ');
  if (mode === 'throw') throw new Error(message);
  warnOnce(`deprecated:${name}`, message);
}

/**
 * Says that a 0.12 name was used on an interface, with the behaviour its
 * class sets (`HeliosUI.deprecations`). Works on an object made with
 * `Object.create(HeliosUI.prototype)`.
 *
 * @param {object} ui - The `HeliosUI`, or an object whose constructor has `deprecations`.
 * @param {string} name - The name as a host writes it: `ui.createLayoutPanel()`.
 * @param {string} instead - What to use in its place. Empty when nothing replaces it.
 * @param {{ ignored?: boolean }} [options]
 * @throws {Error} With the mode `'throw'`.
 * @example
 * deprecateOn(ui, 'ui.createLayoutPanel()', "ui.open('layout')");
 */
export function deprecateOn(ui, name, instead, options = {}) {
  deprecate(name, instead, { ...options, mode: ui?.constructor?.deprecations ?? setting.mode });
}
