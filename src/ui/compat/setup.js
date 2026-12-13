/**
 * The deprecated set-up functions of 0.12: defining the custom elements and
 * adding the style sheet.
 *
 * Specification: docs/ui/spec/14_compatibility.md, section 3;
 * docs/ui/spec/01_architecture.md, sections 4 and 5.
 */
import { adoptStyles } from '../core/styles.js';
import { defineHeliosUI } from '../defineHeliosUI.js';
import { notice } from './notice.js';

/**
 * Defines the library's custom elements in the registry of a document or
 * window: every element, not only `helios-panel`, through `defineHeliosUI()`.
 *
 * @deprecated Since 0.13; removed in 1.0. Use `defineHeliosUI()`.
 * @public
 * @apiSection User Interface
 * @param {Document | Window} [docOrWin=document] - Where to define them.
 * @returns {{ defined: string[], supported: boolean }} The tags used (a tag carries a suffix such as `-2` when another copy of the library took the plain one), and whether the window has a custom element registry.
 * @example
 * defineHeliosWebComponents(document);
 */
export function defineHeliosWebComponents(docOrWin = globalThis.document) {
  notice('defineHeliosWebComponents()', 'defineHeliosUI()');
  const doc = docOrWin?.nodeType === 9 ? docOrWin : (docOrWin?.document ?? globalThis.document);
  const registry = doc?.defaultView?.customElements ?? null;
  if (!registry) return { defined: [], supported: false };
  return { defined: defineHeliosUI({ registry }), supported: true };
}

/**
 * Adopts the library's theme and base style sheets into a document. The
 * components adopt their own sheets when they connect.
 *
 * @deprecated Since 0.13; removed in 1.0. Use `adoptStyles(document)`.
 * @public
 * @apiSection User Interface
 * @param {Document} [doc=document]
 * @returns {void}
 * @example
 * ensureDefaultStyles(document);
 */
export function ensureDefaultStyles(doc = globalThis.document) {
  notice('ensureDefaultStyles()', 'adoptStyles(document)');
  adoptStyles(doc);
}
