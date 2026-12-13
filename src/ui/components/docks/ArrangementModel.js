/**
 * `ArrangementModel`: where the panels of a workspace are.
 *
 * The model reaches nothing of the page, so it runs in Node. The docks, the
 * window manager and the sheet draw from it. A gesture calls one operation,
 * and an operation that changes something makes one change.
 *
 * Specification: docs/ui/spec/07_docks_and_arrangement.md, section 2.
 */
import { checkArrangementPanels } from '../../core/arrangementSpec.js';
import { PANEL_DEFAULT_WIDTH, clampPanelWidth, normalizePanelState, resolvePanel } from '../../core/panelSpec.js';

/** The version of the saved shape. */
export const ARRANGEMENT_VERSION = 2;

/** Where an open panel can be: one of the four docks, a window (`float`), or a place of the host's (`external`). */
export const ARRANGEMENT_DOCKS = Object.freeze(['left', 'right', 'top', 'bottom', 'float', 'external']);

/** The least height of a row above or below the graph, in pixels. */
export const ROW_HEIGHT_MIN = 96;

/**
 * Ids that panels had in earlier builds, as the ids (or section ids) they have now: the panel ids of the design
 * mockup (`explore`, `style`, `motion`, `output`, `home`, `documents`), the panel names of 0.12 (`demo`,
 * `mappers`, `filter`, `metrics`, `selection`, `inspector`, `debug`) and the panel ids 0.12 wrote in its saved
 * state (`helios-ui-demo` … `helios-ui-debug`). The 0.12 names `scene`, `data`, `layout`, `legends`, `camera`
 * and `filters` are ids or section ids already. Specification: docs/ui/spec/14_compatibility.md, section 6.2.
 * @public
 */
export const PANEL_ID_ALIASES = Object.freeze({
  // The design mockup.
  explore: 'inspect', style: 'mapping', motion: 'layout', output: 'export', home: 'workspace', documents: 'workspace',
  // The panel names of 0.12 (`HeliosUIPanelName`).
  demo: 'scene', mappers: 'mapping', filter: 'filters', metrics: 'analyze', selection: 'inspect', inspector: 'inspect', debug: 'workspace',
  // The panel ids of 0.12, as its saved state and its sessions hold them.
  'helios-ui-demo': 'scene',
  'helios-ui-data': 'data',
  'helios-ui-mappers': 'mapping',
  'helios-ui-layout': 'layout',
  'helios-ui-legends': 'legends',
  'helios-ui-camera': 'camera',
  'helios-ui-selection': 'inspect',
  'helios-ui-inspector': 'inspect',
  'helios-ui-filter': 'filters',
  'helios-ui-metrics': 'analyze',
  'helios-ui-debug': 'workspace',
});

/**
 * Earlier names that meant one part of what is a panel now: the tab that is asked of that panel when it is
 * opened by the name, which its view reads in `resolveTab`. The Selection and the Inspector panels of 0.12 are
 * the tabs `select` and `inspect` of the Inspect & select panel; the Debug panel of 0.12 is the History tab of
 * the Workspace panel with Diagnostics open, which the view gives for the tab `debug`.
 * Specification: docs/ui/spec/14_compatibility.md, section 6.2.
 * @public
 */
export const PANEL_TAB_ALIASES = Object.freeze({
  selection: 'select',
  inspector: 'inspect',
  debug: 'debug',
  'helios-ui-selection': 'select',
  'helios-ui-inspector': 'inspect',
  'helios-ui-debug': 'debug',
});

const SIDES = Object.freeze(['left', 'right']);
const ROWS = Object.freeze(['top', 'bottom']);
// The places the workspace draws: a panel in one of them can have the focus and is closed to make room.
const SHOWN = Object.freeze(['left', 'right', 'top', 'bottom', 'float']);

const V2_FIELDS = Object.freeze(['version', 'focus', 'docks', 'panels', 'sideWidths', 'rowHeights', 'rowEnds', 'pending']);
const MOCKUP_FIELDS = Object.freeze(['focus', 'navExpanded', 'settings', 'rowHeights', 'rowEnds', 'placements', 'panels', 'bottomHeight']);
const LEGACY_FIELDS = Object.freeze(['theme', 'panels', 'dockOrder', 'interface']);

/**
 * @typedef {object} Arrangement
 * @property {2} version
 * @property {string | null} focus - The id of the focused panel.
 * @property {{ left: string[], right: string[], top: string[], bottom: string[], float: string[], external: string[] }} docks - The open panels, in order: top to bottom, start to end, back to front.
 * @property {Record<string, import('../../core/panelSpec.js').PanelState>} panels - Open panels, and closed ones that are remembered.
 * @property {{ left?: number, right?: number }} sideWidths - The width of a side dock that has panels, 240 to 650.
 * @property {{ top?: number, bottom?: number }} rowHeights - A chosen row height, at least 96. Absent: the row fits its content.
 * @property {{ top: { left: boolean, right: boolean }, bottom: { left: boolean, right: boolean } }} rowEnds - `true`: the row has the corner it shares with that side dock.
 * @property {object[]} pending - Saved states of open panels whose id is not registered.
 */

/**
 * @typedef {object} ArrangementSpec
 * @property {string} [id]
 * @property {string} [name]
 * @property {string} [caption]
 * @property {Array<{ key: string, dock: string, tab?: string, width?: number, pinned?: boolean, x?: number, y?: number }>} panels - The panels to show, in order.
 * @property {{ top?: number, bottom?: number }} [rowHeights]
 * @property {Arrangement['rowEnds']} [rowEnds]
 */

