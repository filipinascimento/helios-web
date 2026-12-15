/**
 * `HeliosRuleBuilder`: builds one rule over an attribute, the elements whose
 * value matches. Selection and filters both use it.
 *
 * Specification: docs/ui/spec/09_data_and_charts.md, sections 1 and 9.
 *
 * The extent of a numeric attribute is read from the network's memory, which
 * an allocation can move: the values are read inside `withBufferAccess`, and
 * only the two ends and the bins of the histogram are kept. Above 200,000
 * elements the read runs in slices. The number of elements in each category
 * is counted in slices too, and only while the Categories list can be seen.
 */
import { HeliosElement } from '../../core/HeliosElement.js';
import { followReasons } from '../../core/reasons.js';
import { frameThrottle } from '../../core/timing.js';
import { rangeHistogram } from '../charts/rangeHistogram.js';
import { HeliosCheckList } from '../controls/HeliosCheckList.js';
import { HeliosInterval } from '../controls/HeliosInterval.js';
import { HeliosSegmented } from '../controls/HeliosSegmented.js';
import { HeliosSelect } from '../controls/HeliosSelect.js';
import { HeliosTextField } from '../controls/HeliosTextField.js';
import { HeliosSettingRow } from '../settings/HeliosSettingRow.js';
import { describeAttribute, listAttributes } from './attributes.js';
import { countsByLabel, scanCategoryCounts } from './categoryCounts.js';
import { categoryLabels } from './cellText.js';
import { EXTENT_SLICED_ABOVE, extentLimits, readExtent, scanExtent } from './extent.js';
import { HeliosAttributePicker } from './HeliosAttributePicker.js';
import { ruleBuilderStyles } from './HeliosRuleBuilder.styles.js';
import {
  RULE_CATEGORY_ENTRIES, RULE_QUERY, RULE_STRING_OPERATORS, buildRule, isRuleAttribute, regexError, ruleKind, sameRule,
} from './rules.js';

// The integer types: the range moves by whole numbers.
const WHOLE = Object.freeze(['Integer', 'UnsignedInteger', 'Boolean']);

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);

// Gives a control new options only when they differ from those it has: new options rebuild its list.
function setOptions(control, options) {
  if (JSON.stringify(control.options) !== JSON.stringify(options)) control.options = options;
}

/**
 * Builds one rule over an attribute of the network of its Helios instance:
 * a row "Attribute" with an attribute picker, then the rows of the chosen
 * attribute's kind.
 *
 * | Attribute | Rows | Rule |
 * | --- | --- | --- |
 * | String | Match, Text | `{ scope, attribute, id, type: 'string', operator, value }` |
 * | Category, MultiCategory | Choose by, Categories (with the number of elements in each, "N of M selected", All and None) | `{ scope, attribute, id, type: 'categorical', values }` |
 * | Float, Double, Integer, UnsignedInteger, Boolean | Range, over the attribute's extent, with its histogram above | `{ scope, attribute, id, type: 'numeric', min, max }` |
 * | Query | Expression | `{ scope, type: 'query', id: scope + '-query', query }` |
 *
 * The rule's `id` is `scope + '-' + attribute`, so a second rule on the same
 * attribute replaces the first. An incomplete rule (no text, no category,
 * an inverted range, a regular expression that does not compile) is `null`.
 *
 * The builder's state lives in the settings store of its scope, under
 * `keyPrefix`: `<prefix>.attribute`, and for each attribute
 * `<prefix>.<attribute>.operator`, `.value`, `.entry`, `.chosen`, `.values`,
 * `.min` and `.max` (the query's text is `<prefix>.$query.value`). Keys that
 * are not registered are registered when first used. Each attribute keeps its
 * own state, so switching attributes and back restores what was typed.
 * Without `keyPrefix` or a store the controls stand alone and nothing is
 * remembered.
 *
 * The builder applies nothing: the view passes `rule` to the selection or
 * the filter behavior.
 *
 * With `attribute` the builder is over that one attribute and shows no row
 * "Attribute"; with `stacked` every row takes the whole width, without a
 * label column, and the range is a histogram over a track as wide as the
 * builder with its two fields under it. `HeliosRuleList` shows its rules
 * that way, one builder per rule.
 *
 * @public
 * @fires helios-rule-change - `{ rule }` when the rule it builds changes: an object, or `null` when it is incomplete.
 * @example
 * <helios-scope id="app">
 *   <helios-rule-builder scope="node" key-prefix="selection.node.rule"></helios-rule-builder>
 * </helios-scope>
 * @example
 * builder.addEventListener('helios-rule-change', (event) => {
 *   applyButton.disabled = !event.detail.rule;
 * });
 * applyButton.addEventListener('click', () => {
 *   helios.behavior.selection.applyNodeSelectionQuery([builder.read()], 'replace');
 * });
 */
