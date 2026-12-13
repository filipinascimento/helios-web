/**
 * `HeliosInspectorGrid`: the attributes of the selected element, or of
 * several, with editing.
 *
 * Specification: docs/ui/spec/09_data_and_charts.md, section 8.
 */
import { watchChildren } from '../../core/children.js';
import { HeliosElement } from '../../core/HeliosElement.js';
import { followReasons } from '../../core/reasons.js';
import { frameThrottle } from '../../core/timing.js';
import { HeliosSearchField } from '../controls/HeliosSearchField.js';
import { HeliosSelect } from '../controls/HeliosSelect.js';
import { HeliosTextField } from '../controls/HeliosTextField.js';
import { attributeTypeLabel, markField } from './attributes.js';
import { fieldStyles } from './field.styles.js';
import { inspectorGridStyles } from './HeliosInspectorGrid.styles.js';
import { inspectorControlKind, inspectorValueText, inspectorValuesMatch, parseInspectorValue } from './inspectorValues.js';

/** Above this many inspected elements the values are compared in slices, across turns. */
export const INSPECTOR_SLICE_THRESHOLD = 2000;

/** The search field is shown when there are more attributes than this. */
export const INSPECTOR_SEARCH_THRESHOLD = 5;

// The time a slice of the comparison may take, in milliseconds, and the elements between two looks at the clock.
const SLICE_BUDGET_MS = 7;
const SLICE_CHUNK = 256;

const now = () => (globalThis.performance?.now?.() ?? Date.now());

/**
 * The attributes of one node or edge, or of several, in a table with the
 * columns Attribute, Type and Value; the values are controls while the
 * network can be edited.
 *
 * It inspects the selection of the Helios instance of its scope, or the
 * elements a host gives in `ids`. With several elements a value is shown only
 * when every element has it; otherwise it reads "Multiple values". Above
 * 2,000 elements the comparison runs in slices and the values read
 * "Comparing…" until it ends.
 *
 * The grid keeps one row per attribute name and patches it when the
 * elements or their values change; a new selection with the same attributes
 * changes text and controls, not rows. It draws at most once per frame.
 *
 * Children with `slot="empty"` stand under the text of the empty grid (the
 * Inspect view puts "Browse nodes" and "Browse edges" there).
 *
 * @public
 * @fires helios-attribute-activate - `{ scope, name }`: the name of an attribute was pressed.
 * @fires helios-edit - `{ scope, ids, name, value }`: a value was written to every inspected element. `ids` is an array of the ids, `value` the parsed value.
 * @fires helios-edit-error - `{ name, error }`: a write failed. The error is shown on the control, and no other element was written after it.
 * @example
 * <helios-scope id="app">
 *   <helios-inspector-grid>
 *     <helios-button slot="empty" label="Browse nodes"></helios-button>
 *   </helios-inspector-grid>
 * </helios-scope>
 * @example
 * const grid = document.createElement('helios-inspector-grid');
 * grid.scope = 'node';
 * grid.ids = [3, 4, 5];       // elements that need not be selected
 * grid.addEventListener('helios-edit', (event) => console.log(event.detail.name, event.detail.value));
 */
export class HeliosInspectorGrid extends HeliosElement {
  static tag = 'helios-inspector-grid';

  static styles = [fieldStyles, inspectorGridStyles];

  static properties = {
    /** `'node'` or `'edge'`: which kind is shown. Empty follows the selection: nodes when nodes are selected, else edges; with `ids` set, nodes. */
    scope: { type: String, default: '', values: ['', 'node', 'edge'] },
    /** The ids to inspect: any iterable of ids. `null` inspects the selection. */
    ids: { type: Object, attribute: false, default: null },
    /** Whether values are controls. `null` follows `helios.editing()`. */
    editable: { type: Boolean, reflect: false, default: null },
    /** Shows the attributes whose name starts with an underscore. */
    internal: { type: Boolean, default: false },
  };

  #empty = null;
  #emptyText = null;
  #emptySlot = null;
  #content = null;
  #heading = null;
  #endpoints = null;
  #endpointsLabel = null;
  #endpointsValue = null;
  #search = null;
  #table = null;
  #headCells = [];
  #body = null;

  #rows = new Map();          // attribute name to its row record
  #given = null;              // `ids` as a set
  #shown = null;              // what the last draw showed: { helios, scope, ids, count, first, visible, editable }
  #token = 0;                 // the comparison that may still finish
  #timer = null;
  #comparing = false;
  #drawn = false;
  #helios = null;             // the instance that is followed
  #network = null;            // the network whose attribute changes are followed
  #stopReasons = null;
  #stopNetwork = [];
  #stopChildren = null;
  #schedule = frameThrottle(() => this.#draw());

