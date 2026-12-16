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
import { HeliosSearchField } from '../controls/HeliosSearchField.js';
import { HeliosSettingNote } from '../settings/HeliosSettingNote.js';
import { TableWindow } from '../data/TableWindow.js';
import { frameThrottle } from '../../core/timing.js';
import { activeElementOf } from '../../core/focus.js';

const KINDS = Object.freeze(['color', 'number', 'choice', 'position', 'text']);
const ORDERS = Object.freeze(['frequency', 'alphabetical', 'natural', 'manual']);

const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** From how many listed categories the field "Find a category" is shown (as the 0.12 table did). */
export const ASSIGNMENT_SEARCH_FROM = 20;
/** The height of a category row, in pixels, until the table measures one. */
export const ASSIGNMENT_ROW_HEIGHT = 32;
/** How many category rows are drawn beyond each end of the list's viewport. */
export const ASSIGNMENT_OVERSCAN = 4;

/**
 * A list of discrete assignments: one setting row per category, with its
 * label and a value control, or the rows of a set of numeric intervals that
 * read as a sentence ("Below 3", "Below 7", "Above last bound").
 *
 * Categories are listed in the chosen order and at most `cap` of them; a
 * "None" category is listed last and is the first left out above the cap
 * (`orderCategoricalEntries`). Moving a row with its grip or either arrow
 * switches to manual order and keeps the value with the category.
 *
 * The category rows are windowed: only the rows in the list's viewport, and
 * `ASSIGNMENT_OVERSCAN` more at each end, exist; the scroll height is that of
 * every listed row. Row elements are kept by category while they stay in the
 * window and reused for the categories that scroll in; a row's value lives in
 * the table, so an edit survives scrolling out and back. Tab and Shift+Tab
 * move from the last or first drawn row to the next or previous category
 * across the window. With more than `ASSIGNMENT_SEARCH_FROM` categories the
 * field "Find a category" above the rows filters them by their label, in
 * place (the moves of the manual order wait until the search is cleared).
 *
 * Rows are patched: a new value, label or order changes the rows that show
 * it, it never rebuilds the list. A row without a value takes the next colour
 * of `palette` or the next of `choices`, cycling.
 *
 * Ranges: a bound typed past a neighbour is not written. Its field is marked
 * invalid (`aria-invalid` and the field's custom validity) with a message
 * below the row, and goes back to the last valid bound when it loses focus;
 * the bounds of the last `helios-change` stay the valid ones. "Add range
 * break" appends a bound; the interval it opens below that bound takes the
 * next choice or colour, and "Above last bound" keeps its value.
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
    /** Categories: the most rows listed. */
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

  #search;
  #viewport;
  #list;
  #before;
  #after;
  #empty;
  #ranges;
  #last = null;
  #actions;
  #add;
  #remove;
  #rows = new Map();          // category key to the record of its drawn row
  #free = [];                 // row records out of the window, for the categories that scroll in
  #byKey = new Map();         // category key to its listed entry
  #intervals = [];            // the row records of the intervals, by index
  #current = new Map();       // category key to its value, as shown
  #shown = [];                // the keys of the listed categories, in order
  #visible = [];              // the keys the search lets through, in order
  #query = '';
  #window = new TableWindow({ rowHeight: ASSIGNMENT_ROW_HEIGHT, headHeight: 0, overscan: ASSIGNMENT_OVERSCAN });
  #rowHeight = ASSIGNMENT_ROW_HEIGHT;
  #observer = null;
  #paintSoon = frameThrottle(() => this.#paintWindow());
  #rangeValues = [];
  #rangeBounds = [];
  #invalid = null;            // { index, field } of a bound typed out of order
  #note;
  #mode = '';
  #dragging = null;

  render() {
    this.#search = this.el(HeliosSearchField, { class: 'helios-assignment-table__search', hidden: true });
    this.#before = this.el('div', { class: 'helios-assignment-table__spacer', 'aria-hidden': 'true' });
    this.#after = this.el('div', { class: 'helios-assignment-table__spacer', 'aria-hidden': 'true' });
    this.#list = this.el('div', {
      class: 'helios-assignment-table__list', role: 'group', tabindex: '-1',
      attrs: { 'data-helios-scroll-hints': 'inline' },
    }, this.#before, this.#after);
    this.#viewport = this.el('div', { class: 'helios-assignment-table__viewport' }, this.#list);
    this.#empty = this.el('span', { class: 'helios-assignment-table__empty', role: 'status', hidden: true });
    this.#ranges = this.el('div', { class: 'helios-assignment-table__ranges', role: 'group' });
    this.#note = this.el(HeliosSettingNote, { class: 'helios-assignment-table__note', role: 'alert', hidden: true });
    this.#add = this.el(HeliosButton, { class: 'helios-assignment-table__add', variant: 'quiet' });
    this.#remove = this.el(HeliosButton, { class: 'helios-assignment-table__remove', variant: 'quiet' });
    this.#actions = this.el('div', { class: 'helios-assignment-table__actions' }, this.#add, this.#remove);
    this.append(this.#search, this.#viewport, this.#empty, this.#ranges, this.#actions);
  }

  connected() {
    // The value controls inside report through this element's own event.
    for (const type of ['input', 'change']) this.listen(this, type, (event) => { if (event.target !== this) event.stopPropagation(); });
    this.listen(this.#add, 'helios-press', () => this.addBreak());
    this.listen(this.#remove, 'helios-press', () => this.removeBreak());
    this.listen(this.#search, 'change', (event) => this.#find(String(event.detail?.value ?? '')));
    this.listen(this.#list, 'scroll', () => this.#paintSoon(), { passive: true });
    this.listen(this.#list, 'keydown', (event) => this.#onListKey(event));
    const Observer = this.ownerDocument.defaultView?.ResizeObserver;
    if (typeof Observer === 'function') {
      // A list that was hidden (a closed fold) gets its rows when it has a size.
      this.#observer = new Observer(() => this.#paintSoon());
      this.#observer.observe(this.#list);
    }
  }

  disconnected() {
    // The grips' drag helpers end with this connection: the rows are made again on the next one.
    this.#dragging = null;
    this.#observer?.disconnect();
    this.#observer = null;
    this.#paintSoon.cancel();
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
    this.#viewport.hidden = ranges;
    this.#ranges.hidden = !ranges;
    this.#actions.hidden = !ranges;
    this.#list.setAttribute('aria-label', this.t('assignment.categories'));
    this.#ranges.setAttribute('aria-label', this.t('assignment.ranges'));
    this.#search.label = this.t('assignment.find');
    this.#search.placeholder = this.t('assignment.find');
    this.#empty.textContent = this.t('assignment.noMatch');
    this.#add.label = this.t('assignment.addBreak');
    this.#remove.label = this.t('assignment.removeBreak');
    if (ranges) {
      this.#search.hidden = true;
      this.#empty.hidden = true;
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

  /** The ids of the listed categories, in the order they are listed (drawn or not). @returns {Array<string | number>} */
  get listedIds() {
    return this.#shown.map((key) => this.#byKey.get(key)?.id);
  }

  /** The ids of the categories whose rows exist now: those in the window, in order. @returns {Array<string | number>} */
  get drawnIds() {
    return this.#visible.filter((key) => this.#rows.has(key)).map((key) => this.#byKey.get(key)?.id);
  }

  /** The search field "Find a category". @returns {HeliosSearchField} */
  get searchElement() { return this.#search; }

  /** The scrolling list of category rows. @returns {HTMLElement} */
  get listElement() { return this.#list; }

  /**
   * Ranges: appends a bound where `nextRangeBoundary` puts it. The interval
   * it opens below the new bound takes the next choice or colour; "Above last
   * bound" keeps its value. Fires `helios-change`.
   * @returns {boolean} `false` when no finite bound can follow the last.
   */
  addBreak() {
    if (this.mode !== 'ranges') return false;
    const next = nextRangeBoundary(this.#rangeBounds, Array.isArray(this.extent) ? this.extent : null);
    if (!Number.isFinite(next)) return false;
    this.#clearInvalid();
    this.#rangeBounds.push(next);
    this.#rangeValues.splice(this.#rangeValues.length - 1, 0, this.#fresh(this.#rangeValues.length));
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
    this.#clearInvalid();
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
    this.#byKey = new Map(listed.map((entry) => [entry.key, entry]));
    listed.forEach((entry, index) => {
      if (!this.#current.has(entry.key)) this.#current.set(entry.key, this.#fresh(index));
    });
    this.#shown = listed.map((entry) => entry.key);
    const searchable = listed.length > ASSIGNMENT_SEARCH_FROM;
    this.#search.hidden = !searchable;
    if (!searchable && this.#query) {
      this.#query = '';
      this.#search.value = '';
    }
    this.#filter();
    this.#paintWindow();
  }

  #filter() {
    const query = this.#query;
    this.#visible = query
      ? this.#shown.filter((key) => this.#labelOf(this.#byKey.get(key)).toLowerCase().includes(query))
      : this.#shown;
    this.#empty.hidden = !query || this.#visible.length > 0;
  }

  // The search: the rows whose label has the text, in place.
  #find(text) {
    const query = text.trim().toLowerCase();
    if (query === this.#query) return;
    this.#query = query;
    this.#filter();
    this.#window.reset();
    this.#list.scrollTop = 0;
    this.#paintWindow();
  }

  // The height of a drawn row, measured; the window counts with it.
  #measure() {
    const first = this.#rows.values().next().value;
    const height = first?.row.offsetHeight ?? 0;
    if (!(height > 0) || height === this.#rowHeight) return;
    this.#rowHeight = height;
    this.#window = new TableWindow({ rowHeight: height, headHeight: 0, overscan: ASSIGNMENT_OVERSCAN });
  }

  // Draws the rows of the window: the rows in view and the overscan, between two spacers.
  #paintWindow() {
    if (!this.rendered || this.mode === 'ranges') return;
    this.#paintSoon.cancel();
    const list = this.#list;
    const visible = this.#visible;
    this.#measure();
    // The editor's final "Other values" row scrolls with the categories but is never recycled or reordered.
    const footer = this.#after.nextElementSibling;
    const viewportHeight = Math.max(0, list.clientHeight - (footer?.offsetHeight ?? 0));
    const rows = this.#window.update({ count: visible.length, viewportHeight, scrollTop: list.scrollTop, headHeight: 0 });
    if (Math.abs(list.scrollTop - rows.scrollTop) > 1) list.scrollTop = rows.scrollTop;
    const keys = visible.slice(rows.first, rows.end);
    const wanted = new Set(keys);
    const active = activeElementOf(this);
    for (const [key, record] of this.#rows) {
      if (wanted.has(key)) continue;
      this.#rows.delete(key);
      record.row.remove();
      this.#free.push(record);
    }
    const movable = !this.#query && this.#shown.length > 1;
    let cursor = this.#before.nextElementSibling;
    keys.forEach((key) => {
      let record = this.#rows.get(key);
      if (!record) {
        record = this.#free.pop() ?? this.#categoryRow();
        this.#rows.set(key, record);
        this.#assign(record, key, this.#shown.indexOf(key));
      }
      this.#patchRow(record, movable);
      if (record.row === cursor) cursor = cursor.nextElementSibling;
      else list.insertBefore(record.row, cursor);
    });
    this.#before.style.blockSize = `${rows.before}px`;
    this.#after.style.blockSize = `${rows.after}px`;
    // On platforms with auto-hiding scrollbars, keep a slim position indicator in the gutter.
    const height = list.clientHeight;
    const distance = list.scrollHeight - height;
    const indicator = height > 0 && distance > 1 && list.offsetWidth === list.clientWidth;
    this.#viewport.toggleAttribute('data-indicator', indicator);
    if (indicator) {
      const size = Math.max(12, height * height / list.scrollHeight);
      this.#viewport.style.setProperty('--h-thumb', `${size}px`);
      this.#viewport.style.setProperty('--h-offset', `${(height - size) * list.scrollTop / distance}px`);
    }
    if (active && active !== activeElementOf(this) && active.isConnected && this.contains(active)) active.focus({ preventScroll: true });
  }

  // A row record: the row, its value control, the buttons of the manual order and the grip. Its category is set by #assign.
  #categoryRow() {
    const record = { key: null, entry: null, row: null, control: null, cell: null, up: null, down: null, grip: null };
    record.up = this.el(HeliosIconButton, { class: 'helios-assignment-table__move', icon: 'chevron-up' });
    record.down = this.el(HeliosIconButton, { class: 'helios-assignment-table__move', icon: 'chevron-down' });
    record.grip = this.el('span', { class: 'helios-assignment-table__grip', 'aria-hidden': 'true' });
    record.control = typeof this.renderValue === 'function' ? this.el('span', { class: 'helios-assignment-table__slot' }) : this.#recordControl(record, this.#fresh(0), 0);
    record.cell = this.el('div', { class: 'helios-assignment-table__cell' }, record.control, record.up, record.down, record.grip);
    record.row = this.el(HeliosSettingRow, { class: 'helios-assignment-table__row helios-assignment-table__item', for: record.control }, record.cell);
    record.up.addEventListener('helios-press', () => { if (record.key !== null) this.#move(record.key, -1); });
    record.down.addEventListener('helios-press', () => { if (record.key !== null) this.#move(record.key, 1); });
    dragSession(this, record.grip, {
      touchAction: 'none',
      start: () => {
        if (this.#query || record.key === null) return false;
        this.#dragging = { key: record.key, order: [...this.#shown], frame: null };
        record.row.toggleAttribute('data-dragging', true);
        return true;
      },
      move: ({ y }) => this.#dragTo(y),
      end: ({ cancelled }) => {
        record.row.removeAttribute('data-dragging');
        const drag = this.#dragging;
        this.#dragging = null;
        if (!drag) return;
        if (drag.frame !== null) this.ownerDocument.defaultView.cancelAnimationFrame(drag.frame);
        if (cancelled) {
          this.#shown = drag.order;
          this.#filter();
          this.#paintWindow();
          return;
        }
        if (!same(drag.order, this.#shown)) this.#commitOrder();
      },
    });
    return record;
  }

  // The value control of a row record, which reports for the category the record shows.
  #recordControl(record, value, index) {
    return this.#valueControl(value, index, (next) => {
      if (record.key === null) return;
      this.#current.set(record.key, next);
      this.#commitCategories();
    });
  }

  // Gives a row record a category: its label and value. A host's own value control is made for it.
  #assign(record, key, index) {
    record.key = key;
    record.entry = this.#byKey.get(key);
    record.row.dataset.key = key;
    if (typeof this.renderValue === 'function') {
      const control = this.#recordControl(record, this.#current.get(key), index);
      record.control.replaceWith(control);
      record.control = control;
      record.row.for = control;
    }
  }

  #patchRow(record, movable) {
    const key = record.key;
    const entry = this.#byKey.get(key);
    record.entry = entry;
    const index = this.#shown.indexOf(key);
    const label = this.#labelOf(entry);
    if (record.row.label !== label) {
      record.row.label = label;
      record.row.hint = label;
    }
    record.up.label = this.t('assignment.moveUp', { label });
    record.down.label = this.t('assignment.moveDown', { label });
    record.up.disabled = index === 0;
    record.down.disabled = index === this.#shown.length - 1;
    for (const part of [record.up, record.down, record.grip]) part.hidden = !movable;
    this.#show(record.control, this.#current.get(key));
  }

  #labelOf(entry) {
    if (!entry) return '';
    return isSpecialNoneCategoryLabel(entry.label) && (entry.label == null || String(entry.label).trim() === '')
      ? this.t('assignment.none')
      : String(entry.label);
  }

  // Brings the row at a place of the search's list into view, draws it, and focuses its control.
  #focusRow(index) {
    const key = this.#visible[index];
    if (key === undefined) return false;
    this.#list.scrollTop = this.#window.scrollTopFor(index, 'nearest');
    this.#paintWindow();
    const record = this.#rows.get(key);
    if (!record) return false;
    record.control.focus?.();
    return true;
  }

  // Tab from the last drawn row, or Shift+Tab from the first, goes on to the next category across the window.
  #onListKey(event) {
    if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
    const row = event.target?.closest?.('.helios-assignment-table__item');
    const key = row?.dataset.key;
    const record = key === undefined ? null : this.#rows.get(key);
    if (!record || record.row !== row) return;
    const index = this.#visible.indexOf(key);
    const parts = [record.control, record.up, record.down].filter((part) => !part.hidden && !part.disabled);
    const inside = parts.findIndex((part) => part.contains(event.target));
    const forward = !event.shiftKey;
    if (forward ? inside !== parts.length - 1 : inside !== 0) return;
    const target = forward ? index + 1 : index - 1;
    if (target < 0 || target >= this.#visible.length) return;
    const next = this.#visible[target];
    // A drawn neighbour is reached by the browser itself.
    if (this.#rows.has(next) && this.#rows.get(next).row.isConnected) {
      const drawn = this.#visible.slice(Math.max(0, target - 1), target + 2).every((item) => this.#rows.has(item));
      if (drawn) return;
    }
    event.preventDefault();
    this.#focusRow(target);
  }

  #move(key, delta) {
    if (this.#query) return;
    const order = [...this.#shown];
    const index = order.indexOf(key);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= order.length) return;
    [order[index], order[target]] = [order[target], order[index]];
    this.#shown = order;
    this.#commitOrder();
    // The row stays in view where it went; a button that is now disabled at an end gives focus to its partner.
    this.#list.scrollTop = this.#window.scrollTopFor(target, 'nearest');
    this.#paintWindow();
    const record = this.#rows.get(key);
    if (!record) return;
    const button = delta < 0 ? record.up : record.down;
    if (target === 0 || target === order.length - 1) (button === record.up ? record.down : record.up).focus();
    else button.focus();
  }

  #dragTo(y) {
    const drag = this.#dragging;
    if (!drag) return;
    const list = this.#list;
    const rect = list.getBoundingClientRect();
    const view = this.ownerDocument.defaultView;
    if (drag.frame !== null) view.cancelAnimationFrame(drag.frame);
    drag.frame = null;
    // Keep moving through a long list while the grip is held at either edge.
    const step = y < rect.top + 10 ? -6 : y > rect.bottom - 10 ? 6 : 0;
    if (step) {
      const previous = list.scrollTop;
      list.scrollTop += step;
      if (list.scrollTop !== previous) drag.frame = view.requestAnimationFrame(() => this.#dragTo(y));
    }
    const others = this.#shown.filter((entry) => entry !== drag.key);
    const index = Math.max(0, Math.min(others.length, Math.floor((Math.max(rect.top, Math.min(rect.bottom, y)) - rect.top + list.scrollTop) / this.#rowHeight)));
    others.splice(index, 0, drag.key);
    if (same(others, this.#shown)) return;
    this.#shown = others;
    this.#filter();
    this.#paintWindow();
  }

  // The new manual order: the listed categories in their new order, then the others in their previous order.
  #commitOrder() {
    const listed = this.#shown.map((key) => this.#byKey.get(key).id);
    const rest = (this.manual ?? []).filter((id) => !listed.some((entry) => String(entry) === String(id)));
    const manual = [...listed, ...rest];
    setInternal(this, 'order', 'manual');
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
      // Typing past a neighbour marks the field at once; a commit out of order is not written.
      field.addEventListener('helios-draft', (event) => this.#checkBound(index, event.detail?.value));
      field.addEventListener('change', (event) => this.#setBound(index, Number(event.detail?.value)));
      field.addEventListener('focusout', () => {
        // After the field's own commit on blur: an invalid bound goes back to the last valid one.
        queueMicrotask(() => { if (this.#invalid?.index === index && !field.matches(':focus-within')) this.#restoreBound(); });
      });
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
      if (this.#invalid?.index !== index) this.#show(record.field, bound);
      this.#show(record.control, this.#rangeValues[index]);
    });
    this.#last.row.label = this.t('assignment.above');
    this.#show(this.#last.control, this.#rangeValues[bounds.length]);
    this.#remove.hidden = bounds.length <= 1;
  }

  // Whether a bound fits between its neighbours (equal to one is allowed, as the engine allows it).
  #fits(index, value) {
    const bounds = this.#rangeBounds;
    const low = index > 0 ? bounds[index - 1] : -Infinity;
    const high = index < bounds.length - 1 ? bounds[index + 1] : Infinity;
    return Number.isFinite(value) && value >= low && value <= high;
  }

  #checkBound(index, value) {
    if (value === undefined || value === null || this.#fits(index, Number(value))) {
      if (this.#invalid?.index === index) this.#clearInvalid();
      return;
    }
    this.#markInvalid(index);
  }

  #setBound(index, value) {
    if (!Number.isFinite(value)) return;
    if (!this.#fits(index, value)) {
      // Not written: the engine keeps the last valid breaks.
      this.#markInvalid(index);
      return;
    }
    this.#clearInvalid();
    this.#rangeBounds[index] = value;
    this.#drawRanges();
    this.#commitRanges();
  }

  #markInvalid(index) {
    const record = this.#intervals[index];
    if (!record) return;
    if (this.#invalid && this.#invalid.index !== index) this.#clearInvalid();
    const message = this.t('assignment.boundOrder');
    const target = record.field.focusTarget ?? record.field;
    target.setAttribute('aria-invalid', 'true');
    target.setCustomValidity?.(message);
    this.#invalid = { index, field: record.field };
    if (this.#note.previousElementSibling !== record.boundRow) record.boundRow.after(this.#note);
    this.#note.text = message;
    this.#note.hidden = false;
  }

  #clearInvalid() {
    const invalid = this.#invalid;
    this.#invalid = null;
    this.#note.hidden = true;
    this.#note.text = '';
    if (!invalid) return;
    const target = invalid.field.focusTarget ?? invalid.field;
    target.removeAttribute('aria-invalid');
    target.setCustomValidity?.('');
  }

  // The invalid field shows the last valid bound again.
  #restoreBound() {
    const invalid = this.#invalid;
    if (!invalid) return;
    this.#clearInvalid();
    invalid.field.value = this.#rangeBounds[invalid.index];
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
    if (this.kind === 'color') control = this.el(HeliosColorField, { value, hideAlpha: this.mode === 'categories' });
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
    for (const record of this.#free) record.row.remove();
    this.#rows.clear();
    this.#free = [];
    this.#shown = [];
    this.#visible = [];
    this.#window.reset();
    this.#clearInvalid();
    this.#note.remove();
    for (const record of this.#intervals) {
      record.boundRow.remove();
      record.valueRow.remove();
    }
    this.#intervals = [];
    this.#last?.row.remove();
    this.#last = null;
  }
}
