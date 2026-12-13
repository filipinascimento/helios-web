/**
 * `HeliosAssignmentTable`: one value per category, or one value per numeric
 * interval.
 *
 * Specification: docs/ui/spec/10_editors.md, section 7.
 */
import { HeliosElement } from '../../core/HeliosElement.js';
import { setInternal } from '../../core/properties.js';
import { dragSession } from '../../core/pointer.js';
import { HeliosButton } from '../controls/HeliosButton.js';
import { HeliosColorField } from '../controls/HeliosColorField.js';
import { HeliosIconButton } from '../controls/HeliosIconButton.js';
import { HeliosNumberField } from '../controls/HeliosNumberField.js';
import { HeliosSelect } from '../controls/HeliosSelect.js';
import { HeliosTextField } from '../controls/HeliosTextField.js';
import { HeliosVectorField } from '../controls/HeliosVectorField.js';
import { formatNumber } from '../controls/numeric.js';
import { HeliosSettingRow } from '../settings/HeliosSettingRow.js';
import { DEFAULT_CATEGORY_CAP, nextRangeBoundary, orderCategoricalEntries, isSpecialNoneCategoryLabel } from './assignments.js';
import { assignmentTableStyles } from './HeliosAssignmentTable.styles.js';

const KINDS = Object.freeze(['color', 'number', 'choice', 'position', 'text']);
const ORDERS = Object.freeze(['frequency', 'alphabetical', 'natural', 'manual']);

const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * A list of discrete assignments: one setting row per category, with its
 * label and a value control, or the rows of a set of numeric intervals that
 * read as a sentence ("Below 3", "Below 7", "Above last bound").
 *
 * Categories are listed in the chosen order and at most `cap` of them; a
 * "None" category is listed last and is the first left out above the cap
 * (`orderCategoricalEntries`). In the manual order each row has the buttons
 * "Move {label} up" and "Move {label} down" and a grip that drags it.
 *
 * Rows are kept by category id (by index for intervals) and patched: a new
 * value, label or order changes the rows that show it and moves rows, it
 * never rebuilds the list. A row without a value takes the next colour of
 * `palette` or the next of `choices`, cycling.
 *
 * @public
 * @fires helios-change - `{ values, manual? }` for categories: `values` maps the id of each listed category to its value, `manual` is the new manual order after a move. `{ values, bounds }` for intervals: the values (one more than bounds) and the increasing bounds.
 * @example
 * const table = document.createElement('helios-assignment-table');
 * table.kind = 'choice';
 * table.choices = [{ value: 'circle', label: 'Circle' }, { value: 'square', label: 'Square' }];
 * table.entries = [{ id: 0, label: 'Alpha', count: 4 }, { id: 1, label: 'Beta', count: 2 }];
 * table.values = { 0: 'square' };
 * table.addEventListener('helios-change', (event) => console.log(event.detail.values));
 */
export class HeliosAssignmentTable extends HeliosElement {
  static tag = 'helios-assignment-table';

  static styles = [assignmentTableStyles];

  /** A settings row that holds the table spans the row. */
  static rowLayout = 'bare';

  static properties = {
    /** `'categories'` or `'ranges'`. */
    mode: { type: String, default: 'categories', values: ['categories', 'ranges'] },
    /** The categories: `{ id, label, count? }[]`. A label that is empty, `null` or "None" is a "None" category. */
    entries: { type: Array, attribute: false, default: null },
    /** Categories: an object from category id to value. Ranges: an array of one value per interval, one more than `bounds`. */
    values: { type: Object, attribute: false, default: null },
    /** Ranges: the upper bounds of the intervals, increasing. */
    bounds: { type: Array, attribute: false, default: null },
    /** Ranges: `[least, greatest]` value of the attribute, where "Add range break" puts a new bound. */
    extent: { type: Array, attribute: false, default: null },
    /** Categories: `'frequency'`, `'alphabetical'`, `'natural'` or `'manual'`. */
    order: { type: String, default: 'alphabetical', values: ORDERS },
    /** Categories: the ids in the manual order. */
    manual: { type: Array, attribute: false, default: null },
    /** Categories: the most rows shown. */
    cap: { type: Number, default: DEFAULT_CATEGORY_CAP },
    /** `(value, index, onChange) => HTMLElement`: the value control of a row. Default: a control for `kind`. */
    renderValue: { type: Object, attribute: false, default: null },
    /** Colours given, in order and cycling, to rows that have no value yet. */
    palette: { type: Array, attribute: false, default: null },
    /** What a value is, for the default value control: `'color'`, `'number'`, `'choice'`, `'position'` or `'text'`. */
    kind: { type: String, default: 'number', values: KINDS },
    /** The choices of a `choice` value: `{ value, label }[]`. Rows without a value take them in turn. */
    choices: { type: Array, attribute: false, default: null },
  };

