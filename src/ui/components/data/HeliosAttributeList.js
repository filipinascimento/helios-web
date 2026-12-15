/**
 * `HeliosAttributeList`: the attributes of the network, with the details of
 * one.
 *
 * Specification: docs/ui/spec/09_data_and_charts.md, sections 1 and 7.
 *
 * The sample reads the network's memory, which an allocation can move: the
 * category dictionary is read before any buffer session, each session reads
 * one thing (the ids of the first elements, then the values of the
 * attribute), and only the text of the few values shown is kept.
 */
import { watchChildren } from '../../core/children.js';
import { warnOnce } from '../../core/dev.js';
import { HeliosElement } from '../../core/HeliosElement.js';
import { setInternal } from '../../core/properties.js';
import { followReasons } from '../../core/reasons.js';
import { frameThrottle } from '../../core/timing.js';
import { HeliosSettingGroup } from '../settings/HeliosSettingGroup.js';
import { HeliosSettingRow } from '../settings/HeliosSettingRow.js';
import { ATTRIBUTE_SCOPES, attributeTypeLabel, listAttributes, markField } from './attributes.js';
import { categoryLabels, cellReader } from './cellText.js';
import { elementIds } from './elementIds.js';
import { fieldStyles } from './field.styles.js';
import { attributeListStyles } from './HeliosAttributeList.styles.js';

// How many components of a value the sample shows before an ellipsis.
const SAMPLE_COMPONENTS = 4;

const keyOf = (attribute) => `${attribute.scope}.${attribute.name}`;

/**
 * The attributes of the network of the Helios instance of its scope, as a
 * plain table (Attribute, Scope, Type), and below it the details of the
 * chosen one: its scope, type and dimensions, a sample of its first values,
 * and the actions of the host.
 *
 * The attribute's name is a toggle button with the attribute's field mark; a
 * click anywhere on its row chooses it. The list follows the network: rows
 * of attributes that stay are kept, rows of new attributes are added, and
 * the sample follows the values of the chosen attribute.
 *
 * A child with `slot="actions"` stands at the end of the details: "Map to
 * node color" in the Network data view, which reads `activeAttribute` to
 * decide whether it is enabled.
 *
 * @public
 * @fires helios-attribute-change - `{ scope, name }` when the user chose an attribute.
 * @example
 * <helios-scope id="app">
 *   <helios-attribute-list key="data.fields.active">
 *     <helios-button slot="actions" label="Map to node color"></helios-button>
 *   </helios-attribute-list>
 * </helios-scope>
 * @example
 * list.addEventListener('helios-attribute-change', () => {
 *   mapButton.disabled = !isMappable(list.activeAttribute);
 * });
 */
export class HeliosAttributeList extends HeliosElement {
  static tag = 'helios-attribute-list';

  static styles = [fieldStyles, attributeListStyles];

  static properties = {
    /** Which attributes are listed: `'all'`, `'node'`, `'edge'` or `'network'`. */
    // `'all'` and the three of `ATTRIBUTE_SCOPES`, written out: a spread in a static field is an effect of the
    // module to a bundler, which then keeps the class in a page that never names it.
    scope: { type: String, default: 'all', values: ['all', 'node', 'edge', 'network'] },
    /** Also lists the attributes whose name starts with an underscore. */
    internal: { type: Boolean, default: false },
    /** The chosen attribute, as `scope.name` (`node.degree`). Empty, or a name the network does not have, chooses the first attribute. */
    active: { type: String, default: '' },
    /** How many elements the sample shows. */
    sampleSize: { type: Number, attribute: 'sample-size', default: 4 },
    /** A state key in the nearest settings store that holds `active`: the list reads it, follows it, and writes the attribute the user chose. */
    key: { type: String, default: '' },
  };

  #table = null;
  #headings = [];
  #rows = null;
  #empty = null;
  #details = null;
  #field = null;
  #facts = null;
  #sampleTable = null;
  #sampleHeadings = [];
  #sampleRows = null;
  #noValues = null;
  #actions = null;

