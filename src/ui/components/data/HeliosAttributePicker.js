/**
 * `HeliosAttributePicker`: a select whose options are the attributes of the
 * network.
 *
 * Specification: docs/ui/spec/09_data_and_charts.md, section 6.
 */
import { followReasons } from '../../core/reasons.js';
import { normalizeOptions, optionIndex } from '../../core/options.js';
import { HeliosSelect } from '../controls/HeliosSelect.js';
import { listAttributes, markField } from './attributes.js';
import { fieldStyles } from './field.styles.js';
import { attributePickerStyles } from './HeliosAttributePicker.styles.js';

// The text of an option list, to tell whether a new list differs from the one shown.
const signature = (options) => JSON.stringify(normalizeOptions(options).map((option) => [String(option.value), option.label, Boolean(option.disabled)]));

/**
 * A select whose options are the attributes of one scope of the network of
 * its Helios instance, then the options of `extra`.
 *
 * The options follow the network: an attribute that is defined is added, one
 * that is removed goes. When the chosen attribute is removed, the value
 * becomes the first option and `helios-change` tells it with
 * `reason: 'removed'`. With nothing to offer it is disabled and reads
 * "No attributes".
 *
 * The closed select shows the field mark of the chosen attribute, the dot of
 * the attribute's colour; the native option list shows names only.
 *
 * It is a bound control like any other: `key` stores the chosen name.
 *
 * @public
 * @fires input - `{ value, key }`
 * @fires change - `{ value, previous, key }` when the user chose an option.
 * @fires helios-change - `{ value, previous, key, reason: 'removed' }` when the chosen attribute was removed from the network and the value became the first option.
 * @example
 * <helios-scope id="app">
 *   <helios-attribute-picker scope="node" label="Color by" key="mapping.nodes.color.source"></helios-attribute-picker>
 * </helios-scope>
 * @example
 * const picker = document.createElement('helios-attribute-picker');
 * picker.accept = isMappable;
 * picker.extra = [['', 'None']];
 */
export class HeliosAttributePicker extends HeliosSelect {
  static tag = 'helios-attribute-picker';

  static styles = [fieldStyles, attributePickerStyles];

  static properties = {
    /** Whose attributes are offered: `'node'`, `'edge'` or `'network'`. */
    scope: { type: String, default: 'node', values: ['node', 'edge', 'network'] },
    /** Which attributes are offered: a function of an `AttributeDescription` that returns `true` for one to offer (`isMappable`, scalars only…). `null` offers every visible attribute. */
    accept: { type: Object, attribute: false, default: null },
    /** Options that are not attributes, after the attributes: `[value, label]` pairs, as for `options`. "None" in a mapper, "Query" in the rule builder. */
    extra: { type: Array, attribute: false, default: null },
    /** Also offers the attributes whose name starts with an underscore. */
    internal: { type: Boolean, default: false },
  };

  #mark = null;
  #names = new Set();     // the attributes offered now
  #empty = false;          // nothing to offer: disabled, and reads "No attributes"
  #stopFollowing = null;
  #followed = null;

  renderControl() {
    super.renderControl();
    this.#mark = this.el('span', { class: 'helios-attribute-picker__mark', 'aria-hidden': 'true' });
    this.#mark.hidden = true;
    this.prepend(this.#mark);
  }

  connected() {
    super.connected();
    this.#follow();
  }

  disconnected() {
    this.#stopFollowing?.();
    this.#stopFollowing = null;
    this.#followed = null;
  }

  /**
   * @param {string} key - The context key that changed.
   * @param {unknown} [value] - Its new value.
   * @param {unknown} [previous] - Its previous value.
   */
  contextChanged(key, value, previous) {
    super.contextChanged(key, value, previous);
    if (key === 'helios') {
      this.#follow();
      this.#refresh('kept');
    }
    if (key === 'strings') this.#refresh('kept');
  }

  update(changed) {
    if (['scope', 'accept', 'extra', 'internal'].some((name) => changed.has(name))) this.#refresh('moved');
    super.update(changed);
  }

  updateControl(changed) {
    super.updateControl(changed);
    const value = this.value;
    const marked = typeof value === 'string' && this.#names.has(value);
    if (marked) markField(this.#mark, value);
    this.#mark.hidden = !marked;
    this.toggleAttribute('data-marked', marked);
  }

  /** Whether input is blocked: the control is disabled, its key has no entry, or it has nothing to offer. @returns {boolean} */
  get blocked() {
    return super.blocked || this.#empty;
  }

  /** The names of the attributes offered now, in the order of the options. @returns {string[]} */
  get attributeNames() {
    return [...this.#names];
  }

  /**
   * Reads the attributes of the network again and patches the options. It
   * runs by itself when the network, its attributes, or a property of the
   * picker change; call it after changing what `accept` decides.
   */
  refreshOptions() {
    this.#refresh('removed');
  }

  // What becomes of a chosen attribute that is no longer offered: `'removed'` (it was removed from the network) moves the
  // value to the first option and tells the host; `'moved'` (the picker offers other attributes) moves it silently;
  // `'kept'` (another network was loaded, whose attributes a stored value may name before they are defined) keeps it,
  // shown as unavailable.
  #refresh(fate) {
    if (!this.rendered) return;
    const helios = this.isConnected ? this.context('helios') : null;
    const network = helios?.network ?? null;
    const accept = typeof this.accept === 'function' ? this.accept : null;
    const attributes = listAttributes(network, this.scope, { internal: this.internal })
      .filter((attribute) => !accept || accept(attribute));
    const extra = Array.isArray(this.extra) ? this.extra : [];
    const names = attributes.map((attribute) => attribute.name);
    const empty = names.length === 0 && extra.length === 0;
    const options = empty
      ? [{ value: '', label: this.t('attributePicker.empty'), disabled: true }]
      : [...names.map((name) => [name, name]), ...extra];
    const wasOffered = typeof this.value === 'string' && this.#names.has(this.value);
    const changedEmpty = empty !== this.#empty;
    this.#names = new Set(names);
    this.#empty = empty;
    if (changedEmpty) this.requestUpdate();
    if (signature(options) === signature(this.options)) return;
    const previous = this.value;
    const list = normalizeOptions(options);
    const kept = optionIndex(list, previous) >= 0;
    if (fate !== 'kept' && wasOffered && !kept) {
      // The chosen attribute was removed: the value moves to the first option, and the host is told.
      this.setOptions(options, list[0].value);
      if (fate === 'moved') return;
      const key = this.key || undefined;
      const store = this.settingsStore;
      if (store) store.set(this.key, this.value, { source: 'ui', reason: 'removed' });
      this.emit('helios-change', { value: this.value, previous, key, reason: 'removed' });
      return;
    }
    // A value set before its attribute exists is kept, and shown as unavailable until it does; no value is the first option.
    const none = previous === undefined || previous === null || previous === '';
    this.setOptions(options, none ? undefined : previous);
  }

  // Follows the network of the instance of the scope, for as long as the picker is attached.
  #follow() {
    const helios = this.isConnected ? this.context('helios') : null;
    if (helios === this.#followed && this.#stopFollowing) return;
    this.#stopFollowing?.();
    this.#stopFollowing = null;
    this.#followed = helios ?? null;
    if (!helios) return;
    this.#stopFollowing = followReasons(helios, (reason, detail) => {
      if (reason === 'network') this.#refresh('kept');
      if (reason !== 'attributes') return;
      if (detail?.scope !== undefined && detail.scope !== this.scope) return;
      this.refreshOptions();
    }, this.signal);
  }
}