  #list;
  #ranges;
  #last = null;
  #actions;
  #add;
  #remove;
  #rows = new Map();          // category key to its row record
  #intervals = [];            // the row records of the intervals, by index
  #current = new Map();       // category key to its value, as shown
  #shown = [];                // the keys of the listed categories, in order
  #rangeValues = [];
  #rangeBounds = [];
  #mode = '';
  #dragging = null;

  render() {
    this.#list = this.el('div', { class: 'helios-assignment-table__list', role: 'group' });
    this.#ranges = this.el('div', { class: 'helios-assignment-table__ranges', role: 'group' });
    this.#add = this.el(HeliosButton, { class: 'helios-assignment-table__add', variant: 'quiet' });
    this.#remove = this.el(HeliosButton, { class: 'helios-assignment-table__remove', variant: 'quiet' });
    this.#actions = this.el('div', { class: 'helios-assignment-table__actions' }, this.#add, this.#remove);
    this.append(this.#list, this.#ranges, this.#actions);
  }

  connected() {
    // The value controls inside report through this element's own event.
    for (const type of ['input', 'change']) this.listen(this, type, (event) => { if (event.target !== this) event.stopPropagation(); });
    this.listen(this.#add, 'helios-press', () => this.addBreak());
    this.listen(this.#remove, 'helios-press', () => this.removeBreak());
  }

  disconnected() {
    // The grips' drag helpers end with this connection: the rows are made again on the next one.
    this.#dragging = null;
    this.#clear();
    this.#mode = '';
  }

  contextChanged(key) {
    if (key === 'strings') this.requestUpdate();
  }

  update(changed) {
    const ranges = this.mode === 'ranges';
    if (this.#mode !== this.mode) {
      this.#mode = this.mode;
      this.#clear();
    }
    this.#list.hidden = ranges;
    this.#ranges.hidden = !ranges;
    this.#actions.hidden = !ranges;
    this.#list.setAttribute('aria-label', this.t('assignment.categories'));
    this.#ranges.setAttribute('aria-label', this.t('assignment.ranges'));
    this.#add.label = this.t('assignment.addBreak');
    this.#remove.label = this.t('assignment.removeBreak');
    if (ranges) {
      if (changed.has('bounds') || changed.has('values') || !this.#rangeBounds.length) {
        this.#rangeBounds = Array.isArray(this.bounds) ? [...this.bounds] : [];
        const given = Array.isArray(this.values) ? this.values : [];
        this.#rangeValues = Array.from({ length: this.#rangeBounds.length + 1 }, (_, index) => (index < given.length ? given[index] : this.#fresh(index)));
      }
      this.#drawRanges();
    } else {
      if (changed.has('values') || changed.has('entries')) {
        const values = this.values && typeof this.values === 'object' && !Array.isArray(this.values) ? this.values : {};
        this.#current = new Map(Object.entries(values));
      }
      this.#drawCategories();
    }
  }

  /** The ids of the categories that have a row, in the order they are listed. @returns {Array<string | number>} */
  get listedIds() {
    return this.#shown.map((key) => this.#rows.get(key)?.entry.id);
  }

  /**
   * Ranges: appends a bound where `nextRangeBoundary` puts it, and a value
   * for the new last interval (the next choice or colour), as "Add range
   * break" does. Fires `helios-change`.
   * @returns {boolean} `false` when no finite bound can follow the last.
   */
  addBreak() {
    if (this.mode !== 'ranges') return false;
    const next = nextRangeBoundary(this.#rangeBounds, Array.isArray(this.extent) ? this.extent : null);
    if (!Number.isFinite(next)) return false;
    this.#rangeBounds.push(next);
    this.#rangeValues.push(this.#fresh(this.#rangeValues.length));
    this.#commitRanges();
    this.#drawRanges();
    this.#intervals.at(-1)?.field.focus();
    return true;
  }

  /**
   * Ranges: removes the last bound and the value below it, as "Remove last
   * break" does. Fires `helios-change`.
   * @returns {boolean} `false` when only one bound is left.
   */
  removeBreak() {
    if (this.mode !== 'ranges' || this.#rangeBounds.length <= 1) return false;
    this.#rangeBounds.pop();
    this.#rangeValues.splice(this.#rangeValues.length - 2, 1);
    this.#commitRanges();
    this.#drawRanges();
    this.#add.focus();
    return true;
  }

  // --- categories -------------------------------------------------------------

  #drawCategories() {
    const entries = (Array.isArray(this.entries) ? this.entries : []).map((entry) => ({ ...entry, key: String(entry.id) }));
    const listed = orderCategoricalEntries(entries, { sortOrder: this.order, manualOrder: this.manual ?? [], maxCategories: this.cap });
    const manual = this.order === 'manual';
    const keys = new Set(listed.map((entry) => entry.key));
    for (const [key, record] of this.#rows) {
      if (keys.has(key)) continue;
      record.row.remove();
      this.#rows.delete(key);
    }
    listed.forEach((entry, index) => {
      let record = this.#rows.get(entry.key);
      if (!record) {
        record = this.#categoryRow(entry, index);
        this.#rows.set(entry.key, record);
      }
      record.entry = entry;
      const label = this.#labelOf(entry);
      if (record.row.label !== label) record.row.label = label;
      record.up.label = this.t('assignment.moveUp', { label });
      record.down.label = this.t('assignment.moveDown', { label });
      record.up.disabled = index === 0;
      record.down.disabled = index === listed.length - 1;
      for (const part of [record.up, record.down, record.grip]) part.hidden = !manual;
      if (!this.#current.has(entry.key)) this.#current.set(entry.key, this.#fresh(index));
      this.#show(record.control, this.#current.get(entry.key));
    });
    this.#shown = listed.map((entry) => entry.key);
    this.#arrange();
  }

  #categoryRow(entry, index) {
    const key = entry.key;
    const control = this.#valueControl(this.#current.has(key) ? this.#current.get(key) : this.#fresh(index), index, (value) => {
      this.#current.set(key, value);
      this.#commitCategories();
    });
    const up = this.el(HeliosIconButton, { class: 'helios-assignment-table__move', icon: 'chevron-up', size: 'control' });
    const down = this.el(HeliosIconButton, { class: 'helios-assignment-table__move', icon: 'chevron-down', size: 'control' });
    const grip = this.el('span', { class: 'helios-assignment-table__grip', 'aria-hidden': 'true' });
    const cell = this.el('div', { class: 'helios-assignment-table__cell' }, control, up, down, grip);
    const row = this.el(HeliosSettingRow, { class: 'helios-assignment-table__row', dataset: { key }, for: control }, cell);
    up.addEventListener('helios-press', () => this.#move(key, -1));
    down.addEventListener('helios-press', () => this.#move(key, 1));
    dragSession(this, grip, {
      touchAction: 'none',
      start: () => {
        if (this.order !== 'manual') return false;
        this.#dragging = { key, from: this.#shown.indexOf(key), order: [...this.#shown] };
        row.toggleAttribute('data-dragging', true);
        return true;
      },
      move: ({ y }) => this.#dragTo(key, y),
      end: ({ cancelled }) => {
        row.removeAttribute('data-dragging');
        const drag = this.#dragging;
        this.#dragging = null;
        if (!drag) return;
        if (cancelled) {
          this.#shown = drag.order;
          this.#arrange();
          return;
        }
        if (!same(drag.order, this.#shown)) this.#commitOrder();
      },
    });
    return { row, control, up, down, grip, entry };
  }

  #labelOf(entry) {
    return isSpecialNoneCategoryLabel(entry.label) && (entry.label == null || String(entry.label).trim() === '')
      ? this.t('assignment.none')
      : String(entry.label);
  }

  // Puts the rows in the order of `#shown`, moving only those out of place; focus stays where it was.
  #arrange() {
    const active = this.ownerDocument.activeElement;
    let cursor = this.#list.firstElementChild;
    for (const key of this.#shown) {
      const row = this.#rows.get(key).row;
      if (row === cursor) {
        cursor = cursor.nextElementSibling;
        continue;
      }
      this.#list.insertBefore(row, cursor);
    }
    if (active && active !== this.ownerDocument.activeElement && this.contains(active)) active.focus();
  }

  #move(key, delta) {
    const order = [...this.#shown];
    const index = order.indexOf(key);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= order.length) return;
    [order[index], order[target]] = [order[target], order[index]];
    this.#shown = order;
    this.#arrange();
    this.#commitOrder();
    // A button that is now disabled at an end gives focus to its partner.
    const record = this.#rows.get(key);
    const button = delta < 0 ? record.up : record.down;
    if (target === 0 || target === order.length - 1) (button === record.up ? record.down : record.up).focus();
  }

  #dragTo(key, y) {
    if (!this.#dragging) return;
    const others = this.#shown.filter((entry) => entry !== key);
    let index = others.length;
    for (let position = 0; position < others.length; position += 1) {
      const rect = this.#rows.get(others[position]).row.getBoundingClientRect();
      if (y < rect.top + rect.height / 2) {
        index = position;
        break;
      }
    }
    others.splice(index, 0, key);
    if (same(others, this.#shown)) return;
    this.#shown = others;
    this.#arrange();
  }

  // The new manual order: the listed categories in their new order, then the others in their previous order.
  #commitOrder() {
    const listed = this.#shown.map((key) => this.#rows.get(key).entry.id);
    const rest = (this.manual ?? []).filter((id) => !listed.some((entry) => String(entry) === String(id)));
    const manual = [...listed, ...rest];
    setInternal(this, 'manual', manual);
    this.#drawCategories();
    this.emit('helios-change', { values: this.#categoryValues(), manual: [...manual] });
  }

  #commitCategories() {
    this.emit('helios-change', { values: this.#categoryValues(), ...(this.order === 'manual' ? { manual: this.listedIds } : {}) });
  }

  #categoryValues() {
    const values = {};
    for (const key of this.#shown) values[key] = structuredClone(this.#current.get(key));
    return values;
  }

  // --- ranges -------------------------------------------------------------------

  #drawRanges() {
    const bounds = this.#rangeBounds;
    while (this.#intervals.length > bounds.length) {
      const record = this.#intervals.pop();
      record.boundRow.remove();
      record.valueRow.remove();
    }
    while (this.#intervals.length < bounds.length) {
      const index = this.#intervals.length;
      const field = this.el(HeliosNumberField, { class: 'helios-assignment-table__bound', value: bounds[index] });
      field.addEventListener('change', (event) => this.#setBound(index, Number(event.detail?.value)));
      const control = this.#valueControl(this.#rangeValues[index], index, (value) => {
        this.#rangeValues[index] = value;
        this.#commitRanges();
      });
      const boundRow = this.el(HeliosSettingRow, { class: 'helios-assignment-table__row' }, field);
      const valueRow = this.el(HeliosSettingRow, { class: 'helios-assignment-table__row' }, control);
      this.#ranges.insertBefore(boundRow, this.#last?.row ?? null);
      this.#ranges.insertBefore(valueRow, this.#last?.row ?? null);
      this.#intervals.push({ boundRow, valueRow, field, control });
    }
    if (!this.#last) {
      const index = bounds.length;
      const control = this.#valueControl(this.#rangeValues[index], index, (value) => {
        this.#rangeValues[this.#rangeBounds.length] = value;
        this.#commitRanges();
      });
      this.#last = { row: this.el(HeliosSettingRow, { class: 'helios-assignment-table__row' }, control), control };
      this.#ranges.append(this.#last.row);
    }
    this.#intervals.forEach((record, index) => {
      const bound = bounds[index];
      record.boundRow.label = this.t('assignment.upperBound', { n: index + 1 });
      record.valueRow.label = this.t('assignment.below', { bound: Number.isFinite(bound) ? formatNumber(bound, 6) : '…' });
      const min = index > 0 ? bounds[index - 1] : undefined;
      const max = index < bounds.length - 1 ? bounds[index + 1] : undefined;
      if (record.field.min !== min) record.field.min = min;
      if (record.field.max !== max) record.field.max = max;
      this.#show(record.field, bound);
      this.#show(record.control, this.#rangeValues[index]);
    });
    this.#last.row.label = this.t('assignment.above');
    this.#show(this.#last.control, this.#rangeValues[bounds.length]);
    this.#remove.hidden = bounds.length <= 1;
  }

  #setBound(index, value) {
    if (!Number.isFinite(value)) return;
    const bounds = this.#rangeBounds;
    const low = index > 0 ? bounds[index - 1] : -Infinity;
    const high = index < bounds.length - 1 ? bounds[index + 1] : Infinity;
    bounds[index] = Math.min(high, Math.max(low, value));
    this.#drawRanges();
    this.#commitRanges();
  }

