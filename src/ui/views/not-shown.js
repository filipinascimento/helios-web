/**
 * The state keys that no built-in view shows, each with the reason.
 *
 * Specification: docs/ui/spec/16_testing.md, section 6.2 (decision D6 of the
 * master plan): a control ships only when a `helios.states` key backs it, and
 * every key a user could want has a control or a recorded reason. The parity
 * test (`tests/ui-generated-parity.test.js`) fails when a registered key is
 * neither in the `static keys` of a built-in view nor here.
 *
 * Only keys that are internal, or that a host sets from code, belong here. A
 * setting a user could want that no view shows is a gap of a view, not an
 * entry of this list.
 */

/**
 * State keys and prefixes that no built-in view shows, by key, with the
 * reason: `'internal'` (state the engine or the interface keeps for itself,
 * not a choice of the user), `'set from code only'` (an option a host gives
 * the engine), or another short reason. A prefix covers the keys under it
 * (`'ui.responsive'` covers `'ui.responsive.preferredMode'`).
 * @public
 * @type {Readonly<Record<string, string>>}
 * @example
 * import { NOT_SHOWN_KEYS } from 'helios-web/ui';
 * NOT_SHOWN_KEYS['layout.runtime.state'];   // 'internal'
 */
export const NOT_SHOWN_KEYS = Object.freeze({
  // The whole state of a behavior as one object, which its own keys already show one by one.
  'behaviors.appearance.state': 'internal',
  // The run state and metadata of the layout (no positions); the Layout view shows the layout's keys.
  'layout.runtime.state': 'internal',
  // What the interface remembers of its responsive layout between visits.
  'ui.responsive': 'internal',
  // Options of the engine (`networkPersistence`, `positionPersistence`): whether a network and its positions are stored at all.
  'network.persistence.enabled': 'set from code only',
  'positions.persistence.enabled': 'set from code only',
  'positions.persistence.autosave': 'set from code only',
  'session.autosave': 'driven by the drafts setting (workspace.drafts) through the session catalogue; set from code otherwise',
});
