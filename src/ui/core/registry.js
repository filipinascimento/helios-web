/**
 * Registries: named collections of panels, tools, commands, arrangements,
 * analysis methods, channel methods, generators, presets, controls, icons, strings and themes.
 * A workspace owns a registry that inherits from the default one.
 *
 * Specification: docs/ui/spec/01_architecture.md, section 8.
 */

import { AnalysisCollection } from './analysisCollection.js';
import { normalizeChannelMethod } from './channelMethodSpec.js';
import { normalizeGenerator } from './generatorSpec.js';
import { normalizeArrangementSpec } from './arrangementSpec.js';
import { CommandCollection } from './commands.js';
import { PanelCollection } from './panelCollection.js';
import { RegistryCollection } from './RegistryCollection.js';
import { normalizeToolSpec } from './toolSpec.js';

export { RegistryCollection };

/** Names of the collections whose entries are objects with an `id`. */
export const SPEC_COLLECTIONS = Object.freeze(['panels', 'tools', 'commands', 'arrangements', 'analysis', 'channelMethods', 'generators', 'presets']);

/** What checks the entries of a collection before they are stored. */
const PREPARE = Object.freeze({
  arrangements: normalizeArrangementSpec, tools: normalizeToolSpec, channelMethods: normalizeChannelMethod, generators: normalizeGenerator,
});

/** The collections that have a class of their own, with more than the methods of every collection. */
const OWN_CLASS = Object.freeze({ commands: CommandCollection, panels: PanelCollection, analysis: AnalysisCollection });

/** Names of the collections that map an id to a value. */
export const KEYED_COLLECTIONS = Object.freeze(['controls', 'components', 'settingRenderers', 'palettes', 'icons', 'strings', 'themes']);

/**
 * A set of named collections. A registry made with `parent` sees the parent's
 * entries and keeps its own additions to itself.
 *
 * @public
 * @example
 * const registry = new UIRegistry({ parent: defaultRegistry });
 * registry.panels.register({ id: 'lab.counts', name: 'Counts', render({ body }) { body.textContent = '42'; } });
 */
export class UIRegistry {
  /**
   * @param {{ parent?: UIRegistry | null }} [options]
   */
  constructor({ parent = null } = {}) {
    this.parent = parent;
    for (const name of SPEC_COLLECTIONS) {
      const Own = OWN_CLASS[name];
      /** @type {RegistryCollection<any>} */
      this[name] = Own
        ? new Own({ parent: parent?.[name] ?? null })
        : new RegistryCollection(name, { parent: parent?.[name] ?? null, prepare: PREPARE[name] ?? null });
    }
    for (const name of KEYED_COLLECTIONS) {
      this[name] = new RegistryCollection(name, { parent: parent?.[name] ?? null, keyed: true });
    }
  }
}

/**
 * The registry every workspace inherits from. Built-in views, tools, controls
 * and icons are registered here by `registerBuiltins()`.
 * @public
 */
export const defaultRegistry = new UIRegistry();