export class HeliosRuleBuilder extends HeliosElement {
  static tag = 'helios-rule-builder';

  static styles = [ruleBuilderStyles];

  static properties = {
    /** Whose attributes the rule reads: `'node'` or `'edge'`. */
    scope: { type: String, default: 'node', values: ['node', 'edge'] },
    /** The prefix of the settings keys that hold the builder's state, for example `selection.node.rule`. Empty: nothing is remembered. */
    keyPrefix: { type: String, attribute: 'key-prefix', default: '' },
    /** Draws the distribution of a numeric attribute above its range. */
    histogram: { type: Boolean, default: true },
    /** The one attribute the rule is over (or `'$query'`): the row "Attribute" is not shown and the key `<prefix>.attribute` is not used. Empty: the attribute is chosen in the builder. */
    attribute: { type: String, default: '' },
    /** Every row takes the whole width, with no label column (the labels name the controls), and the range is a histogram over a wide track with its two fields under it. */
    stacked: { type: Boolean, default: false },
  };

  #binOptions = { count: 0, scale: 'linear' };
  #distribution = null;
  #picker = null;
  #attributeRow = null;
  #rows = null;
  #kinds = new Map();         // kind to its rows and controls, built when the kind is first shown
  #kind = null;               // the kind shown now
  #name = '';                 // the chosen attribute, or RULE_QUERY
  #attribute = null;          // its description
  #categories = [];           // the labels of a chosen category attribute
  #labelsById = null;         // their ids, read with the labels, for the counts
  #countScan = 0;             // the number of the latest count of the categories: an older one stops
  #countsStale = false;       // the categories must be counted when the list can be seen
  #listSeen = false;          // whether the Categories list can be seen
  #counting = false;          // whether a count is under way
  #observer = null;
  #limits = null;             // the ends of the range of a chosen numeric attribute, once read
  #scan = 0;                  // the number of the latest read of an extent: an older one stops
  #rule = null;               // the rule told last
  #settings = null;
  #boundPrefix = '';
  #stopStore = null;
  #stopFollowing = null;
  #followed = null;
  #followedNetwork = null;
  #stopValues = [];
  #reread = frameThrottle(() => this.#readValues());

  /** Options for a numeric range. A rule card places this button in its heading. */
  get histogramButton() {
    this.#distribution ??= rangeHistogram(this, this.#binOptions, () => this.#readRange(this.#network(), this.#attribute, true));
    return this.#distribution.button;
  }

