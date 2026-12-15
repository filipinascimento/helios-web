/**
 * `HeliosRuleList`: the rules over the attributes of the nodes or of the
 * edges, one card per rule, and a list that adds one. Filters and selection
 * rules both use it.
 *
 * Specification: docs/ui/spec/09_data_and_charts.md, section 9.
 */
import { HeliosElement } from '../../core/HeliosElement.js';
import { followReasons } from '../../core/reasons.js';
import { HeliosIconButton } from '../controls/HeliosIconButton.js';
import { HeliosSelect } from '../controls/HeliosSelect.js';
import { describeAttribute, listAttributes } from './attributes.js';
import { HeliosRuleBuilder } from './HeliosRuleBuilder.js';
import { ruleListStyles } from './HeliosRuleList.styles.js';
import { RULE_QUERY, isRuleAttribute, ruleKind, ruleState, sameRule } from './rules.js';

const sameList = (a, b) => a.length === b.length && a.every((value, index) => value === b[index]);

/**
 * The rules over the attributes of one scope. It starts with no rule and
 * says so ("No rules."). A list at its head ("Add rule…") offers the
 * attributes that have no rule yet, and "Query"; choosing one adds a card.
 * A card is as wide as the list and has a border of its own: the name of
 * the attribute and its kind, a button that removes the rule, and the
 * controls of the rule (a `HeliosRuleBuilder` over that attribute, stacked:
 * the categories as a list with their counts, a number's range as a
 * histogram over a wide track with its two ends under it).
 *
 * There is one rule per attribute. The list applies nothing: a view reads
 * `rules` and listens to `helios-rules-change`.
 *
 * State: the settings key `<keyPrefix>.cards` holds the names of the
 * attributes that have a card, in order, and each card's controls keep
 * their state under `<keyPrefix>.<attribute>` as `HeliosRuleBuilder` does.
 * Without `keyPrefix` or a store nothing is remembered.
 *
 * @public
 * @fires helios-rules-change - `{ rules }` when the complete rules change: a card was added, removed or edited. A card whose rule is incomplete (no category chosen, no text) gives no rule.
 * @example
 * <helios-scope id="app">
 *   <helios-rule-list scope="node" key-prefix="filter.node.rule" add-label="Add filter…" empty-text="No filters."></helios-rule-list>
 * </helios-scope>
 * @example
 * list.addEventListener('helios-rules-change', (event) => {
 *   helios.behavior.filters.replaceRules({ nodeRules: event.detail.rules });
 * });
 */
export class HeliosRuleList extends HeliosElement {
  static tag = 'helios-rule-list';

  static styles = [ruleListStyles];

  static properties = {
    /** Whose attributes the rules read: `'node'` or `'edge'`. */
    scope: { type: String, default: 'node', values: ['node', 'edge'] },
    /** The prefix of the settings keys that hold the cards and their state, for example `filter.node.rule`. Empty: nothing is remembered. */
    keyPrefix: { type: String, attribute: 'key-prefix', default: '' },
    /** The text of the list that adds a rule. Default: "Add rule…". */
    addLabel: { type: String, attribute: 'add-label', default: '' },
    /** What the list says while it has no rule. Default: "No rules." */
    emptyText: { type: String, attribute: 'empty-text', default: '' },
    /** Draws the distribution of a numeric attribute over its range. */
    histogram: { type: Boolean, default: true },
  };

  #head = null;
  #add = null;
  #empty = null;
  #list = null;
  #cards = new Map();         // attribute name to { name, card, title, remove, builder }
  #names = [];                // the cards of a list that is not bound to a store
  #rules = [];                // the rules told last
  #settings = null;
  #boundPrefix = '';
  #stopStore = null;
  #stopFollowing = null;
  #followed = null;
  #telling = false;

