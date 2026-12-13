/**
 * `NetworkTableSource`: the nodes or the edges of a network as the rows of a
 * table.
 *
 * Specification: docs/ui/spec/09_data_and_charts.md, sections 1 and 3.
 *
 * The network lives in WebAssembly memory, and a view of it can be moved by
 * the next allocation. So this source keeps no typed array of the network
 * between two calls: it reads the rows it is asked for inside
 * `network.withBufferAccess`, one session per attribute, and keeps only
 * their text. What allocates (a category dictionary) is read before a
 * session.
 */
import { followReasons } from '../../core/reasons.js';
import { resolveString } from '../../core/strings.js';
import { STRINGS_EN } from '../../core/strings.en.js';
import { describeAttribute, listAttributes } from './attributes.js';
import { categoryLabels, cellReader } from './cellText.js';

/** The width of the columns `ID`, `From` and `To`, in pixels. */
export const TABLE_ID_COLUMN_WIDTH = 52;
/** The least width of an attribute's column, in pixels. */
export const TABLE_ATTRIBUTE_COLUMN_WIDTH = 108;
/** How many attributes a table shows when none are named. */
export const TABLE_DEFAULT_ATTRIBUTES = 4;
/** How many rows a scan reads in one buffer session. */
export const TABLE_SCAN_CHUNK = 256;
/** How long a scan works before it gives the page a turn, in milliseconds. */
export const TABLE_SCAN_BUDGET_MS = 7;

// The attribute a text query searches: the first with one of these names, in any case.
const NAME_FIELDS = Object.freeze(['topic', 'name', 'label']);

/**
 * @typedef {object} TableColumn
 * @property {string} id - The column's id, unique in the table.
 * @property {string} label - The heading.
 * @property {number} [width] - A fixed width, in pixels. Columns without one share the rest.
 * @property {number} [minWidth] - The least width of a column without a fixed one, in pixels.
 * @property {'id' | 'attribute' | 'text'} [kind='text'] - `'id'`: the cell that holds the row's id, as a button. `'attribute'`: its heading is a button with the attribute's mark.
 * @property {string} [attribute] - The attribute's name, for the kind `'attribute'`.
 */

/**
 * @typedef {object} TableChange
 * @property {boolean} [rows] - The rows changed: their number, or which they are.
 * @property {boolean} [columns] - The columns changed.
 * @property {string[] | true} [cells] - Cells changed: the ids of the columns, or `true` for all.
 * @property {boolean} [selection] - The selection changed.
 * @property {boolean} [reset] - The rows are other rows: the table returns to the top.
 */

/**
 * What a table draws from. `HeliosDataTable` shows any object of this shape:
 * the nodes or edges of a network (`NetworkTableSource`), or a host's rows.
 *
 * @typedef {object} TableSource
 * @property {TableColumn[]} columns - The columns, the id column among them.
 * @property {number} count - The number of rows, after the current query.
 * @property {string} [searchPlaceholder] - The placeholder of the search field.
 * @property {boolean} [searching] - Whether a query is still being answered.
 * @property {(ordinals: number[], write: (ordinal: number, id: number | string, cells: string[]) => void) => void} read - Gives the rows at these positions: for each, its id and the text of every column that is not the id column, in the order of `columns`.
 * @property {(query: { text: string, selectedOnly: boolean }, signal?: AbortSignal) => Promise<void> | void} [setQuery] - Applies a search. Without it the table has no search field.
 * @property {(id: number | string) => boolean} [isSelected] - Whether a row is selected.
 * @property {(id: number | string, mode: 'replace' | 'add' | 'remove') => void} [select] - Selects a row.
 * @property {(listener: (change: TableChange) => void) => () => void} subscribe - Tells the table what changed. Returns what ends it.
 */

/**
 * The nodes or the edges of a Helios instance as the rows of a table: the
 * active elements in the network's order, with their id, for edges their two
 * ends, and a few attributes.
 *
 * The source follows the network while a table is subscribed to it, and has
 * no listener and no timer otherwise.
 *
 * @public
 * @implements {TableSource}
 * @example
 * const table = document.createElement('helios-data-table');
 * table.source = new NetworkTableSource(helios, { scope: 'edge', columns: ['weight'] });
 */
export class NetworkTableSource {
  #helios;
  #scope;
  #given;
  #internal;
  #translate;
  #network = null;
  #fields = [];
  #nameField = null;
  #columns = [];
  #labels = new Map();
  #matches = null;        // the ids that answer the query, or null for every row
  #matchCount = 0;
  #query = Object.freeze({ text: '', selectedOnly: false });
  #token = 0;
  #searching = false;
  #listeners = new Set();
  #stops = [];

