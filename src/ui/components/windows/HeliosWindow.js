import { watchChildren } from '../../core/children.js';
import { contextOf } from '../../core/context.js';
import { icon, setIcon } from '../../core/icons.js';
import { PANEL_DEFAULT_WIDTH } from '../../core/panelSpec.js';
import { dragSession } from '../../core/pointer.js';
import { setInternal } from '../../core/properties.js';
import { HeliosIconButton } from '../controls/HeliosIconButton.js';
import { HeliosPanel } from '../surfaces/HeliosPanel.js';
import { HeliosScrollArea } from '../surfaces/HeliosScrollArea.js';
import { HeliosSurface } from '../surfaces/HeliosSurface.js';
import { WindowManager } from './WindowManager.js';
import { windowStyles } from './HeliosWindow.styles.js';

// Where a window without a chosen position goes: this share of the width, and this far from the top.
const DEFAULT_LEFT_SHARE = 0.3;
const DEFAULT_TOP = 80;
// A window without a chosen height is at most this share of the height of its space.
const CONTENT_HEIGHT_SHARE = 0.75;
// Arrow keys move and resize by this much; with Shift by one pixel.
const KEY_STEP = 16;
// What a press in a title bar may not start a move from.
const NOT_A_HANDLE = 'button, a[href], input, select, textarea, [role="button"], [role="tab"], [contenteditable]';

const clamp = (value, least, most) => Math.max(least, Math.min(most, value));
const numberOrNull = (value) => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value));
const sizeOrNull = (value) => {
  const size = numberOrNull(value);
  return size !== null && size > 0 ? Math.round(size) : null;
};

/**
 * @typedef {object} WindowFrame
 * @property {number} left - Where the left edge is shown, in the coordinates of the space the window floats in.
 * @property {number} top - Where the top edge is shown.
 * @property {number} width - The width shown.
 * @property {number | null} height - The chosen height, or `null` for a window as tall as its content.
 * @property {number} maxHeight - The most the window may be tall, so that it ends above the bottom edge.
 */

/**
 * A frame that floats over the canvas. It holds a panel, or any content of a
 * host. It is moved by its title bar, resized by the grip in its corner, and
 * it stays inside the space it floats in: the workspace, or the page.
 *
 * The position that was chosen (`x`, `y`) is kept; the position shown is
 * fitted to the space each time the space or the window changes size, so a
 * window returns to its place when the space grows again.
 *
 * A window is shown in the window layer of its workspace or scope: a
 * `<helios-window>` written anywhere inside a scope moves there when it
 * opens. Closing hides it; `open()` shows it again.
 *
 * @public
 * @fires helios-window-move-start - `{ x, y }` before the user moves the window by its title bar. Cancelable: with `preventDefault()` the window does not move itself, for a container that moves it with `carry()`.
 * @fires helios-window-move - `{ x, y }` after the user moved the window
 * @fires helios-window-resize - `{ width, height }` after the user resized it; `height` is `null` for a window as tall as its content
 * @fires helios-window-front - the window was raised above the others
 * @fires helios-open - after the window was shown
 * @fires helios-before-close - `{ reason }`, cancellable
 * @fires helios-close - `{ reason }`: `'user'`, `'api'`, `'empty'` (its panel was taken out), `'removed'`, or the reason its panel closed with
 * @example
 * <helios-scope>
 *   <helios-window heading="Notes" x="40" y="60" width="300">
 *     <p>Any content.</p>
 *   </helios-window>
 * </helios-scope>
 */
export class HeliosWindow extends HeliosSurface {
  static tag = 'helios-window';

  static styles = [windowStyles];

