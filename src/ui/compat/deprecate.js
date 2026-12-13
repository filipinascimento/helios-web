/**
 * Notices of the deprecated layer.
 *
 * Specification: docs/ui/spec/14_compatibility.md, section 1, rule 4.
 */
import { warnOnce } from '../core/dev.js';

/** Where a host reads how to move from a 0.12 name to its replacement. */
export const MIGRATION_URL = 'https://heliosweb.io/docs/ui/migrating';

/**
 * Says that a 0.12 name was used. The same name is reported once per page.
 *
 * @param {string} name - The name as a host writes it: `panel.setDock()`.
 * @param {string} instead - What to use in its place: `ui.arrangement.move(id, place)`. Empty when nothing replaces it.
 * @param {object} [options]
 * @param {'warn' | 'silent' | 'throw'} [options.mode='warn'] - `HeliosUI.deprecations`.
 * @param {boolean} [options.ignored=false] - The call does nothing any more; the notice says so.
 * @throws {Error} With the mode `'throw'`.
 * @example
 * deprecate('panel.setDock()', 'ui.arrangement.move(id, place)', { mode: HeliosUI.deprecations });
 */
export function deprecate(name, instead, { mode = 'warn', ignored = false } = {}) {
  if (mode === 'silent') return;
  const parts = [`[helios-web] ${name} is deprecated and will be removed in 1.0.`];
  if (ignored) parts.push('It does nothing in this version.');
  if (instead) parts.push(`Use ${instead}.`);
  parts.push(`See ${MIGRATION_URL}`);
  const message = parts.join(' ');
  if (mode === 'throw') throw new Error(message);
  warnOnce(`deprecated:${name}`, message);
}
