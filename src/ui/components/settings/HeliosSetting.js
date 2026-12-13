import { warnOnce } from '../../core/dev.js';
import { collectProperties } from '../../core/properties.js';
import { resolveControlKind } from '../../core/settings/controllerResolver.js';
import { registerBuiltinControls } from '../controls/kinds.js';
import { HeliosSettingRow } from './HeliosSettingRow.js';
import { humanizeControlLabel } from './schema.js';

// Attributes of the row that are passed on to its control while they change.
const FORWARDED = Object.freeze([
  'min', 'max', 'step', 'soft-min', 'soft-max', 'scale', 'options', 'unit', 'digits', 'allow-reverse',
  'disabled', 'read-only', 'placeholder',
]);

/**
 * One setting, shown as a row: it reads the entry of its key, chooses the
 * control, binds it, and shows the mark.
 *
 * @public
 * @example
 * <helios-setting key="behaviors.labels.fontSizeScale"></helios-setting>
 * <helios-setting key="behaviors.appearance.nodeSizeScale" min="0" max="100" soft-max="3" step="0.01"></helios-setting>
 * <helios-setting key="behaviors.appearance.shadedLightColor" control="color" when="behaviors.appearance.shadedEnabled"></helios-setting>
 */
export class HeliosSetting extends HeliosSettingRow {
  static tag = 'helios-setting';

  static properties = {
    /** A key of the nearest settings store. An alias is accepted. */
    key: { type: String, default: '' },
    /** A control kind, instead of the one the entry asks for: `value`, `number`, `switch`, `select` and so on. */
    control: { type: String, default: '' },
    /** The row is shown while this holds: a key, `'!key'`, or a function `(get) => boolean`. */
    when: { type: Object, attribute: 'when', default: null },
    /** Properties given to the control. */
    props: { type: Object, attribute: 'props', default: null },
  };

  static get observedAttributes() {
    return [...super.observedAttributes, ...FORWARDED];
  }

  #settings = null;
  #entry = null;
  #element = null;
  #kind = 'none';
  #built = false;
  #resolved = '';
  #watched = new Map();
  #shown = true;
  #whenStale = true;

