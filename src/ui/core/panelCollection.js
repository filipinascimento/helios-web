/**
 * The `panels` collection of a registry: panel specifications by id, what a
 * host added to a panel (`extend`), and what it changed of a panel without
 * code (`configure`).
 *
 * Specification: docs/ui/spec/15_extending_and_reuse.md, section 7.
 */

import { preparePanelEntry } from './panelSpec.js';
import { RegistryCollection } from './RegistryCollection.js';

/**
 * A group that a host adds to a tab of a panel.
 * @typedef {object} PanelContribution
 * @property {string} id - Unique among the contributions to this panel in this registry.
 * @property {string} [tab] - The tab it appears in. Default: the first tab of the panel.
 * @property {string} [before] - The id of a group of the view: the contribution is placed before it.
 * @property {string} [after] - The id of a group of the view: the contribution is placed after it. Without `before` and `after` it goes to the end of the tab.
 * @property {string[]} [requires] - Capabilities, as for a panel.
 * @property {(context: object) => (Node | Array<Node | null | false> | null)} render - Returns what is drawn. It receives what a panel's render function receives; `ui` is the settings builder.
 */

/**
 * What `configure` changes of a panel.
 * @typedef {object} PanelConfiguration
 * @property {string[]} [hiddenTabs] - Tabs that are not shown. The last tab of a panel is never hidden.
 * @property {string[]} [hiddenGroups] - Ids of groups that are not drawn. A section with such an id cannot open as a panel.
 * @property {string[]} [tabOrder] - Tab ids in the order they are shown; tabs that are not named follow in their own order.
 * @property {number} [width] - The preferred width in pixels.
 * @property {string} [name] - The title in the header.
 * @property {string} [shortName] - The label in the navigation rail.
 */

const LISTS = Object.freeze(['hiddenTabs', 'hiddenGroups', 'tabOrder']);

function fail(message) {
  throw new TypeError(`Helios UI: ${message}`);
}

function checkConfiguration(panelId, options) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) fail(`the configuration of the panel "${panelId}" is an object.`);
  const result = {};
  for (const name of LISTS) {
    if (options[name] == null) continue;
    if (!Array.isArray(options[name]) || options[name].some((item) => typeof item !== 'string' || !item)) {
      fail(`"${name}" in the configuration of the panel "${panelId}" is a list of ids.`);
    }
    result[name] = Object.freeze([...options[name]]);
  }
  if (options.width != null) {
    if (!(typeof options.width === 'number' && Number.isFinite(options.width) && options.width > 0)) {
      fail(`"width" in the configuration of the panel "${panelId}" is a positive number of pixels.`);
    }
    result.width = options.width;
  }
  for (const name of ['name', 'shortName']) {
    if (options[name] == null) continue;
    if (typeof options[name] !== 'string' || !options[name].trim()) fail(`"${name}" in the configuration of the panel "${panelId}" is a text.`);
    result[name] = options[name];
  }
  return Object.freeze(result);
}

// Several configurations of one panel as one: lists are joined, and for the rest the latest wins.
function merge(layers) {
  const merged = {};
  for (const layer of layers) {
    for (const [name, value] of Object.entries(layer)) {
      if (name === 'hiddenTabs' || name === 'hiddenGroups') merged[name] = [...new Set([...(merged[name] ?? []), ...value])];
      else merged[name] = value;
    }
  }
  return merged;
}

// The specification of a panel as a configuration changes it. The object is frozen, as the one it was made from.
function configured(spec, options) {
  const hiddenTabs = options.hiddenTabs ?? [];
  const order = options.tabOrder ?? [];
  let ids = Object.keys(spec.tabs);
  const shown = ids.filter((id) => !hiddenTabs.includes(id));
  // A panel keeps a tab: when every tab is hidden, the first stays.
  ids = shown.length ? shown : ids.slice(0, 1);
  ids = [...order.filter((id) => ids.includes(id)), ...ids.filter((id) => !order.includes(id))];
  const tabs = {};
  for (const id of ids) tabs[id] = spec.tabs[id];
  const hiddenGroups = options.hiddenGroups ?? [];
  const sections = {};
  for (const [id, entry] of Object.entries(spec.sections ?? {})) {
    if (Object.hasOwn(tabs, entry.tab) && !hiddenGroups.includes(id)) sections[id] = entry;
  }
  const name = options.name ?? spec.name;
  return Object.freeze({
    ...spec,
    name,
    // A rail label that was the name follows the name.
    shortName: options.shortName ?? (spec.shortName === spec.name ? name : spec.shortName),
    tabs: Object.freeze(tabs),
    sections: Object.freeze(sections),
    openTab: spec.openTab != null && Object.hasOwn(tabs, spec.openTab) ? spec.openTab : undefined,
    width: options.width ?? spec.width,
    hiddenGroups: Object.freeze([...new Set([...(spec.hiddenGroups ?? []), ...hiddenGroups])]),
  });
}

/**
 * The `panels` collection of a registry. Besides the methods of every
 * collection it takes additions to a panel and changes of a panel; both
 * apply to this registry and to those that inherit from it, and each call
 * returns the function that undoes it.
 *
 * `get`, `list` and `entries` give a panel as it is configured.
 *
 * @public
 * @extends {RegistryCollection<import('./panelSpec.js').PanelSpec>}
 * @example
 * const remove = ui.panels.extend('scene', {
 *   id: 'lab.fog',
 *   tab: 'canvas',
 *   after: 'shading',
 *   render: ({ ui: build }) => build.group('Fog', build.setting('lab.fog.enabled')),
 * });
 * const undo = ui.panels.configure('scene', { hiddenTabs: ['advanced'], width: 360 });
 */
