/**
 * Shows the panels of an arrangement in the docks, the rows, the windows and
 * the sheet of a workspace.
 *
 * Specification: docs/ui/spec/07_docks_and_arrangement.md, sections 1, 6, 11
 * and 12, and docs/ui/spec/05_panels.md, section 8.
 */
import { createElement } from '../../core/HeliosElement.js';
import { resolvePanel } from '../../core/panelSpec.js';
import { activeElementOf } from '../../core/focus.js';
import { clearExplicit, isExplicit, setInternal } from '../../core/properties.js';
import { HeliosPanel } from '../surfaces/HeliosPanel.js';
import { HeliosWindow } from '../windows/HeliosWindow.js';
import { DockDrag } from './DockDrag.js';

const SIDES = Object.freeze(['left', 'right']);
const ROWS = Object.freeze(['top', 'bottom']);

const sameNumber = (a, b) => (a ?? null) === (b ?? null);

/**
 * The link between an `ArrangementModel` and the page. The model says which
 * panels are open and where; the presenter keeps one panel element for each
 * open panel and puts it in the dock, the row, the window or the sheet the
 * model names. What the user does to a panel or a window (close, pin, choose
 * a tab, collapse, move, resize, press) is written to the model, and the page
 * follows the model.
 *
 * After a change of the model only what differs is touched: a panel element
 * is created once and moved, never built again, and a dock whose panels are
 * the same and in the same order is left alone.
 *
 * With docks, the user drags a panel by its header from one place to
 * another (`DockDrag`): the panel is lifted into a window without a change of
 * the model, and the drop is one change.
 *
 * In the phone layout every panel is in the sheet, and the sheet shows the
 * focused one. The model is not changed by the layout. Without docks (a
 * workspace without a frame) every panel that is not placed by the host is
 * shown in a window.
 *
 * @public
 * @example
 * const presenter = new PanelPresenter({ host: workspace, model, docks: { left, right, top, bottom }, ends, sheet });
 * model.open('scene');
 * presenter.panel('scene');   // the HeliosPanel element
 */
export class PanelPresenter {
  #host;
  #model;
  #docks;
  #ends;
  #sheet;
  #panelClass;
  #windowClass;
  #create;
  #focusLost;
  #area;
  #drag = null;
  #arrangeable = true;
  #own = new WeakMap();   // panel element → the header buttons it has by itself: { closable, pinnable, arrangeable }
  #plain = new WeakMap(); // panel element → the look it had before a place of the host's gave it another
  #panels = new Map();    // key → panel element
  #windows = new Map();   // key → the window the panel floats in
  #targets = new Map();   // key → the element of the host a mounted panel is in
  #outside = new Map();   // an element with mounted panels that is not inside the host → what ends listening to it
  #phone = false;
  #applying = false;
  #destroyed = false;
  #stopModel = null;
  #events = new AbortController();
  #sizes = null;
  #frame = 0;
  #widths = { left: -1, right: -1 };
  #measureListeners = new Set();