  attributeChangedCallback(attribute, previous, value) {
    if (FORWARDED.includes(attribute)) {
      if (previous !== value && this.#element) forward(this.#element, attribute, value);
      return;
    }
    super.attributeChangedCallback(attribute, previous, value);
  }

  disconnected() {
    super.disconnected();
    for (const stop of this.#watched.values()) stop();
    this.#watched.clear();
    this.#settings = null;
    this.#built = false;
    this.#whenStale = true;
  }

  contextChanged(key) {
    super.contextChanged(key);
    if (key === 'settings' || key === 'registry') {
      this.#built = false;
      this.requestUpdate();
    }
  }

  update(changed) {
    if (!this.#built || changed.has('key') || changed.has('control')) this.#build();
    else if (changed.has('props') && this.#element && this.props) Object.assign(this.#element, this.props);
    if (this.#whenStale || changed.has('when')) this.#shown = this.#evaluate();
    const hide = this.#kind === 'none' || !this.#shown;
    if (this.hidden !== hide) this.hidden = hide;
    super.update(changed);
  }

  /** The control of the row, when the key has one. @returns {HTMLElement | null} */
  get controlElement() {
    return this.#element ?? super.controlElement;
  }

  /** The kind of the control: `'value'`, `'switch'`, ..., or `'none'` when the row draws nothing. @returns {string} */
  get kind() {
    return this.#kind;
  }

  get labelText() {
    return this.label || this.#resolved;
  }

  get hintText() {
    return this.hint || this.#entry?.ui?.description || '';
  }

  get markKey() {
    return this.#element ? this.key : '';
  }

  /**
   * Chooses the control again, after an entry was registered or a control
   * kind was replaced.
   */
  refresh() {
    this.#built = false;
    this.requestUpdate();
    super.refresh();
  }

  /**
   * Creates the control of a kind. Override to wrap or replace the control
   * for some keys.
   * @protected
   * @param {string} kind - A control kind.
   * @param {object} entry - The entry of the key.
   * @returns {HTMLElement | null} `null` when the kind has no class.
   */
  // eslint-disable-next-line no-unused-vars
  createControl(kind, entry) {
    const Class = this.#classOf(kind);
    return Class ? this.el(Class, { key: this.key }) : null;
  }

  /**
   * The label of an entry when the row has none of its own. Override to
   * translate or shorten labels.
   * @protected
   * @param {object | null} entry
   * @returns {string}
   */
  resolveLabel(entry) {
    return entry?.ui?.label || humanizeControlLabel(this.key);
  }

  #classOf(kind) {
    const controls = this.context('registry')?.controls;
    if (controls && !controls.has(kind)) registerBuiltinControls();
    return controls?.get(kind) ?? null;
  }

  #build() {
    this.#built = true;
    const key = this.key;
    const settings = key ? this.context('settings') ?? null : null;
    if (settings !== this.#settings) {
      this.#settings = settings;
      this.#whenStale = true;
    }
    const entry = settings ? settings.entry(key) : null;
    this.#entry = entry;
    this.#resolved = this.resolveLabel(entry);
    let kind = 'none';
    if (key && !settings) {
      warnOnce(`setting-store:${key}`, `Helios UI: <helios-setting key="${key}"> has no settings store around it and draws nothing.`);
    } else if (key && !entry) {
      warnOnce(`setting-key:${key}`, `Helios UI: no setting is registered for the key "${key}". Its row is not drawn.`);
    } else if (entry) {
      kind = this.control || resolveControlKind(this.#ranged(entry), (name) => Boolean(this.#classOf(name)));
      if (kind === 'none') {
        warnOnce(`setting-none:${key}`, `Helios UI: the setting "${key}" has no control of its own (controller "${entry.ui?.controller ?? 'none'}"). A view must draw it.`);
      } else if (!this.#classOf(kind)) {
        warnOnce(`setting-kind:${kind}`, `Helios UI: no control is registered for the kind "${kind}" (setting "${key}").`);
        kind = 'none';
      }
    }
    if (kind === this.#kind && this.#element) {
      if (this.#element.key !== key) this.#element.key = key;
    } else {
      this.#element?.remove();
      this.#element = kind === 'none' ? null : this.createControl(kind, entry);
      if (this.#element) {
        // Every attribute of the row that the control declares is the control's.
        const declared = new Set([...collectProperties(this.#element.constructor).values()].map((property) => property.attribute));
        for (const { name, value } of this.attributes) {
          if (declared.has(name) && !OWN.includes(name)) forward(this.#element, name, value);
        }
        this.contentRoot.append(this.#element);
      } else {
        kind = 'none';
      }
    }
    this.#kind = kind;
    if (this.#element && this.props) Object.assign(this.#element, this.props);
  }

  // A range given on the row counts when the control is chosen: a number with
  // a range, or with a range for its slider, is a value control.
  #ranged(entry) {
    const given = (name, attribute) => {
      const value = this.props?.[name] ?? this.getAttribute(attribute);
      const number = value === null || value === undefined || value === '' ? Number.NaN : Number(value);
      return Number.isFinite(number) ? number : undefined;
    };
    const min = given('min', 'min') ?? entry.ui?.min ?? given('softMin', 'soft-min');
    const max = given('max', 'max') ?? entry.ui?.max ?? given('softMax', 'soft-max');
    if (min === entry.ui?.min && max === entry.ui?.max) return entry;
    return { ...entry, ui: { ...entry.ui, min, max } };
  }

  // Whether `when` holds, and which keys decide it.
  #evaluate() {
    this.#whenStale = false;
    const settings = this.#settings ?? this.context('settings') ?? null;
    const when = this.when;
    const reads = new Set();
    let shown = true;
    if (typeof when === 'boolean') {
      shown = when;
    } else if (settings && typeof when === 'function') {
      shown = Boolean(when((key) => { reads.add(key); return settings.get(key); }));
    } else if (settings && typeof when === 'string' && when.trim()) {
      const text = when.trim();
      const negated = text.startsWith('!');
      const key = negated ? text.slice(1).trim() : text;
      reads.add(key);
      shown = negated ? !settings.get(key) : Boolean(settings.get(key));
    }
    for (const [key, stop] of this.#watched) {
      if (reads.has(key) && stop.settings === settings) continue;
      stop();
      this.#watched.delete(key);
    }
    for (const key of reads) {
      if (this.#watched.has(key)) continue;
      const stop = settings.subscribe(key, () => {
        this.#whenStale = true;
        this.requestUpdate();
      });
      stop.settings = settings;
      this.#watched.set(key, stop);
    }
    return shown;
  }
}

// Attributes that belong to the row itself.
const OWN = Object.freeze(['label', 'hint', 'key', 'class', 'id', 'style', 'hidden', 'layout', 'for', 'control', 'when', 'props']);

function forward(control, attribute, value) {
  if (value === null) control.removeAttribute(attribute);
  else control.setAttribute(attribute, value);
}