/**
 * @typedef {object} ArrangementChange
 * @property {string} operation - The name of the operation: `'open'`, `'move'`, `'resizeSide'`, and so on.
 * @property {string[]} keys - The panels the operation touched.
 * @property {Arrangement} state - The state after it. Read it; change it through operations only.
 */

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isKey = (value) => typeof value === 'string' && value.length > 0;
const finite = (value) => typeof value === 'number' && Number.isFinite(value);

function fail(Type, message) {
  throw new Type(`Helios UI: ${message}`);
}

// A copy of plain data.
function clone(value) {
  if (Array.isArray(value)) return value.map(clone);
  if (isRecord(value)) {
    const copy = {};
    for (const [name, item] of Object.entries(value)) copy[name] = clone(item);
    return copy;
  }
  return value;
}

function emptyState() {
  return {
    version: ARRANGEMENT_VERSION,
    focus: null,
    docks: { left: [], right: [], top: [], bottom: [], float: [], external: [] },
    panels: {},
    sideWidths: {},
    rowHeights: {},
    rowEnds: { top: { left: true, right: true }, bottom: { left: true, right: true } },
    pending: [],
  };
}

function readRowHeights(source, fallbackBottom) {
  const heights = {};
  for (const row of ROWS) {
    const given = source?.[row] ?? (row === 'bottom' ? fallbackBottom : undefined);
    if (finite(given)) heights[row] = Math.max(ROW_HEIGHT_MIN, Math.round(given));
  }
  return heights;
}

function readRowEnds(source) {
  const ends = { top: {}, bottom: {} };
  for (const row of ROWS) {
    for (const side of SIDES) ends[row][side] = source?.[row]?.[side] !== false;
  }
  return ends;
}

// A 0.12 dock mode as a place.
function legacyPlace(mode) {
  if (mode === 'left' || mode === 'top-left' || mode === 'bottom-left') return 'left';
  if (mode === 'right' || mode === 'top-right' || mode === 'bottom-right') return 'right';
  if (mode === 'top' || mode === 'bottom') return mode;
  return 'float';
}

/**
 * Where the panels of a workspace are: which are open, in which dock and in
 * which order, how wide the side docks and how tall the rows are, and what a
 * closed panel remembers.
 *
 * Arguments of the wrong kind throw. An operation on a panel that is not
 * open, and one that would change nothing, returns `false` and announces
 * nothing.
 *
 * @public
 * @example
 * const arrangement = new ArrangementModel({ panels: registry.panels });
 * arrangement.subscribe(({ operation, keys }) => console.log(operation, keys));
 * arrangement.open('scene');                         // in the right dock
 * arrangement.move('scene', 'left', { pin: true });
 * arrangement.resizeSide('left', 390);
 * const saved = arrangement.snapshot();
 * arrangement.restore(saved);
 */
export class ArrangementModel {
  #state = emptyState();
  #extra = {};            // top-level fields of a restored snapshot that this build does not know
  #where = new Map();     // an open panel to its place
  #opened = [];           // the shown panels in the order they were opened; not saved
  #previous = null;       // the snapshot from before the last apply()
  #holds = 0;             // gestures in progress
  #listeners = new Set();
  #panels;
  #allows = null;
  #aliases;
  #defaultDock;
  #framed;