  /**
   * @param {object} options
   * @param {HTMLElement} options.host - The workspace element: where the events of panels and windows arrive, and where the frame attributes are written.
   * @param {import('./ArrangementModel.js').ArrangementModel} options.model
   * @param {{ left: HTMLElement, right: HTMLElement, top: HTMLElement, bottom: HTMLElement } | null} [options.docks] - The two side docks and the two rows. `null`: a workspace without a frame.
   * @param {{ top: HTMLElement, bottom: HTMLElement } | null} [options.ends] - The row ends elements, which lie over the rows.
   * @param {HTMLElement | null} [options.sheet] - The sheet of the phone layout.
   * @param {Function} [options.panelClass] - The class of the panel elements. Default: `HeliosPanel`.
   * @param {Function} [options.windowClass] - The class of the windows. Default: `HeliosWindow`.
   * @param {(key: string) => (HTMLElement | null | undefined)} [options.create] - Gives the panel element for a key, for a shell that makes some panels itself: an element it keeps, with the heading and the header buttons it wants. Nothing returned: the presenter makes the element. Called when a panel that has no element opens.
   * @param {boolean} [options.arrangeable=true] - `false`: the user cannot move or resize the windows, or drag a panel. Also a property.
   * @param {HTMLElement | null} [options.area] - The canvas area: what is between the rows. A dragged panel docks near its edges. Default: `host`.
   * @param {boolean} [options.drag=true] - `false`: panels are not dragged between docks; a window still moves by itself.
   * @param {(key: string) => boolean} [options.focusLost] - Called when a panel that held keyboard focus closed and no other panel is focused: gives focus to what opened the panel (the button of the navigation rail) and returns whether it did.
   */
  constructor({ host, model, docks = null, ends = null, sheet = null, panelClass = HeliosPanel, windowClass = HeliosWindow, create = null, arrangeable = true, area = null, drag = true, focusLost = null }) {
    this.#host = host;
    this.#model = model;
    this.#docks = docks;
    this.#ends = ends;
    this.#sheet = sheet;
    this.#panelClass = panelClass;
    this.#windowClass = windowClass;
    this.#create = typeof create === 'function' ? create : null;
    this.#focusLost = typeof focusLost === 'function' ? focusLost : null;
    this.#arrangeable = arrangeable !== false;
    this.#area = area ?? host;
    this.#listen();
    if (docks) {
      const view = host.ownerDocument.defaultView;
      this.#sizes = new view.ResizeObserver(() => this.#measureSoon());
      for (const element of [host, docks.left, docks.right, docks.bottom]) this.#sizes.observe(element);
    }
    this.#stopModel = model.subscribe((change) => this.#sync(change));
    // After the presenter in the list of the model: the page is up to date when the drag hears of a change.
    if (docks && drag !== false) this.#drag = new DockDrag({ host, presenter: this, area: this.#area, docks });
    this.#sync(null);
  }

  /** The arrangement the presenter shows. @returns {import('./ArrangementModel.js').ArrangementModel} */
  get model() {
    return this.#model;
  }

  /** Whether the user can move and resize the windows. @type {boolean} */
  get arrangeable() {
    return this.#arrangeable;
  }