  static properties = {
    /** The chosen place of the left edge, in the coordinates of the space the window floats in. `null`: the default place. */
    x: { type: Object, attribute: 'x', default: null, convert: numberOrNull },
    /** The chosen place of the top edge. `null`: the default place. */
    y: { type: Object, attribute: 'y', default: null, convert: numberOrNull },
    /** The width. `0`: the width of the panel inside, else 322. */
    width: { type: Number, default: 0, convert: (value) => (value > 0 ? Math.round(value) : 0) },
    /** The height. `null`: as tall as the content, up to three quarters of the space. */
    height: { type: Object, attribute: 'height', default: null, convert: sizeOrNull },
    /** Whether the title bar moves the window. */
    movable: { type: Boolean, default: true },
    /** Whether the window has a grip that resizes it. */
    resizable: { type: Boolean, default: true },
    /** Whether the title bar of a window without a panel has a close button. A panel has its own. */
    closable: { type: Boolean, default: true },
    /** The least width the grip gives. */
    minWidth: { type: Number, attribute: false, default: 240 },
    /** The greatest width the grip gives. */
    maxWidth: { type: Number, attribute: false, default: 650 },
    /** The least height the grip gives, and how much of the window always stays above the bottom edge. */
    minHeight: { type: Number, attribute: false, default: 160 },
    /** The room kept between the window and the bottom edge of its space. */
    edgeGap: { type: Number, attribute: false, default: 8 },
  };

  /**
   * The window manager of the workspace or scope an element belongs to: the
   * context `windows`, else a manager that belongs to the overlay layer of
   * the element's scope and is created on first use.
   * @param {Element} element - Any element of the workspace or scope.
   * @returns {WindowManager}
   */
  static managerFor(element) {
    if (!element?.ownerDocument) throw new TypeError('Helios UI: a window needs an element of the scope it is shown in.');
    const given = contextOf(element, 'windows');
    if (given) return given;
    return contextOf(element, 'overlay').service('windows', (overlay) => new WindowManager({ overlay, windowClass: HeliosWindow }));
  }

  /**
   * Shows content in a new window of this class.
   * @param {Element} scope - Any element of the workspace or scope the window belongs to.
   * @param {Node | null} content - A `HeliosPanel`, or any content.
   * @param {object} [options] - `x`, `y`, `width`, `height`, `heading`, `icon` and `props`, as for `WindowManager.open`.
   * @returns {HeliosWindow} The window. It is removed from the page when it closes.
   */
  static open(scope, content, options = {}) {
    return this.managerFor(scope).open(content, { ...options, windowClass: this });
  }

  /**
   * An element of the scope the window is shown in, for a window that is
   * opened before it is in the document.
   * @type {Element | null}
   */
  scopeElement = null;

  #header = null;
  #icon = null;
  #title = null;
  #close = null;
  #content = null;
  #body = null;
  #grip = null;

  #manager = null;
  #panel = null;
  #panelWatch = null;
  #closed = false;            // hidden by close()
  #shown = null;              // the frame that was written last
  #written = '';
  #moving = null;
  #resizing = null;
  #releaseTooltip = null;
  #stopBody = null;