  render() {
    this.#emptyText = this.el('p', { class: 'helios-inspector-grid__empty-text' });
    this.#emptySlot = this.el('div', { class: 'helios-inspector-grid__empty-slot' });
    this.#empty = this.el('div', { class: 'helios-inspector-grid__empty' }, this.#emptyText, this.#emptySlot);

    this.#heading = this.el('div', { class: 'helios-inspector-grid__heading', role: 'heading', 'aria-level': '3' });
    this.#endpointsLabel = this.el('span', { class: 'helios-inspector-grid__endpoints-label' });
    this.#endpointsValue = this.el('span', { class: 'helios-inspector-grid__endpoints-value' });
    this.#endpoints = this.el('div', { class: 'helios-inspector-grid__endpoints' }, this.#endpointsLabel, this.#endpointsValue);
    this.#search = this.el(HeliosSearchField, { class: 'helios-inspector-grid__search' });
    this.#headCells = [0, 1, 2].map(() => this.el('th', { class: 'helios-inspector-grid__head-cell', attrs: { scope: 'col' } }));
    this.#body = this.el('tbody', { class: 'helios-inspector-grid__rows' });
    this.#table = this.el('table', { class: 'helios-inspector-grid__table' },
      this.el('thead', { class: 'helios-inspector-grid__head' }, this.el('tr', { class: 'helios-inspector-grid__head-row' }, ...this.#headCells)),
      this.#body);
    this.#content = this.el('div', { class: 'helios-inspector-grid__content' }, this.#heading, this.#endpoints, this.#search, this.#table);
    this.#content.hidden = true;

    const given = [...this.children];
    this.append(this.#empty, this.#content);
    for (const node of given) {
      if (node.getAttribute('slot') === 'empty') this.#emptySlot.append(node);
    }
  }

  connected() {
    this.listen(this.#body, 'click', (event) => this.#onClick(event));
    this.listen(this.#body, 'change', (event) => this.#onChange(event));
    // The next input after a failed write clears its message. Capture: the controls keep their native input events.
    this.listen(this.#body, 'input', (event) => {
      if (typeof event.target?.setCustomValidity === 'function') event.target.setCustomValidity('');
    }, { capture: true });
    this.listen(this.#body, 'input', (event) => event.stopPropagation());
    // The rows are filtered as the user types, before the field commits.
    this.listen(this.#search, 'input', () => this.#filter(), { capture: true });
    this.listen(this.#search, 'input', (event) => event.stopPropagation());
    this.listen(this.#search, 'change', (event) => {
      event.stopPropagation();
      this.#filter();
    });
    this.#stopChildren = watchChildren(this, () => this.#adopt());
    this.#follow();
  }

  disconnected() {
    this.#schedule.cancel();
    this.#cancelComparison();
    this.#unfollow();
    this.#stopChildren?.();
    this.#stopChildren = null;
  }

  contextChanged(key) {
    if (key === 'helios') {
      this.#follow();
      this.#schedule();
    }
    if (key === 'strings') this.requestUpdate();
  }

  update(changed) {
    if (changed.has('ids')) {
      const ids = this.ids;
      this.#given = ids == null ? null : ids instanceof Set ? ids : new Set(ids);
    }
    this.#emptyText.textContent = this.t('inspector.empty');
    this.#endpointsLabel.textContent = this.t('inspector.endpoints');
    const label = this.t('inspector.find');
    if (this.#search.label !== label) this.#search.label = label;
    if (this.#search.placeholder !== label) this.#search.placeholder = label;
    const headings = ['inspector.column.attribute', 'inspector.column.type', 'inspector.column.value'];
    this.#headCells.forEach((cell, index) => { cell.textContent = this.t(headings[index]); });
    this.#schedule();
    // The first draw is at once, so the grid has its size when it is first shown.
    if (!this.#drawn) this.#schedule.flush();
  }

  /** The heading: "Node 12", "Edge 40" or "3 selected nodes". @returns {HTMLElement} */
  get headingElement() {
    this.prepare();
    return this.#heading;
  }

  /** The search field "Find attribute", shown when there are more than five attributes. @returns {HeliosSearchField} */
  get searchElement() {
    this.prepare();
    return this.#search;
  }

  /** The area of the empty grid: its text, and the children with `slot="empty"`. @returns {HTMLElement} */
  get emptyElement() {
    this.prepare();
    return this.#empty;
  }

  /** Whether the values of several elements are still being compared. @returns {boolean} */
  get comparing() {
    return this.#comparing;
  }

  /**
   * Draws again now, reading the inspected elements again.
   */
  refresh() {
    if (!this.rendered || !this.isConnected) return;
    this.#schedule.cancel();
    this.#draw();
  }

  // --- following ----------------------------------------------------------------------

  #follow() {
    if (!this.isConnected) return;
    const helios = this.context('helios') ?? null;
    if (helios === this.#helios && this.#stopReasons) return;
    this.#unfollow();
    this.#helios = helios;
    this.#stopReasons = followReasons(helios, (reason) => this.#onReason(reason), this.signal);
    this.#followNetwork();
  }

  #unfollow() {
    this.#stopReasons?.();
    this.#stopReasons = null;
    this.#helios = null;
    this.#unfollowNetwork();
  }

  #followNetwork() {
    const network = this.#helios?.network ?? null;
    if (network === this.#network) return;
    this.#unfollowNetwork();
    this.#network = network;
    if (typeof network?.on !== 'function') return;
    for (const type of ['attribute:changed', 'category:changed']) {
      const stop = network.on(type, (event) => this.#onAttribute(event?.detail ?? event));
      if (typeof stop === 'function') this.#stopNetwork.push(stop);
    }
  }

  #unfollowNetwork() {
    for (const stop of this.#stopNetwork) stop();
    this.#stopNetwork = [];
    this.#network = null;
  }

  #onReason(reason) {
    if (reason === 'network') this.#followNetwork();
    // Given elements of a given kind do not depend on the selection.
    if (reason === 'selection' && this.#given && this.scope) return;
    if (reason === 'editing' && this.editable != null) return;
    if (reason === 'dimension') return;
    this.#schedule();
  }

  // A value of an inspected element changed.
  #onAttribute(detail) {
    const shown = this.#shown;
    if (!shown || typeof detail?.name !== 'string' || detail.name.startsWith('_')) return;
    if (detail.scope && detail.scope !== shown.scope) return;
    if (detail.index != null && !shown.ids.has(detail.index)) return;
    this.#schedule();
  }

  // --- drawing ------------------------------------------------------------------------

  // What to inspect: the kind, the ids and the first id, or null.
  #target(helios) {
    if (!helios?.network || typeof helios.inspectElement !== 'function') return null;
    const state = helios.behavior?.selection?.state ?? null;
    let scope = this.scope;
    let ids = this.#given;
    if (ids) {
      scope ||= 'node';
    } else {
      if (!state) return null;
      scope ||= state.selectedNodes?.size ? 'node' : 'edge';
      ids = scope === 'node' ? state.selectedNodes : state.selectedEdges;
    }
    if (!ids?.size) return null;
    return { scope, ids, count: ids.size, firstId: ids.values().next().value };
  }

  #draw() {
    if (!this.rendered || !this.isConnected) return;
    this.#drawn = true;
    this.#cancelComparison();
    const helios = this.context('helios') ?? null;
    if (helios !== this.#helios) this.#follow();
    const target = this.#target(helios);
    const first = target ? helios.inspectElement(target.scope, target.firstId) : null;
    if (!first) {
      this.#showEmpty();
      return;
    }
    const { scope, ids, count } = target;
    const visible = first.attributes.filter((attribute) => this.internal || !attribute.name.startsWith('_'));
    const editable = this.editable ?? (typeof helios.editing === 'function' && helios.editing() === true);
    this.#shown = { helios, scope, ids, count, first, visible, editable };

    this.#empty.hidden = true;
    this.#content.hidden = false;
    const heading = count > 1 ? this.t(`inspector.selected.${scope}`, { count }) : this.t(`inspector.${scope}`, { id: first.id });
    if (this.#heading.textContent !== heading) this.#heading.textContent = heading;
    const ends = scope === 'edge' && count === 1;
    this.#endpoints.hidden = !ends;
    if (ends) {
      const [source, target] = this.#endsOf(helios.network, first.id);
      const text = this.t(helios.network.directed ? 'inspector.endpoints.directed' : 'inspector.endpoints.undirected', { source, target });
      if (this.#endpointsValue.textContent !== text) this.#endpointsValue.textContent = text;
    }
    this.#search.hidden = visible.length <= INSPECTOR_SEARCH_THRESHOLD;
    this.#placeRows(visible);

    if (count === 1) {
      this.#patchRows(new Map(visible.map((attribute) => [attribute.name, attribute.value])));
    } else if (count <= INSPECTOR_SLICE_THRESHOLD) {
      const shared = new Map(visible.map((attribute) => [attribute.name, attribute.value]));
      const rest = this.#rest(ids, first.id);
      for (let next = rest.next(); !next.done && shared.size; next = rest.next()) this.#compareOne(helios, scope, next.value, shared);
      this.#patchRows(shared);
    } else {
      this.#compareInSlices();
    }
    this.#filter();
  }

  // The two ends of an edge, read in one session that asks for the endpoint buffer; no view is kept.
  #endsOf(network, id) {
    return network.withBufferAccess(() => {
      const pairs = network.edgesView;
      return [pairs[2 * id], pairs[2 * id + 1]];
    }, { edgesView: true });
  }

  #showEmpty() {
    this.#shown = null;
    this.#empty.hidden = false;
    this.#content.hidden = true;
  }

  // The ids after the first.
  * #rest(ids, firstId) {
    for (const id of ids) if (id !== firstId) yield id;
  }

  // Takes out of `shared` the attributes whose value differs for one element.
  #compareOne(helios, scope, id, shared) {
    const item = helios.inspectElement(scope, id);
    if (!item) return;
    for (const attribute of item.attributes) {
      if (shared.has(attribute.name) && !inspectorValuesMatch(attribute.value, shared.get(attribute.name))) shared.delete(attribute.name);
    }
  }

  // Section 1, rule 4: about 7 ms per turn, then the next turn. A newer draw or a disconnect ends it.
  #compareInSlices() {
    const { helios, scope, ids, first, visible } = this.#shown;
    const token = ++this.#token;
    const shared = new Map(visible.map((attribute) => [attribute.name, attribute.value]));
    const rest = this.#rest(ids, first.id);
    this.#comparing = true;
    this.#patchRows(null);
    const run = () => {
      this.#timer = null;
      if (token !== this.#token || !this.isConnected) return;
      const start = now();
      while (now() - start < SLICE_BUDGET_MS) {
        for (let index = 0; index < SLICE_CHUNK; index += 1) {
          const next = rest.next();
          if (next.done || !shared.size) {
            this.#comparing = false;
            this.#patchRows(shared);
            return;
          }
          this.#compareOne(helios, scope, next.value, shared);
        }
      }
      this.#timer = setTimeout(run, 0);
    };
    run();
  }

  #cancelComparison() {
    this.#token += 1;
    this.#comparing = false;
    if (this.#timer != null) clearTimeout(this.#timer);
    this.#timer = null;
  }

  // One row per attribute, in the order of the attributes: rows are kept by name, made for a new name and removed for a name that went.
  #placeRows(visible) {
    const names = new Set(visible.map((attribute) => attribute.name));
    for (const [name, record] of this.#rows) {
      if (names.has(name)) continue;
      record.row.remove();
      this.#rows.delete(name);
    }
    let anchor = this.#body.firstChild;
    for (const attribute of visible) {
      let record = this.#rows.get(attribute.name);
      if (!record) {
        record = this.#newRow(attribute.name);
        this.#rows.set(attribute.name, record);
      }
      record.attribute = attribute;
      if (record.row !== anchor) this.#body.insertBefore(record.row, anchor);
      anchor = record.row.nextSibling;
    }
  }

  #newRow(name) {
    const button = markField(this.el('button', { class: 'helios-inspector-grid__name', attrs: { type: 'button' } }, name), name);
    const type = this.el('td', { class: 'helios-inspector-grid__type' });
    const value = this.el('td', { class: 'helios-inspector-grid__value' });
    const row = this.el('tr', { class: 'helios-inspector-grid__row' }, this.el('td', { class: 'helios-inspector-grid__attribute' }, button), type, value);
    row.dataset.name = name;
    return { name, row, type, value, kind: null, control: null, options: null, shown: '', attribute: null };
  }

  // Patches every row: `shared` maps the name of each attribute that has one value to it; `null` while comparing.
  #patchRows(shared) {
    const shown = this.#shown;
    if (!shown) return;
    for (const record of this.#rows.values()) {
      const state = shared == null ? 'comparing' : shared.has(record.name) ? 'shared' : 'mixed';
      this.#patchRow(record, state, shown.editable);
    }
  }

  #patchRow(record, state, editable) {
    const attribute = record.attribute;
    const type = attributeTypeLabel(attribute.type, attribute.dimension);
    if (record.type.textContent !== type) record.type.textContent = type;
    const kind = inspectorControlKind(attribute, editable);
    if (kind !== record.kind) this.#buildValue(record, kind);
    const boolean = attribute.type === 'boolean';
    const note = state === 'mixed' ? this.t('inspector.multiple') : state === 'comparing' ? this.t('inspector.comparing') : '';
    const text = state !== 'shared' ? ''
      : kind === 'none' && boolean ? this.t(attribute.value ? 'inspector.true' : 'inspector.false')
        : inspectorValueText(attribute.value, attribute);
    record.shown = text;
    const control = record.control;
    if (kind === 'none') {
      const content = note || text;
      if (control.textContent !== content) control.textContent = content;
      control.classList.toggle('helios-inspector-grid__note', Boolean(note));
      return;
    }
    if (control.label !== attribute.name) control.label = attribute.name;
    if (control.placeholder !== note) control.placeholder = note;
    control.disabled = state === 'comparing';
    if (kind === 'select') {
      const options = boolean
        ? [['true', this.t('inspector.true')], ['false', this.t('inspector.false')]]
        : (attribute.choices ?? []).map((choice) => [choice.id, String(choice.label)]);
      const key = JSON.stringify(options);
      if (record.options !== key) {
        record.options = key;
        control.options = options;
      }
      control.value = state !== 'shared' ? '' : boolean ? String(Boolean(attribute.value)) : attribute.value;
    } else {
      control.value = text;
    }
  }

  // The content of a value cell: text, a select or a text field.
  #buildValue(record, kind) {
    record.kind = kind;
    record.options = null;
    record.control = kind === 'select' ? this.el(HeliosSelect, { class: 'helios-inspector-grid__control' })
      : kind === 'text' ? this.el(HeliosTextField, { class: 'helios-inspector-grid__control' })
        : this.el('span', { class: 'helios-inspector-grid__text' });
    record.value.replaceChildren(record.control);
  }