  /**
   * @param {object} helios - The Helios instance.
   * @param {object} [options]
   * @param {'node' | 'edge'} [options.scope='node'] - Which elements are the rows.
   * @param {string[] | null} [options.columns=null] - The attributes to show, in this order. Default: the first four whose name does not start with an underscore.
   * @param {boolean} [options.internal=false] - With no `columns`: `true` also takes attributes whose name starts with an underscore.
   * @param {(key: string, params?: Record<string, unknown>) => string} [options.t] - Gives the text of a string key, for the headings and the placeholder. Default: the English catalogue.
   */
  constructor(helios, { scope = 'node', columns = null, internal = false, t = null } = {}) {
    if (scope !== 'node' && scope !== 'edge') throw new RangeError(`Helios UI: a table of the network shows the scope "node" or "edge", not "${scope}".`);
    this.#helios = helios ?? null;
    this.#scope = scope;
    this.#given = Array.isArray(columns) ? columns.filter((name) => typeof name === 'string' && name) : null;
    this.#internal = internal === true;
    this.#translate = typeof t === 'function' ? t : (key, params) => resolveString(STRINGS_EN, key, params);
    this.#bind();
  }

  /** Which elements are the rows. @returns {'node' | 'edge'} */
  get scope() { return this.#scope; }

  /** The columns: `ID`, for edges `From` and `To`, then the attributes. @returns {TableColumn[]} */
  get columns() { return this.#columns; }

  /** The number of rows after the current query. @returns {number} */
  get count() {
    if (this.#matches) return this.#matchCount;
    const network = this.#network;
    return network ? network[this.#scope === 'node' ? 'nodeCount' : 'edgeCount'] : 0;
  }

  /** The attribute a text query searches besides the id: the first named `topic`, `name` or `label`, in any case. @returns {string | null} */
  get nameField() { return this.#nameField?.name ?? null; }

  /** The placeholder of the search field: "Find by ID or {name}", or "Find by ID". @returns {string} */
  get searchPlaceholder() {
    return this.#nameField ? this.#translate('table.search.name', { name: this.#nameField.name }) : this.#translate('table.search.id');
  }

  /** Whether a scan for the current query is still running. @returns {boolean} */
  get searching() { return this.#searching; }

  /** The current query. @returns {{ text: string, selectedOnly: boolean }} */
  get query() { return this.#query; }

  /**
   * Gives the rows at some positions.
   *
   * @param {number[]} ordinals - Positions in the rows of the current query, from zero.
   * @param {(ordinal: number, id: number, cells: string[]) => void} write - Called once for each position that has a row, in the order given: its id, and the text of each column after `ID`.
   */
  read(ordinals, write) {
    const network = this.#current();
    const total = this.count;
    const wanted = (ordinals ?? []).filter((ordinal) => Number.isInteger(ordinal) && ordinal >= 0 && ordinal < total);
    if (!network || !wanted.length) return;
    const nodes = this.#scope === 'node';
    const fields = this.#fields;
    const lead = nodes ? 0 : 2;
    // What allocates comes before any view: the labels of the category columns.
    const labels = fields.map((field) => (field.type === 'Category' ? this.#labelsOf(network, field.name) : null));
    const matches = this.#matches;
    const indexKey = nodes ? 'nodeIndices' : 'edgeIndices';
    const ids = new Array(wanted.length);
    const cells = wanted.map(() => new Array(lead + fields.length));
    // Only the ids of the rows that are asked for are read.
    network.withBufferAccess(() => {
      const ends = nodes ? null : network.edgesView;
      const all = matches ?? network[indexKey];
      for (let index = 0; index < wanted.length; index += 1) {
        const id = all[wanted[index]];
        ids[index] = id;
        if (ends) {
          cells[index][0] = String(ends[2 * id]);
          cells[index][1] = String(ends[2 * id + 1]);
        }
      }
    }, { [indexKey]: !matches, edgesView: !nodes });
    // Each attribute has a session of its own: its reader is made and used in it.
    fields.forEach((field, column) => {
      network.withBufferAccess(() => {
        const read = cellReader(network, field, { labels: labels[column] });
        for (let index = 0; index < wanted.length; index += 1) cells[index][lead + column] = read(ids[index]);
      });
    });
    for (let index = 0; index < wanted.length; index += 1) write(wanted[index], ids[index], cells[index]);
  }

  /**
   * Applies a search.
   *
   * With no text and `selectedOnly` off every row is shown and nothing is
   * scanned. A text with no name field matches only the element whose id it
   * is. Otherwise the rows (or, with `selectedOnly`, the selection) are
   * scanned in slices: a row matches when the text is empty, is its id, or is
   * contained in its name field, without regard to case.
   *
   * @param {object} query
   * @param {string} [query.text=''] - The search text.
   * @param {boolean} [query.selectedOnly=false] - Only the selected rows.
   * @param {AbortSignal} [signal] - Stops the scan when it aborts.
   * @returns {Promise<void>} Settles when the rows are those of the query, or when a newer query, another network or the signal ended the scan.
   */
  setQuery({ text = '', selectedOnly = false } = {}, signal) {
    this.#query = Object.freeze({ text: String(text ?? ''), selectedOnly: selectedOnly === true });
    return this.#run(true, signal);
  }

  /**
   * Whether an element is selected.
   * @param {number | string} id - The id this source gave the row (`TableSource`): the index of the node or the edge.
   * @returns {boolean}
   */
  isSelected(id) {
    return this.#selected()?.has(id) === true;
  }

  /**
   * Selects an element.
   * @param {number | string} id - The id this source gave the row (`TableSource`): the index of the node or the edge.
   * @param {'replace' | 'add' | 'remove'} [mode='replace'] - `'replace'`: it becomes the selection. `'add'` and `'remove'`: it joins or leaves it.
   */
  select(id, mode = 'replace') {
    const selection = this.#helios?.behavior?.selection;
    selection?.[this.#scope === 'node' ? 'selectNodes' : 'selectEdges']?.([id], { mode });
  }

  /**
   * Tells a listener what changed, and follows the network while there is a
   * listener.
   *
   * @param {(change: TableChange) => void} listener
   * @returns {() => void} Ends it. With the last listener the source stops following the network and stops a scan.
   */
  subscribe(listener) {
    if (typeof listener !== 'function') return () => {};
    if (!this.#listeners.size) this.#follow();
    this.#listeners.add(listener);
    return () => {
      if (!this.#listeners.delete(listener)) return;
      if (!this.#listeners.size) this.#unfollow();
    };
  }

  /** Reads the attributes again and runs the query again: for a source that was not subscribed while the network changed. */
  refresh() {
    this.#bind();
    this.#tell({ columns: true });
    this.#run(false);
  }

  // The network the rows are read from, or null when the instance shows another one than the source was built for and nobody told it.
  #current() {
    const network = this.#helios?.network ?? null;
    if (network !== this.#network) this.#bind();
    return this.#network;
  }

  // Takes the network of the instance and describes its columns.
  #bind() {
    const network = this.#helios?.network ?? null;
    if (network !== this.#network) {
      this.#network = network;
      this.#matches = null;
      this.#matchCount = 0;
      this.#token += 1;
      this.#searching = false;
    }
    this.#labels.clear();
    const scope = this.#scope;
    const attributes = listAttributes(network, scope, { internal: true });
    const visible = attributes.filter((attribute) => !attribute.name.startsWith('_'));
    const fields = this.#given
      ? this.#given.map((name) => describeAttribute(network, scope, name)).filter(Boolean)
      : (this.#internal ? attributes : visible).slice(0, TABLE_DEFAULT_ATTRIBUTES);
    this.#fields = fields;
    this.#nameField = visible.find((attribute) => NAME_FIELDS.includes(attribute.name.toLowerCase())) ?? null;
    const fixed = (id) => ({ id, label: this.#translate(`table.column.${id}`), width: TABLE_ID_COLUMN_WIDTH, kind: id === 'id' ? 'id' : 'text' });
    this.#columns = [
      fixed('id'),
      ...(scope === 'edge' ? [fixed('from'), fixed('to')] : []),
      ...fields.map((field) => ({ id: `attribute:${field.name}`, label: field.name, minWidth: TABLE_ATTRIBUTE_COLUMN_WIDTH, kind: 'attribute', attribute: field.name })),
    ];
  }

  #labelsOf(network, name) {
    let labels = this.#labels.get(name);
    if (!labels) {
      labels = categoryLabels(network, this.#scope, name);
      this.#labels.set(name, labels);
    }
    return labels;
  }

  #selected() {
    return this.#helios?.behavior?.selection?.state?.[this.#scope === 'node' ? 'selectedNodes' : 'selectedEdges'] ?? null;
  }

  #tell(change) {
    for (const listener of [...this.#listeners]) listener(change);
  }

  #follow() {
    // The network may have changed while nobody was listening.
    this.#bind();
    this.#stops.push(followReasons(this.#helios, (reason, detail) => this.#onReason(reason, detail)));
    this.#followNetwork();
  }

  #unfollow() {
    for (const stop of this.#stops) stop();
    this.#stops = [];
    // A scan that nobody waits for ends at its next slice.
    this.#token += 1;
    this.#searching = false;
  }

  // The changes of values, which the reasons of the instance leave out: they are frequent, and only a table wants them.
  #followNetwork() {
    const network = this.#network;
    if (typeof network?.on !== 'function') return;
    const scope = this.#scope;
    for (const type of ['attribute:changed', 'category:changed']) {
      const stop = network.on(type, (event) => {
        const detail = event?.detail ?? event ?? {};
        const name = detail.name;
        if (detail.scope !== scope || typeof name !== 'string' || name.startsWith('_')) return;
        if (network !== this.#network) return;
        this.#labels.delete(name);
        if (this.#nameField?.name === name && this.#query.text) {
          this.#run(false);
          return;
        }
        if (this.#fields.some((field) => field.name === name)) this.#tell({ cells: [`attribute:${name}`] });
      });
      if (typeof stop === 'function') this.#stops.push(stop);
    }
  }

  #onReason(reason, detail) {
    if (reason === 'network') {
      // Another network: other columns, other rows, and its own events.
      const stops = this.#stops.splice(1);
      for (const stop of stops) stop();
      this.#bind();
      this.#followNetwork();
      this.#tell({ columns: true });
      this.#run(true);
      return;
    }
    if (reason === 'attributes') {
      if (detail?.scope !== undefined && detail.scope !== this.#scope) return;
      this.#bind();
      this.#tell({ columns: true });
      this.#run(false);
      return;
    }
    if (reason === 'topology') {
      this.#run(false);
      return;
    }
    if (reason === 'selection') {
      if (this.#query.selectedOnly) this.#run(false);
      this.#tell({ selection: true });
    }
  }

  // Answers the current query, and tells the listeners the rows changed. `reset`: the query is new, so the rows shown while it is scanned are none; otherwise the rows of the last answer stay until the new one is complete.
  #run(reset, signal) {
    const token = (this.#token += 1);
    const network = this.#current();
    const term = this.#query.text.trim().toLowerCase();
    const only = this.#query.selectedOnly;
    const nodes = this.#scope === 'node';
    const has = nodes ? 'hasNodeIndex' : 'hasEdgeIndex';
    this.#searching = false;
    const finish = (matches, count) => {
      this.#matches = matches;
      this.#matchCount = count;
      this.#searching = false;
      this.#tell({ rows: true, cells: true, reset });
    };
    if (!network || (!term && !only)) {
      finish(null, 0);
      return Promise.resolve();
    }
    const selected = this.#selected();
    const nameField = this.#nameField;
    if (term && !nameField) {
      // Without a name to search, the text can only be an id.
      const id = Number(term);
      const found = Number.isSafeInteger(id) && String(id) === term && network[has](id) && (!only || selected?.has(id) === true);
      finish(found ? Uint32Array.of(id) : new Uint32Array(0), found ? 1 : 0);
      return Promise.resolve();
    }
    // What allocates comes before any view: the labels of a name field that is a category.
    const nameLabels = term && nameField.type === 'Category' ? this.#labelsOf(network, nameField.name) : null;
    const selection = only ? (selected ?? new Set()).values() : null;
    const count = only ? selected?.size ?? 0 : network[nodes ? 'nodeCount' : 'edgeCount'];
    const indexKey = nodes ? 'nodeIndices' : 'edgeIndices';
    let found = new Uint32Array(Math.min(Math.max(count, 16), 1024));
    let size = 0;
    const push = (id) => {
      if (size === found.length) {
        const grown = new Uint32Array(found.length * 2);
        grown.set(found);
        found = grown;
      }
      found[size] = id;
      size += 1;
    };
    let from = 0;
    if (reset || !this.#matches) {
      this.#matches = new Uint32Array(0);
      this.#matchCount = 0;
    }
    this.#searching = true;
    this.#tell({ rows: true, cells: true, reset });
    return new Promise((resolve) => {
      const slice = () => {
        if (token !== this.#token || signal?.aborted || this.#helios?.network !== network) {
          resolve();
          return;
        }
        const deadline = performance.now() + TABLE_SCAN_BUDGET_MS;
        do {
          const end = Math.min(count, from + TABLE_SCAN_CHUNK);
          network.withBufferAccess(() => {
            const read = term && nameField ? cellReader(network, nameField, { labels: nameLabels }) : null;
            const ids = selection ? null : network[indexKey];
            for (; from < end; from += 1) {
              const id = selection ? selection.next().value : ids[from];
              if (selection && (id === undefined || id === null || !network[has](id))) continue;
              if (!term || String(id) === term || (read && read(id).toLowerCase().includes(term))) push(id);
            }
          }, { [indexKey]: !selection });
        } while (from < count && performance.now() < deadline);
        if (from < count) {
          setTimeout(slice, 0);
          return;
        }
        finish(found, size);
        resolve();
      };
      slice();
    });
  }
}
