import { HeliosElement } from '../../core/HeliosElement.js';
import { clearExplicit, isExplicit, setInternal } from '../../core/properties.js';
import { warnOnce } from '../../core/dev.js';
import { resolveControlKind } from '../../core/settings/controllerResolver.js';
import { HeliosButton } from '../controls/HeliosButton.js';
import { registerBuiltinControls } from '../controls/kinds.js';
import { HeliosDisclosure } from './HeliosDisclosure.js';
import { HeliosSetting } from './HeliosSetting.js';
import { HeliosSettingGroup } from './HeliosSettingGroup.js';
import { HeliosSettingNote } from './HeliosSettingNote.js';
import { SettingsBuilder } from './SettingsBuilder.js';
import { normalizePanelSchema, panelSchemaKeys } from './schema.js';
import { settingsViewStyles } from './HeliosSettingsView.styles.js';

// Puts the nodes in a parent, in order, touching the page only when something differs.
function place(parent, nodes) {
  const current = parent.childNodes;
  if (current.length === nodes.length && nodes.every((node, index) => current[index] === node)) return;
  parent.replaceChildren(...nodes);
}

/**
 * Draws groups and rows from a schema: how a panel with nothing but settings
 * is written without code, and how the 0.12 panel schemas keep working.
 *
 * Each section becomes a `HeliosSettingGroup`, each key a `HeliosSetting`,
 * each disclosure a `HeliosDisclosure`. Changing `schema` or `tab` keeps the
 * rows whose keys are still shown.
 *
 * @public
 * @example
 * view.schema = {
 *   id: 'lab.hubs',
 *   sections: [
 *     { id: 'highlight', title: 'Highlight', toggleKey: 'lab.highlight.enabled',
 *       items: ['lab.highlight.threshold',
 *               { type: 'disclosure', title: 'Colours', items: ['lab.highlight.color'] }] },
 *   ],
 * };
 */
export class HeliosSettingsView extends HeliosElement {
  static tag = 'helios-settings-view';

  static styles = [settingsViewStyles];

  static properties = {
    /**
     * What to draw: `{ id, title?, sections: [{ id, title?, tab?, detachable?, toggleKey?, items }] }`.
     * An item is a state key, `{ key, label?, control?, when?, props?, layout? }`,
     * `{ type: 'custom', id, keyPrefix? }`, `{ type: 'disclosure', title, name?, items }`,
     * `{ type: 'action', label, command, variant? }` or `{ type: 'note', text }`.
     */
    schema: { type: Object, attribute: false, default: null },
    /** Draws only the sections of this tab, and those that name no tab. Empty draws all. */
    tab: { type: String, default: '' },
    /** Renderers of `custom` items, by item id, in a `Map` or an object: `(item, context) => Node`. They come before those of `registry.settingRenderers`. */
    renderers: { type: Object, attribute: false, default: null },
  };

  #groups = new Map();   // section id to group
  #rows = new Map();     // key to row
  #parts = new Map();    // path to disclosure, note, action or custom node
  #builder = null;
  #built = false;

  disconnected() {
    this.#builder?.dispose();
    this.#builder = null;
  }

  contextChanged(key) {
    if (key === 'settings' || key === 'registry') {
      this.#built = false;
      this.requestUpdate();
    }
  }

  update(changed) {
    if (!this.#built || changed.has('schema') || changed.has('tab') || changed.has('renderers')) this.#build();
  }

  /** The normalized schema. @returns {{ id: string, title: string, dock: string | null, sections: object[] }} */
  get normalizedSchema() {
    return normalizePanelSchema(this.schema ?? {});
  }

  /** Every key the schema names, for a mark that covers the whole view. @returns {string[]} */
  get keys() {
    return panelSchemaKeys(this.normalizedSchema);
  }

  /** The groups that are shown, in order. @returns {HeliosSettingGroup[]} */
  get groupElements() {
    return [...this.children].filter((child) => child instanceof HeliosSettingGroup);
  }

  /**
   * The row of a key, when the view shows one. For a key that is shown more
   * than once, the first.
   * @param {string} key
   * @returns {HeliosSetting | null}
   */
  rowOf(key) {
    return this.#rows.get(key) ?? null;
  }

  /** Draws the schema again, for example after a renderer was registered. */
  refresh() {
    this.#built = false;
    return this.requestUpdate();
  }

  /**
   * Creates the group of a section. Override for a different container.
   * @protected
   * @param {object} section - The normalized section.
   * @returns {HeliosSettingGroup}
   */
  // eslint-disable-next-line no-unused-vars
  createGroup(section) {
    return this.el(HeliosSettingGroup);
  }

  /**
   * Draws a `custom` item, or a key that has no control of its own. The
   * default looks for a renderer by the item's id (or the key) in
   * `renderers`, then in `registry.settingRenderers`.
   * @protected
   * @param {object} item - The item; a key that has no control arrives as `{ type: 'custom', id: key, key }`.
   * @param {object} context - `{ view, settings, registry, ui, item }`.
   * @returns {Node | null} `null` when nothing draws the item.
   */
  renderCustom(item, context) {
    const renderer = this.#renderer(item.id);
    return typeof renderer === 'function' ? renderer(item, context) ?? null : null;
  }

  #renderer(id) {
    const own = this.renderers;
    if (own) {
      const found = own instanceof Map ? own.get(id) : own[id];
      if (typeof found === 'function') return found;
    }
    return this.context('registry')?.settingRenderers?.get(id) ?? null;
  }

