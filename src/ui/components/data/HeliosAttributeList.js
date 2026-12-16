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
import {
  ATTRIBUTE_SCOPES, attributeTypeLabel, isDescriptionStore, listAttributes, markField, readAttributeDescription, writeAttributeDescription,
} from './attributes.js';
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
 * and the actions of the host. With `inlineDescriptions`, choosing a row
 * opens its description and actions directly below it instead. The editor
 * follows `helios.editing()`. Choosing the row again or clicking outside
 * the list's rows clears the selection.
 *
 * The attribute's name is a toggle button with the attribute's field mark; a
 * click anywhere on its row chooses it. The list follows the network: rows
 * of attributes that stay are kept, rows of new attributes are added, and
 * the sample follows the values of the chosen attribute.
 *
 * A host may supply controls at the end of the details with `slot="actions"`.
 *
 * @public
 * @fires helios-attribute-change - `{ scope, name }` on selection, or `null` when the user closes the inline row.
 * @example
 * <helios-scope id="app">
 *   <helios-attribute-list key="data.fields.active" inline-descriptions></helios-attribute-list>
 * </helios-scope>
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
    /** The chosen attribute, as `scope.name` (`node.degree`). An absent choice opens no inline row. In sample mode it chooses the first attribute. */
    active: { type: String, default: '' },
    /** Show the selected attribute's optional description and actions inside the table instead of sample values. */
    inlineDescriptions: { type: Boolean, attribute: 'inline-descriptions', default: false },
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
  #annotation = null;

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
  #refreshNote = frameThrottle(() => {
    const network = this.#network();
    if (this.inlineDescriptions && network && this.#chosen && network === this.#annotation?.network) {
      this.#drawAnnotation(network, this.#chosen);
    }
  });

  render() {
    this.#headings = ['attribute', 'scope', 'type'].map((key) => this.#heading(key));
    this.#rows = this.el('tbody');
    this.#table = this.el('table', { class: 'helios-attribute-list__table' },
      this.el('thead', null, this.el('tr', null, ...this.#headings)), this.#rows);
    this.#empty = this.el('p', { class: 'helios-attribute-list__empty' });

    this.#actions = this.el('div', { class: 'helios-attribute-list__actions' });
    const given = [...this.children];
    this.append(this.#table, this.#empty);
    for (const node of given) {
      if (node.getAttribute('slot') === 'actions') this.#actions.append(node);
    }
  }

  #heading(key) {
    return this.el('th', { class: 'helios-attribute-list__heading', attrs: { scope: 'col' }, dataset: { key } });
  }

  #prepareSample() {
    if (this.#field) return;
    const fact = (key) => {
      const value = this.el('span', { class: 'helios-attribute-list__fact' });
      const row = this.el(HeliosSettingRow, { class: 'helios-attribute-list__fact-row', dataset: { key } }, value);
      return { row, value };
    };
    this.#facts = { scope: fact('scope'), type: fact('type'), dimensions: fact('dimensions') };
    this.#sampleHeadings = ['element', 'value'].map((key) => this.#heading(key));
    this.#sampleRows = this.el('tbody');
    this.#sampleTable = this.el('table', { class: 'helios-attribute-list__table helios-attribute-list__sample' },
      this.el('thead', null, this.el('tr', null, ...this.#sampleHeadings)), this.#sampleRows);
    this.#noValues = this.el('p', { class: 'helios-attribute-list__empty' });
    this.#details = this.el(HeliosSettingGroup, { class: 'helios-attribute-list__details', groupId: 'field' },
      this.#facts.scope.row, this.#facts.type.row, this.#facts.dimensions.row, this.#sampleTable, this.#noValues);

    this.#field = this.el('div', { class: 'helios-attribute-list__field' }, this.#details);
  }

  connected() {
    // Touch presses on plain surfaces may have no click. Keyboard activation
    // has no pointerdown. Leave presses on a row or its note to the table.
    const clearOutside = (event) => {
      if (this.inlineDescriptions && this.active && !event.composedPath().includes(this.#rows)) this.#select(null);
    };
    this.listen(this.ownerDocument, 'pointerdown', clearOutside, { capture: true });
    this.listen(this.ownerDocument, 'click', clearOutside, { capture: true });
    this.listen(this.#rows, 'click', (event) => {
      const row = event.target.closest?.('.helios-attribute-list__row');
      if (row && this.#rows.contains(row)) this.#choose(row.dataset.key);
    });
    this.listen(this.#rows, 'input', (event) => {
      const current = this.#annotation;
      const helios = this.context('helios');
      if (!current || event.target !== current.editor || !this.#chosen
        || current.network !== helios?.network || this.active !== keyOf(this.#chosen)) return;
      writeAttributeDescription(helios, this.#chosen, current.editor.value);
    });
    this.#stopChildren = watchChildren(this, () => this.#adopt());
    this.#follow();
    this.#bindKey();
  }

  disconnected() {
    this.#schedule.cancel();
    this.#refreshNote.cancel();
    this.#stopChildren?.();
    this.#stopChildren = null;
    this.#stopFollowing?.();
    this.#stopFollowing = null;
    this.#followed = null;
    if (this.#annotation) this.#annotation.network = null;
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
   * none and the list is in sample mode. A host reads it to decide what its actions may do, for example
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
    this.#prepareSample();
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
      if (reason === 'network' || reason === 'attributes'
        || reason === (this.inlineDescriptions ? 'editing' : 'topology')) this.#schedule();
    }, this.signal);
  }

  // Sample mode follows changes to the chosen attribute. Inline mode follows
  // the description store, including removal when the last note is cleared.
  #followNetworkValues() {
    this.#stopNetworkValues();
    const network = this.#network();
    if (typeof network?.on !== 'function') return;
    for (const type of ['attribute:changed', 'category:changed', 'attribute:removed']) {
      const stop = network.on(type, (event) => {
        const detail = event?.detail ?? event ?? {};
        if (this.inlineDescriptions) {
          if (!isDescriptionStore(detail)) return;
          // Editing a note does not require enumerating every field on each keystroke.
          if (this.internal && (type === 'attribute:removed' || !this.#attributes.some(isDescriptionStore))) this.#schedule();
          else this.#refreshNote();
          return;
        }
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
    if (!attribute) return;
    if (this.active === key && !this.inlineDescriptions) return;
    this.#select(this.active === key ? null : attribute);
  }

  #select(attribute) {
    const next = attribute ? keyOf(attribute) : '';
    if (this.#settings) this.#settings.set(this.#boundKey, next, { source: 'ui' });
    else this.active = next;
    this.emit('helios-attribute-change', attribute ? { scope: attribute.scope, name: attribute.name } : null);
  }

  // Children given to the list after it was built: those with slot="actions" go to the details.
  #adopt() {
    for (const node of [...this.children]) {
      if (node.getAttribute('slot') !== 'actions') continue;
      this.#actions.append(node);
      if (this.inlineDescriptions && this.#annotation) this.#annotation.row.hidden = false;
    }
  }

  // --- drawing ----------------------------------------------------------------------

  #draw() {
    if (!this.rendered || !this.isConnected) return;
    const network = this.#network();
    const scopes = this.scope === 'all' ? ATTRIBUTE_SCOPES : [this.scope];
    const attributes = scopes.flatMap((scope) => listAttributes(network, scope, { internal: this.internal }));
    this.#attributes = attributes;
    const chosen = attributes.find((attribute) => keyOf(attribute) === this.active)
      ?? (this.inlineDescriptions ? null : attributes[0] ?? null);
    if (this.#annotation && (!this.inlineDescriptions || !chosen || keyOf(chosen) !== this.#annotation.key)) {
      this.#annotation.row.remove();
      this.#annotation.network = null;
    }
    this.#chosen = chosen;

    ['attribute', 'scope', 'type'].forEach((key, index) => setText(this.#headings[index], this.t(`attributes.column.${key}`)));
    this.#table.setAttribute('aria-label', this.t('attributes.label'));
    if (this.inlineDescriptions) {
      this.#field?.remove();
      if (chosen) this.#drawAnnotation(network, chosen);
    } else {
      this.#prepareSample();
      if (this.#field.parentNode !== this) this.append(this.#field);
      if (this.#actions.parentNode !== this.#details.contentRoot) this.#details.contentRoot.append(this.#actions);
      this.#field.hidden = !chosen;
      if (chosen) this.#drawDetails(network, chosen);
    }
    this.#drawRows(attributes, chosen);
    this.#table.hidden = !attributes.length;
    this.#empty.hidden = attributes.length > 0;
    setText(this.#empty, this.t('attributes.empty'));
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
        button.dataset.heliosTooltip = attribute.name;
        cells[0].append(button);
        const row = this.el('tr', { class: 'helios-attribute-list__row', dataset: { key } }, ...cells);
        entry = { row, button, scope: cells[1], type: cells[2] };
        this.#drawn.set(key, entry);
      }
      setText(entry.button, attribute.name);
      setText(entry.scope, this.t(`attributes.scope.${attribute.scope}`));
      const label = attributeTypeLabel(attribute.type);
      const type = attribute.dimension > 1 ? `${attribute.dimension}D ${label}` : label;
      setText(entry.type, type);
      if (entry.type.dataset.heliosTooltip !== type) entry.type.dataset.heliosTooltip = type;
      const active = attribute === chosen;
      if (this.inlineDescriptions) {
        entry.button.removeAttribute('aria-pressed');
        entry.button.setAttribute('aria-expanded', String(active));
      } else {
        entry.button.removeAttribute('aria-expanded');
        entry.button.setAttribute('aria-pressed', String(active));
      }
      entry.row.toggleAttribute('data-active', active);
      if (entry.row !== anchor) body.insertBefore(entry.row, anchor);
      anchor = entry.row.nextSibling;
      if (active && this.inlineDescriptions) {
        const { row } = this.#annotation;
        if (anchor !== row) body.insertBefore(row, anchor);
        anchor = row.nextSibling;
      }
    }
    for (const [key, entry] of this.#drawn) {
      if (keep.has(key)) continue;
      entry.row.remove();
      this.#drawn.delete(key);
    }
  }

  #drawAnnotation(network, attribute) {
    if (!this.#annotation) {
      const editor = this.el('textarea', { class: 'helios-attribute-list__editor', rows: 2 });
      const text = this.el('p', { class: 'helios-attribute-list__description' });
      const cell = this.el('td', { class: 'helios-attribute-list__annotation', colSpan: 3 });
      const row = this.el('tr', null, cell);
      this.#annotation = { row, cell, text, editor, key: null, network: null };
    }
    const { row, cell, text, editor } = this.#annotation;
    this.#annotation.key = keyOf(attribute);
    this.#annotation.network = network;
    const value = readAttributeDescription(network, attribute);
    const editable = value !== null && this.context('helios')?.editing?.() === true;
    const content = editable ? editor : text;
    if (cell.firstChild !== content) cell.replaceChildren(content, this.#actions);
    row.hidden = !editable && !value && !this.#actions.childElementCount;
    if (editable) {
      editor.placeholder = this.t('attributes.description');
      editor.setAttribute('aria-label', this.t('attributes.description.label', { name: attribute.name }));
      if (editor.value !== value) editor.value = value;
    } else {
      setText(text, value ?? '');
      text.hidden = !value;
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
