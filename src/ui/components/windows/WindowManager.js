import { createElement } from '../../core/HeliosElement.js';
import { frameThrottle } from '../../core/timing.js';

/** How far apart windows without a chosen position are placed, in pixels. */
export const WINDOW_CASCADE_STEP = 24;

// Stacking numbers are given out in turn, and given out again from 1 past this one.
const RENUMBER_AT = 1000;

/**
 * Holds the windows of one workspace or scope: where they are placed, which
 * one is on top, and how they follow the size of the space they float in.
 *
 * A workspace provides its manager as the context `windows`. A scope without
 * a workspace gets one on first use: `HeliosWindow.managerFor(element)`.
 *
 * The windows lie in `layer`, the first child of the overlay layer, so a
 * window's coordinates are those of the workspace, and every popover, menu
 * and tooltip is drawn above every window.
 *
 * @public
 * @example
 * const windows = HeliosWindow.managerFor(document.querySelector('helios-scope'));
 * const notes = windows.open(document.querySelector('#notes'), { heading: 'Notes', x: 40, y: 60 });
 * windows.bringToFront(notes);
 */
export class WindowManager {
  #overlay;
  #windowClass;
  #layer = null;
  #observer = null;
  #size = null;
  #order = [];               // back to front
  #slots = new Map();        // window to its place in the cascade
  #counter = 0;
  #fitSoon = frameThrottle(() => this.fitAll());

  /**
   * @param {object} options
   * @param {import('../../core/overlay.js').OverlayLayer} options.overlay - The overlay layer the windows are shown in.
   * @param {Function} [options.windowClass] - The class `open()` creates: `HeliosWindow` or a subclass.
   */
  constructor({ overlay, windowClass = null }) {
    if (!overlay) throw new TypeError('Helios UI: a window manager needs the overlay layer its windows are shown in.');
    this.#overlay = overlay;
    this.#windowClass = windowClass;
  }

  /**
   * The element that holds the windows, created on first use.
   * @returns {HTMLElement}
   */
  get layer() {
    if (!this.#layer) {
      const host = this.#overlay.element;
      const layer = host.ownerDocument.createElement('div');
      layer.className = 'helios-window-layer';
      layer.setAttribute('data-layer', 'windows');
      this.#layer = layer;
      const Observer = host.ownerDocument.defaultView?.ResizeObserver;
      if (typeof Observer === 'function') {
        this.#observer = new Observer((entries) => {
          const box = entries[entries.length - 1].contentRect;
          const changed = !this.#size || this.#size.width !== box.width || this.#size.height !== box.height;
          this.#size = { width: box.width, height: box.height };
          // Each window is fitted at most once per frame while the space changes size.
          if (changed && this.#order.length) this.#fitSoon();
        });
        this.#observer.observe(layer);
      }
    }
    // Under every other overlay; back in place when the overlay layer was built again.
    if (this.#layer.parentNode !== this.#overlay.element) this.#overlay.element.prepend(this.#layer);
    return this.#layer;
  }

  /**
   * The size of the space the windows float in.
   * @returns {{ width: number, height: number }}
   */
  get bounds() {
    if (!this.#size) {
      const layer = this.layer;
      this.#size = { width: layer.clientWidth, height: layer.clientHeight };
    }
    return this.#size;
  }

