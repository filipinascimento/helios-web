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
  // The collections are made in the constructor, from SPEC_COLLECTIONS and KEYED_COLLECTIONS; these declare their types.
  /** Panel specifications by id. @type {PanelCollection} */
  panels;
  /** Tool specifications by id: the buttons of the canvas toolbar. @type {RegistryCollection<import('./toolSpec.js').ToolSpec>} */
  tools;
  /** Commands by id. @type {CommandCollection} */
  commands;
  /** Arrangements of the docks by id. @type {RegistryCollection<Readonly<import('../components/docks/ArrangementModel.js').ArrangementSpec>>} */
  arrangements;
  /** Analysis methods by id. @type {AnalysisCollection} */
  analysis;
  /** The ways an attribute drives a visual channel, by id. @type {RegistryCollection<import('../components/editors/channelMethodRegistry.js').ChannelMethod>} */
  channelMethods;
  /** Network generators by id. @type {RegistryCollection<Readonly<import('./generatorSpec.js').NetworkGenerator>>} */
  generators;
  /** Presets of an interface by id. @type {RegistryCollection<import('../workspace/presets.js').PresetSpec>} */
  presets;
  /** Control classes by the type of a setting, and by name. @type {RegistryCollection<typeof import('./HeliosElement.js').HeliosElement>} */
  controls;
  /** Component classes by role: `'dialog'`, `'window'`, `'notice'`, `'menu'`. @type {RegistryCollection<typeof import('./HeliosElement.js').HeliosElement>} */
  components;
  /** Renderers of the `custom` items of a settings schema, by item id. @type {RegistryCollection<(item: object, context: object) => Node | null>} */
  settingRenderers;
  /** Colour palettes by key. @type {RegistryCollection<import('../components/editors/palettes.js').PaletteEntry>} */
  palettes;
  /** Icons by name. @type {RegistryCollection<import('./icons.js').IconData>} */
  icons;
  /** Texts of the interface by key. @type {RegistryCollection<string>} */
  strings;
  /** Themes by name. @type {RegistryCollection<import('../theme/Theme.js').ThemeDefinition>} */
  themes;

  /**
   * @param {{ parent?: UIRegistry | null }} [options]
   */
  constructor({ parent = null } = {}) {
    this.parent = parent;
    for (const name of SPEC_COLLECTIONS) {
      const Own = OWN_CLASS[name];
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
export const defaultRegistry = /* @__PURE__ */ new UIRegistry();

/**
 * Registers a panel in the default registry, which every workspace inherits:
 * the panel gets a button in the navigation and opens like a built-in one.
 * `ui.panels.register(spec)` registers for one workspace only.
 * @public
 * @param {import('./panelSpec.js').PanelSpec} spec - `{ id, name, … }` with a `view`, a `render` function or a `schema`.
 * @param {UIRegistry} [registry] - Default: the default registry.
 * @returns {() => void} Removes the panel.
 * @throws {TypeError} When the specification is not valid.
 * @throws {Error} When the id is taken in that registry.
 * @example
 * import { registerPanel } from 'helios-web/ui';
 * registerPanel({
 *   id: 'network-counts', name: 'Network counts', shortName: 'Counts', group: 'Data',
 *   render({ body, helios, signal }) {
 *     const counts = document.createElement('output');
 *     const update = () => { counts.textContent = `${helios.network.nodeCount} nodes · ${helios.network.edgeCount} edges`; };
 *     update();
 *     body.append(counts);
 *     helios.network.on('topology:changed', update, { signal });
 *   },
 * });
 */
export function registerPanel(spec, registry = defaultRegistry) {
  return registry.panels.register(spec);
}
