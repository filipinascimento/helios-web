/**
 * `HeliosDataTable`: a table with virtual rows, a search field and selection.
 *
 * Specification: docs/ui/spec/09_data_and_charts.md, section 4.
 */
import { watchChildren } from '../../core/children.js';
import { activeElementOf } from '../../core/focus.js';
import { HeliosElement } from '../../core/HeliosElement.js';
import { frameThrottle } from '../../core/timing.js';
import { HeliosSearchField } from '../controls/HeliosSearchField.js';
import { markField } from './attributes.js';
import { fieldStyles } from './field.styles.js';
import { dataTableStyles } from './HeliosDataTable.styles.js';
import { NetworkTableSource, TABLE_ATTRIBUTE_COLUMN_WIDTH } from './NetworkTableSource.js';
import { TABLE_HEAD_HEIGHT, TABLE_MAX_TRACK, TABLE_ROW_HEIGHT, TableWindow } from './TableWindow.js';

/**
 * A table of any number of rows: only the rows in view exist, and they are
 * reused as the table scrolls.
 *
 * It draws from a `source`. With `scope` it makes its own, over the nodes or
 * the edges of the Helios instance of its scope; a host gives any object of
 * the `TableSource` shape to show rows of its own, with no instance at all.
 *
 * The table changes its rows by keys, never by rebuilding: a scroll fills
 * the rows that entered, a changed selection changes one attribute of the
 * rows it touches, and at most one draw happens per frame.
 *
 * With a source whose rows can be selected (`isSelected`) the table is a
 * `grid`: the arrow keys move the focus from row to row, and a row says
 * whether it is selected in its own line (`aria-selected` on a `row` of a
 * grid, which assistive technology is given). With a source without
 * selection it stays a `table`, and the focus is on the button of a row's
 * id.
 *
 * A child with `slot="actions"` stands at the end of the foot.
 *
 * @public
 * @fires helios-row-activate - `{ id }`: a row was double clicked, or Enter was pressed on it.
 * @fires helios-column-activate - `{ column, attribute }`: the heading of an attribute's column was pressed. `column` is the `TableColumn`, `attribute` its attribute's name.
 * @fires helios-query-change - `{ text, selectedOnly }`: the search changed.
 * @example
 * <helios-scope id="app">
 *   <helios-data-table scope="node" fill></helios-data-table>
 * </helios-scope>
 * @example
 * const table = document.createElement('helios-data-table');
 * table.source = {
 *   columns: [{ id: 'id', label: 'ID', width: 52, kind: 'id' }, { id: 'title', label: 'Title' }],
 *   count: papers.length,
 *   read: (ordinals, write) => ordinals.forEach((i) => write(i, papers[i].id, [papers[i].title])),
 *   subscribe: () => () => {},
 * };
 */
export class HeliosDataTable extends HeliosElement {
  static tag = 'helios-data-table';

  static styles = [fieldStyles, dataTableStyles];

  static properties = {
    /** What to show: an object of the `TableSource` shape. Wins over `scope`. */
    source: { type: Object, attribute: false, default: null },
    /** `'node'` or `'edge'`: the table makes a `NetworkTableSource` over the Helios instance of its scope. */
    scope: { type: String, default: '', values: ['', 'node', 'edge'] },
    /** The names of the attributes to show, for the source `scope` makes. Default: the first four. */
    columns: { type: Array, attribute: false, default: null },
    /** Shows the search field, when the source can search. */
    searchable: { type: Boolean, default: true },
    /** Only the selected rows: the check box of the tools. */
    selectedOnly: { type: Boolean, attribute: 'selected-only', default: false, reflect: true },
    /** The search text. */
    query: { type: String, attribute: false, default: '' },
    /** The name of the scrolling region. Default: "Scrollable node rows", "Scrollable edge rows" or "Scrollable rows". */
    label: { type: String, default: '' },
    /** The table takes the height its container gives it, in place of the height its rows need. */
    fill: { type: Boolean, default: false, reflect: true },
  };

