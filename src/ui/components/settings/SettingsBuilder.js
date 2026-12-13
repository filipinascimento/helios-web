/**
 * `SettingsBuilder`: the small factory functions a view's render function
 * receives as `ui`. They return library components, so that a view is a few
 * lines of calls and no element is built by hand.
 *
 * Specification: docs/ui/spec/04_settings.md, section 9.
 */
import { createElement } from '../../core/HeliosElement.js';
import { DEV, warnOnce } from '../../core/dev.js';
import { defaultRegistry } from '../../core/registry.js';
import { resolveControlKind } from '../../core/settings/controllerResolver.js';
import { settingValuesEqual } from '../../core/settings/equality.js';
import { HeliosButton } from '../controls/HeliosButton.js';
import { HeliosColorField } from '../controls/HeliosColorField.js';
import { HeliosInterval } from '../controls/HeliosInterval.js';
import { HeliosModeSwitch } from '../controls/HeliosModeSwitch.js';
import { HeliosNumberField } from '../controls/HeliosNumberField.js';
import { HeliosSegmented } from '../controls/HeliosSegmented.js';
import { HeliosSelect } from '../controls/HeliosSelect.js';
import { HeliosSwitch } from '../controls/HeliosSwitch.js';
import { HeliosTextField } from '../controls/HeliosTextField.js';
import { HeliosValueControl } from '../controls/HeliosValueControl.js';
import { registerBuiltinControls } from '../controls/kinds.js';
import { HeliosDisclosure } from './HeliosDisclosure.js';
import { HeliosSetting } from './HeliosSetting.js';
import { HeliosSettingGroup } from './HeliosSettingGroup.js';
import { HeliosSettingNote } from './HeliosSettingNote.js';
import { HeliosSettingRow } from './HeliosSettingRow.js';

function typeOf(value) {
  if (typeof value === 'boolean') return 'boolean';
  if (typeof value === 'number') return 'number';
  if (typeof value === 'string') return 'string';
  if (Array.isArray(value)) return 'array';
  return 'object';
}

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

/**
 * The implicit entries of one panel: the keys its views named without
 * registering them. The owner of the panel keeps one of these for as long as
 * the panel is registered, so that the entries outlive a closed panel.
 *
 * @public
 */
export class ImplicitSettings {
  #removers = new Map();
  #defaults = new Map();
  #token = Object.create(null);