  render() {
    this.#picker = this.el(HeliosAttributePicker, { accept: isRuleAttribute });
    this.#attributeRow = this.el(HeliosSettingRow, { class: 'helios-rule-builder__row', dataset: { row: 'attribute' } }, this.#picker);
    this.#rows = this.el('div', { class: 'helios-rule-builder__rows' });
    this.append(this.#attributeRow, this.#rows);
  }

  connected() {
    // Edits of the controls: the rule may have changed. A new attribute changes the rows.
    const onEdit = (event) => {
      if (event.target === this.#picker) this.#picked(event);
      else if (event.target !== this) this.#recompute();
    };
    this.listen(this, 'input', onEdit);
    this.listen(this, 'change', onEdit);
    this.listen(this, 'helios-change', onEdit);
    this.#bindStore();
    this.#follow();
    this.#observeList();
  }

  disconnected() {
    this.#reread.cancel();
    this.#scan += 1;
    this.#countScan += 1;
    this.#counting = false;
    this.#countsStale = true;
    this.#observer?.disconnect();
    this.#observer = null;
    this.#listSeen = false;
    this.#stopStore?.();
    this.#stopStore = null;
    this.#settings = null;
    this.#boundPrefix = '';
    this.#stopFollowing?.();
    this.#stopFollowing = null;
    this.#followed = null;
    this.#stopNetworkValues();
  }

  contextChanged(key) {
    if (!this.isConnected) return;
    if (key === 'settings') {
      this.#bindStore();
      this.#refresh({ rebind: true });
    }
    if (key === 'helios') {
      this.#follow();
      this.#refresh({ reread: true });
    }
    if (key === 'strings') this.requestUpdate();
  }

  update(changed) {
    if (changed.has('keyPrefix') && this.keyPrefix !== this.#boundPrefix) this.#bindStore();
    const fixed = Boolean(this.attribute);
    if (this.#attributeRow.hidden !== fixed) this.#attributeRow.hidden = fixed;
    if (changed.has('stacked')) {
      for (const parts of this.#kinds.values()) this.#layoutOf(parts);
    }
    this.#texts();
    this.#refresh({
      rebind: changed.has('keyPrefix') || changed.has('scope') || changed.has('attribute'),
      reread: changed.has('histogram') || changed.has('scope'),
    });
  }

  /**
   * The rule as built now.
   * @returns {object | null} A copy of the rule, or `null` when it is incomplete.
   */
  get rule() {
    return this.#rule ? structuredClone(this.#rule) : null;
  }

  /**
   * Reads the controls and returns the rule they build.
   * @returns {object | null} A copy of the rule, or `null` when it is incomplete or the builder is not attached.
   */
  read() {
    if (this.rendered && this.isConnected) this.#recompute();
    return this.rule;
  }

  /** The attribute picker of the row "Attribute". @returns {HeliosAttributePicker} */
  get pickerElement() {
    this.prepare();
    return this.#picker;
  }

  /** The kind of the rows shown: `'string'`, `'categorical'`, `'numeric'`, `'query'`, or `null` when the chosen attribute takes no rule. @returns {string | null} */
  get kind() {
    return this.#kind;
  }

  /** Whether the extent of the chosen numeric attribute is being read: the range waits, disabled. @returns {boolean} */
  get reading() {
    return this.#kind === 'numeric' && this.#limits === null && Boolean(this.#attribute);
  }

  // --- the store ---------------------------------------------------------------------

  get #bound() {
    return Boolean(this.#settings && this.#boundPrefix);
  }

  #bindStore() {
    this.#stopStore?.();
    this.#stopStore = null;
    const settings = this.isConnected ? this.context('settings') : null;
    this.#settings = settings ?? null;
    this.#boundPrefix = settings ? this.keyPrefix : '';
    if (!this.#bound) return;
    const prefix = this.#boundPrefix;
    this.#stopStore = settings.subscribe(prefix, (change) => {
      if (change?.key === `${prefix}.attribute`) this.#refresh();
      else this.#recompute();
    });
  }

  // The key `<prefix>.<suffix>`, registered with `initial` as its default when the store has no entry for it.
  #key(suffix, initial) {
    if (!this.#bound) return '';
    const key = `${this.#boundPrefix}.${suffix}`;
    const settings = this.#settings;
    const entry = settings.entry(key);
    if ((!entry || entry.inferred === true) && typeof settings.register === 'function') {
      const type = Array.isArray(initial) ? 'array' : (initial === null ? 'number' : typeof initial);
      // No description: a control bound to the key would say it as its hint.
      settings.register(key, { type, default: initial, scope: 'workspace' });
    }
    return key;
  }

  // What the store holds for a key, or what the control holds when the builder is not bound.
  #value(suffix, control) {
    return this.#bound ? this.#settings.get(`${this.#boundPrefix}.${suffix}`) : control.value;
  }

  // --- the network -------------------------------------------------------------------