  #commitRanges() {
    setInternal(this, 'bounds', [...this.#rangeBounds]);
    setInternal(this, 'values', structuredClone(this.#rangeValues));
    this.emit('helios-change', { values: structuredClone(this.#rangeValues), bounds: [...this.#rangeBounds] });
  }

  // --- values -------------------------------------------------------------------

  // The value a row without one takes: the next colour of the palette, or the next choice.
  #fresh(index) {
    const palette = Array.isArray(this.palette) ? this.palette : [];
    const choices = Array.isArray(this.choices) ? this.choices : [];
    if (palette.length) return palette[index % palette.length];
    if (choices.length) return choices[index % choices.length].value;
    if (this.kind === 'color') return '#888888ff';
    if (this.kind === 'position') return [0, 0, 0];
    if (this.kind === 'text') return '';
    return 1;
  }

  #valueControl(value, index, onChange) {
    if (typeof this.renderValue === 'function') return this.renderValue(value, index, onChange);
    let control;
    if (this.kind === 'color') control = this.el(HeliosColorField, { value });
    else if (this.kind === 'choice') {
      control = this.el(HeliosSelect, { options: (this.choices ?? []).map((choice) => [choice.value, choice.label ?? String(choice.value)]), value });
    } else if (this.kind === 'position') control = this.el(HeliosVectorField, { size: 3, value });
    else if (this.kind === 'text') control = this.el(HeliosTextField, { value: value == null ? '' : String(value) });
    else control = this.el(HeliosNumberField, { value: Number(value) });
    control.addEventListener('change', (event) => onChange(event.detail?.value));
    return control;
  }

  #show(control, value) {
    if (!control || !('value' in control) || control.interacting) return;
    if (!same(control.value, value)) control.value = value;
  }

  #clear() {
    for (const record of this.#rows.values()) record.row.remove();
    this.#rows.clear();
    this.#shown = [];
    for (const record of this.#intervals) {
      record.boundRow.remove();
      record.valueRow.remove();
    }
    this.#intervals = [];
    this.#last?.row.remove();
    this.#last = null;
  }
}