  // The search: rows whose name does not hold the text are hidden, not removed.
  #filter() {
    if (!this.rendered) return;
    const term = this.#search.hidden ? '' : String(this.#search.inputElement?.value ?? '').trim().toLowerCase();
    for (const record of this.#rows.values()) {
      const hidden = Boolean(term) && !record.name.toLowerCase().includes(term);
      if (record.row.hidden !== hidden) record.row.hidden = hidden;
    }
  }

  // Children given to the grid after it was built: those with slot="empty" go to the empty area.
  #adopt() {
    for (const node of [...this.children]) {
      if (node === this.#empty || node === this.#content) continue;
      if (node.getAttribute('slot') === 'empty') this.#emptySlot.append(node);
    }
  }

  // --- input --------------------------------------------------------------------------

  #recordOf(target) {
    const row = target?.closest?.('.helios-inspector-grid__row');
    return row && this.#body.contains(row) ? this.#rows.get(row.dataset.name) ?? null : null;
  }

  #onClick(event) {
    const button = event.target.closest?.('.helios-inspector-grid__name');
    if (!button || !this.#shown) return;
    const record = this.#recordOf(button);
    if (record) this.emit('helios-attribute-activate', { scope: this.#shown.scope, name: record.name });
  }

  #onChange(event) {
    const record = this.#recordOf(event.target);
    if (!record || event.target !== record.control) return;
    // The grid tells its edits with its own events.
    event.stopPropagation();
    this.#write(record, event.detail?.value);
  }

  // Behaviour 4 and 5: parse, then write to every inspected element; the first failure stops the writes.
  #write(record, input) {
    const shown = this.#shown;
    if (!shown) return;
    const { helios, scope } = shown;
    const attribute = record.attribute;
    const parsed = parseInspectorValue(input, attribute.type, attribute.dimension);
    if (!parsed.ok) {
      this.#restore(record);
      return;
    }
    const ids = [...shown.ids];
    try {
      for (const id of ids) helios.setElementAttribute(scope, id, attribute.name, parsed.value);
    } catch (error) {
      const field = record.control?.focusTarget;
      if (typeof field?.setCustomValidity === 'function') {
        field.setCustomValidity(String(error?.message ?? error));
        field.reportValidity();
      }
      this.emit('helios-edit-error', { name: attribute.name, error });
      return;
    }
    this.emit('helios-edit', { scope, ids, name: attribute.name, value: parsed.value });
    this.#schedule();
  }

  // The control shows the value the grid showed before the edit.
  #restore(record) {
    const control = record.control;
    if (!control || record.kind === 'none') return;
    if (record.kind === 'text') control.value = record.shown;
    this.#schedule();
  }
}