  /** The windows that are shown, from the one at the back to the one on top. @returns {HTMLElement[]} */
  get windows() {
    return [...this.#order];
  }

  /** The window on top, or `null`. @returns {HTMLElement | null} */
  get front() {
    return this.#order[this.#order.length - 1] ?? null;
  }

  /**
   * Creates a window around a panel or any element, shows it and returns it.
   * The window is removed from the page when it closes.
   * @param {Node | null} content - A `HeliosPanel`, or any content. The content is moved into the window.
   * @param {object} [options]
   * @param {number} [options.x] - The left edge. Without `x` and `y` the window is placed by the cascade.
   * @param {number} [options.y] - The top edge.
   * @param {number} [options.width]
   * @param {number | null} [options.height] - `null`: as tall as the content.
   * @param {string} [options.heading] - The title, for content that is not a panel.
   * @param {string} [options.icon] - An icon name, for content that is not a panel.
   * @param {Function} [options.windowClass] - The class to create. Default: the class the manager was given.
   * @param {object} [options.props] - More properties of the window: `closable`, `resizable`, `material`.
   * @returns {HTMLElement} The window.
   */
  open(content, { x, y, width, height, heading, icon, windowClass = null, props = {} } = {}) {
    const Window = windowClass ?? this.#windowClass;
    if (typeof Window !== 'function') throw new TypeError('Helios UI: this window manager was not given a window class. Use HeliosWindow.open(scope, content, options).');
    const layer = this.layer;
    const given = { ...props };
    for (const [name, value] of Object.entries({ x, y, width, height, heading, icon })) {
      if (value !== undefined) given[name] = value;
    }
    const made = createElement(layer.ownerDocument, Window, given);
    if (content !== null && content !== undefined) made.append(content);
    // The manager made the window, and takes it away when it has closed.
    made.addEventListener('helios-close', (event) => {
      if (event.target === made) made.remove();
    });
    layer.append(made);
    return made;
  }

  /**
   * Moves a window into the layer. For a window that was created somewhere
   * else: `<helios-window>` in the markup of a host.
   * @param {HTMLElement} window
   */
  adopt(window) {
    const layer = this.layer;
    if (window.parentNode !== layer) layer.append(window);
  }

  /**
   * Takes a window into the stacking order, on top. A window calls this when it is shown.
   * @param {HTMLElement} window
   */
  add(window) {
    if (!this.#order.includes(window)) {
      this.#order.push(window);
      this.#stack(window);
      this.#mark();
    }
    if (!this.#slots.has(window) && !hasPosition(window)) this.#slots.set(window, this.#freeSlot(window));
  }

  /**
   * Takes a window out of the stacking order. A window calls this when it closes.
   * @param {HTMLElement} window
   */
  remove(window) {
    const index = this.#order.indexOf(window);
    if (index < 0) return;
    this.#order.splice(index, 1);
    this.#slots.delete(window);
    window.removeAttribute('data-focus');
    this.#mark();
  }

  /**
   * Puts a window on top. Its place in the document does not change, so that
   * focus, a selection and an open picker inside it survive.
   * @param {HTMLElement} window
   * @returns {boolean} Whether the window was raised: `false` when it was on top already, or is not shown.
   */
  bringToFront(window) {
    const index = this.#order.indexOf(window);
    if (index < 0 || index === this.#order.length - 1) return false;
    this.#order.splice(index, 1);
    this.#order.push(window);
    this.#stack(window);
    this.#mark();
    window.emit?.('helios-window-front');
    return true;
  }

  /**
   * How far a window without a chosen position lies from the default place,
   * in pixels along each axis.
   * @param {HTMLElement} window
   * @returns {number}
   */
  cascadeOffset(window) {
    return (this.#slots.get(window) ?? 0) * WINDOW_CASCADE_STEP;
  }

  /**
   * Places the windows without a chosen position again, one step apart in
   * stacking order, so that none covers another exactly.
   */
  cascade() {
    this.#slots.clear();
    let slot = 0;
    for (const window of this.#order) {
      if (hasPosition(window)) continue;
      this.#slots.set(window, slot);
      slot += 1;
    }
    this.fitAll();
  }

  /** Fits every window to the space again. Called when the space changes size. */
  fitAll() {
    for (const window of [...this.#order]) window.fit?.();
  }

  /** Lets go of the layer and of every window. Called with the overlay layer the manager belongs to. */
  destroy() {
    this.#fitSoon.cancel();
    this.#observer?.disconnect();
    this.#observer = null;
    this.#layer?.remove();
    this.#layer = null;
    this.#order = [];
    this.#slots.clear();
    this.#size = null;
  }

  #stack(window) {
    this.#counter += 1;
    if (this.#counter > RENUMBER_AT) {
      this.#order.forEach((each, index) => { each.style.zIndex = String(index + 1); });
      this.#counter = this.#order.length;
    } else {
      window.style.zIndex = String(this.#counter);
    }
  }

  // The window on top carries data-focus.
  #mark() {
    const front = this.front;
    for (const window of this.#order) window.toggleAttribute('data-focus', window === front);
  }

  // The first place of the cascade that no other window without a position has.
  #freeSlot(window) {
    const used = new Set();
    for (const [other, slot] of this.#slots) {
      if (other !== window && !hasPosition(other)) used.add(slot);
    }
    let slot = 0;
    while (used.has(slot)) slot += 1;
    return slot;
  }
}

function hasPosition(window) {
  return window.x !== null && window.x !== undefined && window.y !== null && window.y !== undefined;
}