  #network() {
    return (this.isConnected ? this.context('helios') : null)?.network ?? null;
  }

  #follow() {
    const helios = this.isConnected ? this.context('helios') : null;
    if (helios === this.#followed && this.#stopFollowing) return;
    this.#stopFollowing?.();
    this.#stopFollowing = null;
    this.#followed = helios ?? null;
    this.#followNetworkValues();
    if (!helios) return;
    this.#stopFollowing = followReasons(helios, (reason, detail) => {
      if (reason === 'network') {
        this.#followNetworkValues();
        this.#refresh({ reread: true });
      } else if (reason === 'attributes') {
        if (detail?.scope === undefined || detail.scope === this.scope) this.#refresh();
      } else if (reason === 'topology') {
        this.#reread();
      }
    }, this.signal);
  }

  // The changes of values, which the reasons leave out: those of the chosen attribute read it again.
  #followNetworkValues() {
    this.#stopNetworkValues();
    const network = this.#network();
    this.#followedNetwork = network;
    if (typeof network?.on !== 'function') return;
    for (const type of ['attribute:changed', 'category:changed']) {
      const stop = network.on(type, (event) => {
        const detail = event?.detail ?? event ?? {};
        if (network !== this.#followedNetwork || typeof detail.name !== 'string' || detail.name.startsWith('_')) return;
        if (detail.scope === this.scope && detail.name === this.#name) this.#reread();
      });
      if (typeof stop === 'function') this.#stopValues.push(stop);
    }
  }

  #stopNetworkValues() {
    for (const stop of this.#stopValues) stop();
    this.#stopValues = [];
    this.#followedNetwork = null;
  }

  // --- the rows ----------------------------------------------------------------------

  // The user chose an attribute, or the chosen one was removed from the network. The picker is not bound to the
  // key itself: a key with no choice yet means "the first attribute", which the picker would show as no option.
  #picked(event) {
    if (event.type === 'input') return;
    if (this.#bound) {
      const key = `${this.#boundPrefix}.attribute`;
      if (event.type === 'helios-change' && event.detail?.reason === 'removed') this.#settings.reset(key);
      else this.#settings.set(key, this.#picker.value, { source: 'ui' });
    }
    this.#refresh();
  }

  // The attribute the rule is over: the one given, else the stored or picked one, else the first offered, else the query.
  #chosenName(network) {
    if (this.attribute) return this.attribute;
    const raw = this.#value('attribute', this.#picker);
    if (typeof raw === 'string' && raw) return raw;
    return listAttributes(network, this.scope).find(isRuleAttribute)?.name ?? RULE_QUERY;
  }

  // Shows the rows of the chosen attribute. `rebind`: the keys of the controls are set again; `reread`: the extent or the categories are read again.
  #refresh({ rebind = false, reread = false } = {}) {
    if (!this.rendered || !this.isConnected) return;
    const network = this.#network();
    const picker = this.#picker;
    if (picker.scope !== this.scope) picker.scope = this.scope;
    if (!this.attribute) this.#key('attribute', '');
    const name = this.#chosenName(network);
    // The picker shows the attribute the rule is over, also when the store holds no choice yet.
    if (picker.value !== name) picker.value = name;
    const described = name === RULE_QUERY ? null : describeAttribute(network, this.scope, name);
    const attribute = isRuleAttribute(described) ? described : null;
    const kind = name === RULE_QUERY ? 'query' : ruleKind(attribute);
    const kindChanged = kind !== this.#kind;
    if (kindChanged) this.#showKind(kind);
    const attributeChanged = name !== this.#name || attribute?.type !== this.#attribute?.type;
    this.#name = name;
    this.#attribute = attribute;
    if (kindChanged || attributeChanged || rebind) this.#bindRows();
    if (kindChanged || attributeChanged || rebind || reread) {
      this.#reread.cancel();
      this.#readValues();
    } else {
      this.#recompute();
    }
  }

  // Replaces the rows of one kind with those of another. The rows of a kind are built once and kept.
  #showKind(kind) {
    this.#kind = kind;
    if (this.#distribution) this.#distribution.button.hidden = true;
    this.#scan += 1;
    const parts = kind ? (this.#kinds.get(kind) ?? this.#build(kind)) : null;
    this.#rows.replaceChildren(...(parts?.rows ?? []));
  }

  #row(name, control, props = {}) {
    return this.el(HeliosSettingRow, { class: 'helios-rule-builder__row', dataset: { row: name }, ...props }, control);
  }

  #build(kind) {
    let parts;
    if (kind === 'string') {
      const operator = this.el(HeliosSelect, { value: RULE_STRING_OPERATORS[0] });
      const text = this.el(HeliosTextField, { commitOn: 'input' });
      parts = { operator, text, rows: [this.#row('match', operator), this.#row('text', text)] };
    } else if (kind === 'categorical') {
      const entry = this.el(HeliosSegmented, { value: RULE_CATEGORY_ENTRIES[0] });
      const list = this.el(HeliosCheckList, { class: 'helios-rule-builder__categories', value: [], summary: true });
      const text = this.el(HeliosTextField, { commitOn: 'input' });
      const listRow = this.#row('categories', list);
      const textRow = this.#row('values', text);
      parts = { entry, list, text, listRow, textRow, rows: [this.#row('entry', entry), listRow, textRow] };
    } else if (kind === 'numeric') {
      const button = this.histogramButton;
      const interval = this.el(HeliosInterval, { class: 'helios-rule-builder__interval' });
      const reading = this.el('span', { class: 'helios-rule-builder__reading', role: 'status' });
      reading.hidden = true;
      const range = this.el('div', { class: 'helios-rule-builder__range' }, interval, reading);
      const row = this.#row('range', range, { for: interval });
      if (!button.parentNode) range.prepend(button);
      parts = { interval, reading, rows: [row] };
    } else {
      const text = this.el(HeliosTextField, { commitOn: 'input' });
      parts = { text, rows: [this.#row('expression', text)] };
    }
    this.#kinds.set(kind, parts);
    this.#layoutOf(parts);
    this.#textsOf(kind, parts);
    if (kind === 'categorical') this.#observeList();
    return parts;
  }

  // The rows of a kind in the layout of the builder: with a label column, or as wide as the builder.
  #layoutOf(parts) {
    const layout = this.stacked ? 'bare' : 'columns';
    for (const row of parts.rows) {
      if (row.layout !== layout) row.layout = layout;
    }
    if (parts.interval && parts.interval.stacked !== this.stacked) parts.interval.stacked = this.stacked;
  }

  // Binds the controls of the rows shown to the keys of the chosen attribute.
  #bindRows() {
    const parts = this.#kinds.get(this.#kind);
    if (!parts) return;
    const field = this.#name;
    const set = (control, property, value) => {
      if (control[property] === value) return;
      // A text being typed for the attribute before is dropped: the field shows the text of the new key.
      if (control instanceof HeliosTextField && control.editing) control.cancelText();
      control[property] = value;
    };
    if (this.#kind === 'string') {
      set(parts.operator, 'key', this.#key(`${field}.operator`, RULE_STRING_OPERATORS[0]));
      set(parts.text, 'key', this.#key(`${field}.value`, ''));
    } else if (this.#kind === 'categorical') {
      set(parts.entry, 'key', this.#key(`${field}.entry`, RULE_CATEGORY_ENTRIES[0]));
      set(parts.list, 'key', this.#key(`${field}.chosen`, []));
      set(parts.text, 'key', this.#key(`${field}.values`, ''));
    } else if (this.#kind === 'numeric') {
      set(parts.interval, 'minKey', this.#key(`${field}.min`, null));
      set(parts.interval, 'maxKey', this.#key(`${field}.max`, null));
      set(parts.interval, 'integer', WHOLE.includes(this.#attribute?.type));
    } else if (this.#kind === 'query') {
      set(parts.text, 'key', this.#key(`${RULE_QUERY}.value`, ''));
    }
  }

  // Reads what the rows of the chosen attribute show of the network: the extent of a numeric attribute, the categories of a category.
  #readValues() {
    if (!this.rendered || !this.isConnected) return;
    const network = this.#network();
    const attribute = this.#attribute;
    if (this.#kind === 'numeric') this.#readRange(network, attribute);
    else if (this.#kind === 'categorical') this.#readCategories(network, attribute);
    this.#recompute();
  }

  #readCategories(network, attribute) {
    const parts = this.#kinds.get('categorical');
    // Reading the dictionary allocates: it is read on its own, before and outside any buffer session.
    const labelsById = network && attribute ? categoryLabels(network, this.scope, attribute.name) : new Map();
    const labels = [...new Set(labelsById.values())];
    this.#categories = labels;
    this.#labelsById = labelsById;
    const shown = Array.isArray(parts.list.options) ? parts.list.options : [];
    if (shown.length !== labels.length || shown.some((label, index) => label !== labels[index])) {
      parts.list.options = labels;
      // The counts of other categories are not shown against these.
      parts.list.counts = null;
    }
    this.#countsStale = true;
    this.#countCategories();
  }

  // Watches whether the Categories list can be seen: the categories are counted only then.
  #observeList() {
    const list = this.#kinds.get('categorical')?.list;
    const view = this.ownerDocument.defaultView;
    if (!list || !this.isConnected || typeof view?.IntersectionObserver !== 'function') return;
    if (!this.#observer) {
      this.#observer = new view.IntersectionObserver((entries) => {
        const seen = entries.at(-1)?.isIntersecting === true;
        if (seen === this.#listSeen) return;
        this.#listSeen = seen;
        if (seen) {
          this.#countCategories();
        } else if (this.#counting) {
          // A count under way stops, and runs again when the list is seen.
          this.#counting = false;
          this.#countScan += 1;
          this.#countsStale = true;
        }
      });
    }
    this.#observer.observe(list);
  }

  // Counts the elements of each category of the chosen attribute, in slices, while the list can be seen.
  #countCategories() {
    if (!this.#countsStale || !this.#listSeen || this.#kind !== 'categorical' || !this.isConnected) return;
    const parts = this.#kinds.get('categorical');
    const network = this.#network();
    const attribute = this.#attribute;
    const labelsById = this.#labelsById;
    const labels = this.#categories;
    this.#countsStale = false;
    const token = (this.#countScan += 1);
    if (!network || !attribute || !labels.length) {
      parts.list.counts = null;
      return;
    }
    const current = () => token === this.#countScan && this.#listSeen && this.#network() === network && this.isConnected;
    this.#counting = true;
    scanCategoryCounts(network, this.scope, attribute, { signal: this.signal, current }).then((counts) => {
      if (token === this.#countScan) this.#counting = false;
      if (!counts || !current() || this.#categories !== labels) return;
      const next = countsByLabel(labelsById, counts, labels);
      const shown = parts.list.counts;
      if (!Array.isArray(shown) || shown.length !== next.length || shown.some((count, index) => count !== next[index])) parts.list.counts = next;
    });
  }

  #readRange(network, attribute, rebin = false) {
    const token = (this.#scan += 1);
    const parts = this.#kinds.get('numeric');
    if (!network || !attribute) {
      this.#applyExtent(parts, null);
      return;
    }
    const scope = this.scope;
    const bins = this.histogram && { ...this.#binOptions };
    const count = network[scope === 'edge' ? 'edgeCount' : 'nodeCount'] ?? 0;
    if (count <= EXTENT_SLICED_ABOVE) {
      this.#applyExtent(parts, readExtent(network, scope, attribute.name, { bins }));
      return;
    }
    // A large network: the range waits, disabled, while the extent is read in slices.
    if (!rebin) {
      this.#limits = null;
      this.#showReading(parts, true);
    }
    const current = () => token === this.#scan && this.#network() === network;
    scanExtent(network, scope, attribute.name, { bins, signal: this.signal, current }).then((result) => {
      if (!result || !current() || !this.isConnected) return;
      this.#applyExtent(parts, result);
      this.#recompute();
    });
  }

  #showReading(parts, reading) {
    parts.reading.hidden = !reading;
    parts.interval.disabled = reading;
    parts.interval.toggleAttribute('aria-busy', reading);
    if (reading) this.#distribution.show(parts.interval, null);
  }

  // Shows an extent on the range: its limits, the stored ends inside them, and the histogram.
  #applyExtent(parts, result) {
    this.#showReading(parts, false);
    const limits = result ? extentLimits(result.extent) : null;
    this.#limits = limits;
    const interval = parts.interval;
    if (limits) {
      const [low, high] = limits;
      interval.min = low;
      interval.max = high;
      interval.softMin = low;
      interval.softMax = high;
      interval.value = this.#range();
    }
    this.#distribution.show(interval, result?.summary ?? null);
  }

  // The range the rule takes: the stored ends, or the limits for an end that holds none, kept inside the limits.
  #range() {
    const limits = this.#limits;
    if (!limits) return null;
    const interval = this.#kinds.get('numeric').interval;
    const field = this.#name;
    const stored = this.#bound
      ? [this.#settings.get(`${this.#boundPrefix}.${field}.min`), this.#settings.get(`${this.#boundPrefix}.${field}.max`)]
      : (Array.isArray(interval.value) ? interval.value : []);
    return [0, 1].map((index) => (isNumber(stored[index]) ? clamp(stored[index], limits[0], limits[1]) : limits[index]));
  }

  // --- the rule ----------------------------------------------------------------------

  #state() {
    const kind = this.#kind;
    const parts = this.#kinds.get(kind);
    const field = this.#name;
    const state = { scope: this.scope, kind, attribute: this.#attribute?.name ?? '' };
    if (kind === 'string') {
      state.operator = this.#value(`${field}.operator`, parts.operator);
      state.value = this.#value(`${field}.value`, parts.text);
    } else if (kind === 'categorical') {
      state.entry = this.#value(`${field}.entry`, parts.entry);
      state.chosen = this.#value(`${field}.chosen`, parts.list);
      state.values = this.#value(`${field}.values`, parts.text);
      state.categories = this.#categories;
    } else if (kind === 'numeric') {
      state.range = this.#range();
    } else if (kind === 'query') {
      state.query = this.#value(`${RULE_QUERY}.value`, parts.text);
    }
    return state;
  }

  // Builds the rule from the controls, marks a regular expression that does not compile, and tells a change.
  #recompute() {
    if (!this.rendered || !this.isConnected) return;
    const kind = this.#kind;
    const parts = this.#kinds.get(kind);
    const state = kind ? this.#state() : null;
    if (kind === 'string') this.#markPattern(parts.text, state.operator === 'regex' && String(state.value ?? '') ? regexError(state.value) : null);
    if (kind === 'categorical') {
      const text = state.entry === 'text';
      parts.listRow.hidden = text;
      parts.textRow.hidden = !text;
    }
    const rule = state ? buildRule(state) : null;
    if (sameRule(rule, this.#rule)) return;
    this.#rule = rule;
    this.emit('helios-rule-change', { rule: this.rule });
  }

  // The field of a regular expression that does not compile is invalid, with the error's message.
  #markPattern(field, message) {
    const input = field.inputElement;
    if (!input) return;
    input.setCustomValidity(message ?? '');
    const mark = () => {
      if (message) input.setAttribute('aria-invalid', 'true');
      else if (!input.validity.patternMismatch) input.removeAttribute('aria-invalid');
    };
    mark();
    // The field clears the attribute when it draws a committed value: it is marked again after that.
    if (message) field.updateComplete.then(() => { if (input.validationMessage === message) mark(); });
  }

  // --- text --------------------------------------------------------------------------

  #texts() {
    if (!this.rendered) return;
    this.#attributeRow.label = this.t('rule.attribute');
    const query = this.t('rule.query');
    const extra = this.#picker.extra;
    if (!Array.isArray(extra) || extra[0]?.[1] !== query) this.#picker.extra = [[RULE_QUERY, query]];
    for (const [kind, parts] of this.#kinds) this.#textsOf(kind, parts);
  }

  #textsOf(kind, parts) {
    const [first, second, third] = parts.rows;
    if (kind === 'string') {
      first.label = this.t('rule.match');
      second.label = this.t('rule.text');
      setOptions(parts.operator, RULE_STRING_OPERATORS.map((operator) => [operator, this.t(`rule.operator.${operator}`)]));
    } else if (kind === 'categorical') {
      first.label = this.t('rule.chooseBy');
      second.label = this.t('rule.categories');
      third.label = this.t('rule.categories');
      setOptions(parts.entry, RULE_CATEGORY_ENTRIES.map((entry) => [entry, this.t(`rule.entry.${entry}`)]));
      parts.text.placeholder = this.t('rule.categoriesPlaceholder');
    } else if (kind === 'numeric') {
      first.label = this.t('rule.range');
      parts.reading.textContent = this.t('rule.reading');
    } else if (kind === 'query') {
      first.label = this.t('rule.expression');
      parts.text.placeholder = this.t('rule.expressionPlaceholder');
    }
  }
}