  #tools = null;
  #search = null;
  #only = null;
  #onlyBox = null;
  #onlyText = null;
  #viewport = null;
  #track = null;
  #grid = null;
  #cols = null;
  #headRow = null;
  #body = null;
  #range = null;
  #rangeCount = null;   // the number of rows the range text said last; -1 while searching
  #actions = null;

  #window = new TableWindow();
  #rowHeight = TABLE_ROW_HEIGHT;
  #current = null;            // the source that is drawn
  #made = null;               // the source the table made for `scope`
  #madeFor = null;            // what it was made for
  #stopSource = null;
  #shown = [];                // the columns that are drawn
  #cells = [];                // the columns after the id column
  #drawn = new Map();         // ordinal to its row
  #free = [];
  #dirty = true;              // every drawn row is filled again
  #columnsDirty = true;
  #selectionDirty = false;
  #active = -1;               // the ordinal of the row the keyboard is on
  #selects = false;           // the rows can be selected: the table is a grid, and its rows take the focus
  #held = false;              // the focus was in a row when the rows were made again: the row in its place takes it
  #observer = null;
  #stopChildren = null;
  #schedule = frameThrottle(() => this.#draw());
  #started = false;

  render() {
    this.#search = this.el(HeliosSearchField, { class: 'helios-data-table__search' });
    this.#onlyBox = this.el('input', { class: 'helios-data-table__only-box', attrs: { type: 'checkbox' } });
    this.#onlyText = this.el('span');
    this.#only = this.el('label', { class: 'helios-data-table__only' }, this.#onlyBox, this.#onlyText);
    this.#tools = this.el('div', { class: 'helios-data-table__tools' }, this.#search, this.#only);

    this.#cols = this.el('colgroup');
    this.#headRow = this.el('tr');
    this.#body = this.el('tbody', { class: 'helios-data-table__rows' });
    this.#grid = this.el('table', { class: 'helios-data-table__grid' }, this.#cols, this.el('thead', null, this.#headRow), this.#body);
    this.#track = this.el('div', { class: 'helios-data-table__track' }, this.#grid);
    this.#viewport = this.el('div', { class: 'helios-data-table__viewport', role: 'region', attrs: { tabindex: '0' } }, this.#track);

    this.#range = this.el('small', { class: 'helios-data-table__range', attrs: { 'aria-live': 'off' } });
    this.#actions = this.el('div', { class: 'helios-data-table__actions' });
    const foot = this.el('div', { class: 'helios-data-table__foot' }, this.#range, this.#actions);

    const given = [...this.children];
    this.append(this.#tools, this.#viewport, foot);
    for (const node of given) {
      if (node.getAttribute('slot') === 'actions') this.#actions.append(node);
    }
  }

  connected() {
    this.#readMetrics();
    this.listen(this.#viewport, 'scroll', () => this.#schedule(), { passive: true });
    this.listen(this.#viewport, 'keydown', (event) => this.#onKey(event));
    this.listen(this, 'keydown', (event) => this.#onFind(event));
    this.listen(this.#body, 'click', (event) => this.#onClick(event));
    this.listen(this.#body, 'dblclick', (event) => this.#onDoubleClick(event));
    this.listen(this.#headRow, 'click', (event) => this.#onHeading(event));
    this.listen(this.#search, 'change', (event) => {
      event.stopPropagation();
      this.query = String(event.detail?.value ?? '');
    });
    this.listen(this.#search, 'input', (event) => event.stopPropagation());
    this.listen(this.#onlyBox, 'change', (event) => {
      event.stopPropagation();
      this.selectedOnly = this.#onlyBox.checked;
    });
    const view = this.ownerDocument.defaultView;
    if (typeof view?.ResizeObserver === 'function') {
      this.#observer = new view.ResizeObserver(() => this.#schedule());
      this.#observer.observe(this.#viewport);
      this.#observer.observe(this.#headRow);
    }
    this.#stopChildren = watchChildren(this, () => this.#adopt());
    // A table that comes back draws from the source as it is now.
    this.#subscribe();
    this.#dirty = true;
    this.#columnsDirty = true;
  }

  disconnected() {
    this.#observer?.disconnect();
    this.#observer = null;
    this.#stopChildren?.();
    this.#stopChildren = null;
    this.#schedule.cancel();
    // The source stops following the network, and a scan ends: no listener and no timer stay behind.
    this.#stopSource?.();
    this.#stopSource = null;
  }

  contextChanged(key) {
    if (key === 'helios') this.requestUpdate('scope');
    if (key === 'strings') this.requestUpdate();
    if (key === 'theme' || key === 'layout') {
      if (this.rendered && this.isConnected && this.#readMetrics()) this.#schedule();
    }
  }

  update(changed) {
    const other = (changed.has('source') || changed.has('scope') || changed.has('columns')) && this.#resolve();
    const source = this.#current;
    const searches = typeof source?.setQuery === 'function';
    const selects = typeof source?.isSelected === 'function';
    this.#search.hidden = !(this.searchable && searches);
    this.#only.hidden = !(searches && selects);
    this.#tools.hidden = this.#search.hidden && this.#only.hidden;
    this.#onlyText.textContent = this.t('table.selectedOnly');
    if (this.#onlyBox.checked !== this.selectedOnly) this.#onlyBox.checked = this.selectedOnly;
    if (String(this.#search.value ?? '') !== this.query) this.#search.value = this.query;
    this.#placeholder();
    const scope = source?.scope ?? this.scope;
    this.#viewport.setAttribute('aria-label', this.label || this.t(scope === 'node' ? 'table.rows.node' : scope === 'edge' ? 'table.rows.edge' : 'table.rows'));
    const searched = changed.has('query') || changed.has('selectedOnly');
    // Another source is asked the current search; the same source a changed one.
    if (other || searched) this.#applyQuery();
    // The values a table starts with are not a change of the search.
    if (searched && this.#started) this.emit('helios-query-change', { text: this.query, selectedOnly: this.selectedOnly });
    this.#started = true;
    this.#schedule();
  }

  /** The scrolling region. @returns {HTMLElement} */
  get viewportElement() {
    this.prepare();
    return this.#viewport;
  }

  /** The search field of the tools. @returns {HeliosSearchField} */
  get searchElement() {
    this.prepare();
    return this.#search;
  }

  /** The check box "Selected rows". @returns {HTMLInputElement} */
  get selectedOnlyElement() {
    this.prepare();
    return this.#onlyBox;
  }

  /** The text of the foot: the rows in view, "No rows" or "Searching…". @returns {HTMLElement} */
  get rangeElement() {
    this.prepare();
    return this.#range;
  }

  /** Where the children with `slot="actions"` stand, at the end of the foot. @returns {HTMLElement} */
  get actionsElement() {
    this.prepare();
    return this.#actions;
  }

  /** The source that is drawn: `source`, or the one made for `scope`. @returns {object | null} */
  get activeSource() {
    return this.#current;
  }

  /** How many rows exist as elements now. @returns {number} */
  get drawnRowCount() {
    return this.#drawn.size;
  }

  /**
   * Draws again from the source, now: every row in view is read again.
   */
  refresh() {
    if (!this.rendered || !this.isConnected) return;
    this.#dirty = true;
    this.#columnsDirty = true;
    this.#schedule.cancel();
    this.#draw();
  }

  /**
   * Brings a row into view.
   * @param {number} ordinal - The position of the row in the rows of the current search, from zero.
   * @param {'nearest' | 'start' | 'end'} [align='nearest'] - Where the row comes to stand. `'nearest'` moves the least, and not at all for a row in view.
   */
  scrollToRow(ordinal, align = 'nearest') {
    if (!this.rendered || !this.isConnected) return;
    // The window answers for the rows and the viewport of the last draw.
    this.#schedule.cancel();
    this.#draw();
    this.#viewport.scrollTop = this.#window.scrollTopFor(ordinal, align);
    this.#draw();
  }

  /**
   * Makes the source of the shorthand `scope`. Override to give the table of
   * a scope other columns, or a source of another kind.
   * @returns {object | null} A `TableSource`, or `null` when the scope has no Helios instance.
   */
  createSource() {
    const helios = this.context('helios');
    if (!helios || !this.scope) return null;
    return new NetworkTableSource(helios, { scope: this.scope, columns: this.columns, t: (key, params) => this.t(key, params) });
  }

  /**
   * Fills a cell. Override for a cell with more than text: a colour swatch, a link.
   * @param {HTMLTableCellElement} cell - The cell. It is reused for other rows: set everything the cell shows.
   * @param {string} text - The text the source gave.
   * @param {object} column - The `TableColumn` of the cell.
   */
  // eslint-disable-next-line no-unused-vars
  renderCell(cell, text, column) {
    if (cell.textContent !== text) cell.textContent = text;
    // A cell is cut with an ellipsis: its whole text is its tooltip.
    if (cell.title !== text) cell.title = text;
  }

  // --- the source -------------------------------------------------------------------

  #resolve() {
    let next = this.source ?? null;
    if (!next && this.scope) {
      const helios = this.context('helios') ?? null;
      const same = this.#made && this.#madeFor?.helios === helios && this.#madeFor.scope === this.scope && this.#madeFor.columns === this.columns;
      if (!same) {
        this.#made = this.createSource();
        this.#madeFor = { helios, scope: this.scope, columns: this.columns };
      }
      next = this.#made;
    }
    if (next === this.#current) return false;
    this.#stopSource?.();
    this.#stopSource = null;
    this.#current = next;
    this.#columnsDirty = true;
    this.#dirty = true;
    this.#active = -1;
    this.#window.reset();
    if (this.rendered) this.#viewport.scrollTop = 0;
    this.#subscribe();
    return true;
  }

  #subscribe() {
    if (this.#stopSource || !this.isConnected) return;
    const source = this.#current;
    if (typeof source?.subscribe !== 'function') return;
    const stop = source.subscribe((change) => this.#onChange(change));
    this.#stopSource = typeof stop === 'function' ? stop : null;
  }

  #applyQuery() {
    const source = this.#current;
    if (typeof source?.setQuery !== 'function' || !this.isConnected) return;
    const pending = source.setQuery({ text: this.query, selectedOnly: this.selectedOnly }, this.signal);
    // A search that fails shows what the source has; the failure is the source's to report.
    pending?.catch?.((error) => this.emit('helios-error', { error }));
  }

  #onChange(change = {}) {
    if (change.columns) this.#columnsDirty = true;
    if (change.rows || change.cells || change.columns) this.#dirty = true;
    if (change.selection) this.#selectionDirty = true;
    if (change.reset) {
      this.#window.reset();
      this.#viewport.scrollTop = 0;
      this.#active = -1;
    }
    this.#schedule();
  }

  #placeholder() {
    const text = this.#current?.searchPlaceholder || this.t('table.search');
    if (this.#search.placeholder !== text) this.#search.placeholder = text;
    if (this.#search.label !== text) this.#search.label = text;
  }

  // --- drawing ----------------------------------------------------------------------

  // The height of a row is a token of the theme; the window counts with it. Returns whether it changed.
  #readMetrics() {
    const view = this.ownerDocument.defaultView;
    const value = Number.parseFloat(view?.getComputedStyle?.(this).getPropertyValue('--helios-ui-table-row-height') ?? '');
    const rowHeight = Number.isFinite(value) && value > 0 ? value : TABLE_ROW_HEIGHT;
    if (rowHeight === this.#rowHeight) return false;
    this.#rowHeight = rowHeight;
    this.#window = new TableWindow({ rowHeight });
    this.#dirty = true;
    return true;
  }

  #buildColumns() {
    this.#columnsDirty = false;
    const columns = this.#current?.columns ?? [];
    // A table whose rows can be selected is a grid: the selected state of a row is given only with the roles of
    // a grid. A table without selection stays a table.
    const selects = typeof this.#current?.isSelected === 'function';
    this.#selects = selects;
    for (const [element, role] of [[this.#grid, 'grid'], [this.#headRow, 'row']]) {
      if (selects) element.setAttribute('role', role);
      else element.removeAttribute('role');
    }
    if (selects) this.#grid.setAttribute('aria-multiselectable', 'true');
    else this.#grid.removeAttribute('aria-multiselectable');
    this.#shown = columns;
    this.#cells = columns.filter((column) => column.kind !== 'id');
    this.#headRow.replaceChildren();
    this.#cols.replaceChildren();
    let least = 0;
    for (const column of columns) {
      const col = this.el('col');
      if (Number.isFinite(column.width)) col.style.width = `${column.width}px`;
      least += Number.isFinite(column.width) ? column.width : column.minWidth ?? TABLE_ATTRIBUTE_COLUMN_WIDTH;
      this.#cols.append(col);
      const heading = this.el('th', { class: 'helios-data-table__heading', attrs: { scope: 'col' } });
      if (selects) heading.setAttribute('role', 'columnheader');
      if (column.kind === 'attribute') {
        // The heading of an attribute is a control: it shows the attribute elsewhere.
        const button = this.el('button', { class: 'helios-data-table__column', attrs: { type: 'button' } }, column.label);
        button.dataset.column = column.id;
        heading.append(markField(button, column.attribute ?? column.label));
      } else {
        heading.textContent = column.label;
      }
      this.#headRow.append(heading);
    }
    // Below the least width of its columns the table scrolls sideways.
    this.#grid.style.minWidth = `${least}px`;
    // Rows of other columns are not reused. Focus in one of them stays in the table, and the draw gives it to the
    // row that stands in its place.
    const focused = activeElementOf(this);
    for (const row of this.#drawn.values()) {
      if (focused && row.contains(focused)) {
        this.#held = true;
        this.#viewport.focus({ preventScroll: true });
      }
      row.remove();
    }
    this.#drawn.clear();
    this.#free = [];
    this.#dirty = true;
    this.#placeholder();
  }

  #newRow() {
    const selects = this.#selects;
    // The row of a grid takes the focus by the arrow keys, not by Tab.
    const row = this.el('tr', { class: 'helios-data-table__row', attrs: selects ? { role: 'row', tabindex: '-1' } : {} });
    for (const column of this.#shown) {
      const cell = this.el('td', { class: 'helios-data-table__cell', attrs: selects ? { role: 'gridcell' } : {} });
      if (column.kind === 'id') cell.append(this.el('button', { class: 'helios-data-table__id', attrs: { type: 'button', tabindex: '-1' } }));
      row.append(cell);
    }
    return row;
  }

  #draw() {
    if (!this.rendered || !this.isConnected) return;
    if (this.#columnsDirty) this.#buildColumns();
    const source = this.#current;
    const count = Math.max(0, Math.floor(Number(source?.count) || 0));
    const viewport = this.#viewport;
    const body = this.#body;
    // A heading can be taller than the token says, with a larger text or on a touch screen.
    const head = this.#headRow.getBoundingClientRect().height || TABLE_HEAD_HEIGHT;
    // The viewport is as tall as its rows need, up to a limit of the styles: it is told the height before it is measured.
    // Its own edges and a scrollbar along its foot are added, so that a table whose rows fit does not scroll.
    const full = Math.min(TABLE_MAX_TRACK, count * this.#rowHeight + head) + (viewport.offsetHeight - viewport.clientHeight);
    viewport.style.setProperty('--helios-ui-table-height', `${full}px`);
    // The head covers the first rows: focus and the scroll start below it.
    viewport.style.scrollPaddingTop = `${head}px`;
    const rows = this.#window.update({ count, viewportHeight: viewport.clientHeight, scrollTop: viewport.scrollTop, headHeight: head });
    this.#track.style.height = `${rows.trackHeight}px`;
    if (Math.abs(viewport.scrollTop - rows.scrollTop) > 1) viewport.scrollTop = rows.scrollTop;
    body.style.setProperty('--helios-ui-table-before', `${rows.before}px`);
    body.style.setProperty('--helios-ui-table-after', `${rows.after}px`);
    this.#grid.setAttribute('aria-rowcount', String(count + 1));

    // Rows that left are kept for the rows that enter.
    for (const [ordinal, row] of this.#drawn) {
      if (ordinal >= rows.first && ordinal < rows.end) continue;
      // Focus on a row that leaves stays in the table.
      if (row.contains(activeElementOf(this))) viewport.focus({ preventScroll: true });
      row.remove();
      this.#free.push(row);
      this.#drawn.delete(ordinal);
    }
    const fill = [];
    let anchor = body.firstChild;
    for (let ordinal = rows.first; ordinal < rows.end; ordinal += 1) {
      let row = this.#drawn.get(ordinal);
      if (!row) {
        row = this.#free.pop() ?? this.#newRow();
        this.#drawn.set(ordinal, row);
        fill.push(ordinal);
      } else if (this.#dirty) {
        fill.push(ordinal);
      }
      if (row !== anchor) body.insertBefore(row, anchor);
      anchor = row.nextSibling;
    }
    const all = this.#dirty || this.#selectionDirty;
    this.#dirty = false;
    this.#selectionDirty = false;
    if (fill.length && source) {
      const idColumn = this.#shown.findIndex((column) => column.kind === 'id');
      const cellColumns = this.#cells;
      const filled = new Set();
      source.read(fill, (ordinal, id, cells) => {
        const row = this.#drawn.get(ordinal);
        if (!row) return;
        filled.add(ordinal);
        row.dataset.id = String(id);
        row.dataset.ordinal = String(ordinal);
        row.setAttribute('aria-rowindex', String(ordinal + 2));
        let next = 0;
        for (let index = 0; index < this.#shown.length; index += 1) {
          const cell = row.cells[index];
          if (index === idColumn) {
            const button = cell.firstChild;
            const text = String(id);
            if (button.textContent !== text) button.textContent = text;
          } else {
            this.renderCell(cell, String(cells?.[next] ?? ''), cellColumns[next]);
            next += 1;
          }
        }
      });
      // A row the source had nothing for is not shown, and focus on it stays in the table.
      for (const ordinal of fill) {
        if (filled.has(ordinal)) continue;
        const row = this.#drawn.get(ordinal);
        if (row?.contains(activeElementOf(this))) viewport.focus({ preventScroll: true });
        row?.remove();
        this.#drawn.delete(ordinal);
      }
    }
    // The selected state: of the rows that were filled, or of every row after a change of the selection.
    if (typeof source?.isSelected === 'function') {
      const marked = all ? this.#drawn.keys() : fill;
      for (const ordinal of marked) {
        const row = this.#drawn.get(ordinal);
        if (!row) continue;
        const selected = String(source.isSelected(this.#idOf(row)) === true);
        if (row.getAttribute('aria-selected') !== selected) row.setAttribute('aria-selected', selected);
      }
    }
    // The rows were made again under the focus: the row the keyboard is on has it again, unless the focus went on.
    if (this.#held) {
      this.#held = false;
      const row = this.#active >= 0 ? this.#drawn.get(this.#active) : null;
      const target = this.#selects ? row : row?.querySelector('.helios-data-table__id');
      if (target && activeElementOf(this) === viewport) target.focus({ preventScroll: true });
    }
    const text = source?.searching ? this.t('table.searching')
      : count ? this.t('table.range', { first: rows.firstVisible + 1, last: rows.pastVisible, count })
        : this.t('table.empty');
    // The range is read out when the number of rows changes (a search, "Selected rows"), never while scrolling.
    const counted = source?.searching ? -1 : count;
    const live = this.#rangeCount !== null && counted !== this.#rangeCount ? 'polite' : 'off';
    this.#rangeCount = counted;
    if (this.#range.textContent !== text) {
      if (this.#range.getAttribute('aria-live') !== live) this.#range.setAttribute('aria-live', live);
      this.#range.textContent = text;
    }
    if (this.#active >= count) this.#active = -1;
  }

  // The id of a row, as the source gave it: a number for a row whose id is one.
  #idOf(row) {
    const text = row.dataset.id ?? '';
    const number = Number(text);
    return text !== '' && String(number) === text ? number : text;
  }

  // Children given to the table after it was built: those with slot="actions" go to the foot.
  #adopt() {
    for (const node of [...this.children]) {
      if (node === this.#tools || node === this.#viewport || node === this.#actions.parentElement) continue;
      if (node.getAttribute('slot') === 'actions') this.#actions.append(node);
    }
  }

  // --- pointer and keys ---------------------------------------------------------------

  #pick(row, event) {
    const source = this.#current;
    if (typeof source?.select !== 'function') return;
    const id = this.#idOf(row);
    const toggle = event.metaKey || event.ctrlKey;
    const mode = toggle && source.isSelected?.(id) === true ? 'remove' : event.shiftKey || toggle ? 'add' : 'replace';
    source.select(id, mode);
    // A source that does not tell its changes is asked again.
    this.#selectionDirty = true;
    this.#schedule();
  }

  #onClick(event) {
    const row = event.target.closest?.('.helios-data-table__row');
    if (!row || !this.#body.contains(row)) return;
    this.#active = Number(row.dataset.ordinal);
    // In a grid the row has the focus, wherever in it the press was: the keys go on from it, and its line says
    // whether it is selected.
    if (this.#selects) row.focus({ preventScroll: true });
    this.#pick(row, event);
  }

  #onDoubleClick(event) {
    const row = event.target.closest?.('.helios-data-table__row');
    if (!row || !this.#body.contains(row)) return;
    this.emit('helios-row-activate', { id: this.#idOf(row) });
  }

  #onHeading(event) {
    const button = event.target.closest?.('.helios-data-table__column');
    if (!button) return;
    const column = this.#shown.find((entry) => entry.id === button.dataset.column);
    if (column) this.emit('helios-column-activate', { column, attribute: column.attribute ?? null });
  }

  // Ctrl or Cmd with F, anywhere in the table: to the search field.
  #onFind(event) {
    if (event.key.toLowerCase() !== 'f' || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
    if (this.#search.hidden) return;
    event.preventDefault();
    this.#search.focus();
  }

  #onKey(event) {
    if (event.altKey) return;
    const count = Math.max(0, Math.floor(Number(this.#current?.count) || 0));
    if (!count) return;
    const page = Math.max(1, Math.floor((this.#viewport.clientHeight - (this.#headRow.getBoundingClientRect().height || TABLE_HEAD_HEIGHT)) / this.#rowHeight) - 1);
    const from = this.#active;
    let to = null;
    switch (event.key) {
      case 'ArrowDown': to = from < 0 ? this.#firstInView() : Math.min(count - 1, from + 1); break;
      case 'ArrowUp': to = from < 0 ? this.#firstInView() : Math.max(0, from - 1); break;
      case 'PageDown': to = Math.min(count - 1, (from < 0 ? this.#firstInView() : from) + page); break;
      case 'PageUp': to = Math.max(0, (from < 0 ? this.#firstInView() : from) - page); break;
      case 'Home': to = 0; break;
      case 'End': to = count - 1; break;
      case ' ':
      case 'Enter': {
        // On a column heading the keys press the heading, not the row that was current.
        if (event.target.closest?.('.helios-data-table__column')) return;
        const row = from >= 0 ? this.#drawn.get(from) : null;
        if (!row) return;
        event.preventDefault();
        if (event.key === 'Enter') this.emit('helios-row-activate', { id: this.#idOf(row) });
        else this.#pick(row, event);
        return;
      }
      default: return;
    }
    if (event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    this.#activate(to);
  }

  #firstInView() {
    let first = Infinity;
    const top = this.#viewport.getBoundingClientRect().top + (this.#headRow.getBoundingClientRect().height || TABLE_HEAD_HEIGHT);
    for (const [ordinal, row] of this.#drawn) {
      if (ordinal < first && row.getBoundingClientRect().top >= top - 1) first = ordinal;
    }
    return Number.isFinite(first) ? first : 0;
  }

  // Moves the keyboard to a row: the row comes into view and takes the focus; in a table without selection, the
  // button of its id does.
  #activate(ordinal) {
    this.#active = ordinal;
    this.scrollToRow(ordinal, 'nearest');
    const row = this.#drawn.get(ordinal);
    const target = this.#selects ? row : row?.querySelector('.helios-data-table__id');
    (target ?? this.#viewport).focus({ preventScroll: true });
  }
}
