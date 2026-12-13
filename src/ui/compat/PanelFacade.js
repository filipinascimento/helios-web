/**
 * The object a panel factory returns: the 0.12 `Panel`, over a `HeliosPanel`.
 *
 * Specification: docs/ui/spec/14_compatibility.md, section 7.
 */

/**
 * @typedef {object} PanelFacadeHost
 * What the facade asks of the interface that made the panel. Every member
 * goes through the public API of the library.
 * @property {() => { x: number, y: number }} position - Where the panel is, from the top left corner of the workspace: its window, or its place in a dock.
 * @property {() => { x: number, y: number }} lastFreePosition - Where the window of the panel was the last time the panel floated; `position` for a panel that never did.
 * @property {() => number} minWidth - The least width the panel was created with.
 * @property {() => boolean} draggable - Whether the user can move the panel.
 * @property {(x: number, y: number) => void} moveTo - Shows the panel as a window at a point.
 * @property {(width: number) => void} resizeTo - Gives the panel, or the side dock it is in, a width.
 * @property {(mode: string) => void} setDock - Moves the panel to a 0.12 dock mode.
 * @property {() => string} dock - The 0.12 dock mode the panel is in: `'free'`, or the dock: `'left'`, `'right'`, `'top'` or `'bottom'`.
 * @property {() => void} destroy - Closes the panel and takes its registration away.
 * @property {(name: string, instead: string, options?: { ignored?: boolean }) => void} note - Reports the use of a deprecated name.
 */

const IGNORED = { ignored: true };

/**
 * A panel as 0.12 code holds it. It keeps the names of the 0.12 `Panel`: the
 * parts (`element`, `body`, `header`, `titleEl`, `actionsEl`), the collapse
 * methods, the place (`position`, `dock`, `width`), the saved state of one
 * panel and `destroy()`. The members 0.12 code should no longer use report
 * themselves once, as `HeliosUI.deprecations` says.
 *
 * The panel itself is `facade.element`, a `HeliosPanel`: new code uses it
 * directly.
 *
 * @public
 * @example
 * const panel = ui.createPanel({ id: 'notes', title: 'Notes', content });
 * panel.body.append(more);        // host content
 * panel.element.collapsed = true; // the new form of panel.setCollapsed(true)
 * panel.destroy();
 */
export class PanelFacade {
  #panel;
  #body;
  #host;
  #onDestroy;
  #destroyed = false;

  /**
   * @param {object} options
   * @param {string} options.id - The id the host gave: the 0.12 id.
   * @param {HTMLElement} options.panel - The `HeliosPanel` element.
   * @param {HTMLElement} options.body - The element host content is appended to.
   * @param {PanelFacadeHost} options.host
   * @param {(() => void) | null} [options.onDestroy] - Called once, when the panel is destroyed.
   */
  constructor({ id, panel, body, host, onDestroy = null }) {
    /** The id the panel was created with. @type {string} */
    this.id = id;
    this.#panel = panel;
    this.#body = body;
    this.#host = host;
    this.#onDestroy = typeof onDestroy === 'function' ? onDestroy : null;
  }

  // --- kept -----------------------------------------------------------------

