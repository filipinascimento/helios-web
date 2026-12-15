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

// A component of a vector that differs between the inspected elements.
const MIXED = Symbol('mixed');

// Whether an element is still in a network.
const exists = (network, scope, id) => (scope === 'edge' ? network?.hasEdgeIndex?.(id) : network?.hasNodeIndex?.(id)) === true;

/**
 * The attributes of one node or edge, or of several, in a table with the
 * columns Attribute, Type and Value; the values are controls while the
 * network can be edited.
 *
 * It inspects the selection of the Helios instance of its scope, or the
 * elements a host gives in `ids`. With several elements a value is shown only
 * when every element has it; otherwise it reads "Multiple values". An
 * editable vector has a text field per component, named "<attribute> <n>",
 * each with its own "Multiple values"; writing one component writes, for
 * each element, its vector with that component changed. Above 2,000 elements
 * the comparison runs in slices and the values read "Comparing…" until it
 * ends.
 *
 * When the one element that was shown leaves the network, the grid says
 * "The inspected element was removed." in its status line (`role="status"`)
 * until it shows an element again.
 *
 * The grid keeps one row per attribute name and patches it when the
 * elements or their values change; a new selection with the same attributes
 * changes text and controls, not rows. It draws at most once per frame.
 *
 * With nothing to inspect the grid is one line, "No nodes selected."
 * Children with `slot="empty"` stand under that line. Children with
 * `slot="actions"` sit beside the heading when there is an element to inspect.
 *
 * @public
 * @fires helios-attribute-activate - `{ scope, name }`: the name of an attribute was pressed.
 * @fires helios-edit - `{ scope, ids, name, value, component }`: a value was written to every inspected element. `ids` is an array of the ids, `value` the parsed value; for a component of a vector, `value` is that component's value and `component` its index (`null` otherwise).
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

  #status = null;
  #error = null;
  #empty = null;
  #emptyText = null;
  #emptySlot = null;
  #content = null;
  #header = null;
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
  #single = null;             // the one element the last draw showed: { network, scope, id }, else null
  #retarget = false;          // other elements are to be shown: text typed for the ones before is dropped
  #recheck = false;           // the selection told of a change: the next draw sees whether the elements are others
  #before = null;             // the elements the last draw was asked for: { scope, count, ids }, `ids` up to the slice threshold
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
    this.#status = this.el('p', { class: 'helios-inspector-grid__status', attrs: { role: 'status' } });
    // The message of a write that failed, which describes its field until the next input.
    this.#error = this.el('span', { class: 'helios-inspector-grid__error', hidden: true, attrs: { id: this.uid('error') } });
    this.#emptyText = this.el('p', { class: 'helios-inspector-grid__empty-text' });
    this.#emptySlot = this.el('div', { class: 'helios-inspector-grid__empty-slot' });
    this.#empty = this.el('div', { class: 'helios-inspector-grid__empty' }, this.#emptyText, this.#emptySlot);

    this.#heading = this.el('div', { class: 'helios-inspector-grid__heading', role: 'heading', 'aria-level': '3', attrs: { id: this.uid('heading') } });
    this.#header = this.el('div', { class: 'helios-inspector-grid__header' }, this.#heading);
    this.#endpointsLabel = this.el('span', { class: 'helios-inspector-grid__endpoints-label' });
    this.#endpointsValue = this.el('span', { class: 'helios-inspector-grid__endpoints-value' });
    this.#endpoints = this.el('div', { class: 'helios-inspector-grid__endpoints' }, this.#endpointsLabel, this.#endpointsValue);
    this.#search = this.el(HeliosSearchField, { class: 'helios-inspector-grid__search' });
    this.#headCells = [0, 1, 2].map(() => this.el('th', { class: 'helios-inspector-grid__head-cell', attrs: { scope: 'col' } }));
    this.#body = this.el('tbody', { class: 'helios-inspector-grid__rows' });
    // The table is named by the heading ("Node 12"), which a reader says when focus enters it from Tab.
    this.#table = this.el('table', { class: 'helios-inspector-grid__table', attrs: { 'aria-labelledby': this.uid('heading') } },
      this.el('thead', { class: 'helios-inspector-grid__head' }, this.el('tr', { class: 'helios-inspector-grid__head-row' }, ...this.#headCells)),
      this.#body);
    this.#content = this.el('div', { class: 'helios-inspector-grid__content' }, this.#header, this.#endpoints, this.#search, this.#table);
    this.#content.hidden = true;

    this.append(this.#status, this.#error, this.#empty, this.#content);
    this.#adopt();
  }

  connected() {
    this.listen(this.#body, 'click', (event) => this.#onClick(event));
    this.listen(this.#body, 'change', (event) => this.#onChange(event));
    // The next input after a failed write clears its message. Capture: the controls keep their native input events.
    this.listen(this.#body, 'input', (event) => {
      if (typeof event.target?.setCustomValidity === 'function') event.target.setCustomValidity('');
      if (event.target?.getAttribute?.('aria-describedby') === this.#error.id) event.target.removeAttribute('aria-describedby');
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
    if (changed.has('ids') || changed.has('scope')) this.#retarget = true;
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

  /** The status line: "The inspected element was removed.", else empty. @returns {HTMLElement} */
  get statusElement() {
    this.prepare();
    return this.#status;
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
    if (reason === 'network') {
      this.#followNetwork();
      this.#single = null;
      this.#setStatus('');
    }
    // Given elements of a given kind do not depend on the selection.
    if (reason === 'selection' && this.#given && this.scope) return;
    if (reason === 'network') this.#retarget = true;
    // The selection tells of more than its elements (its options, its area tool, its attributes): the draw compares.
    if (reason === 'selection') this.#recheck = true;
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
    if (this.#recheck) {
      this.#recheck = false;
      if (!this.#sameElements(target)) this.#retarget = true;
    }
    this.#before = target
      ? { scope: target.scope, count: target.count, ids: target.count <= INSPECTOR_SLICE_THRESHOLD ? Array.from(target.ids) : null }
      : null;
    const first = target ? helios.inspectElement(target.scope, target.firstId) : null;
    // The one element shown before has left the network: said until an element is shown again.
    const single = this.#single;
    if (single && single.network === helios?.network && !exists(single.network, single.scope, single.id)
      && !(first && target.scope === single.scope && first.id === single.id)) this.#setStatus(this.t('inspector.removed'));
    if (!first) {
      this.#single = null;
      this.#showEmpty();
      return;
    }
    const { scope, ids, count } = target;
    this.#single = count === 1 ? { network: helios.network, scope, id: first.id } : null;
    this.#setStatus('');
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

  #setStatus(text) {
    if (this.#status.textContent !== text) this.#status.textContent = text;
  }

  // Whether the draw before was asked for these elements, in this order. Above the slice threshold the ids are
  // not kept, and a change the selection tells of counts as other elements.
  #sameElements(target) {
    const before = this.#before;
    if (!before || !target) return !before && !target;
    if (before.scope !== target.scope || before.count !== target.count || !before.ids) return false;
    let index = 0;
    for (const id of target.ids) {
      if (before.ids[index] !== id) return false;
      index += 1;
    }
    return true;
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

  // Takes out of `shared` the attributes whose value differs for one element. A vector keeps the components that
  // are the same, and the others are marked as mixed; it is taken out when none is the same.
  #compareOne(helios, scope, id, shared) {
    const item = helios.inspectElement(scope, id);
    if (!item) return;
    for (const attribute of item.attributes) {
      if (!shared.has(attribute.name)) continue;
      const kept = shared.get(attribute.name);
      if (attribute.dimension > 1 && Array.isArray(kept) && Array.isArray(attribute.value) && kept.length === attribute.value.length) {
        let same = 0;
        let changed = null;
        kept.forEach((component, index) => {
          if (component === MIXED) return;
          if (inspectorValuesMatch(component, attribute.value[index])) {
            same += 1;
          } else {
            changed ??= [...kept];
            changed[index] = MIXED;
          }
        });
        if (!same) shared.delete(attribute.name);
        else if (changed) shared.set(attribute.name, changed);
      } else if (!inspectorValuesMatch(attribute.value, kept)) {
        shared.delete(attribute.name);
      }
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
    return { name, row, type, value, kind: null, control: null, components: [], options: null, shown: '', attribute: null };
  }

  // Patches every row: `shared` maps the name of each attribute that has one value to it; `null` while comparing.
  #patchRows(shared) {
    const shown = this.#shown;
    if (!shown) return;
    // Text typed for other elements and not written is dropped: its control is made again.
    const retarget = this.#retarget;
    this.#retarget = false;
    for (const record of this.#rows.values()) {
      if (retarget && (record.control?.editing === true || record.components.some((field) => field.editing === true))) {
        this.#buildValue(record, record.kind, record.components.length);
      }
      const value = shared?.get(record.name);
      // A vector some of whose components differ: shown per component, or as mixed in text.
      const partial = Array.isArray(value) && value.includes(MIXED);
      const state = shared == null ? 'comparing' : !shared.has(record.name) ? 'mixed' : partial ? 'partial' : 'shared';
      this.#patchRow(record, state, shown.editable, partial ? value : null);
    }
  }

  #patchRow(record, state, editable, components = null) {
    const attribute = record.attribute;
    const type = attributeTypeLabel(attribute.type, attribute.dimension);
    if (record.type.textContent !== type) record.type.textContent = type;
    const kind = inspectorControlKind(attribute, editable);
    if (kind !== record.kind || (kind === 'vector' && record.components.length !== attribute.dimension)) this.#buildValue(record, kind, attribute.dimension);
    if (kind === 'vector') {
      this.#patchComponents(record, state, components);
      return;
    }
    if (state === 'partial') state = 'mixed';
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

  // The fields of a vector: one per component, each with its own "Multiple values".
  #patchComponents(record, state, components) {
    const attribute = record.attribute;
    const values = Array.isArray(attribute.value) ? attribute.value : [];
    const texts = [];
    record.components.forEach((field, index) => {
      const mixed = state === 'mixed' || (state === 'partial' && components?.[index] === MIXED);
      const note = state === 'comparing' ? this.t('inspector.comparing') : mixed ? this.t('inspector.multiple') : '';
      const text = note ? '' : inspectorValueText(values[index], attribute);
      texts.push(text);
      const label = this.t('inspector.component', { name: attribute.name, index: index + 1 });
      if (field.label !== label) field.label = label;
      if (field.placeholder !== note) field.placeholder = note;
      field.disabled = state === 'comparing';
      field.value = text;
    });
    record.shown = texts;
  }

  // The content of a value cell: text, a select, a text field, or a text field per component.
  #buildValue(record, kind, dimension = 1) {
    record.kind = kind;
    record.options = null;
    record.components = kind === 'vector'
      ? Array.from({ length: dimension }, () => this.el(HeliosTextField, { class: 'helios-inspector-grid__control helios-inspector-grid__component' }))
      : [];
    record.control = kind === 'select' ? this.el(HeliosSelect, { class: 'helios-inspector-grid__control' })
      : kind === 'text' ? this.el(HeliosTextField, { class: 'helios-inspector-grid__control' })
        : kind === 'vector' ? this.el('div', { class: 'helios-inspector-grid__components' }, ...record.components)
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

  // Keep the actions outside the heading so they do not become part of the table's name.
  #adopt() {
    for (const node of [...this.children]) {
      if (node === this.#empty || node === this.#content) continue;
      if (node.getAttribute('slot') === 'empty') this.#emptySlot.append(node);
      else if (node.getAttribute('slot') === 'actions') this.#header.append(node);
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
    if (!record) return;
    const component = record.kind === 'vector' ? record.components.indexOf(event.target) : -1;
    if (event.target !== record.control && component < 0) return;
    // The grid tells its edits with its own events.
    event.stopPropagation();
    if (component >= 0) this.#writeComponent(record, component, event.detail?.value);
    else this.#write(record, event.detail?.value);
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
      this.#failed(record.control, attribute, error);
      return;
    }
    this.emit('helios-edit', { scope, ids, name: attribute.name, value: parsed.value, component: null });
    this.#schedule();
  }

  // One component of a vector: each element keeps its other components. An empty field writes nothing.
  #writeComponent(record, index, input) {
    const shown = this.#shown;
    if (!shown) return;
    const { helios, scope } = shown;
    const attribute = record.attribute;
    const text = input == null ? '' : String(input);
    const parsed = text.trim() === '' ? { ok: false } : parseInspectorValue(text, attribute.type, 1);
    if (!parsed.ok) {
      this.#restore(record, index);
      return;
    }
    const ids = [...shown.ids];
    try {
      for (const id of ids) {
        const current = helios.inspectElement(scope, id)?.attributes.find((entry) => entry.name === attribute.name)?.value;
        if (!Array.isArray(current)) continue;
        const next = [...current];
        next[index] = parsed.value;
        helios.setElementAttribute(scope, id, attribute.name, next);
      }
    } catch (error) {
      this.#failed(record.components[index], attribute, error);
      return;
    }
    this.emit('helios-edit', { scope, ids, name: attribute.name, value: parsed.value, component: index });
    this.#schedule();
  }

  // Behaviour 5: the error of a write is the control's validity message.
  #failed(control, attribute, error) {
    const field = control?.focusTarget;
    if (typeof field?.setCustomValidity === 'function') {
      const message = String(error?.message ?? error);
      field.setCustomValidity(message);
      // The validity message is shown for a moment; a screen reader finds it as the field's description.
      this.#error.textContent = message;
      field.setAttribute('aria-describedby', this.#error.id);
      field.reportValidity();
    }
    this.emit('helios-edit-error', { name: attribute.name, error });
  }

  // The control shows the value the grid showed before the edit.
  #restore(record, component = -1) {
    const control = record.control;
    if (!control || record.kind === 'none') return;
    if (record.kind === 'text') control.value = record.shown;
    if (record.kind === 'vector' && component >= 0) record.components[component].value = record.shown[component] ?? '';
    this.#schedule();
  }
}