  render() {
    this.#add = this.el(HeliosSelect, { class: 'helios-rule-list__add', compact: true });
    this.#head = this.el('div', { class: 'helios-rule-list__head' }, this.#add);
    this.#empty = this.el('p', { class: 'helios-rule-list__empty' });
    this.#list = this.el('div', { class: 'helios-rule-list__cards', role: 'list' });
    this.append(this.#head, this.#empty, this.#list);
  }

  connected() {
    // The list that adds a rule may stand somewhere else (see `addElement`): it is listened to itself.
    this.listen(this.#add, 'change', () => {
      const name = this.#add.value;
      if (typeof name === 'string' && name) this.addRule(name, { focus: true });
      // The list shows its text again: it is a list of what can be added, not a choice that is kept.
      this.#add.value = null;
    });
    this.listen(this.#list, 'helios-rule-change', () => this.#tell());
    this.#bindStore();
    this.#follow();
  }

  disconnected() {
    this.#stopStore?.();
    this.#stopStore = null;
    this.#settings = null;
    this.#boundPrefix = '';
    this.#stopFollowing?.();
    this.#stopFollowing = null;
    this.#followed = null;
  }

  contextChanged(key) {
    if (!this.isConnected) return;
    if (key === 'settings') {
      this.#bindStore();
      this.requestUpdate();
    }
    if (key === 'helios') {
      this.#follow();
      this.requestUpdate();
    }
    if (key === 'strings') this.requestUpdate();
  }

  update(changed) {
    if ((changed.has('keyPrefix') || changed.has('scope')) && this.isConnected) this.#bindStore();
    this.#sync();
  }

  /**
   * The complete rules, in the order of the cards.
   * @returns {object[]} Copies of the rules, as `HeliosRuleBuilder` builds them.
   */
  get rules() {
    return this.#rules.map((rule) => structuredClone(rule));
  }

  /**
   * Reads the controls of every card and returns the complete rules.
   * @returns {object[]}
   */
  read() {
    if (this.rendered && this.isConnected) this.#tell();
    return this.rules;
  }

  /** The attributes that have a card, in order (`'$query'` for the query). @returns {string[]} */
  get cardNames() {
    return [...this.#cardNames()];
  }

  /**
   * The list that adds a rule. It is built in the head of the element; a
   * host may put it in a row of its own (the Inspect view puts it beside
   * "Nodes / Edges"), and it keeps working there.
   * @returns {HeliosSelect}
   */
  get addElement() {
    this.prepare();
    return this.#add;
  }

  /**
   * Adds a card for an attribute. An attribute that has a card keeps it.
   * @param {string} name - The attribute's name, or `'$query'`.
   * @param {{ focus?: boolean }} [options] - `focus`: keyboard focus moves into the new card.
   * @returns {boolean} Whether a card was added.
   */
  addRule(name, { focus = false } = {}) {
    if (typeof name !== 'string' || !name) return false;
    const names = this.#cardNames();
    if (names.includes(name)) return false;
    this.#writeNames([...names, name]);
    this.#sync();
    if (focus) {
      const item = this.#cards.get(name);
      item?.builder.updateComplete.then(() => {
        if (!item.card.isConnected) return;
        const target = item.builder.querySelector('input, select, [tabindex="0"]') ?? item.remove.focusTarget ?? item.remove;
        target?.focus?.();
      });
    }
    return true;
  }

  /**
   * Removes the card of an attribute. What its controls held is kept in the
   * store, and comes back when the attribute is added again.
   * @param {string} name
   * @returns {boolean} Whether a card was removed.
   */
  removeRule(name) {
    const names = this.#cardNames();
    if (!names.includes(name)) return false;
    this.#writeNames(names.filter((other) => other !== name));
    this.#sync();
    return true;
  }

  /**
   * Removes every card.
   * @returns {this}
   */
  clearRules() {
    this.#writeNames([]);
    this.#sync();
    return this;
  }

  /**
   * Shows rules that came from somewhere else (a filter set from code, a
   * saved session): each gets a card whose controls hold the rule. A card
   * whose rule is incomplete stays; a card with a complete rule that is not
   * among `rules` is removed. Rules the list already shows change nothing.
   * A list that is not bound to a store only adds and removes the cards.
   * @param {object[]} rules - Rules of this scope, as `HeliosRuleBuilder` builds them.
   * @returns {this}
   */
  setRules(rules) {
    const wanted = new Map();
    for (const rule of Array.isArray(rules) ? rules : []) {
      const state = ruleState(rule);
      if (state) wanted.set(state.name, { rule, entries: state.entries });
    }
    const shown = new Map();
    for (const item of this.#cards.values()) {
      const rule = item.builder.rule;
      if (rule) shown.set(item.name, rule);
    }
    const names = this.#cardNames().filter((name) => !shown.has(name) || wanted.has(name));
    for (const [name, { rule, entries }] of wanted) {
      if (!names.includes(name)) names.push(name);
      // Compared by what a card shows of a rule: a field the engine adds to a rule is not a difference.
      const same = JSON.stringify(ruleState(shown.get(name) ?? null)?.entries ?? null) === JSON.stringify(entries);
      if (same || !this.#bound) continue;
      for (const [suffix, value] of Object.entries(entries)) this.#writeEntry(`${name}.${suffix}`, value);
    }
    this.#writeNames(names);
    this.#sync();
    return this;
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
    const key = `${this.#boundPrefix}.cards`;
    if (!settings.entry?.(key) && typeof settings.register === 'function') {
      settings.register(key, { type: 'array', default: [], scope: 'workspace' });
    }
    this.#stopStore = settings.subscribe(key, () => this.#sync());
  }

  #cardNames() {
    const held = this.#bound ? this.#settings.get(`${this.#boundPrefix}.cards`) : this.#names;
    return Array.isArray(held) ? [...new Set(held.filter((name) => typeof name === 'string' && name))] : [];
  }

  #writeNames(names) {
    if (sameList(names, this.#cardNames())) return;
    if (this.#bound) this.#settings.set(`${this.#boundPrefix}.cards`, [...names], { source: 'ui' });
    else this.#names = [...names];
  }

  // Writes what a control of a card holds, registering the key as the builder would.
  #writeEntry(suffix, value) {
    const settings = this.#settings;
    const key = `${this.#boundPrefix}.${suffix}`;
    const entry = settings.entry?.(key);
    if ((!entry || entry.inferred === true) && typeof settings.register === 'function') {
      const type = Array.isArray(value) ? 'array' : (typeof value === 'number' ? 'number' : 'string');
      const initial = type === 'array' ? [] : (type === 'number' ? null : '');
      settings.register(key, { type, default: initial, scope: 'workspace' });
    }
    if (JSON.stringify(settings.get(key)) !== JSON.stringify(value)) settings.set(key, value, { source: 'api' });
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
    if (!helios) return;
    this.#stopFollowing = followReasons(helios, (reason, detail) => {
      if (reason === 'network' || (reason === 'attributes' && (detail?.scope === undefined || detail.scope === this.scope))) this.#sync();
    }, this.signal);
  }

  // --- the cards ---------------------------------------------------------------------

  // The cards follow the names: one is built for a new name, kept for a name that stays, and removed with its name.
  #sync() {
    if (!this.rendered || !this.isConnected) return;
    const network = this.#network();
    const names = this.#cardNames();
    for (const [name, item] of this.#cards) {
      if (names.includes(name)) continue;
      item.card.remove();
      this.#cards.delete(name);
    }
    names.forEach((name, index) => {
      let item = this.#cards.get(name);
      if (!item) {
        item = this.#build(name);
        this.#cards.set(name, item);
      }
      const builder = item.builder;
      if (builder.scope !== this.scope) builder.scope = this.scope;
      if (builder.keyPrefix !== this.keyPrefix) builder.keyPrefix = this.keyPrefix;
      if (builder.histogram !== this.histogram) builder.histogram = this.histogram;
      this.#textsOf(item, network);
      if (this.#list.children[index] !== item.card) this.#list.insertBefore(item.card, this.#list.children[index] ?? null);
    });
    const none = names.length === 0;
    if (this.#empty.hidden !== !none) this.#empty.hidden = !none;
    if (this.#list.hidden !== none) this.#list.hidden = none;
    const text = this.emptyText || this.t('rule.none');
    if (this.#empty.textContent !== text) this.#empty.textContent = text;
    this.#syncAdd(network, names);
    this.#tell();
  }

  #build(name) {
    const title = this.el('span', { class: 'helios-rule-list__title' });
    const remove = this.el(HeliosIconButton, { class: 'helios-rule-list__remove', icon: 'close', size: 'control', label: this.t('rule.remove', { name }) });
    // The button's own listener, which lasts as long as the card: the list may leave the page and come back
    // (a panel moved to another dock) with its cards.
    remove.addEventListener('click', () => {
      // Focus does not fall to the page with the card: it goes to the list that adds a rule.
      const next = this.#add;
      this.removeRule(name);
      (next.focusTarget ?? next).focus?.();
    });
    const builder = this.el(HeliosRuleBuilder, { class: 'helios-rule-list__builder', attribute: name, stacked: true, scope: this.scope, keyPrefix: this.keyPrefix, histogram: this.histogram });
    const card = this.el('div', { class: 'helios-rule-list__card', role: 'listitem', dataset: { attribute: name } },
      this.el('div', { class: 'helios-rule-list__card-head' }, title, builder.histogramButton, remove),
      builder);
    return { name, card, title, remove, builder };
  }

  // The name of the attribute and the kind of its rule: "Degree (Numeric)".
  #textsOf(item, network) {
    const query = item.name === RULE_QUERY;
    const kind = query ? 'query' : ruleKind(describeAttribute(network, this.scope, item.name));
    const name = query ? this.t('rule.query') : item.name;
    const text = query || !kind ? name : this.t('rule.card', { name, kind: this.t(`rule.kind.${kind}`) });
    if (item.title.textContent !== text) item.title.textContent = text;
    const label = this.t('rule.remove', { name });
    if (item.remove.label !== label) item.remove.label = label;
    if (item.card.getAttribute('aria-label') !== text) item.card.setAttribute('aria-label', text);
  }

  // The list that adds a rule offers the attributes that have no card, and the query.
  #syncAdd(network, names) {
    const taken = new Set(names);
    const options = listAttributes(network, this.scope)
      .filter((attribute) => isRuleAttribute(attribute) && !taken.has(attribute.name))
      .map((attribute) => [attribute.name, attribute.name]);
    if (!taken.has(RULE_QUERY)) options.push([RULE_QUERY, this.t('rule.query')]);
    const add = this.#add;
    const label = this.addLabel || this.t('rule.add');
    if (add.placeholder !== label) add.placeholder = label;
    if (add.label !== label) add.label = label;
    if (JSON.stringify(add.options) !== JSON.stringify(options)) add.options = options;
    if (add.value !== null && add.value !== undefined) add.value = null;
    const none = options.length === 0;
    if (add.disabled !== none) add.disabled = none;
  }

  // Tells the complete rules when they changed.
  #tell() {
    if (this.#telling) return;
    const rules = [];
    for (const name of this.#cardNames()) {
      const rule = this.#cards.get(name)?.builder.rule;
      if (rule) rules.push(rule);
    }
    if (rules.length === this.#rules.length && rules.every((rule, index) => sameRule(rule, this.#rules[index]))) return;
    this.#rules = rules;
    this.#telling = true;
    try {
      this.emit('helios-rules-change', { rules: this.rules });
    } finally {
      this.#telling = false;
    }
  }
}