  render() {
    super.render();
    this.#header.after(this.#content);
    this.#grip = this.renderGrip();
    this.#grip.classList.add('helios-window__grip');
    this.append(this.#grip);
    if (!this.hasAttribute('role')) this.setAttribute('role', 'dialog');
  }

  renderHeader() {
    this.#icon = icon('panel', { document: this.ownerDocument });
    this.#icon.classList.add('helios-window__icon');
    this.#title = this.el('div', { class: 'helios-window__title', role: 'heading', 'aria-level': '2', id: this.uid('title') });
    // Named from the start: an icon button without a name is an error.
    this.#close = this.el(HeliosIconButton, {
      class: 'helios-window__close',
      icon: 'close',
      label: this.t('window.close', { name: this.heading || this.t('window.untitled') }),
      hint: this.t('window.closeHint'),
    });
    this.#header = this.el('div', { class: 'helios-window__header' }, this.#icon, this.#title, this.#close);
    return this.#header;
  }

  renderBody() {
    this.#body = this.el('div', { class: 'helios-window__body' });
    this.#content = this.el(HeliosScrollArea, { class: 'helios-window__content', scan: true }, this.#body);
    return this.#body;
  }

  /**
   * Creates the grip that resizes the window. A subclass returns another
   * element, or changes the one `super.renderGrip()` gives.
   * @protected
   * @returns {HTMLElement} A focusable element. The window gives it its name, its tooltip and its place.
   */
  renderGrip() {
    const mark = icon('resize-grip', { document: this.ownerDocument });
    mark.classList.add('helios-window__grip-icon');
    return this.el('button', { type: 'button' }, mark);
  }

  ownsChild(node) {
    return node === this.#content || node === this.#grip || node instanceof HeliosPanel || super.ownsChild(node);
  }

  childrenChanged() {
    this.#syncContent();
  }

  connected() {
    // A press or focus inside raises the window.
    this.listen(this, 'pointerdown', () => this.bringToFront(), { capture: true });
    this.listen(this, 'focusin', () => this.bringToFront());
    // Before a tab bar in the title bar takes the arrow key.
    this.listen(this, 'keydown', (event) => this.#onKeydown(event), { capture: true });
    this.listen(this.#close, 'click', () => this.close('user'));
    this.listen(this.#grip, 'dblclick', () => this.#fitContentHeight());
    this.listen(this.#grip, 'keydown', (event) => this.#onGripKeydown(event));
    // The title bar moves the window: the header of the panel inside, or the window's own.
    dragSession(this, this, {
      start: ({ target }) => (this.movable && this.#isHandle(target) && this.#mayMove() ? this.#beginMove() : false),
      move: ({ dx, dy }) => this.#moveBy(dx, dy),
      end: ({ cancelled }) => this.#endMove(cancelled),
    });
    dragSession(this, this.#grip, {
      threshold: 2,
      start: () => (this.resizable ? this.#beginResize() : false),
      move: ({ dx, dy }) => this.#resizeBy(dx, dy),
      end: ({ cancelled }) => this.#endResize(cancelled),
    });
    this.#attachTooltip();
    // A panel that was given as content comes out of the body: it is the content.
    this.#stopBody = watchChildren(this.#body, () => this.#syncContent());
    this.#syncContent();
    // A window shows itself while it is in the document, unless it was closed.
    if (!this.opened && !this.opening && !this.#closed) this.open();
    else if (this.opened) this.#manager?.add(this);
  }

  disconnected() {
    this.#releaseTooltip?.();
    this.#releaseTooltip = null;
    this.#stopBody?.();
    this.#stopBody = null;
    this.#moving = null;
    this.#resizing = null;
    // A move attaches the window again at once. Only a window that stays out of the document ends.
    queueMicrotask(() => {
      if (!this.isConnected) this.dismiss('removed');
    });
  }

  contextChanged(key) {
    if (key === 'tooltips' && this.isConnected) this.#attachTooltip();
  }

  update(changed) {
    super.update(changed);
    if (changed.has('movable') && this.#panel) this.#panel.movable = this.movable;
    this.#syncChrome();
    if (this.opened) this.fit();
  }

  applyHeading(heading) {
    this.#title.textContent = heading || this.t('window.untitled');
  }

  /** The panel inside the window, or `null`. @returns {HeliosPanel | null} */
  get panel() {
    return this.#panel;
  }

  /** The manager that holds the window while it is shown, or `null`. @returns {WindowManager | null} */
  get manager() {
    return this.#manager;
  }

  /** The grip that resizes the window. @returns {HTMLElement} */
  get gripElement() {
    this.prepare();
    return this.#grip;
  }

  /**
   * The rectangle shown now, after fitting, in the coordinates of the space
   * the window floats in. Reading it measures the window.
   * @returns {{ x: number, y: number, width: number, height: number }}
   */
  get frame() {
    return {
      x: this.#shown?.left ?? 0,
      y: this.#shown?.top ?? 0,
      width: this.offsetWidth,
      height: this.offsetHeight,
    };
  }

  /**
   * Chooses a position. The window is shown there, or as near as its space allows.
   * @param {number | null} x - The left edge. `null`: the default place.
   * @param {number | null} y - The top edge.
   */
  moveTo(x, y) {
    this.x = x;
    this.y = y;
    this.#writePanel();
    this.fit();
  }

  /**
   * Shows the window at a point as a drag does: solid, at the size it has,
   * and not fitted to its space. For a container that moves the window for
   * the user, such as a workspace whose panels are dragged between docks: it
   * calls `carry()` for each step and `release()` at the end. The chosen
   * position (`x`, `y`) does not change.
   * @param {number} x - The left edge.
   * @param {number} y - The top edge.
   */
  carry(x, y) {
    if (!this.#moving) {
      if (!this.#shown) this.fit();
      this.#moving = { left: this.#shown?.left ?? 0, top: this.#shown?.top ?? 0 };
      this.setAttribute('data-moving', '');
    }
    this.#moveBy(x - this.#moving.left, y - this.#moving.top);
  }

  /**
   * Ends what `carry()` began: the window is shown at its chosen position
   * again, fitted to its space. Does nothing for a window that is not carried.
   */
  release() {
    if (!this.#moving) return;
    this.#endMove(true);
  }

  /**
   * Chooses a size, within `minWidth`, `maxWidth` and `minHeight`.
   * @param {number} width
   * @param {number | null} [height] - `null`: as tall as the content.
   */
  resizeTo(width, height = null) {
    this.width = clamp(width, this.minWidth, Math.max(this.minWidth, this.maxWidth));
    this.height = height === null || height === undefined ? null : Math.max(this.minHeight, height);
    this.#writePanel();
    this.fit();
  }

  /**
   * Raises the window above the others of its manager.
   * @returns {boolean} Whether it was raised: `false` when it was on top already.
   */
  bringToFront() {
    return this.#manager?.bringToFront(this) ?? false;
  }

  /**
   * Shows the window at its chosen position, or as near to it as its space
   * allows, and limits its height so that it ends above the bottom edge. The
   * window does this by itself when it or its space changes size.
   */
  fit() {
    if (!this.#manager || !this.isConnected || this.#moving) return;
    const panel = this.#panel;
    const frame = this.fitFrame({
      x: this.x,
      y: this.y,
      width: this.width > 0 ? this.width : (panel?.width > 0 ? panel.width : PANEL_DEFAULT_WIDTH),
      // Fit the header without changing the user's saved window height.
      height: panel?.collapsed ? null : this.height,
      cascade: this.#manager.cascadeOffset(this),
    }, this.#manager.bounds);
    this.#write(frame);
  }

  /**
   * The rule that keeps the window in view: where it is shown, and how tall
   * it may be, for a chosen position and size and the size of its space.
   * A subclass overrides it for another rule, such as snapping to a grid.
   * @protected
   * @param {{ x: number | null, y: number | null, width: number, height: number | null, cascade: number }} chosen - `cascade`: how far a window without a chosen position lies from the default place.
   * @param {{ width: number, height: number }} bounds - The size of the space.
   * @returns {WindowFrame}
   */
  fitFrame(chosen, bounds) {
    const width = Math.min(chosen.width, bounds.width);
    const left = clamp(chosen.x ?? bounds.width * DEFAULT_LEFT_SHARE + chosen.cascade, 0, Math.max(0, bounds.width - width));
    // When too little would remain above the bottom edge, the window moves up.
    const top = Math.max(0, Math.min(bounds.height - this.minHeight - this.edgeGap, chosen.y ?? DEFAULT_TOP + chosen.cascade));
    const room = Math.max(0, bounds.height - top - this.edgeGap);
    const height = chosen.height > 0 ? chosen.height : null;
    return { left, top, width, height, maxHeight: height === null ? Math.min(bounds.height * CONTENT_HEIGHT_SHARE, room) : room };
  }

  showSurface() {
    const anchor = this.isConnected ? this : this.scopeElement;
    if (!anchor) return false;   // shown when it is attached
    this.#closed = false;
    this.hidden = false;
    const manager = this.constructor.managerFor(anchor);
    if (this.parentNode === manager.layer || !this.isConnected) {
      manager.adopt(this);
      this.#enter(manager);
      return true;
    }
    // Written somewhere else in the scope: the window moves to the window
    // layer, after the task that attached it.
    return Promise.resolve().then(() => {
      if (!this.opening || !this.isConnected) return false;
      manager.adopt(this);
      this.#enter(manager);
      return true;
    });
  }

  hideSurface(reason) {
    this.#manager?.remove(this);
    this.#moving = null;
    this.#resizing = null;
    this.removeAttribute('data-moving');
    this.removeAttribute('data-resizing');
    // The content closes with its frame.
    if (this.#panel?.opened || this.#panel?.opening) this.#panel.dismiss(reason);
    if (reason !== 'removed') {
      this.hidden = true;
      this.#closed = true;
    }
  }

  #enter(manager) {
    this.#manager = manager;
    this.#syncContent();
    if (this.#panel && !this.#panel.opened && !this.#panel.opening && this.#panel.isConnected) this.#panel.open();
    manager.add(this);
    this.#written = '';
    this.fit();
  }

  // Finds the panel among the children, and follows it.
  #syncContent() {
    for (const child of [...this.#body.children]) {
      if (child instanceof HeliosPanel) this.insertBefore(child, this.#grip);
    }
    const panel = [...this.children].find((child) => child instanceof HeliosPanel) ?? null;
    if (panel !== this.#panel) {
      const previous = this.#panel;
      this.#panelWatch?.abort();
      this.#panelWatch = null;
      previous?.classList.remove('helios-window__panel');
      this.#panel = panel;
      if (panel) this.#adopt(panel);
      else if (previous && !this.#body.hasChildNodes() && (this.opened || this.opening)) {
        // The panel was taken out, to a dock: nothing is left to show.
        this.dismiss('empty');
      }
      this.requestUpdate();
    }
    // The grip is the last stop of the Tab key.
    if (this.lastElementChild !== this.#grip) this.append(this.#grip);
  }

  #adopt(panel) {
    panel.classList.add('helios-window__panel');
    // What the window was given wins; else the window is where the panel remembers it.
    const position = panel.position;
    if ((this.x === null || this.y === null) && position) {
      setInternal(this, 'x', position.x);
      setInternal(this, 'y', position.y);
    }
    if (!(this.width > 0) && panel.width > 0) setInternal(this, 'width', panel.width);
    if (this.height === null && panel.height > 0) setInternal(this, 'height', panel.height);
    panel.dock = 'float';
    panel.movable = this.movable;
    this.#writePanel();
    this.#panelWatch = new AbortController();
    const { signal } = this.#panelWatch;
    // The panel closed: so does its frame.
    panel.addEventListener('helios-close', (event) => {
      if (event.target === panel && event.detail?.reason !== 'removed') this.dismiss(event.detail?.reason ?? 'api');
    }, { signal });
    // The panel's state was set from outside (an arrangement was restored): the window follows.
    panel.addEventListener('helios-state-change', (event) => {
      if (event.target === panel) this.#readPanel();
    }, { signal });
    // A collapsed panel is only its header: the grip would lie over the header's buttons.
    panel.addEventListener('helios-collapse-change', (event) => {
      if (event.target === panel) this.requestUpdate();
    }, { signal });
  }

  // The panel carries the saved state: place and size are written to it.
  #writePanel() {
    const panel = this.#panel;
    if (!panel) return;
    if (this.x !== null && this.y !== null) {
      const position = panel.position;
      if (position?.x !== this.x || position?.y !== this.y) panel.position = { x: this.x, y: this.y };
    }
    if (this.width > 0 && panel.width !== this.width) panel.width = this.width;
    if ((panel.height ?? null) !== this.height) panel.height = this.height;
  }

  #readPanel() {
    const panel = this.#panel;
    if (!panel || this.#moving || this.#resizing) return;
    const position = panel.position;
    if (position) {
      setInternal(this, 'x', position.x);
      setInternal(this, 'y', position.y);
    }
    if (panel.width > 0) setInternal(this, 'width', panel.width);
    setInternal(this, 'height', panel.height ?? null);
  }

  #syncChrome() {
    const panel = this.#panel;
    const name = this.heading || this.t('window.untitled');
    this.setAttribute('data-content', panel ? 'panel' : 'host');
    this.#header.hidden = Boolean(panel);
    this.#content.hidden = Boolean(panel);
    this.#header.toggleAttribute('data-movable', this.movable);
    this.#icon.toggleAttribute('hidden', !this.icon);
    if (this.icon) setIcon(this.#icon, this.icon, { icons: this.context('registry')?.icons ?? null });
    this.#close.hidden = !this.closable;
    this.#close.label = this.t('window.close', { name });
    this.#close.hint = this.t('window.closeHint');
    this.#grip.hidden = !this.resizable || Boolean(panel?.collapsed);
    this.#grip.setAttribute('aria-label', this.t(panel ? 'window.resize' : 'window.resizeWindow'));
    // Named by the title that is shown: the panel's, or the window's own.
    const title = panel ? this.#panelTitle(panel) : this.#title;
    if (title) {
      this.setAttribute('aria-labelledby', title.id);
      this.removeAttribute('aria-label');
    } else {
      this.removeAttribute('aria-labelledby');
      this.setAttribute('aria-label', panel?.heading || name);
    }
  }

  #panelTitle(panel) {
    if (panel.header !== 'full') return null;
    const title = panel.headerElement?.titleElement ?? null;
    return title?.id ? title : null;
  }

  #attachTooltip() {
    this.#releaseTooltip?.();
    this.#releaseTooltip = this.context('tooltips')?.attach(this.#grip, {
      text: () => this.t(this.#panel ? 'window.resizeHint' : 'window.resizeWindowHint'),
      kind: 'hint',
    }) ?? null;
  }

  #write(frame) {
    const signature = `${frame.left}|${frame.top}|${frame.width}|${frame.height}|${frame.maxHeight}`;
    this.#shown = frame;
    if (signature === this.#written) return;
    this.#written = signature;
    const { style } = this;
    style.left = `${frame.left}px`;
    style.top = `${frame.top}px`;
    style.inlineSize = `${frame.width}px`;
    style.maxBlockSize = `${frame.maxHeight}px`;
    style.blockSize = frame.height === null ? '' : `${frame.height}px`;
    this.toggleAttribute('data-sized', frame.height !== null);
  }

  #isHandle(target) {
    if (!target?.closest) return false;
    if (this.#panel) return Boolean(this.#panel.headerElement?.canDragFrom(target));
    return this.#header.contains(target) && !target.closest(NOT_A_HANDLE);
  }

  // --- Moving ---------------------------------------------------------

  // Something else may move the window in its place.
  #mayMove() {
    return this.emit('helios-window-move-start', { x: this.#shown?.left ?? 0, y: this.#shown?.top ?? 0 }, { cancelable: true });
  }

  #beginMove() {
    if (!this.#shown) return false;
    this.#moving = { left: this.#shown.left, top: this.#shown.top };
    // The window keeps its size while it moves, and is solid.
    this.setAttribute('data-moving', '');
    return true;
  }

  #moveBy(dx, dy) {
    const start = this.#moving;
    if (!start) return;
    start.x = Math.round(start.left + dx);
    start.y = Math.round(start.top + dy);
    this.style.left = `${start.x}px`;
    this.style.top = `${start.y}px`;
    this.#written = '';
  }

  #endMove(cancelled) {
    const start = this.#moving;
    this.#moving = null;
    this.removeAttribute('data-moving');
    if (!start) return;
    if (!cancelled && start.x !== undefined) this.#place(start.x, start.y);
    else {
      this.#written = '';
      this.fit();
    }
  }

  // A position the user chose: kept, written to the panel, announced.
  #place(x, y) {
    setInternal(this, 'x', x);
    setInternal(this, 'y', y);
    this.#writePanel();
    this.#written = '';
    this.fit();
    this.emit('helios-window-move', { x, y });
  }

  // --- Resizing -------------------------------------------------------

  #beginResize() {
    if (!this.#shown || !this.#manager) return false;
    this.#resizing = {
      left: this.#shown.left,
      top: this.#shown.top,
      width: this.offsetWidth,
      height: this.offsetHeight,
      rtl: this.ownerDocument.defaultView.getComputedStyle(this).direction === 'rtl',
      before: { x: this.x, y: this.y, width: this.width, height: this.height },
    };
    this.setAttribute('data-resizing', '');
    this.#grip.setAttribute('data-active', '');
    return true;
  }

  #resizeBy(dx, dy) {
    const start = this.#resizing;
    if (!start) return;
    this.#size(start, start.rtl ? start.width - dx : start.width + dx, start.height + dy);
  }

  // Applies a size within the limits; `null` leaves a side as it is. In a
  // right-to-left page the grip is at the left corner, and the right edge
  // stays where it is.
  #size(start, width, height) {
    const bounds = this.#manager.bounds;
    if (width !== null) {
      const right = start.left + start.width;
      const room = start.rtl ? right : bounds.width - start.left;
      const next = Math.round(clamp(width, this.minWidth, Math.max(this.minWidth, Math.min(this.maxWidth, room))));
      setInternal(this, 'width', next);
      if (start.rtl) setInternal(this, 'x', right - next);
    }
    if (height !== null) {
      const most = Math.max(this.minHeight, bounds.height - start.top - this.edgeGap);
      setInternal(this, 'height', Math.round(clamp(height, this.minHeight, most)));
    }
    this.fit();
  }

  #endResize(cancelled) {
    const start = this.#resizing;
    this.#resizing = null;
    this.removeAttribute('data-resizing');
    this.#grip.removeAttribute('data-active');
    if (!start) return;
    if (cancelled) {
      for (const [name, value] of Object.entries(start.before)) setInternal(this, name, value);
      this.fit();
      return;
    }
    this.#resized();
  }

  #resized() {
    this.#writePanel();
    this.fit();
    this.emit('helios-window-resize', { width: this.width, height: this.height });
  }

  // A double press on the grip: the height of the content again.
  #fitContentHeight() {
    if (!this.resizable || this.height === null) return;
    setInternal(this, 'height', null);
    this.#resized();
  }

  #onGripKeydown(event) {
    if (!this.resizable || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      this.#fitContentHeight();
      return;
    }
    const step = event.shiftKey ? 1 : KEY_STEP;
    const moves = { ArrowRight: [step, 0], ArrowLeft: [-step, 0], ArrowDown: [0, step], ArrowUp: [0, -step] };
    const move = moves[event.key];
    if (!move || !this.#shown || !this.#manager) return;
    event.preventDefault();
    const start = {
      left: this.#shown.left,
      top: this.#shown.top,
      width: this.offsetWidth,
      height: this.offsetHeight,
      rtl: this.ownerDocument.defaultView.getComputedStyle(this).direction === 'rtl',
    };
    const [dx, dy] = move;
    // An arrow changes one side; the other keeps what it has, a height of the content included.
    this.#size(start, dx === 0 ? null : (start.rtl ? start.width - dx : start.width + dx), dy === 0 ? null : start.height + dy);
    this.#resized();
  }

  // Alt and an arrow key, with focus in the title bar: moves the window.
  #onKeydown(event) {
    if (!event.altKey || event.ctrlKey || event.metaKey || !this.movable || !this.#shown) return;
    const step = event.shiftKey ? 1 : KEY_STEP;
    const moves = { ArrowRight: [step, 0], ArrowLeft: [-step, 0], ArrowDown: [0, step], ArrowUp: [0, -step] };
    const move = moves[event.key];
    if (!move) return;
    const header = this.#panel ? this.#panel.headerElement : this.#header;
    if (!header?.contains(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
    this.#place(Math.round(this.#shown.left + move[0]), Math.round(this.#shown.top + move[1]));
  }
}