  #drawn = new Map();        // key of an attribute to its row
  #attributes = [];          // the attributes listed now
  #chosen = null;            // the attribute whose details are shown
  #stopFollowing = null;
  #followed = null;
  #stopValues = [];
  #stopChildren = null;
  #stopKey = null;
  #boundKey = '';
  #settings = null;
  #schedule = frameThrottle(() => this.#draw());

  render() {
    const heading = (key) => this.el('th', { class: 'helios-attribute-list__heading', attrs: { scope: 'col' }, dataset: { key } });
    this.#headings = ['attribute', 'scope', 'type'].map(heading);
    this.#rows = this.el('tbody');
    this.#table = this.el('table', { class: 'helios-attribute-list__table' },
      this.el('thead', null, this.el('tr', null, ...this.#headings)), this.#rows);
    this.#empty = this.el('p', { class: 'helios-attribute-list__empty' });

    const fact = (key) => {
      const value = this.el('span', { class: 'helios-attribute-list__fact' });
      const row = this.el(HeliosSettingRow, { class: 'helios-attribute-list__fact-row', dataset: { key } }, value);
      return { row, value };
    };
    this.#facts = { scope: fact('scope'), type: fact('type'), dimensions: fact('dimensions') };
    this.#sampleHeadings = ['element', 'value'].map(heading);
    this.#sampleRows = this.el('tbody');
    this.#sampleTable = this.el('table', { class: 'helios-attribute-list__table helios-attribute-list__sample' },
      this.el('thead', null, this.el('tr', null, ...this.#sampleHeadings)), this.#sampleRows);
    this.#noValues = this.el('p', { class: 'helios-attribute-list__empty' });
    this.#actions = this.el('div', { class: 'helios-attribute-list__actions' });
    this.#details = this.el(HeliosSettingGroup, { class: 'helios-attribute-list__details', groupId: 'field' },
      this.#facts.scope.row, this.#facts.type.row, this.#facts.dimensions.row, this.#sampleTable, this.#noValues, this.#actions);

    this.#field = this.el('div', { class: 'helios-attribute-list__field' }, this.#details);

    const given = [...this.children];
    this.append(this.#table, this.#empty, this.#field);
    for (const node of given) {
      if (node.getAttribute('slot') === 'actions') this.#actions.append(node);
    }
  }

  connected() {
    this.listen(this.#rows, 'click', (event) => {
      const row = event.target.closest?.('.helios-attribute-list__row');
      if (row && this.#rows.contains(row)) this.#choose(row.dataset.key);
    });
    this.#stopChildren = watchChildren(this, () => this.#adopt());
    this.#follow();
    this.#bindKey();
  }

  disconnected() {
    this.#schedule.cancel();
    this.#stopChildren?.();
    this.#stopChildren = null;
    this.#stopFollowing?.();
    this.#stopFollowing = null;
    this.#followed = null;
    this.#stopNetworkValues();
    this.#unbindKey();
  }

  contextChanged(key) {
    if (key === 'helios') {
      this.#follow();
      this.requestUpdate();
    }
    if (key === 'settings') this.#bindKey();
    if (key === 'strings') this.requestUpdate();
  }

  update(changed) {
    if (changed.has('key') && this.key !== this.#boundKey) this.#bindKey();
    this.#schedule.cancel();
    this.#draw();
  }

  /** The attributes listed now, as `listAttributes` describes them: copies, in the order of the rows. @returns {import('./attributes.js').AttributeDescription[]} */
  get listed() {
    return this.#attributes.map((attribute) => ({ ...attribute }));
  }

  /**
   * The chosen attribute: the one `active` names, or the first when it names
   * none. A host reads it to decide what its actions may do, for example
   * `isMappable(list.activeAttribute)`.
   * @returns {import('./attributes.js').AttributeDescription | null} `null` when no attribute is listed.
   */
  get activeAttribute() {
    return this.#chosen ? { ...this.#chosen } : null;
  }

  /** Where the children with `slot="actions"` stand, at the end of the details. @returns {HTMLElement} */
  get actionsElement() {
    this.prepare();
    return this.#actions;
  }

  /** The group of the details of the chosen attribute. @returns {HeliosSettingGroup} */
  get detailsElement() {
    this.prepare();
    return this.#details;
  }

  /**
   * Reads the attributes and the sample again, now.
   */
  refresh() {
    if (!this.rendered || !this.isConnected) return;
    this.#schedule.cancel();
    this.#draw();
  }

  // --- the network ------------------------------------------------------------------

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
    this.#stopFollowing = followReasons(helios, (reason) => {
      if (reason === 'network') this.#followNetworkValues();
      if (reason === 'network' || reason === 'attributes' || reason === 'topology') this.#schedule();
    }, this.signal);
  }

  // The changes of values, which the reasons leave out: only those of the chosen attribute draw the sample again.
  #followNetworkValues() {
    this.#stopNetworkValues();
    const network = this.#network();
    if (typeof network?.on !== 'function') return;
    for (const type of ['attribute:changed', 'category:changed']) {
      const stop = network.on(type, (event) => {
        const detail = event?.detail ?? event ?? {};
        const chosen = this.#chosen;
        if (chosen && detail.scope === chosen.scope && detail.name === chosen.name) this.#schedule();
      });
      if (typeof stop === 'function') this.#stopValues.push(stop);
    }
  }

  #stopNetworkValues() {
    for (const stop of this.#stopValues) stop();
    this.#stopValues = [];
  }

  // --- the bound key ----------------------------------------------------------------

  #bindKey() {
    this.#unbindKey();
    const key = this.key;
    this.#boundKey = key;
    if (!key || !this.isConnected) return;
    const settings = this.context('settings');
    if (!settings) {
      warnOnce(`attribute-list-store:${key}`, `Helios UI: <${this.constructor.tag} key="${key}"> has no settings store around it. It behaves as unbound.`);
      return;
    }
    if (!settings.entry(key)) {
      warnOnce(`control-key:${key}`, `Helios UI: no setting is registered for the key "${key}".`);
      return;
    }
    this.#settings = settings;
    const read = () => setInternal(this, 'active', String(settings.get(key) ?? ''));
    read();
    this.#stopKey = settings.subscribe(key, read);
  }

  #unbindKey() {
    this.#stopKey?.();
    this.#stopKey = null;
    this.#settings = null;
  }