export class PanelCollection extends RegistryCollection {
  #inherited;
  #contributions = new Map();    // panel id → Map of contribution id → contribution
  #configurations = new Map();   // panel id → the configurations, in the order they were made
  #derived = new WeakMap();      // a specification → { options, spec }: what it is with the configuration in force

  /**
   * @param {{ parent?: PanelCollection | null }} [options]
   */
  constructor({ parent = null } = {}) {
    super('panels', { parent, prepare: preparePanelEntry });
    this.#inherited = parent ?? null;
  }

  inherit(parent) {
    this.#inherited = parent ?? null;
    super.inherit(parent);
  }

  get(id) {
    return this.#apply(super.get(id));
  }

  /**
   * Every visible panel as `[id, spec]`, with the groups added to its tabs.
   * @returns {Array<[string, import('./panelSpec.js').PanelSpec]>}
   */
  entries() {
    return super.entries().map(([id, spec]) => [id, this.#apply(spec)]);
  }

  /**
   * Adds a group to a tab of a panel. The panel need not be registered yet.
   * Open panels that show the tab draw it again.
   * @param {string} panelId
   * @param {PanelContribution} contribution
   * @returns {() => void} Takes the contribution away.
   * @throws {TypeError} When the contribution has no id or no `render`, or its id is taken for this panel in this registry.
   */
  extend(panelId, contribution) {
    if (typeof panelId !== 'string' || !panelId) fail('extend(panelId, contribution) needs the id of a panel.');
    if (!contribution || typeof contribution !== 'object') fail(`the contribution to the panel "${panelId}" is an object.`);
    const { id } = contribution;
    if (typeof id !== 'string' || !id) fail(`a contribution to the panel "${panelId}" needs an id.`);
    if (typeof contribution.render !== 'function') fail(`the contribution "${id}" to the panel "${panelId}" needs a render function.`);
    for (const name of ['tab', 'before', 'after']) {
      if (contribution[name] != null && (typeof contribution[name] !== 'string' || !contribution[name])) {
        fail(`"${name}" of the contribution "${id}" to the panel "${panelId}" is an id.`);
      }
    }
    let own = this.#contributions.get(panelId);
    if (own?.has(id)) fail(`the panel "${panelId}" already has a contribution "${id}".`);
    if (!own) {
      own = new Map();
      this.#contributions.set(panelId, own);
    }
    const entry = Object.freeze({ ...contribution, requires: Object.freeze(Array.isArray(contribution.requires) ? [...contribution.requires] : []) });
    own.set(id, entry);
    this.notify({ type: 'extend', id: panelId });
    return () => {
      if (own.get(id) !== entry) return;
      own.delete(id);
      this.notify({ type: 'extend', id: panelId });
    };
  }

  /**
   * What was added to a tab of a panel: the contributions of the registries
   * this one inherits from, then its own, each in the order they were made.
   * @param {string} panelId
   * @param {string} [tab] - Without it, the contributions to every tab.
   * @returns {PanelContribution[]}
   */
  contributions(panelId, tab) {
    const own = [...(this.#contributions.get(panelId)?.values() ?? [])];
    const inherited = (this.#inherited?.contributions?.(panelId) ?? []).filter((entry) => !own.some((mine) => mine.id === entry.id));
    const all = [...inherited, ...own];
    if (tab == null) return all;
    const first = Object.keys(this.get(panelId)?.tabs ?? {})[0] ?? tab;
    return all.filter((entry) => (entry.tab ?? first) === tab);
  }

  /**
   * Changes a panel without code: hides tabs and groups, orders the tabs,
   * sets the width and the name. The panel need not be registered yet.
   * @param {string} panelId
   * @param {PanelConfiguration} options
   * @returns {() => void} Undoes this configuration.
   * @throws {TypeError} When an option has the wrong form.
   */
  configure(panelId, options) {
    if (typeof panelId !== 'string' || !panelId) fail('configure(panelId, options) needs the id of a panel.');
    const layer = checkConfiguration(panelId, options);
    const layers = this.#configurations.get(panelId) ?? [];
    this.#configurations.set(panelId, [...layers, layer]);
    this.notify({ type: 'configure', id: panelId });
    return () => {
      const now = this.#configurations.get(panelId) ?? [];
      if (!now.includes(layer)) return;
      const left = now.filter((candidate) => candidate !== layer);
      if (left.length) this.#configurations.set(panelId, left);
      else this.#configurations.delete(panelId);
      this.notify({ type: 'configure', id: panelId });
    };
  }

  /**
   * The configuration of a panel in force: that of the registries this one
   * inherits from, with its own over it.
   * @param {string} panelId
   * @returns {PanelConfiguration | null} `null` for a panel that was not configured.
   */
  configuration(panelId) {
    const inherited = this.#inherited?.configuration?.(panelId) ?? null;
    const own = this.#configurations.get(panelId) ?? null;
    if (!inherited && !own) return null;
    return merge([...(inherited ? [inherited] : []), ...(own ?? [])]);
  }

  // A panel as this registry configures it. What a parent configured is in the specification it gave.
  #apply(spec) {
    if (!spec) return spec;
    const layers = this.#configurations.get(spec.id);
    if (!layers) return spec;
    const cached = this.#derived.get(spec);
    if (cached?.layers === layers) return cached.spec;
    const made = configured(spec, merge(layers));
    this.#derived.set(spec, { layers, spec: made });
    return made;
  }
}