  /** The keys that were registered. @returns {string[]} */
  get keys() { return [...this.#removers.keys()]; }

  /** The object the entries are filed under in the store. @returns {object} */
  get owner() { return this.#token; }

  /**
   * Whether a key was registered through this object.
   * @param {string} key
   * @returns {boolean}
   */
  has(key) { return this.#removers.has(key); }

  /**
   * The default a key was registered with: the first initial value seen.
   * @param {string} key
   * @returns {unknown}
   */
  defaultOf(key) { return this.#defaults.get(key); }

  /**
   * Records a registered key.
   * @param {string} key
   * @param {unknown} initial - Its default.
   * @param {() => void} remove - Removes the entry from the store.
   */
  add(key, initial, remove) {
    this.#removers.set(key, remove);
    this.#defaults.set(key, initial);
  }

  /** Removes every entry from its store: called when the panel is unregistered. */
  dispose() {
    for (const remove of this.#removers.values()) remove();
    this.#removers.clear();
    this.#defaults.clear();
  }
}

/**
 * Factory functions for the content of a settings panel.
 *
 * The first argument of a control factory is a key, and it decides how the
 * control is bound:
 *
 * - `null` or `undefined`: the control is standalone and starts at `initial`;
 * - a registered key or alias: the control is bound to that entry, and `initial` is ignored;
 * - any other text: an **implicit entry** is registered for the panel, with
 *   `initial` as its default, so that the value is saved with the session,
 *   has a mark and resets, with no registration code.
 *
 * @public
 * @example
 * const ui = new SettingsBuilder({ settings, owner: 'lab.hubs' });
 * body.append(
 *   ui.group('Highlight',
 *     ui.setting('behaviors.appearance.nodeSizeScale'),
 *     ui.row('Threshold', ui.number('lab.hubs.threshold', 3, { min: 0, max: 10 })),
 *     ui.more('Colours', ui.row('Hub colour', ui.color('lab.hubs.color', '#ffb000')))),
 * );
 */
export class SettingsBuilder {
  #document;
  #settings;
  #registry;
  #owner;
  #prefixes;
  #implicit;
  #ownsImplicit;
  #rows = new Map();

  /**
   * @param {object} [options]
   * @param {object} [options.settings] - The settings store. Needed by every call that names a key.
   * @param {string} [options.owner] - The id of the panel the builder works for. It names the panel in warnings and is the prefix its own keys start with.
   * @param {string[]} [options.keys] - The prefixes of the panel's own keys, when they are not its id.
   * @param {ImplicitSettings} [options.implicit] - Where implicit entries are recorded. Give the same object to every builder of one panel. Default: one of the builder's own, removed by `dispose()`.
   * @param {import('../../core/registry.js').UIRegistry} [options.registry] - Where `control(kind)` finds a kind. Default: the default registry.
   * @param {Document} [options.document] - Default: the page's document.
   */
  constructor({ settings = null, owner = '', keys = null, implicit = null, registry = defaultRegistry, document = globalThis.document } = {}) {
    this.#settings = settings;
    this.#owner = owner;
    this.#prefixes = Array.isArray(keys) && keys.length ? keys.map(String) : (owner ? [owner] : []);
    this.#ownsImplicit = !implicit;
    this.#implicit = implicit ?? new ImplicitSettings();
    this.#registry = registry;
    this.#document = document;
    for (const name of ['row', 'group', 'part', 'more', 'number', 'interval', 'toggle', 'select', 'segment', 'modeSwitch',
      'color', 'direction', 'text', 'action', 'get', 'set', 'follow', 'setting', 'effect', 'note', 'el', 'control']) {
      // A view may take the functions apart: const { row, number } = ui.
      this[name] = this[name].bind(this);
    }
  }

  /** The settings store. @returns {object | null} */
  get settings() { return this.#settings; }

  /** The implicit entries registered through this builder. @returns {ImplicitSettings} */
  get implicit() { return this.#implicit; }

  /**
   * Creates an element. For a Helios component pass the class.
   * @param {string | Function} tag
   * @param {Record<string, unknown> | null} [props]
   * @param {...(Node | string | null | undefined | false)} children
   * @returns {any}
   */
  el(tag, props = null, ...children) {
    return createElement(this.#document, tag, props, children);
  }

  /**
   * A labelled row around a control.
   * @param {string} label
   * @param {Node} control - A control from one of the factories, or any element.
   * @param {{ layout?: 'columns' | 'spread' | 'stacked' | 'bare', hint?: string, mark?: string }} [options] - `mark` is the settings key the row's mark follows when the control is not bound to it.
   * @returns {HeliosSettingRow}
   */
  row(label, control, { layout = 'columns', hint = '', mark = '' } = {}) {
    return this.el(HeliosSettingRow, { label, layout, hint, markFor: mark }, control);
  }

  /**
   * A group of rows under a heading.
   * @param {string | { id?: string, title?: string }} title - The heading, or `{ id, title }` to also give the group's id. An empty title draws no heading bar.
   * @param {...(Node | null | false | Array<Node | null | false>)} children - Flattened; `null` and `false` are skipped.
   * @returns {HeliosSettingGroup}
   */
  group(title, ...children) {
    const named = title && typeof title === 'object';
    return this.el(HeliosSettingGroup, { heading: named ? (title.title ?? '') : (title ?? ''), groupId: named ? (title.id ?? '') : '' }, children);
  }

  /**
   * A group that can open as its own panel.
   * @param {string} id - The section id.
   * @param {string} title
   * @param {...(Node | null | false)} children
   * @returns {HeliosSettingGroup}
   */
  part(id, title, ...children) {
    return this.el(HeliosSettingGroup, { heading: title ?? '', section: id }, children);
  }

  /**
   * A detachable group with a switch that turns it on and off.
   * @param {string} id - The section id.
   * @param {string} title
   * @param {string | { key: string, initial?: boolean }} toggleKey - The key of the switch. A key that is not registered becomes an implicit entry, off unless `initial` is true.
   * @param {...(Node | null | false)} children
   * @returns {HeliosSettingGroup}
   */
  effect(id, title, toggleKey, ...children) {
    const key = typeof toggleKey === 'object' && toggleKey ? toggleKey.key : toggleKey;
    const initial = typeof toggleKey === 'object' && toggleKey ? Boolean(toggleKey.initial) : false;
    this.#bind(key, initial);
    return this.el(HeliosSettingGroup, { heading: title ?? '', section: id, toggleKey: key }, children);
  }

  /**
   * A line that opens to show less-used settings.
   * @param {string | { name?: string, title?: string }} label - The text, or `{ name, title }`: with a name the disclosure remembers whether it is open.
   * @param {...(Node | null | false)} children
   * @returns {HeliosDisclosure}
   */
  more(label, ...children) {
    const named = label && typeof label === 'object';
    return this.el(HeliosDisclosure, { heading: named ? (label.title ?? '') : (label ?? ''), name: named ? (label.name ?? '') : '' }, children);
  }

  /**
   * A row for a registered key: label, control and mark come from its entry.
   * The same element is returned for the same key on every call, so a view
   * that renders again keeps its rows. For a key that is shown as a direction,
   * the choice between components and angles is kept under
   * `<key>.representation`, as `direction()` keeps it.
   * @param {string} key - A state key or alias.
   * @param {{ label?: string, hint?: string, control?: string, when?: string | boolean | Function, props?: object, layout?: string }} [options]
   * @returns {HeliosSetting}
   */
  setting(key, options = {}) {
    let row = this.#rows.get(key);
    if (!row) {
      row = this.el(HeliosSetting, { key });
      this.#rows.set(key, row);
      const kind = options.control || resolveControlKind(this.#store(key).entry?.(key) ?? null, (name) => name === 'direction');
      if (kind === 'direction') this.#bind(`${key}.representation`, 'xyz', { companionOf: key });
    }
    row.label = options.label ?? '';
    row.hint = options.hint ?? '';
    row.control = options.control ?? '';
    row.when = options.when ?? null;
    row.props = options.props ?? null;
    row.layout = options.layout ?? 'columns';
    return row;
  }

  /**
   * A number. With a finite range for the slider it is a value control (a
   * slider beside a field); without one, a number field.
   * @param {string | null} key
   * @param {number} initial
   * @param {{ min?: number, max?: number, sliderMin?: number, sliderMax?: number, step?: number, scale?: 'linear' | 'log', unit?: string }} [limits] - `min` and `max` bound the field; `sliderMin` and `sliderMax` are the ends of the slider, by default the same.
   * @param {(value: number) => void} [change] - Called with the new value after it was written.
   * @returns {HeliosValueControl | HeliosNumberField}
   */
  number(key, initial, limits = {}, change) {
    const { min, max, sliderMin, sliderMax, step, scale, unit } = limits ?? {};
    const softMin = sliderMin ?? min;
    const softMax = sliderMax ?? max;
    const ranged = finite(softMin) && finite(softMax);
    const props = { ...this.#bind(key, initial), min, max, step, unit };
    const control = ranged
      ? this.el(HeliosValueControl, { ...props, softMin, softMax, scale })
      : this.el(HeliosNumberField, props);
    return this.#follow(control, change);
  }

  /**
   * Two numbers that bound a range.
   * @param {string | null} key
   * @param {[number, number]} initial
   * @param {{ min?: number, max?: number, sliderMin?: number, sliderMax?: number, step?: number, scale?: 'linear' | 'log', allowReverse?: boolean }} [limits]
   * @param {(value: [number, number]) => void} [change]
   * @returns {HeliosInterval}
   */
  interval(key, initial, limits = {}, change) {
    const { min, max, sliderMin, sliderMax, step, scale, allowReverse } = limits ?? {};
    return this.#follow(this.el(HeliosInterval, { ...this.#bind(key, initial), min, max, softMin: sliderMin, softMax: sliderMax, step, scale, allowReverse }), change);
  }

  /**
   * An on-off switch.
   * @param {string | null} key
   * @param {boolean} initial
   * @param {(value: boolean) => void} [change]
   * @returns {HeliosSwitch}
   */
  toggle(key, initial, change) {
    return this.#follow(this.el(HeliosSwitch, this.#bind(key, Boolean(initial))), change);
  }

  /**
   * A choice from a list.
   * @param {string | null} key
   * @param {Array<unknown | [unknown, string] | { value: unknown, label: string }>} choices - Values, or `[value, label]` pairs.
   * @param {unknown} initial
   * @param {(value: unknown) => void} [change]
   * @returns {HeliosSelect}
   */
  select(key, choices, initial, change) {
    return this.#follow(this.el(HeliosSelect, { options: choices, ...this.#bind(key, initial) }), change);
  }

  /**
   * A choice among a few options, all in view.
   * @param {string | null} key
   * @param {Array<unknown | [unknown, string] | { value: unknown, label: string }>} options
   * @param {unknown} initial
   * @param {(value: unknown) => void} [change]
   * @returns {HeliosSegmented}
   */
  segment(key, options, initial, change) {
    return this.#follow(this.el(HeliosSegmented, { options, ...this.#bind(key, initial) }), change);
  }

  /**
   * A switch between two named modes.
   * @param {string | null} key
   * @param {Array<unknown | [unknown, string] | { value: unknown, label: string }>} options - Exactly two.
   * @param {unknown} initial
   * @param {(value: unknown) => (void | Promise<void>)} [change] - Without a key it may return a promise, for a change that takes time: the switch is busy until the promise settles, a choice made meanwhile is applied after it, and the switch returns to the mode from before when the promise rejects.
   * @returns {HeliosModeSwitch}
   */
  modeSwitch(key, options, initial, change) {
    const control = this.el(HeliosModeSwitch, { options, ...this.#bind(key, initial) });
    if (key != null || typeof change !== 'function') return this.#follow(control, change);
    // The change is the control's own way of applying a value: the control waits for it.
    control.apply = (value) => change(value);
    return control;
  }

  /**
   * A colour.
   * @param {string | null} key
   * @param {string} initial - A hexadecimal colour.
   * @param {(value: string) => void} [change]
   * @returns {HeliosColorField}
   */
  color(key, initial, change) {
    return this.#follow(this.el(HeliosColorField, this.#bind(key, initial)), change);
  }

  /**
   * A direction in space, edited on a globe. The choice between components
   * and angles is kept under `<key>.representation`.
   * @param {string | null} key
   * @param {number[]} initial - `[x, y, z]`.
   * @param {{ mode?: 'light' | 'axis', basis?: { toView(vector: number[]): number[], fromView(vector: number[]): number[] } }} [options]
   * @param {(value: number[]) => void} [change]
   * @returns {HTMLElement} A `HeliosDirectionGlobe`.
   */
  direction(key, initial, options = {}, change) {
    const binding = this.#bind(key, initial);
    if (key) this.#bind(`${key}.representation`, 'xyz', { companionOf: key });
    return this.#follow(this.control('direction', { ...options, ...binding }), change);
  }

  /**
   * A line of text.
   * @param {string | null} key
   * @param {string} initial
   * @param {(value: string) => void} [change]
   * @returns {HeliosTextField}
   */
  text(key, initial, change) {
    return this.#follow(this.el(HeliosTextField, this.#bind(key, initial ?? '')), change);
  }

  /**
   * A button.
   * @param {string} label
   * @param {(event: Event) => void} run - Called when the button is pressed.
   * @param {'default' | 'primary' | 'quiet' | 'danger'} [variant]
   * @returns {HeliosButton}
   */
  action(label, run, variant = 'default') {
    const button = this.el(HeliosButton, { label, variant });
    if (typeof run === 'function') button.addEventListener('click', run);
    return button;
  }

  /**
   * A line of muted explanatory text.
   * @param {string} text
   * @returns {HeliosSettingNote}
   */
  note(text) {
    return this.el(HeliosSettingNote, { text });
  }

  /**
   * A control of a registered kind, for kinds a plugin adds.
   * @param {string} kind - A kind of `registry.controls`: `'switch'`, `'value'`, `'direction'`, ...
   * @param {Record<string, unknown>} [props] - Properties of the control. `key` binds it.
   * @returns {HTMLElement}
   * @throws {Error} When no control is registered for the kind.
   */
  control(kind, props = {}) {
    registerBuiltinControls(this.#registry);
    const Class = this.#registry.controls.get(kind);
    if (!Class) throw new Error(`Helios UI: no control is registered for the kind "${kind}".`);
    return this.el(Class, props);
  }

  /**
   * Reads a value from the store.
   * @param {string} key
   * @param {unknown} [fallback] - Returned when the store has no value for the key.
   * @returns {unknown}
   */
  get(key, fallback) {
    const value = this.#store(key).get(key);
    return value === undefined || value === null ? fallback : value;
  }

  /**
   * Writes a value to the store, as a user's change.
   * @param {string} key
   * @param {unknown} value
   */
  set(key, value) {
    this.#store(key).set(key, value, { source: 'ui' });
  }

  /**
   * Tells the store about a value that changed elsewhere. A control bound to
   * the key needs no call: it follows the store. Kept so that code written
   * for the mockup runs.
   * @param {string} key
   * @param {unknown} value
   * @param {unknown} [previous] - The value before the change: the default of a key that was not seen yet.
   */
  follow(key, value, previous) {
    const settings = this.#store(key);
    if (previous !== undefined && this.#unregistered(key)) this.#bind(key, previous);
    if (settingValuesEqual(settings.get(key), value)) return;
    settings.set(key, value, { source: 'ui', reason: 'follow' });
  }

  /**
   * Removes the implicit entries the builder registered, when it keeps them
   * itself. A builder that was given an `implicit` object leaves them to it.
   */
  dispose() {
    if (this.#ownsImplicit) this.#implicit.dispose();
    this.#rows.clear();
  }

  #store(key) {
    if (!this.#settings) throw new Error(`Helios UI: the settings builder has no settings store, and "${key}" needs one.`);
    return this.#settings;
  }

  #unregistered(key) {
    const entry = this.#settings.entry(key);
    return !entry || entry.inferred === true;
  }

  // The properties that bind a control: its key, or its starting value. `companionOf` names the key this one
  // belongs to (the representation of a direction): it is the panel's own when that key is shown by the panel.
  #bind(key, initial, { companionOf = null } = {}) {
    if (key === null || key === undefined) return { value: initial };
    const settings = this.#store(key);
    if (this.#implicit.has(key)) {
      const first = this.#implicit.defaultOf(key);
      if (!settingValuesEqual(first, initial)) {
        warnOnce(`builder-default:${key}`, `Helios UI: the setting "${key}" was first shown with the default ${JSON.stringify(first)} and is now given ${JSON.stringify(initial)}. Its default stays ${JSON.stringify(first)}.`);
      }
      return { key };
    }
    if (!this.#unregistered(key)) return { key };
    if (typeof settings.register !== 'function') {
      throw new Error(`Helios UI: "${key}" is not a registered setting, and this settings store cannot register it.`);
    }
    if (DEV && !companionOf && this.#prefixes.length && !this.#prefixes.some((prefix) => key === prefix || key.startsWith(`${prefix}.`))) {
      warnOnce(`builder-prefix:${key}`, `Helios UI: the panel "${this.#owner}" uses the setting "${key}", which is not registered and is outside the panel's own keys (${this.#prefixes.join(', ')}). Check the spelling of the key.`);
    }
    const remove = settings.register(key, { type: typeOf(initial), default: initial, scope: 'workspace', persist: true }, { owner: this.#implicit.owner });
    this.#implicit.add(key, initial, remove);
    return { key };
  }

  // Calls `change` with the new value after the control wrote it.
  #follow(control, change) {
    if (typeof change === 'function') {
      control.addEventListener('change', (event) => {
        // The control's own event, not one of a part inside it.
        if (event.target === control && event.detail) change(event.detail.value);
      });
    }
    return control;
  }
}