  #build() {
    this.#built = true;
    const settings = this.context('settings') ?? null;
    const registry = this.context('registry');
    registerBuiltinControls(registry);
    const schema = this.normalizedSchema;
    this.#builder ??= new SettingsBuilder({ settings, registry, owner: schema.id, document: this.ownerDocument });
    const state = {
      settings,
      registry,
      used: { groups: new Set(), rows: new Set(), parts: new Set() },
      unknown: [],
      undrawn: [],
      context: { view: this, settings, registry, ui: this.#builder },
    };
    const groups = [];
    schema.sections.forEach((section, index) => {
      if (this.tab && section.tab && section.tab !== this.tab) return;
      const id = section.id || `section-${index}`;
      const children = this.#items(section.items, id, state);
      // A section whose items all need a renderer that is not there draws nothing.
      if (!children.length && !section.toggleKey) return;
      let group = this.#groups.get(id);
      if (!group) {
        group = this.createGroup(section);
        this.#groups.set(id, group);
      }
      group.heading = section.title ?? '';
      group.groupId = id;
      group.section = section.detachable ? id : '';
      group.toggleKey = section.toggleKey ?? '';
      place(group.contentRoot, children);
      state.used.groups.add(id);
      groups.push(group);
    });
    place(this, groups);
    // What is no longer shown is let go.
    for (const [cache, used] of [[this.#groups, state.used.groups], [this.#rows, state.used.rows], [this.#parts, state.used.parts]]) {
      for (const key of [...cache.keys()]) if (!used.has(key)) cache.delete(key);
    }
    const name = schema.id || 'settings view';
    if (state.unknown.length) {
      warnOnce(`settings-view-unknown:${name}:${state.unknown.join(',')}`, `Helios UI: the schema "${name}" names settings that are not registered; they are not shown: ${state.unknown.join(', ')}.`);
    }
    if (state.undrawn.length) {
      warnOnce(`settings-view-undrawn:${name}:${state.undrawn.join(',')}`, `Helios UI: the schema "${name}" has items that need a renderer and have none; they are not shown: ${state.undrawn.join(', ')}. Register one in registry.settingRenderers or give the view "renderers".`);
    }
  }

  #items(items, path, state) {
    const nodes = [];
    (items ?? []).forEach((raw, index) => {
      const item = typeof raw === 'string' ? { key: raw } : raw;
      if (!item || typeof item !== 'object') return;
      const node = this.#item(item, `${path}/${item.type ?? 'key'}:${item.id ?? item.name ?? item.key ?? index}`, state);
      if (node) nodes.push(node);
    });
    return nodes;
  }

  #item(item, path, state) {
    switch (item.type) {
      case 'custom':
        return this.#custom(item, item.id, path, state);
      case 'disclosure': {
        const children = this.#items(item.items, path, state);
        if (!children.length) return null;
        const disclosure = this.#part(path, state, () => this.el(HeliosDisclosure));
        disclosure.heading = item.title ?? '';
        disclosure.name = item.name ?? '';
        place(disclosure.contentRoot, children);
        return disclosure;
      }
      case 'action': {
        const wrapper = this.#part(path, state, () => this.el('div', { class: 'helios-settings-view__action' }, this.el(HeliosButton)));
        const button = wrapper.firstElementChild;
        button.label = item.label ?? '';
        button.command = item.command ?? '';
        button.variant = item.variant ?? 'default';
        return wrapper;
      }
      case 'note': {
        const note = this.#part(path, state, () => this.el(HeliosSettingNote));
        note.text = item.text ?? '';
        return note;
      }
      default:
        return typeof item.key === 'string' && item.key ? this.#row(item, path, state) : null;
    }
  }

  #row(item, path, state) {
    const key = item.key;
    const entry = state.settings?.entry(key) ?? null;
    if (!entry) {
      state.unknown.push(key);
      return null;
    }
    const kind = item.control || resolveControlKind(entry, (candidate) => state.registry.controls.has(candidate));
    if (kind === 'none') return this.#custom({ type: 'custom', id: key, key }, key, path, state);
    // A key that is shown twice has a row for each place.
    let name = key;
    for (let count = 2; state.used.rows.has(name); count += 1) name = `${key}#${count}`;
    let row = this.#rows.get(name);
    if (!row) {
      row = this.el(HeliosSetting, { key });
      this.#rows.set(name, row);
    }
    state.used.rows.add(name);
    row.label = item.label ?? '';
    row.control = item.control ?? '';
    row.when = item.when ?? null;
    // Without a layout of its own the row takes the one its control asks for.
    if (item.layout) row.layout = item.layout;
    else if (isExplicit(row, 'layout')) {
      clearExplicit(row, 'layout');
      setInternal(row, 'layout', 'columns');
    }
    row.props = this.#propsOf(item);
    return row;
  }

  // The 0.12 item fields that describe a range are given to the control.
  #propsOf(item) {
    const props = {};
    if (Number.isFinite(item.inputMin)) props.min = item.inputMin;
    if (Number.isFinite(item.inputMax)) props.max = item.inputMax;
    if (Array.isArray(item.suggested) && item.suggested.length === 2) [props.softMin, props.softMax] = item.suggested;
    if (Number.isFinite(item.step)) props.step = item.step;
    Object.assign(props, item.props ?? {});
    return Object.keys(props).length ? props : null;
  }

  #custom(item, id, path, state) {
    if (state.used.parts.has(path)) return null;
    let node = this.#parts.get(path);
    if (!node) {
      node = this.renderCustom(item, { ...state.context, item });
      if (!node) {
        state.undrawn.push(id);
        return null;
      }
      this.#parts.set(path, node);
    }
    state.used.parts.add(path);
    return node;
  }

  #part(path, state, create) {
    let node = this.#parts.get(path);
    if (!node) {
      node = create();
      this.#parts.set(path, node);
    }
    state.used.parts.add(path);
    return node;
  }
}