  #choose(key) {
    const attribute = this.#attributes.find((entry) => keyOf(entry) === key);
    if (!attribute || (attribute === this.#chosen && this.active === key)) return;
    if (this.#settings) this.#settings.set(this.#boundKey, key, { source: 'ui' });
    else this.active = key;
    this.emit('helios-attribute-change', { scope: attribute.scope, name: attribute.name });
  }

  // Children given to the list after it was built: those with slot="actions" go to the details.
  #adopt() {
    for (const node of [...this.children]) {
      if (node === this.#table || node === this.#empty || node === this.#field) continue;
      if (node.getAttribute('slot') === 'actions') this.#actions.append(node);
    }
  }

  // --- drawing ----------------------------------------------------------------------

  #draw() {
    if (!this.rendered || !this.isConnected) return;
    const network = this.#network();
    const scopes = this.scope === 'all' ? ATTRIBUTE_SCOPES : [this.scope];
    const attributes = scopes.flatMap((scope) => listAttributes(network, scope, { internal: this.internal }));
    this.#attributes = attributes;
    const chosen = attributes.find((attribute) => keyOf(attribute) === this.active) ?? attributes[0] ?? null;
    this.#chosen = chosen;

    ['attribute', 'scope', 'type'].forEach((key, index) => setText(this.#headings[index], this.t(`attributes.column.${key}`)));
    this.#table.setAttribute('aria-label', this.t('attributes.label'));
    this.#drawRows(attributes, chosen);
    this.#table.hidden = !attributes.length;
    this.#empty.hidden = attributes.length > 0;
    setText(this.#empty, this.t('attributes.empty'));
    this.#field.hidden = !chosen;
    if (chosen) this.#drawDetails(network, chosen);
  }

  // Rows by key: a row of an attribute that stays is kept, and only what changed in it is written.
  #drawRows(attributes, chosen) {
    const body = this.#rows;
    const keep = new Set();
    let anchor = body.firstChild;
    for (const attribute of attributes) {
      const key = keyOf(attribute);
      keep.add(key);
      let entry = this.#drawn.get(key);
      if (!entry) {
        const button = markField(this.el('button', { class: 'helios-attribute-list__name', attrs: { type: 'button' } }), attribute.name);
        const cells = [0, 1, 2].map(() => this.el('td', { class: 'helios-attribute-list__cell' }));
        cells[0].append(button);
        const row = this.el('tr', { class: 'helios-attribute-list__row', dataset: { key } }, ...cells);
        entry = { row, button, scope: cells[1], type: cells[2] };
        this.#drawn.set(key, entry);
      }
      setText(entry.button, attribute.name);
      setText(entry.scope, this.t(`attributes.scope.${attribute.scope}`));
      setText(entry.type, attributeTypeLabel(attribute.type));
      const active = attribute === chosen;
      entry.button.setAttribute('aria-pressed', String(active));
      entry.row.toggleAttribute('data-active', active);
      if (entry.row !== anchor) body.insertBefore(entry.row, anchor);
      anchor = entry.row.nextSibling;
    }
    for (const [key, entry] of this.#drawn) {
      if (keep.has(key)) continue;
      entry.row.remove();
      this.#drawn.delete(key);
    }
  }

  #drawDetails(network, attribute) {
    const details = this.#details;
    if (details.heading !== attribute.name) details.heading = attribute.name;
    const facts = this.#facts;
    facts.scope.row.label = this.t('attributes.detail.scope');
    facts.type.row.label = this.t('attributes.detail.type');
    facts.dimensions.row.label = this.t('attributes.detail.dimensions');
    setText(facts.scope.value, this.t(`attributes.scope.${attribute.scope}`));
    setText(facts.type.value, attributeTypeLabel(attribute.type));
    setText(facts.dimensions.value, String(attribute.dimension));

    setText(this.#sampleHeadings[0], this.t('attributes.sample.element'));
    setText(this.#sampleHeadings[1], this.t('attributes.sample.value'));
    this.#sampleTable.setAttribute('aria-label', this.t('attributes.sample.label', { name: attribute.name }));
    const sample = this.#readSample(network, attribute);
    const body = this.#sampleRows;
    while (body.rows.length > sample.length) body.lastElementChild.remove();
    while (body.rows.length < sample.length) {
      body.append(this.el('tr', { class: 'helios-attribute-list__row' },
        this.el('td', { class: 'helios-attribute-list__cell' }), this.el('td', { class: 'helios-attribute-list__cell' })));
    }
    sample.forEach(([element, value], index) => {
      const row = body.rows[index];
      setText(row.cells[0], element);
      setText(row.cells[1], value);
    });
    this.#sampleTable.hidden = !sample.length;
    this.#noValues.hidden = sample.length > 0;
    setText(this.#noValues, this.t('attributes.noValues'));
  }

  // The first elements of the attribute's scope, each with the text of its value: `[element, value][]`.
  #readSample(network, attribute) {
    if (!network) return [];
    const { scope } = attribute;
    const size = Math.max(0, Math.floor(Number(this.sampleSize) || 0));
    if (!size) return [];
    // What allocates comes before any view: the labels of a category.
    const labels = attribute.type === 'Category' ? categoryLabels(network, scope, attribute.name) : null;
    let ids;
    if (scope === 'network') {
      ids = [0];
    } else {
      // The first by id, not the first the network draws: an element under the pointer is drawn last, and the
      // sample would lose it (elementIds.js).
      const elements = elementIds(network, scope);
      ids = [];
      for (let id = elements.start; id < elements.end && ids.length < size; id += 1) if (elements.has(id)) ids.push(id);
    }
    if (!ids.length) return [];
    // The reader is made and used in one session, and only the text is kept.
    const texts = network.withBufferAccess(() => {
      const read = cellReader(network, attribute, { limit: SAMPLE_COMPONENTS, labels });
      return ids.map((id) => read(id));
    });
    const missing = this.t('value.missing');
    return ids.map((id, index) => [
      scope === 'network' ? this.t('attributes.element.graph') : this.t(`attributes.element.${scope}`, { id }),
      texts[index] === '' ? missing : texts[index],
    ]);
  }
}

function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}