  /** The heading of the panel. @type {string} */
  get title() { return this.#panel.heading; }

  set title(value) { this.#panel.heading = String(value ?? ''); }

  /** The `helios-panel` element. @returns {HTMLElement} */
  get element() { return this.#panel; }

  /** The element host content is appended to. It keeps its content when the panel is drawn again. @returns {HTMLElement} */
  get body() { return this.#body; }

  /** The header of the panel. @returns {HTMLElement} */
  get header() { return this.#panel.headerElement; }

  /** The element of the title. @returns {HTMLElement} */
  get titleEl() { return this.#panel.headerElement.titleElement; }

  /** The element that holds the header's buttons. A button appended to it is shown in the header. @returns {HTMLElement} */
  get actionsEl() { return this.#panel.headerElement.actionsElement; }

  /** Whether `destroy()` was called. @returns {boolean} */
  get destroyed() { return this.#destroyed; }

  /**
   * Closes the panel, takes its registration away and calls `onDestroy`.
   * A second call does nothing.
   */
  destroy() {
    if (this.#destroyed) return;
    this.#destroyed = true;
    const onDestroy = this.#onDestroy;
    this.#onDestroy = null;
    try {
      onDestroy?.();
    } finally {
      this.#host.destroy();
    }
  }

  // --- deprecated -----------------------------------------------------------

  /**
   * The collapse button of the header, or `null` when the panel has none.
   * @deprecated Use the panel's `collapsed` property and its `collapsible` option.
   * @returns {HTMLElement | null}
   */
  get collapseButton() {
    this.#host.note('panel.collapseButton', 'panel.element.collapsed, and panel.element.collapsible for the button');
    return this.#panel.headerElement.actionElement('collapse');
  }

  /**
   * Always `null`: a panel has no width handle of its own.
   * @deprecated A window is resized by its grip, a dock by its resizer.
   * @returns {null}
   */
  get resizeHandle() {
    this.#host.note('panel.resizeHandle', '', IGNORED);
    return null;
  }

  /**
   * Where the panel is, from the top left corner of the workspace: `{ x, y }`.
   * @deprecated Use `ui.arrangement.panel(id)`, which has `x` and `y` for a panel in a window.
   * @returns {{ x: number, y: number }}
   */
  get position() {
    this.#host.note('panel.position', 'ui.arrangement.panel(id)');
    return this.#host.position();
  }

  /**
   * The last place the panel floated at; `position` for a panel that never did.
   * @deprecated Use `ui.arrangement.panel(id)`, which has `x` and `y`.
   * @returns {{ x: number, y: number }}
   */
  get lastFreePosition() {
    this.#host.note('panel.lastFreePosition', 'ui.arrangement.panel(id)');
    return this.#host.lastFreePosition();
  }

  /**
   * The 0.12 dock mode: `'free'` for a panel in a window, else `'left'`, `'right'`, `'top'` or `'bottom'`.
   * @deprecated Use `ui.arrangement.dockOf(id)`.
   * @returns {string}
   */
  get dock() {
    this.#host.note('panel.dock', 'ui.arrangement.dockOf(id)');
    return this.#host.dock();
  }

  /**
   * The width of the panel in pixels, or `null` when it has the width of its kind.
   * @deprecated Use `panel.element.width`.
   * @returns {number | null}
   */
  get width() {
    this.#host.note('panel.width', 'panel.element.width');
    return this.#panel.width > 0 ? this.#panel.width : null;
  }

  /**
   * The least width the panel was created with. A dock has one width for all
   * its panels, 240 to 650 pixels.
   * @deprecated The width of a panel is the width of its dock: `ui.arrangement.state.sideWidths`.
   * @returns {number}
   */
  get minWidth() {
    this.#host.note('panel.minWidth', 'ui.arrangement.state.sideWidths, the width of the dock');
    return this.#host.minWidth();
  }

  /**
   * Whether the user can move the panel.
   * @deprecated Use `panel.element.arrangeable`.
   * @returns {boolean}
   */
  get draggable() {
    this.#host.note('panel.draggable', 'panel.element.arrangeable');
    return this.#host.draggable();
  }

  /**
   * Shows the panel as a window at a point. A docked panel leaves its dock.
   * @deprecated Use `ui.arrangement.move(id, 'float', { x, y })`.
   * @param {number} x
   * @param {number} y
   */
  setPosition(x, y) {
    this.#host.note('panel.setPosition()', "ui.arrangement.move(id, 'float', { x, y })");
    this.#host.moveTo(Number(x) || 0, Number(y) || 0);
  }

  /**
   * Moves the panel to a 0.12 dock mode. Corner modes are read as their side.
   * @deprecated Use `ui.arrangement.move(id, place)`.
   * @param {string} mode - `'free'`, `'left'`, `'right'`, `'top'`, `'bottom'` or a corner such as `'top-right'`.
   */
  setDock(mode) {
    this.#host.note('panel.setDock()', 'ui.arrangement.move(id, place)');
    this.#host.setDock(String(mode ?? 'free'));
  }

  /**
   * Whether the panel shows only its header.
   * @deprecated Use `panel.element.collapsed`.
   * @returns {boolean}
   */
  collapsed() {
    this.#host.note('panel.collapsed()', 'panel.element.collapsed');
    return this.#panel.collapsed;
  }

  /**
   * Collapses or expands the panel.
   * @deprecated Use `panel.element.collapsed = value`.
   * @param {boolean} value
   */
  setCollapsed(value) {
    this.#host.note('panel.setCollapsed()', 'panel.element.collapsed = value');
    this.#panel.setCollapsed(Boolean(value));
  }

  /**
   * Collapses an expanded panel and expands a collapsed one.
   * @deprecated Use `panel.element.toggleCollapsed()`.
   */
  toggleCollapsed() {
    this.#host.note('panel.toggleCollapsed()', 'panel.element.toggleCollapsed()');
    this.#panel.toggleCollapsed();
  }

  /**
   * Does nothing: the window manager owns the stacking order.
   * @deprecated Use `bringToFront()` of the window the panel is in.
   */
  setZIndex() {
    this.#host.note('panel.setZIndex()', 'bringToFront() of the window the panel is in', IGNORED);
  }

  /**
   * Does nothing: the layout mode belongs to the workspace.
   * @deprecated
   */
  setDockEdgeOverride() {
    this.#host.note('panel.setDockEdgeOverride()', '', IGNORED);
  }

  /**
   * Does nothing: the layout mode belongs to the workspace.
   * @deprecated
   */
  setResponsiveMode() {
    this.#host.note('panel.setResponsiveMode()', '', IGNORED);
  }

  /**
   * Does nothing: a panel is styled by the container it is in.
   * @deprecated
   */
  syncDockStyles() {
    this.#host.note('panel.syncDockStyles()', '', IGNORED);
  }

  /**
   * The saved state of this panel in the 0.12 shape.
   * @deprecated Use `panel.element.serializeState()`.
   * @returns {{ id: string, dock: string, position: { x: number, y: number }, lastFreePosition: { x: number, y: number }, width: number | null, collapsed: boolean }}
   */
  serializeState() {
    this.#host.note('panel.serializeState()', 'panel.element.serializeState()');
    return {
      id: this.id,
      dock: this.#host.dock(),
      position: this.#host.position(),
      lastFreePosition: this.#host.lastFreePosition(),
      width: this.#panel.width > 0 ? this.#panel.width : null,
      collapsed: this.#panel.collapsed,
    };
  }

  /**
   * Applies a state saved by `serializeState()`, or by 0.12.
   * @deprecated Use `panel.element.restoreState(state)`.
   * @param {object} [state]
   * @returns {this}
   */
  restoreState(state = {}) {
    this.#host.note('panel.restoreState()', 'panel.element.restoreState(state)');
    if (!state || typeof state !== 'object') return this;
    if (Number.isFinite(state.width)) this.#host.resizeTo(Number(state.width));
    const mode = typeof state.dock === 'string' ? state.dock.trim() : '';
    if (mode) this.#host.setDock(mode);
    const at = state.position;
    // A docked panel kept a position it did not use: only a floating one is placed by it.
    if ((!mode || mode === 'free') && at && typeof at === 'object' && Number.isFinite(at.x) && Number.isFinite(at.y)) {
      this.#host.moveTo(Number(at.x), Number(at.y));
    }
    if (Object.hasOwn(state, 'collapsed')) this.#panel.setCollapsed(state.collapsed === true);
    return this;
  }
}