  /**
   * @param {object} [options]
   * @param {{ get(id: string): object | undefined, entries(): Array<[string, object]> } | null} [options.panels] - The `panels` collection of a registry: says which ids are registered and how wide a panel is. Without it every id counts as registered.
   * @param {Record<string, string>} [options.aliases] - Earlier ids of panels. An alias is used when its own id is not registered and its target is.
   * @param {'left' | 'right' | 'top' | 'bottom' | 'float'} [options.defaultDock] - Where a panel opens that has no remembered place. Default: `'right'`, and `'float'` without docks.
   * @param {boolean} [options.framed=true] - `false`: the workspace has no side docks and no rows. A panel that is opened in one, moved to one, or restored in one floats instead, so that an arrangement made in a workspace with docks can be shown in one without.
   */
  constructor({ panels = null, aliases = PANEL_ID_ALIASES, defaultDock, framed = true } = {}) {
    this.#framed = framed !== false;
    const place = defaultDock ?? (this.#framed ? 'right' : 'float');
    if (!SHOWN.includes(place)) fail(RangeError, `"${place}" is not a dock a panel can open in.`);
    this.#panels = panels;
    this.#aliases = aliases ?? {};
    this.#defaultDock = this.#placeIn(place);
  }

  // --- reading -----------------------------------------------------------------

  /**
   * The arrangement as it is now. Read it; change it through operations only.
   * Use `snapshot()` for a copy to keep.
   * @returns {Arrangement}
   */
  get state() {
    return this.#state;
  }

  /** The id of the focused panel, or `null`. @returns {string | null} */
  get focus() {
    return this.#state.focus;
  }

  /** Whether `undo()` has a state to return to. @returns {boolean} */
  get canUndo() {
    return this.#previous !== null;
  }

  /**
   * The `panels` collection that says which ids are registered, or `null`
   * when every id is taken. A workspace sets it when it learns its registry.
   * Panels that wait for their registration are not opened by this: call
   * `adoptPending()`.
   * @type {{ get(id: string): object | undefined, entries(): Array<[string, object]> } | null}
   */
  get panels() {
    return this.#panels;
  }

  set panels(value) {
    this.#panels = value ?? null;
  }

  /**
   * Which of the registered panels may be placed: a function of the id that
   * returns `false` for one that may not, or `null` for all. A panel that may
   * not is treated as one that is not registered: an arrangement that lists it
   * keeps it waiting, and `adoptPending()` opens it once the function allows
   * it. A workspace sets it from its `allowedPanels`. It is read when a panel
   * is placed: a panel that is open stays open.
   * @type {((id: string) => boolean) | null}
   */
  get allows() {
    return this.#allows;
  }

  set allows(value) {
    if (value !== null && value !== undefined && typeof value !== 'function') fail(TypeError, '"allows" is a function of a panel id, or null.');
    this.#allows = value ?? null;
  }

  /** Whether a gesture is in progress: see `hold()`. @returns {boolean} */
  get held() {
    return this.#holds > 0;
  }

  /**
   * Marks the start of a gesture that changes the model step by step, such as
   * the drag of a divider. What stores the arrangement waits until the
   * gesture ends, and then stores the result once.
   * @returns {() => void} Ends the gesture, and announces `'release'` when it was the last one in progress. Calls after the first do nothing.
   */
  hold() {
    this.#holds += 1;
    let done = false;
    return () => {
      if (done) return;
      done = true;
      this.#holds -= 1;
      if (this.#holds === 0) this.#emit('release', []);
    };
  }

  /**
   * Whether a panel is open.
   * @param {string} key
   * @returns {boolean}
   */
  isOpen(key) {
    return this.#where.has(this.#resolve(key));
  }

  /**
   * Where an open panel is.
   * @param {string} key
   * @returns {'left' | 'right' | 'top' | 'bottom' | 'float' | 'external' | null} `null` for a panel that is not open.
   */
  dockOf(key) {
    return this.#where.get(this.#resolve(key)) ?? null;
  }

  /**
   * The panels of one dock, in order.
   * @param {string} dock - One of `ARRANGEMENT_DOCKS`.
   * @returns {string[]} A copy.
   */
  keys(dock) {
    if (!ARRANGEMENT_DOCKS.includes(dock)) fail(RangeError, `"${dock}" is not a dock.`);
    return [...this.#state.docks[dock]];
  }

  /**
   * Every open panel: the four docks, the windows, then the panels a host placed.
   * @returns {string[]}
   */
  openKeys() {
    return ARRANGEMENT_DOCKS.flatMap((place) => this.#state.docks[place]);
  }

  /**
   * What is kept for a panel, open or closed.
   * @param {string} key
   * @returns {import('../../core/panelSpec.js').PanelState | undefined} A copy.
   */
  panel(key) {
    const entry = this.#state.panels[this.#resolve(key)];
    return entry ? { ...entry } : undefined;
  }

  /**
   * The id a panel is kept under: the id itself, or the id an earlier id stands for.
   * @param {string} key
   * @returns {string}
   */
  resolveKey(key) {
    return this.#resolve(key);
  }

  /**
   * Calls a listener after every change.
   * @param {(change: ArrangementChange) => void} listener
   * @returns {() => void} Stops the calls.
   */
  subscribe(listener) {
    if (typeof listener !== 'function') return () => {};
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  }

  // --- opening and closing --------------------------------------------------------

  /**
   * Opens a panel where it was last, else at `dock`, else at the default
   * dock, and gives it the focus. When the panel was not open, every shown
   * panel that is not pinned is closed first. For a panel that is open, sets
   * the tab and the pin that are given, and the focus.
   *
   * @param {string} key
   * @param {object} [options]
   * @param {string} [options.tab] - The tab to show.
   * @param {'left' | 'right' | 'top' | 'bottom' | 'float'} [options.dock] - Where a panel opens that has no remembered place.
   * @param {boolean} [options.pin] - Pins or unpins the panel.
   * @param {number} [options.x] - The window position of a panel that has none remembered.
   * @param {number} [options.y]
   * @param {boolean} [options.keepOthers=false] - `true`: the shown panels that are not pinned stay open. For a panel that opens beside the one it came from, as a section does.
   * @returns {boolean} Whether anything changed.
   * @throws {Error} For an id that is not registered.
   */
  open(key, options = {}) {
    const id = this.#registered(key);
    const { tab, dock, pin, x, y, keepOthers = false } = options ?? {};
    if (tab !== undefined && !isKey(tab)) fail(TypeError, 'the tab of a panel is a non-empty string.');
    if (dock !== undefined && !SHOWN.includes(dock)) fail(RangeError, `"${dock}" is not a dock a panel can open in.`);
    const state = this.#state;

    if (this.#where.has(id)) {
      const entry = state.panels[id];
      let changed = false;
      if (tab && entry.tab !== tab) { entry.tab = tab; changed = true; }
      if (typeof pin === 'boolean' && entry.pinned !== pin) { entry.pinned = pin; changed = true; }
      if (this.#focusOn(id)) changed = true;
      if (changed) this.#emit('open', [id]);
      return changed;
    }

    const closed = [];
    for (const shown of keepOthers ? [] : SHOWN) {
      for (const other of [...state.docks[shown]]) {
        if (state.panels[other].pinned) continue;
        this.#detach(other);
        closed.push(other);
      }
    }
    const saved = state.panels[id] ? normalizePanelState(state.panels[id]) : null;
    const target = this.#placeIn(saved && SHOWN.includes(saved.dock) ? saved.dock : (dock ?? this.#defaultDock));
    const entry = this.#revive(id, target);
    if (tab) entry.tab = tab;
    if (typeof pin === 'boolean') entry.pinned = pin;
    if (entry.x === undefined && finite(x) && finite(y)) {
      entry.x = x;
      entry.y = y;
    }
    this.#attach(id, target);
    this.#focusOn(id);
    this.#emit('open', [id, ...closed]);
    return true;
  }

  /**
   * Closes a panel and keeps what it remembers. The focus goes to the shown
   * panel that was opened last.
   * @param {string} key
   * @returns {boolean} Whether the panel was open.
   */
  close(key) {
    const id = this.#resolve(key);
    if (!this.#where.has(id)) return false;
    this.#detach(id);
    this.#emit('close', [id]);
    return true;
  }

  /**
   * Closes a panel and drops everything that is remembered for it: the next
   * time it opens as if for the first time. For a panel that ends, such as
   * one whose registration is taken back.
   * @param {string} key
   * @returns {boolean} Whether there was anything to forget.
   */
  forget(key) {
    const id = this.#resolve(key);
    const state = this.#state;
    const was = this.#where.has(id);
    if (!was && !Object.hasOwn(state.panels, id)) return false;
    if (was) this.#detach(id);
    delete state.panels[id];
    this.#emit('forget', [id]);
    return true;
  }

  /**
   * Places a panel in a place of the host's: the model keeps its tab and its
   * collapsed state, and nothing of its position or size. A panel that is
   * open elsewhere moves. No other panel closes.
   * @param {string} key
   * @param {{ tab?: string }} [options]
   * @returns {boolean} Whether anything changed.
   * @throws {Error} For an id that is not registered.
   */
  mount(key, options = {}) {
    const id = this.#registered(key);
    const tab = options?.tab;
    if (tab !== undefined && !isKey(tab)) fail(TypeError, 'the tab of a panel is a non-empty string.');
    const was = this.#where.get(id);
    if (was === 'external' && (!tab || this.#state.panels[id].tab === tab)) return false;
    const entry = this.#revive(id, 'external');
    if (tab) entry.tab = tab;
    if (was !== 'external') {
      if (was) this.#detach(id);
      this.#attach(id, 'external');
    }
    this.#emit('mount', [id]);
    return true;
  }

  // --- moving ----------------------------------------------------------------------

  /**
   * Moves an open panel to another dock, or within its dock.
   * A panel that enters a side dock with panels takes that dock's width; in
   * an empty side dock its own width becomes the dock's.
   *
   * @param {string} key
   * @param {'left' | 'right' | 'top' | 'bottom' | 'float'} dock
   * @param {object} [options]
   * @param {string} [options.before] - The panel it goes in front of. None, or one that is not in the dock: last.
   * @param {number} [options.x] - The window position, for `'float'`.
   * @param {number} [options.y]
   * @param {boolean} [options.pin] - Pins or unpins the panel: a panel the user placed is pinned.
   * @returns {boolean} Whether anything changed.
   */
  move(key, dock, options = {}) {
    if (!SHOWN.includes(dock)) fail(RangeError, `"${dock}" is not a dock a panel can be moved to.`);
    dock = this.#placeIn(dock);
    const id = this.#resolve(key);
    const from = this.#where.get(id);
    if (!from) return false;
    const { before, x, y, pin } = options ?? {};
    const state = this.#state;
    const entry = state.panels[id];
    const list = state.docks[dock];
    const anchor = isKey(before) ? this.#resolve(before) : null;
    let changed = false;

    const rest = list.filter((item) => item !== id);
    const at = anchor && anchor !== id && rest.includes(anchor) ? rest.indexOf(anchor) : rest.length;
    if (from !== dock || list.indexOf(id) !== at) {
      // The panel keeps its turn among the panels that were opened.
      const turn = this.#opened.indexOf(id);
      this.#detach(id, { keepFocus: true });
      this.#attach(id, dock, at);
      if (turn >= 0) {
        this.#opened.pop();
        this.#opened.splice(turn, 0, id);
      }
      changed = true;
    }
    if (dock === 'float' && finite(x) && finite(y) && (entry.x !== x || entry.y !== y)) {
      entry.x = x;
      entry.y = y;
      changed = true;
    }
    if (typeof pin === 'boolean' && entry.pinned !== pin) {
      entry.pinned = pin;
      changed = true;
    }
    if (this.#focusOn(id)) changed = true;
    if (changed) this.#emit('move', [id]);
    return changed;
  }

  /**
   * Moves a panel one step within its dock.
   * @param {string} key
   * @param {-1 | 1} delta - `-1`: earlier. `1`: later.
   * @returns {boolean} `false` at the end of the dock.
   */
  reorder(key, delta) {
    if (delta !== -1 && delta !== 1) fail(RangeError, 'reorder moves a panel by -1 or by 1.');
    const id = this.#resolve(key);
    const place = this.#where.get(id);
    if (!place) return false;
    const list = this.#state.docks[place];
    const from = list.indexOf(id);
    const to = from + delta;
    if (to < 0 || to >= list.length) return false;
    list[from] = list[to];
    list[to] = id;
    this.#emit('reorder', [id, list[from]]);
    return true;
  }

  // --- sizes -----------------------------------------------------------------------

  /**
   * Sets the width of a side dock, and so of every panel in it.
   * @param {'left' | 'right'} side
   * @param {number} width - Limited to 240 to 650.
   * @returns {boolean} `false` for a dock without panels, and for the width it has.
   */
  resizeSide(side, width) {
    if (!SIDES.includes(side)) fail(RangeError, `"${side}" is not a side dock.`);
    if (!finite(width)) fail(TypeError, 'the width of a dock is a number.');
    const state = this.#state;
    const list = state.docks[side];
    if (!list.length) return false;
    const next = clampPanelWidth(width);
    if (state.sideWidths[side] === next) return false;
    state.sideWidths[side] = next;
    for (const id of list) state.panels[id].width = next;
    this.#emit('resizeSide', [...list]);
    return true;
  }

  /**
   * Sets the height of a row, or lets it fit its content again.
   * @param {'top' | 'bottom'} row
   * @param {number | undefined | null} height - At least 96. `undefined` or `null`: fit the content.
   * @returns {boolean} Whether the height changed.
   */
  resizeRow(row, height) {
    if (!ROWS.includes(row)) fail(RangeError, `"${row}" is not a row.`);
    if (height != null && !finite(height)) fail(TypeError, 'the height of a row is a number.');
    const state = this.#state;
    const next = height == null ? undefined : Math.max(ROW_HEIGHT_MIN, Math.round(height));
    if (state.rowHeights[row] === next) return false;
    if (next === undefined) delete state.rowHeights[row];
    else state.rowHeights[row] = next;
    this.#emit('resizeRow', [...state.docks[row]]);
    return true;
  }

  /**
   * Sets the size of a floating panel.
   * @param {string} key
   * @param {object} size
   * @param {number} [size.width] - Limited to 240 to 650.
   * @param {number | null} [size.height] - `null`: as tall as the content.
   * @returns {boolean} Whether anything changed.
   */
  resizeWindow(key, size = {}) {
    const { width, height } = size ?? {};
    if (width !== undefined && !finite(width)) fail(TypeError, 'the width of a window is a number.');
    if (height != null && !(finite(height) && height > 0)) fail(TypeError, 'the height of a window is a number above 0, or null.');
    const id = this.#resolve(key);
    if (this.#where.get(id) !== 'float') return false;
    const entry = this.#state.panels[id];
    let changed = false;
    if (width !== undefined && entry.width !== clampPanelWidth(width)) {
      entry.width = clampPanelWidth(width);
      changed = true;
    }
    if (height === null && entry.height !== undefined) {
      delete entry.height;
      changed = true;
    } else if (finite(height) && entry.height !== Math.round(height)) {
      entry.height = Math.round(height);
      changed = true;
    }
    if (changed) this.#emit('resizeWindow', [id]);
    return changed;
  }

  /**
   * Sets the position of a floating panel: the position that was chosen, not
   * the one a small workspace limits it to.
   * @param {string} key
   * @param {number} x
   * @param {number} y
   * @returns {boolean} Whether the position changed.
   */
  moveWindow(key, x, y) {
    if (!finite(x) || !finite(y)) fail(TypeError, 'the position of a window is two numbers.');
    const id = this.#resolve(key);
    if (this.#where.get(id) !== 'float') return false;
    const entry = this.#state.panels[id];
    if (entry.x === x && entry.y === y) return false;
    entry.x = x;
    entry.y = y;
    this.#emit('moveWindow', [id]);
    return true;
  }

  // --- one panel ---------------------------------------------------------------------

  /**
   * Pins or unpins an open panel. A pinned panel stays when another one opens.
   * @param {string} key
   * @param {boolean} value
   * @returns {boolean} Whether it changed.
   */
  setPinned(key, value) {
    return this.#setFlag('setPinned', key, 'pinned', value);
  }

  /**
   * Collapses or expands an open panel.
   * @param {string} key
   * @param {boolean} value
   * @returns {boolean} Whether it changed.
   */
  setCollapsed(key, value) {
    if (typeof value !== 'boolean') fail(TypeError, 'setCollapsed takes true or false.');
    const id = this.#resolve(key);
    if (!this.#where.has(id)) return false;
    const entry = this.#state.panels[id];
    if ((entry.collapsed === true) === value) return false;
    if (value) entry.collapsed = true;
    else delete entry.collapsed;
    this.#emit('setCollapsed', [id]);
    return true;
  }

  /**
   * Records the tab an open panel shows.
   * @param {string} key
   * @param {string} tab
   * @returns {boolean} Whether it changed.
   */
  setTab(key, tab) {
    if (!isKey(tab)) fail(TypeError, 'the tab of a panel is a non-empty string.');
    const id = this.#resolve(key);
    if (!this.#where.has(id)) return false;
    const entry = this.#state.panels[id];
    if (entry.tab === tab) return false;
    entry.tab = tab;
    this.#emit('setTab', [id]);
    return true;
  }

  /**
   * Gives a shown panel the focus; a floating panel also comes to the front.
   * @param {string | null} key - `null` takes the focus from every panel.
   * @returns {boolean} Whether anything changed.
   */
  setFocus(key) {
    if (key === null) {
      if (this.#state.focus === null) return false;
      this.#state.focus = null;
      this.#emit('setFocus', []);
      return true;
    }
    const id = this.#resolve(key);
    if (!this.#focusOn(id)) return false;
    this.#emit('setFocus', [id]);
    return true;
  }

  /**
   * Says who has the corner a row shares with a side dock.
   * @param {'top' | 'bottom'} row
   * @param {'left' | 'right'} side
   * @param {boolean} across - `true`: the row runs across the corner. `false`: the side dock has it.
   * @returns {boolean} Whether it changed.
   */
  setRowEnd(row, side, across) {
    if (!ROWS.includes(row)) fail(RangeError, `"${row}" is not a row.`);
    if (!SIDES.includes(side)) fail(RangeError, `"${side}" is not a side dock.`);
    if (typeof across !== 'boolean') fail(TypeError, 'setRowEnd takes true or false.');
    const ends = this.#state.rowEnds[row];
    if (ends[side] === across) return false;
    ends[side] = across;
    this.#emit('setRowEnd', []);
    return true;
  }

  // --- the whole arrangement -----------------------------------------------------------

  /**
   * Shows a set of panels in their places in one step, and remembers the
   * arrangement from before for `undo()`.
   *
   * Every shown panel closes and keeps what it remembers; the panels named
   * open in the order given. With more than one panel, each is pinned unless
   * it says otherwise. The focus goes to the last. A panel whose id is not
   * registered, or that a host placed, is skipped. A snapshot (an object with
   * `docks`) is taken as the whole state instead.
   *
   * @param {ArrangementSpec | Arrangement} arrangement
   * @param {object} [options]
   * @param {boolean} [options.forget=false] - Also forgets what closed panels remember, the row heights and the row ends: the default positions and widths.
   * @returns {true}
   */
  apply(arrangement, { forget = false } = {}) {
    if (!isRecord(arrangement)) fail(TypeError, 'apply takes an arrangement.');
    const whole = arrangement.version === ARRANGEMENT_VERSION || isRecord(arrangement.docks);
    if (!whole) checkArrangementPanels(arrangement.panels);
    const before = this.snapshot();
    const was = this.openKeys();
    if (whole) this.#load(arrangement);
    else this.#arrange(arrangement, forget);
    this.#previous = before;
    this.#emit('apply', [...new Set([...was, ...this.openKeys()])]);
    return true;
  }

  /**
   * Returns to the arrangement from before the last `apply()`. One level.
   * @returns {boolean} `false` when there is nothing to return to.
   */
  undo() {
    const before = this.#previous;
    if (!before) return false;
    this.#previous = null;
    const was = this.openKeys();
    this.#load(before);
    this.#emit('undo', [...new Set([...was, ...this.openKeys()])]);
    return true;
  }

  /** Forgets the arrangement `undo()` would return to: for a new document. */
  clearUndo() {
    this.#previous = null;
  }

  /**
   * A copy of the state that is safe to serialise.
   * @returns {Arrangement}
   */
  snapshot() {
    return { ...clone(this.#extra), ...clone(this.#state) };
  }

  /**
   * Replaces the state with a saved one, and leaves `undo()` as it is.
   *
   * Reads the shape of this version, the shape the mockup wrote (`panels` as
   * a list), and the shape of 0.12 (`panels` as a record, with `dockOrder`).
   * Earlier ids are read through the aliases (`PANEL_ID_ALIASES`): a 0.12
   * panel id such as `helios-ui-mappers` restores the panel it became, and
   * one that is a tab now (`helios-ui-selection`) opens at that tab
   * (`PANEL_TAB_ALIASES`). A 0.12 corner dock is the side dock of its side.
   * Open panels whose id is not registered go to `pending`. Top-level fields
   * this build does not know are kept and written again by `snapshot()`.
   *
   * @param {unknown} snapshot
   * @returns {boolean} `false` for a value that is not an object: nothing changes.
   */
  restore(snapshot) {
    if (!isRecord(snapshot)) return false;
    const was = this.openKeys();
    this.#load(snapshot);
    this.#emit('restore', [...new Set([...was, ...this.openKeys()])]);
    return true;
  }

  /**
   * Opens the pending panels whose id is registered by now, each with the
   * state it was saved with. Call it when the panel registry changed.
   * @returns {string[]} The panels that opened.
   */
  adoptPending() {
    const state = this.#state;
    const adopted = [];
    const rest = [];
    for (const raw of state.pending) {
      const id = isKey(raw?.key) ? this.#resolve(raw.key) : null;
      // A second earlier id of a panel that one of these opened (Selection after Inspector): a panel is in one place.
      if (id && adopted.includes(id)) continue;
      if (!id || !this.#known(id) || this.#where.has(id)) {
        rest.push(raw);
        continue;
      }
      const saved = normalizePanelState(raw);
      if (saved.tab == null) {
        const tab = this.#tabOfAlias(raw.key);
        if (tab) saved.tab = tab;
      }
      const place = this.#placeIn(ARRANGEMENT_DOCKS.includes(saved.dock) ? saved.dock : this.#defaultDock);
      state.panels[id] = this.#complete(saved, id, place);
      this.#attach(id, place);
      adopted.push(id);
    }
    if (!adopted.length) return adopted;
    state.pending = rest;
    if (state.focus === null) state.focus = this.#opened.at(-1) ?? null;
    this.#emit('adopt', adopted);
    return adopted;
  }

  // --- inside ------------------------------------------------------------------------

  // The place a panel takes that is to stand in `place`: without docks, a side dock or a row is a window.
  #placeIn(place) {
    return this.#framed || place === 'float' || place === 'external' ? place : 'float';
  }

  #emit(operation, keys) {
    const change = { operation, keys, state: this.#state };
    for (const listener of [...this.#listeners]) listener(change);
  }

  #known(id) {
    if (this.#allows && this.#allows(id) === false) return false;
    return !this.#panels || resolvePanel(this.#panels, id) !== null;
  }

  #resolve(key) {
    if (!isKey(key)) fail(TypeError, 'a panel is named by its id, a non-empty string.');
    if (!this.#panels || this.#known(key)) return key;
    const alias = this.#aliases[key];
    return isKey(alias) && this.#known(alias) ? alias : key;
  }

  // The tab an earlier name stands for (`PANEL_TAB_ALIASES`), when the name resolves to another id here.
  #tabOfAlias(key) {
    if (!isKey(key) || !Object.hasOwn(PANEL_TAB_ALIASES, key) || this.#resolve(key) === key) return null;
    return PANEL_TAB_ALIASES[key];
  }

  #registered(key) {
    const id = this.#resolve(key);
    if (!this.#known(id)) fail(Error, `no panel "${key}" is registered.`);
    return id;
  }

  // The width a panel has before anybody chose one.
  #ownWidth(id) {
    const width = this.#panels ? resolvePanel(this.#panels, id)?.spec?.width : undefined;
    return clampPanelWidth(finite(width) ? width : PANEL_DEFAULT_WIDTH);
  }

  // A whole panel state from the fields that were saved.
  #complete(saved, id, place) {
    const entry = {
      key: id,
      tab: saved.tab ?? null,
      dock: place,
      pinned: saved.pinned === true,
      width: saved.width ?? this.#ownWidth(id),
    };
    if (saved.x !== undefined) {
      entry.x = saved.x;
      entry.y = saved.y;
    }
    if (saved.height != null) entry.height = saved.height;
    if (saved.collapsed) entry.collapsed = true;
    return entry;
  }

  // The whole state of a panel that is about to be placed, from what is remembered for it.
  #revive(id, place) {
    const saved = this.#state.panels[id];
    const entry = this.#complete(saved ? normalizePanelState(saved) : {}, id, place);
    this.#state.panels[id] = entry;
    return entry;
  }

  // Takes an open panel out of its place. Its state stays.
  #detach(id, { keepFocus = false } = {}) {
    const state = this.#state;
    const place = this.#where.get(id);
    if (!place) return;
    const list = state.docks[place];
    list.splice(list.indexOf(id), 1);
    this.#where.delete(id);
    if (SIDES.includes(place) && !list.length) delete state.sideWidths[place];
    const at = this.#opened.indexOf(id);
    if (at >= 0) this.#opened.splice(at, 1);
    if (!keepFocus && state.focus === id) state.focus = this.#opened.at(-1) ?? null;
  }

  // Puts a panel that is in no place into one.
  #attach(id, place, at = Infinity) {
    const state = this.#state;
    const list = state.docks[place];
    const entry = state.panels[id];
    if (SIDES.includes(place)) {
      // The panels of one side dock have one width.
      if (list.length) entry.width = state.sideWidths[place] ?? state.panels[list[0]].width;
      state.sideWidths[place] = entry.width;
    }
    list.splice(Math.min(at, list.length), 0, id);
    entry.dock = place;
    this.#where.set(id, place);
    if (place !== 'external') this.#opened.push(id);
  }

  // Gives a shown panel the focus, and brings a window to the front.
  #focusOn(id) {
    const state = this.#state;
    const place = this.#where.get(id);
    if (!place || place === 'external') return false;
    let changed = false;
    if (state.focus !== id) {
      state.focus = id;
      changed = true;
    }
    if (place === 'float') {
      const list = state.docks.float;
      if (list.at(-1) !== id) {
        list.splice(list.indexOf(id), 1);
        list.push(id);
        changed = true;
      }
    }
    return changed;
  }

  #setFlag(operation, key, field, value) {
    if (typeof value !== 'boolean') fail(TypeError, `${operation} takes true or false.`);
    const id = this.#resolve(key);
    if (!this.#where.has(id)) return false;
    const entry = this.#state.panels[id];
    if (entry[field] === value) return false;
    entry[field] = value;
    this.#emit(operation, [id]);
    return true;
  }

  // Shows the panels of a specification. The specification was checked.
  #arrange(spec, forget) {
    const state = this.#state;
    for (const place of SHOWN) {
      for (const id of [...state.docks[place]]) this.#detach(id);
    }
    if (forget) {
      for (const id of Object.keys(state.panels)) {
        if (!this.#where.has(id)) delete state.panels[id];
      }
      state.pending = [];
      state.rowHeights = {};
      state.rowEnds = readRowEnds(null);
    }
    if (isRecord(spec.rowHeights)) state.rowHeights = readRowHeights(spec.rowHeights);
    if (isRecord(spec.rowEnds)) state.rowEnds = readRowEnds(spec.rowEnds);

    const wanted = [];
    for (const item of spec.panels) {
      const id = this.#resolve(item.key);
      if (!this.#known(id) || this.#where.has(id) || wanted.some((other) => other.id === id)) continue;
      wanted.push({ id, item });
    }
    for (const { id, item } of wanted) {
      const place = this.#placeIn(item.dock);
      const entry = this.#revive(id, place);
      if (finite(item.width) && item.width > 0) entry.width = clampPanelWidth(item.width);
      if (item.tab) entry.tab = item.tab;
      if (finite(item.x) && finite(item.y)) {
        entry.x = item.x;
        entry.y = item.y;
      }
      entry.pinned = typeof item.pinned === 'boolean' ? item.pinned : wanted.length > 1;
      this.#attach(id, place);
    }
    state.focus = wanted.at(-1)?.id ?? null;
  }

  // Replaces the state with what a saved object describes, in any of the three shapes.
  #load(source) {
    const next = emptyState();
    const where = new Map();
    const opened = [];
    const remembered = new Map();   // id to the saved fields, for every panel the source knows
    const open = [];                // [id, place, raw] in the order they are shown
    let widths = {};
    let known;

    const remember = (key, raw) => {
      if (!isKey(key) || !isRecord(raw)) return null;
      const id = this.#resolve(key);
      remembered.set(id, { saved: normalizePanelState(raw), raw, key });
      return id;
    };

    if (source.version === ARRANGEMENT_VERSION || isRecord(source.docks)) {
      known = V2_FIELDS;
      if (isRecord(source.panels)) {
        for (const [key, raw] of Object.entries(source.panels)) remember(key, raw);
      }
      for (const place of ARRANGEMENT_DOCKS) {
        const list = Array.isArray(source.docks?.[place]) ? source.docks[place] : [];
        for (const key of list) {
          if (!isKey(key)) continue;
          const id = this.#resolve(key);
          open.push([id, place, remembered.get(id)?.raw ?? { key }]);
        }
      }
      if (Array.isArray(source.pending)) {
        for (const raw of source.pending) {
          if (!isRecord(raw) || !isKey(raw.key)) continue;
          const id = this.#resolve(raw.key);
          const saved = normalizePanelState(raw);
          // A pending panel takes its place again once its id is registered.
          if (this.#known(id)) {
            if (!remembered.has(id)) remembered.set(id, { saved, raw, key: raw.key });
            open.push([id, ARRANGEMENT_DOCKS.includes(saved.dock) ? saved.dock : this.#defaultDock, raw]);
          } else next.pending.push(clone(raw));
        }
      }
      if (isRecord(source.sideWidths)) widths = source.sideWidths;
      next.rowHeights = readRowHeights(source.rowHeights);
    } else if (Array.isArray(source.panels)) {
      // The mockup: open panels as a list in the order of the page, closed ones in `placements`.
      known = MOCKUP_FIELDS;
      for (const raw of Array.isArray(source.placements) ? source.placements : []) remember(raw?.key, raw);
      for (const raw of source.panels) {
        const id = remember(raw?.key, raw);
        if (!id) continue;
        const place = SHOWN.includes(raw.dock) ? raw.dock : 'right';
        open.push([id, place, raw]);
      }
      next.rowHeights = readRowHeights(source.rowHeights, source.bottomHeight);
    } else if (isRecord(source.panels)) {
      // 0.12: every panel is open, each says its dock mode, and `dockOrder` orders the side docks.
      known = LEGACY_FIELDS;
      const placed = new Map();
      for (const [key, raw] of Object.entries(source.panels)) {
        // Two 0.12 panels that are one panel now (Selection and Inspector): the first one is kept.
        if (isKey(key) && remembered.has(this.#resolve(key))) continue;
        // A 0.12 panel never closed to make room for another: it is pinned. A 0.12 panel that is a tab now
        // (Selection, Inspector, Debug) opens at that tab.
        const tab = isRecord(raw) && raw.tab === undefined ? this.#tabOfAlias(key) : null;
        const id = remember(key, isRecord(raw) ? { ...raw, key, pinned: true, ...(tab ? { tab } : {}) } : raw);
        if (id) placed.set(id, legacyPlace(raw.dock));
      }
      const listed = new Set();
      for (const side of SIDES) {
        const order = Array.isArray(source.dockOrder?.[side]) ? source.dockOrder[side] : [];
        for (const key of order) {
          if (!isKey(key)) continue;
          const id = this.#resolve(key);
          if (placed.get(id) !== side || listed.has(id)) continue;
          listed.add(id);
          open.push([id, side, remembered.get(id).raw]);
        }
      }
      for (const [id, place] of placed) {
        if (!listed.has(id)) open.push([id, place, remembered.get(id).raw]);
      }
    } else {
      known = V2_FIELDS;
    }

    for (const [id, saidPlace, raw] of open) {
      if (where.has(id)) continue;   // a panel is in one place
      if (!this.#known(id)) {
        if (!next.pending.some((item) => item.key === raw.key)) next.pending.push({ ...clone(raw), key: raw.key ?? id, dock: saidPlace });
        remembered.delete(id);
        continue;
      }
      const place = this.#placeIn(saidPlace);
      next.docks[place].push(id);
      where.set(id, place);
      if (place !== 'external') opened.push(id);
    }
    for (const [id, { saved, raw }] of remembered) {
      const place = where.get(id);
      if (place) next.panels[id] = this.#complete(saved, id, place);
      // A closed panel keeps what was saved for it, whether or not its id is registered here.
      else if (this.#known(id)) next.panels[id] = this.#complete(saved, id, ARRANGEMENT_DOCKS.includes(saved.dock) ? saved.dock : this.#defaultDock);
      else next.panels[id] = clone(raw);
    }
    for (const [id, place] of where) {
      if (!next.panels[id]) next.panels[id] = this.#complete({}, id, place);
    }
    for (const side of SIDES) {
      const list = next.docks[side];
      if (!list.length) continue;
      const width = finite(widths[side]) ? clampPanelWidth(widths[side]) : next.panels[list[0]].width;
      next.sideWidths[side] = width;
      for (const id of list) next.panels[id].width = width;
    }
    next.rowEnds = readRowEnds(source.rowEnds);
    const focus = isKey(source.focus) ? this.#resolve(source.focus) : null;
    next.focus = focus && where.has(focus) && where.get(focus) !== 'external' ? focus : (opened.at(-1) ?? null);

    const extra = {};
    for (const [name, value] of Object.entries(source)) {
      if (!known.includes(name)) extra[name] = clone(value);
    }
    this.#state = next;
    this.#where = where;
    this.#opened = opened;
    this.#extra = extra;
  }
}