  set arrangeable(value) {
    const next = value !== false;
    if (next === this.#arrangeable) return;
    this.#drag?.cancel();
    this.#arrangeable = next;
    this.#sync(null);
  }

  /** The drag of panels between the docks, or `null` for a presenter without docks. @returns {DockDrag | null} */
  get drag() {
    return this.#drag;
  }

  /**
   * The element of an open panel.
   * @param {string} key - A panel id, or an earlier id of it.
   * @returns {HeliosPanel | undefined}
   */
  panel(key) {
    return this.#panels.get(this.#model.resolveKey(key));
  }

  /** The elements of the open panels, by id. @returns {Map<string, HeliosPanel>} A copy. */
  get panels() {
    return new Map(this.#panels);
  }

  /**
   * Tells the presenter the layout mode. In the phone layout the panels are in the sheet.
   * @param {'desktop' | 'phone'} mode
   */
  setLayout(mode) {
    const phone = mode === 'phone';
    if (phone === this.#phone) return;
    this.#drag?.cancel();
    this.#phone = phone;
    this.#sync(null);
  }

  /**
   * The panel a press on `target` would drag: a panel of the presenter that
   * the user may move, pressed on its header and not on a button or a tab.
   * @param {EventTarget | null} target
   * @returns {HeliosPanel | null}
   */
  panelToDrag(target) {
    if (this.#phone || !target?.closest) return null;
    for (let node = target; node && node !== this.#host; node = node.parentElement) {
      const key = node.panelId;
      if (!key || this.#panels.get(key) !== node) continue;
      if (!node.movable || this.#model.dockOf(key) === 'external') return null;
      return node.headerElement?.canDragFrom(target) ? node : null;
    }
    return null;
  }

  /**
   * Shows an open panel in a window without a change of the model: what a
   * drag does when it lifts a panel out of its dock. A panel that floats
   * keeps its window. `refresh()`, or the next change of the model, puts the
   * panel where the model has it.
   * @param {string} key
   * @param {{ x: number, y: number }} at - Where the window is shown, from the top left corner of the workspace.
   * @returns {HeliosWindow | null} The window, or `null` when the panel is not open.
   */
  lift(key, { x, y }) {
    const id = this.#model.resolveKey(key);
    const panel = this.#panels.get(id);
    const state = this.#model.panel(id);
    if (!panel || !state || this.#destroyed) return null;
    const floating = this.#windows.get(id);
    if (floating?.isConnected && floating.panel === panel) return floating;
    // What the panel says while it changes its place is not something the user did.
    this.#applying = true;
    try {
      const manager = this.#windowClass.managerFor(this.#host);
      const made = manager.open(panel, {
        x,
        y,
        width: state.width,
        height: state.height ?? null,
        windowClass: this.#windowClass,
        props: { movable: true, resizable: false },
      });
      this.#windows.set(id, made);
      return made;
    } finally {
      this.#applying = false;
    }
  }

  /**
   * Where a row would lie for a height, by the corners its side docks have:
   * a side dock that has the corner and reaches the row takes its width off
   * that end.
   * @param {'top' | 'bottom'} row
   * @param {number} height - The height of the row, in pixels.
   * @returns {{ left: number, right: number, width: number }} In pixels of the viewport.
   */
  rowBounds(row, height) {
    const area = this.#area.getBoundingClientRect();
    const frame = this.#docks;
    if (!frame) return { left: area.left, right: area.right, width: area.width };
    const rowTop = this.#host.getBoundingClientRect().bottom - height;
    const { rowEnds } = this.#model.state;
    const inset = (side) => {
      if (rowEnds[row][side] !== false) return 0;
      const box = frame[side].getBoundingClientRect();
      if (!(box.width > 0)) return 0;
      return row === 'top' || box.bottom > rowTop + 0.5 ? box.width : 0;
    };
    const left = area.left + inset('left');
    const right = area.right - inset('right');
    return { left, right, width: right - left };
  }

  /**
   * Shows a panel in an element of the host's own layout. The panel is then
   * at the place `external`: it has no close, pin or arrange button unless
   * `actions` asks for them, and it never moves to the sheet. The model keeps
   * its tab and whether it is collapsed, and nothing of its position or size.
   * @param {string} key
   * @param {Element} container
   * @param {object} [options]
   * @param {string} [options.tab] - The tab to show. Default: the tab the panel had, else its first.
   * @param {string} [options.section] - Mounts one section of the panel as a panel of its own: `'legends'` of `mapping`.
   * @param {Array<'close' | 'pin' | 'arrange'>} [options.actions] - The header buttons the panel keeps. Default: none.
   * @param {boolean} [options.collapsible=true] - Whether the header collapses the panel.
   * @param {boolean} [options.collapsed] - Whether a panel that has no state yet starts collapsed. A panel that was shown before is as it was left.
   * @param {string} [options.heading] - The text of the header. Default: the name of the panel.
   * @param {boolean | 'full' | 'tabs' | 'none'} [options.header=true] - `false` or `'none'` mounts the body alone, for a host that draws its own header; `'tabs'` leaves the tabs.
   * @param {number | string} [options.width='100%'] - The width of the panel: a number of pixels, or a CSS length.
   * @param {'solid' | 'glass' | 'auto'} [options.material='solid'] - Outside the canvas a panel has nothing behind it to blur.
   * @returns {HeliosPanel} The panel element.
   * @throws {RangeError} For a section the panel does not have.
   */
  mount(key, container, options = {}) {
    const { tab, section, actions = [], collapsible = true, collapsed, heading, header = true, width = '100%', material = 'solid' } = options ?? {};
    if (!(container instanceof this.#host.ownerDocument.defaultView.Element)) {
      throw new TypeError('Helios UI: a panel is mounted in an element.');
    }
    let id = this.#model.resolveKey(key);
    if (section !== undefined && section !== null && section !== '') {
      const found = resolvePanel(this.#model.panels, section);
      if (!found?.section || found.spec.id !== id) {
        throw new RangeError(`Helios UI: the panel "${id}" has no section "${section}".`);
      }
      // A section that stands apart is a panel under its own id.
      id = found.section;
    }
    const before = this.#targets.get(id);
    const look = {
      collapsible: collapsible !== false,
      heading: typeof heading === 'string' && heading ? heading : undefined,
      header: header === false ? 'none' : header === true ? 'full' : header,
      width: typeof width === 'number' ? `${width}px` : String(width ?? ''),
      material,
    };
    // A panel that was never shown starts as the host asks; one that was is as it was left.
    const fresh = !this.#model.panel(id);
    this.#targets.set(id, { container, actions: new Set(actions), look });
    if (before && before.container !== container) this.#forget(before.container);
    // What the user does in a panel outside the host reaches the model too.
    if (!this.#host.contains(container) && !this.#outside.has(container)) {
      const listening = new AbortController();
      this.#outside.set(container, listening);
      this.#listen(container, listening.signal);
    }
    // The model says where the panel is; when it was external already, the page is brought up to date here.
    if (!this.#model.mount(id, { tab })) this.#sync(null);
    if (fresh && collapsed !== undefined) this.#model.setCollapsed(id, Boolean(collapsed));
    return this.#panels.get(id);
  }

  /**
   * Takes a mounted panel away. Its tab is kept for the next time.
   * @param {string} key
   * @returns {boolean} Whether a panel was mounted.
   */
  unmount(key) {
    const id = this.#model.resolveKey(key);
    if (!this.#targets.has(id)) return false;
    // Closing it in the model takes the panel out of the page and forgets its place.
    if (this.#model.dockOf(id) === 'external') this.#model.close(id);
    else this.#release(id);
    return true;
  }

  /**
   * Opens a section of a panel as a panel of its own, pinned, and leaves the
   * other panels open. A section without a remembered place opens in the side
   * dock opposite its owner: the right dock for an owner in the left one,
   * else the left dock.
   * @param {string} id - A section id of a registered panel.
   * @returns {boolean} `false` for an id that is not a section.
   */
  detachSection(id) {
    const model = this.#model;
    const found = resolvePanel(model.panels, id);
    if (!found?.section) return false;
    const dock = model.dockOf(found.spec.id) === 'left' ? 'right' : 'left';
    model.open(found.section, { dock, pin: true, keepOthers: true });
    return true;
  }

  /**
   * The elements of the host that hold mounted panels.
   * @returns {Element[]}
   */
  get containers() {
    return [...new Set([...this.#targets.values()].map((target) => target.container))];
  }

  /**
   * Brings an open panel into view at the next frame, in the dock or the row
   * it is in. The presenter does so by itself for a panel that is opened.
   * @param {string} key
   */
  reveal(key) {
    this.#revealSoon(this.#model.resolveKey(key));
  }

  /**
   * Calls `listener` after the presenter measured the frame: at most once per
   * frame, after a size of a dock, of the bottom row or of the workspace changed.
   * @param {() => void} listener
   * @returns {() => void} Stops the calls.
   */
  onMeasure(listener) {
    this.#measureListeners.add(listener);
    return () => this.#measureListeners.delete(listener);
  }

  /** Brings the page up to date with the model now. It does so by itself after each change of the model. */
  refresh() {
    this.#sync(null);
  }

  /** Ends the presenter: the panel elements leave the page, and nothing is listened to any more. */
  destroy() {
    if (this.#destroyed) return;
    this.#destroyed = true;
    this.#drag?.cancel();
    this.#drag?.destroy();
    this.#drag = null;
    this.#stopModel?.();
    this.#events.abort();
    for (const listening of this.#outside.values()) listening.abort();
    this.#outside.clear();
    this.#sizes?.disconnect();
    if (this.#frame) this.#host.ownerDocument.defaultView.cancelAnimationFrame(this.#frame);
    for (const panel of this.#panels.values()) panel.remove();
    this.#panels.clear();
    this.#windows.clear();
    this.#targets.clear();
    this.#measureListeners.clear();
  }

  // --- from the page to the model --------------------------------------------

  // The place of the host's a panel was mounted in is not its place any more.
  #release(key) {
    const target = this.#targets.get(key);
    if (!target) return;
    this.#targets.delete(key);
    this.#forget(target.container);
  }

  // Stops listening to an element outside the host once no panel is mounted in it.
  #forget(container) {
    for (const target of this.#targets.values()) if (target.container === container) return;
    this.#outside.get(container)?.abort();
    this.#outside.delete(container);
  }

  #listen(root = this.#host, signal = this.#events.signal) {
    const model = this.#model;
    const on = (type, handler) => root.addEventListener(type, (event) => {
      if (this.#applying) return;
      handler(event);
    }, { signal });
    // The key of a panel of this presenter, or null for any other element.
    const keyOf = (element) => {
      const key = element?.panelId;
      return key && this.#panels.get(key) === element ? key : null;
    };
    const keyOfWindow = (element) => {
      for (const [key, made] of this.#windows) if (made === element) return key;
      return null;
    };
    on('helios-close', (event) => {
      const key = keyOf(event.target);
      // A panel that left the page for good says so too; the model knows already.
      if (key && event.detail?.reason !== 'removed') model.close(key);
    });
    on('helios-pin-change', (event) => {
      const key = keyOf(event.target);
      if (key) model.setPinned(key, Boolean(event.detail?.pinned));
    });
    on('helios-tab-change', (event) => {
      const key = keyOf(event.target);
      const tab = event.detail?.tab;
      if (key && typeof tab === 'string' && tab) model.setTab(key, tab);
    });
    on('helios-collapse-change', (event) => {
      const key = keyOf(event.target);
      if (key) model.setCollapsed(key, Boolean(event.detail?.collapsed));
    });
    on('helios-section-detach', (event) => {
      // From a group inside a panel of this presenter.
      const section = event.detail?.section;
      if (typeof section === 'string' && section && keyOf(event.target.closest?.('.helios-panel'))) this.detachSection(section);
    });
    on('helios-panel-focus', (event) => {
      const key = keyOf(event.target);
      if (key) model.setFocus(key);
    });
    on('helios-window-move', (event) => {
      const key = keyOfWindow(event.target);
      if (key) model.moveWindow(key, event.detail.x, event.detail.y);
    });
    on('helios-window-resize', (event) => {
      const key = keyOfWindow(event.target);
      if (key) model.resizeWindow(key, { width: event.detail.width, height: event.detail.height });
    });
    on('helios-window-front', (event) => {
      const key = keyOfWindow(event.target);
      if (key) model.setFocus(key);
    });
  }

  // --- from the model to the page --------------------------------------------

  #sync(change) {
    if (this.#destroyed) return;
    this.#applying = true;
    let lost = null;
    try {
      lost = this.#place();
      this.#syncFrame();
    } finally {
      this.#applying = false;
    }
    if (lost) this.#giveFocus(lost, change?.operation === 'open');
    if (change?.operation === 'open' && change.keys.length) this.#revealSoon(change.keys[0]);
  }

  #place() {
    const model = this.#model;
    const { docks, panels: states, focus } = model.state;
    const frame = this.#docks;
    const sheet = this.#sheet;
    const phone = this.#phone && Boolean(sheet);

    // A panel that closed leaves the page; the window it floated in closes when its panel is gone. Keyboard focus
    // inside it would fall to the page: it is given on below.
    const active = activeElementOf(this.#host);
    let lost = null;
    for (const key of [...this.#panels.keys()]) {
      if (model.isOpen(key)) continue;
      if (!lost && active && this.#panels.get(key).contains(active)) lost = key;
      this.#withdraw(key);
    }
    // A mounted panel that was closed, or that the arrangement placed in a dock, gave up its place in the host's layout.
    for (const key of [...this.#targets.keys()]) {
      if (model.dockOf(key) !== 'external') this.#release(key);
    }

    // Outside the phone layout the sheet asks for no panel: it would take the one it showed back out of its dock.
    if (sheet && !phone && sheet.panel) sheet.panel = null;

    const inSheet = [];
    for (const dock of Object.keys(docks)) {
      const keys = docks[dock];
      if (!keys.length && (dock === 'float' || dock === 'external')) continue;
      if (dock === 'external') {
        // A panel the model has as external has an element once the host gave it a place.
        for (const key of keys) {
          if (this.#targets.has(key)) this.#toTarget(key, this.#element(key, states[key]));
          else this.#withdraw(key);
        }
        continue;
      }
      const elements = keys.map((key) => this.#element(key, states[key]));
      if (phone) {
        for (const element of elements) {
          this.#ownButtons(element);
          if (element.movable) element.movable = false;
        }
        inSheet.push(...elements);
        for (const key of keys) this.#windows.delete(key);
      } else if (dock === 'float' || !frame) {
        keys.forEach((key, index) => this.#toWindow(key, elements[index], states[key]));
      } else {
        for (const element of elements) {
          this.#ownButtons(element);
          // In a dock the header is the handle of the drag, for a panel that can be arranged.
          const movable = Boolean(this.#drag) && this.#arrangeable && (this.#own.get(element)?.arrangeable ?? true);
          if (element.movable !== movable) element.movable = movable;
        }
        fill(frame[dock].contentRoot, elements);
        for (const key of keys) this.#windows.delete(key);
      }
    }
    if (sheet) {
      // The sheet shows one panel: the focused one. The others wait in it.
      for (const element of inSheet) {
        if (element.parentElement !== sheet) sheet.append(element);
      }
      const shown = phone ? (this.#panels.get(focus) ?? inSheet.at(-1) ?? null) : null;
      if (shown && shown.parentElement === sheet && sheet.panel !== shown) sheet.panel = shown;
    }
    // The window of the panel that is last in the list is on top.
    if (!phone) {
      const top = this.#windows.get(docks.float.at(-1));
      if (top?.isConnected && top.manager?.front !== top) top.bringToFront();
    }
    for (const [key, panel] of this.#panels) panel.markFocused(key === focus);
    this.#lendSections();
    return lost;
  }

  // Focus was in a panel that closed. A panel opened from inside it in its place (Enter on a row of the data table
  // opens the Inspector) takes it; a panel that was closed gives it back to what opened it, else to the focused
  // panel. Only while nothing else took it.
  #giveFocus(key, opened) {
    const doc = this.#host.ownerDocument;
    const fell = () => {
      const active = activeElementOf(this.#host);
      return !active || active === doc.body || active === doc.documentElement;
    };
    if (!fell()) return;
    if (!opened && this.#focusLost?.(key)) return;
    const next = this.#panels.get(this.#model.state.focus) ?? null;
    if (!next) return;
    Promise.resolve(next.updateComplete).then(() => next.tabBar?.updateComplete).then(() => {
      if (!this.#destroyed && fell() && this.#panels.get(next.panelId) === next) next.focusPanel();
    });
  }

  // One element, two homes: a section that is open as a panel shows the group its owner drew, while the
  // owner is open. The owner hands the group over once both panels know what they show.
  #lendSections() {
    const registered = this.#model.panels;
    for (const [key, panel] of this.#panels) {
      const found = resolvePanel(registered, key);
      if (!found?.section) continue;
      const ownerKey = found.spec.id;
      const owner = this.#panels.get(ownerKey);
      if (!owner || owner.lentSections.includes(found.section)) continue;
      Promise.all([owner.updateComplete, panel.updateComplete]).then(() => {
        if (this.#destroyed || this.#panels.get(key) !== panel || this.#panels.get(ownerKey) !== owner) return;
        if (!owner.lentSections.includes(found.section)) owner.lendSection(found.section, panel);
      });
    }
  }

  // Takes the element of a panel out of the page for good.
  #withdraw(key) {
    const panel = this.#panels.get(key);
    if (!panel) return;
    this.#panels.delete(key);
    this.#windows.delete(key);
    panel.remove();
  }

  #element(key, state) {
    let panel = this.#panels.get(key);
    if (!panel) {
      panel = this.#create?.(key) ?? createElement(this.#host.ownerDocument, this.#panelClass, { view: key, panelId: key, collapsible: true });
      this.#panels.set(key, panel);
      if (!this.#own.has(panel)) {
        this.#own.set(panel, { closable: panel.closable, pinnable: panel.pinnable, arrangeable: panel.arrangeable });
      }
    }
    if (state.tab && panel.tab !== state.tab) panel.tab = state.tab;
    if (panel.pinned !== state.pinned) panel.pinned = state.pinned;
    const collapsed = Boolean(state.collapsed);
    if (panel.collapsed !== collapsed) panel.collapsed = collapsed;
    if (panel.width !== state.width) panel.width = state.width;
    return panel;
  }

  #toTarget(key, panel) {
    const target = this.#targets.get(key);
    this.#windows.delete(key);
    // In the host's layout a panel has the header buttons the host asked for.
    for (const [action, property] of [['close', 'closable'], ['pin', 'pinnable'], ['arrange', 'arrangeable']]) {
      const wanted = target.actions.has(action);
      if (panel[property] !== wanted) panel[property] = wanted;
    }
    if (panel.movable) panel.movable = false;
    // ... and the look the host asked for. What the panel had by itself is kept for a place in the workspace.
    const look = target.look;
    if (!this.#plain.has(panel)) {
      this.#plain.set(panel, {
        collapsible: panel.collapsible,
        header: panel.header,
        material: panel.material,
        heading: isExplicit(panel, 'heading') ? panel.heading : undefined,
        width: panel.style.inlineSize,
      });
    }
    const plain = this.#plain.get(panel);
    if (panel.collapsible !== look.collapsible) panel.collapsible = look.collapsible;
    if (panel.header !== look.header) panel.header = look.header;
    if (panel.material !== look.material) panel.material = look.material;
    if (look.heading !== undefined) {
      if (panel.heading !== look.heading) panel.heading = look.heading;
      plain.named = true;
    } else if (plain.named) {
      // Mounted again without a heading: the panel has its own again.
      plain.named = false;
      this.#plainHeading(panel, plain);
    }
    if (panel.style.inlineSize !== look.width) panel.style.inlineSize = look.width;
    if (panel.parentElement !== target.container) target.container.append(panel);
    if (panel.dock !== 'external') panel.dock = 'external';
  }

  // The heading a panel had before a place of the host's named it: the one its element was given, or the
  // name of its specification or of its section.
  #plainHeading(panel, plain) {
    if (plain.heading !== undefined) {
      panel.heading = plain.heading;
      return;
    }
    const found = resolvePanel(this.#model.panels, panel.panelId);
    clearExplicit(panel, 'heading');
    setInternal(panel, 'heading', (found?.section ? found.spec.sections[found.section]?.name : null) ?? found?.spec?.name ?? '');
  }

  // The header buttons and the look a panel has by itself, which a place of the host's may have changed.
  #ownButtons(panel) {
    const plain = this.#plain.get(panel);
    if (plain) {
      this.#plain.delete(panel);
      panel.collapsible = plain.collapsible;
      panel.header = plain.header;
      panel.material = plain.material;
      if (plain.named) this.#plainHeading(panel, plain);
      panel.style.inlineSize = plain.width;
    }
    const own = this.#own.get(panel);
    if (!own) return;
    for (const property of ['closable', 'pinnable', 'arrangeable']) {
      // Where the user may not arrange panels, no panel offers to be arranged.
      const wanted = property === 'arrangeable' ? own.arrangeable && this.#arrangeable : own[property];
      if (panel[property] !== wanted) panel[property] = wanted;
    }
  }

  #toWindow(key, panel, state) {
    this.#ownButtons(panel);
    // The user moves a window by its panel, and only a panel that can be arranged.
    const movable = this.#arrangeable && panel.arrangeable;
    const resizable = this.#arrangeable;
    let made = this.#windows.get(key);
    if (made && (!made.isConnected || made.panel !== panel)) made = null;
    if (!made) {
      const manager = this.#windowClass.managerFor(this.#host);
      const options = { width: state.width, height: state.height ?? null, windowClass: this.#windowClass, props: { movable, resizable } };
      if (Number.isFinite(state.x) && Number.isFinite(state.y)) Object.assign(options, { x: state.x, y: state.y });
      made = manager.open(panel, options);
      this.#windows.set(key, made);
      return;
    }
    if (made.movable !== movable) made.movable = movable;
    if (made.resizable !== resizable) made.resizable = resizable;
    if (Number.isFinite(state.x) && Number.isFinite(state.y) && !(sameNumber(made.x, state.x) && sameNumber(made.y, state.y))) {
      made.moveTo(state.x, state.y);
    }
    if (!sameNumber(made.width, state.width) || !sameNumber(made.height, state.height)) {
      made.resizeTo(state.width, state.height ?? null);
    }
  }

  // The sizes of the docks and the corners, as the model has them.
  #syncFrame() {
    const frame = this.#docks;
    if (!frame) return;
    const { docks, sideWidths, rowHeights, rowEnds } = this.#model.state;
    for (const side of SIDES) {
      const element = frame[side];
      const width = sideWidths[side] ?? 0;
      if (element.width !== width) element.width = width;
      // A side dock that has a corner runs over the height of the row there.
      element.toggleAttribute('data-corner-top', rowEnds.top[side] === false && docks.top.length > 0);
      element.toggleAttribute('data-corner-bottom', rowEnds.bottom[side] === false && docks.bottom.length > 0);
    }
    for (const row of ROWS) {
      const element = frame[row];
      const height = rowHeights[row] ?? null;
      if (element.height !== height) element.height = height;
    }
    // The top row always meets a side dock that starts at the top; the bottom row is measured.
    for (const side of SIDES) {
      const inset = rowEnds.top[side] === false && docks[side].length > 0;
      this.#inset('top', side, inset);
    }
    // With both rows in use each may take less of the height.
    const both = docks.top.length > 0 && docks.bottom.length > 0;
    if (both) this.#host.setAttribute('data-rows', 'both');
    else this.#host.removeAttribute('data-rows');
    this.#measureSoon();
  }

  #inset(row, side, value) {
    this.#docks[row].toggleAttribute(`data-inset-${side}`, value);
    this.#ends?.[row]?.toggleAttribute(`data-inset-${side}`, value);
  }

  #measureSoon() {
    if (this.#frame || this.#destroyed || !this.#docks) return;
    this.#frame = this.#host.ownerDocument.defaultView.requestAnimationFrame(() => {
      this.#frame = 0;
      this.#measure();
    });
  }

  // What only the page knows: how wide the side docks are, and whether a side dock reaches down to the bottom row.
  #measure() {
    if (this.#destroyed) return;
    const frame = this.#docks;
    const { docks, rowEnds } = this.#model.state;
    const bottom = frame.bottom.getBoundingClientRect();
    for (const side of SIDES) {
      const box = frame[side].getBoundingClientRect();
      const width = Math.round(box.width * 100) / 100;
      if (width !== this.#widths[side]) {
        this.#widths[side] = width;
        this.#host.style.setProperty(`--helios-ui-${side}-dock-width`, `${width}px`);
      }
      // An unused corner belongs to the row: the row ends at the dock only while the dock reaches down to it.
      const reaches = docks.bottom.length > 0 && docks[side].length > 0 && bottom.height > 0 && box.bottom > bottom.top + 0.5;
      this.#inset('bottom', side, rowEnds.bottom[side] === false && reaches);
    }
    for (const listener of [...this.#measureListeners]) listener();
  }

  #revealSoon(key) {
    const view = this.#host.ownerDocument.defaultView;
    view.requestAnimationFrame(() => {
      if (this.#destroyed) return;
      const panel = this.#panels.get(key);
      panel?.parentElement?.parentElement?.reveal?.(panel);
    });
  }
}

// Puts the elements into a container, in order, moving only those that are not in place.
function fill(container, elements) {
  let cursor = container.firstElementChild;
  for (const element of elements) {
    if (element === cursor) {
      cursor = cursor.nextElementSibling;
    } else {
      container.insertBefore(element, cursor);
    }
  }
}
