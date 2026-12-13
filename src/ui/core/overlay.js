/**
 * The overlay layer: where menus, popovers, tooltips, drag guides and notices
 * are mounted, so that they stay inside their scope's theme and above its panels.
 *
 * Specification: docs/ui/spec/01_architecture.md, section 9.
 */
import { PopoverStack } from './popovers.js';
import { TooltipService } from './tooltips.js';

const SIDES = Object.freeze(['top', 'bottom', 'left', 'right']);
const OPPOSITE = Object.freeze({ top: 'bottom', bottom: 'top', left: 'right', right: 'left' });
const fallbackLayers = new WeakMap();

function toRect(anchor) {
  if (!anchor) return null;
  if (typeof anchor.getBoundingClientRect === 'function') return anchor.getBoundingClientRect();
  const x = anchor.x ?? anchor.left ?? 0;
  const y = anchor.y ?? anchor.top ?? 0;
  const width = anchor.width ?? 0;
  const height = anchor.height ?? 0;
  return { x, y, left: x, top: y, width, height, right: x + width, bottom: y + height };
}

/**
 * Computes where an overlay goes: on the preferred side of the anchor, on the
 * opposite side when it does not fit there, and never closer than `margin` to
 * the edge of the bounds.
 *
 * @param {{ left: number, top: number, right: number, bottom: number, width: number, height: number }} anchor - The anchor rectangle.
 * @param {{ width: number, height: number }} size - The overlay's size.
 * @param {{ left: number, top: number, right: number, bottom: number }} bounds - The scope's rectangle, in the same coordinates.
 * @param {{ placement?: string, offset?: number, margin?: number, rtl?: boolean }} [options] - `placement` is a side (`top`, `bottom`, `left`, `right`) with an optional alignment (`-start`, `-center`, `-end`). Default `bottom-start`.
 * @returns {{ x: number, y: number, placement: string, side: string, align: string }}
 */
export function computePlacement(anchor, size, bounds, { placement = 'bottom-start', offset = 6, margin = 8, rtl = false } = {}) {
  let [side, align = 'center'] = String(placement).split('-');
  if (!SIDES.includes(side)) side = 'bottom';
  const vertical = side === 'top' || side === 'bottom';
  const room = {
    top: anchor.top - bounds.top - margin - offset,
    bottom: bounds.bottom - anchor.bottom - margin - offset,
    left: anchor.left - bounds.left - margin - offset,
    right: bounds.right - anchor.right - margin - offset,
  };
  const needed = vertical ? size.height : size.width;
  if (room[side] < needed && room[OPPOSITE[side]] > room[side]) side = OPPOSITE[side];

  let x;
  let y;
  const start = rtl ? 'end' : 'start';
  if (vertical) {
    y = side === 'top' ? anchor.top - offset - size.height : anchor.bottom + offset;
    if (align === 'center') x = anchor.left + (anchor.width - size.width) / 2;
    else if (align === start) x = anchor.left;
    else x = anchor.right - size.width;
  } else {
    x = side === 'left' ? anchor.left - offset - size.width : anchor.right + offset;
    if (align === 'center') y = anchor.top + (anchor.height - size.height) / 2;
    else if (align === 'start') y = anchor.top;
    else y = anchor.bottom - size.height;
  }
  const maxX = Math.max(bounds.left + margin, bounds.right - margin - size.width);
  const maxY = Math.max(bounds.top + margin, bounds.bottom - margin - size.height);
  x = Math.min(Math.max(x, bounds.left + margin), maxX);
  y = Math.min(Math.max(y, bounds.top + margin), maxY);
  return { x, y, side, align, placement: `${side}-${align}` };
}

/**
 * One scope's overlay layer. The layer's element is created the first time
 * something is mounted.
 *
 * @public
 */
export class OverlayLayer {
  #host;
  #detached;
  #topLayer;
  #element = null;
  #mounts = new Set();
  #stopWatching = null;
  #tooltips = null;
  #popovers = null;
  #services = new Map();
  #modals = [];
  #modalShown = false;

  /**
   * @param {object} options
   * @param {Element | ShadowRoot} options.host - The node the layer is appended to, as its last child.
   * @param {boolean} [options.detached=false] - `true` when the host has no box of its own (a `<helios-scope>`, or the page): the layer then covers the viewport.
   * @param {boolean} [options.topLayer=false] - Shows the layer in the top layer of the browser while it holds something. For the layer of a modal dialog: what the dialog opens must lie above it and be inside it, or it could not be pressed.
   */
  constructor({ host, detached = false, topLayer = false }) {
    this.#host = host;
    this.#detached = detached || topLayer;
    this.#topLayer = topLayer;
  }

  /** The layer element, created on demand. @returns {HTMLElement} */
  get element() {
    if (!this.#element) {
      const doc = this.#host.ownerDocument ?? this.#host;
      const layer = doc.createElement('div');
      layer.className = 'helios-overlay-layer';
      if (this.#detached) layer.setAttribute('data-detached', '');
      if (this.#topLayer) layer.setAttribute('popover', 'manual');
      this.#element = layer;
    }
    // Last in its host. A layer that shows something stays where it is:
    // moving it would disconnect the windows and overlays inside it.
    const misplaced = this.#element.parentNode !== this.#host;
    if (misplaced || (this.#element.nextSibling && !this.#element.firstChild)) this.#host.append(this.#element);
    // Above the dialog it belongs to. A layer that was taken out left the top layer by itself.
    if (this.#topLayer && this.#element.isConnected && !this.#element.matches(':popover-open')) this.#element.showPopover();
    return this.#element;
  }

  /**
   * A service that belongs to this layer: one object per name, created on
   * first use and destroyed with the layer. The window manager of a scope
   * without a workspace is kept this way.
   * @template T
   * @param {string} name
   * @param {(layer: OverlayLayer) => T} create - Called once. An object with a `destroy()` method is destroyed with the layer.
   * @returns {T}
   */
  service(name, create) {
    if (!this.#services.has(name)) this.#services.set(name, create(this));
    return this.#services.get(name);
  }

  /** The tooltip service of this layer, created on first use. @returns {TooltipService} */
  get tooltips() {
    return (this.#tooltips ??= new TooltipService(this));
  }

  /** The open popovers of this layer: light dismiss and Escape. @returns {PopoverStack} */
  get popovers() {
    return (this.#popovers ??= new PopoverStack());
  }

  /** How many overlays are mounted. @returns {number} */
  get count() { return this.#mounts.size; }

  /**
   * Mounts an element in the layer.
   * @param {HTMLElement} element
   * @param {object} [options]
   * @param {Element | { x: number, y: number, width?: number, height?: number } | null} [options.anchor] - What the overlay is placed against. Without an anchor the element is only appended.
   * @param {string} [options.placement='bottom-start']
   * @param {number} [options.offset=6] - Distance from the anchor, in pixels.
   * @param {number} [options.margin=8] - Least distance from the scope's edge.
   * @param {boolean} [options.modal=false] - For a `<dialog>`: open it with `showModal()`.
   * @param {'guide' | 'popover' | 'tooltip' | 'notice'} [options.layer='popover'] - The stacking layer.
   * @param {boolean} [options.matchWidth=false] - Give the overlay at least the anchor's width.
   * @param {(context: { anchor: DOMRect, size: { width: number, height: number }, bounds: DOMRect, rtl: boolean }) => { x: number, y: number, placement?: string }} [options.place] - Computes the place instead of `placement`: the top left corner in the coordinates of `bounds`' viewport.
   * @returns {{ element: HTMLElement, placement: string | null, update(): void, replace(options: object): void, remove(): void }} `replace` changes `anchor`, `placement`, `offset`, `margin`, `matchWidth` or `place` of a mounted overlay and places it again.
   */
  mount(element, { anchor = null, placement = 'bottom-start', offset = 6, margin = 8, modal = false, layer = 'popover', matchWidth = false, place = null } = {}) {
    const layerElement = this.element;
    element.setAttribute('data-layer', layer);
    element.toggleAttribute('data-modal', Boolean(modal));
    layerElement.append(element);
    let how = { anchor, placement, offset, margin, matchWidth, place };
    const mount = {
      element,
      placement: null,
      update: () => {
        if (!how.anchor || !element.isConnected) return;
        const anchorRect = toRect(how.anchor);
        const bounds = layerElement.getBoundingClientRect();
        element.style.minInlineSize = how.matchWidth ? `${anchorRect.width}px` : '';
        const view = layerElement.ownerDocument.defaultView;
        const rtl = view?.getComputedStyle?.(layerElement).direction === 'rtl';
        const size = { width: element.offsetWidth, height: element.offsetHeight };
        const position = how.place
          ? how.place({ anchor: anchorRect, size, bounds, rtl })
          : computePlacement(anchorRect, size, bounds, { placement: how.placement, offset: how.offset, margin: how.margin, rtl });
        element.style.left = `${Math.round(position.x - bounds.left)}px`;
        element.style.top = `${Math.round(position.y - bounds.top)}px`;
        const placed = position.placement ?? how.placement;
        element.setAttribute('data-placement', placed);
        mount.placement = placed;
      },
      replace: (next) => {
        how = { ...how, ...next };
        mount.update();
      },
      remove: () => {
        if (!this.#mounts.delete(mount)) return;
        if (modal && typeof element.close === 'function' && element.open) element.close();
        element.remove();
        this.#watch();
        // An empty layer leaves the page. One that holds the windows stays.
        if (this.#mounts.size === 0 && !this.#element?.firstChild) this.#element?.remove();
      },
    };
    this.#mounts.add(mount);
    if (modal && typeof element.showModal === 'function') {
      if (!element.open) element.showModal();
    } else {
      mount.update();
    }
    this.#watch();
    return mount;
  }

  /**
   * Shows one modal at a time: `show` runs now when no modal of this layer is
   * shown, and otherwise after the ones before it have closed.
   * @param {() => (void | Promise<unknown>)} show - Shows the modal. Returns a promise that settles when it has closed.
   * @param {() => void} [abandon] - Called instead of `show` when the layer is destroyed first.
   * @returns {() => void} Takes the modal out of the queue. No effect once `show` ran.
   */
  enqueueModal(show, abandon) {
    const entry = { show, abandon };
    this.#modals.push(entry);
    this.#nextModal();
    return () => {
      const index = this.#modals.indexOf(entry);
      if (index >= 0) this.#modals.splice(index, 1);
    };
  }

  #nextModal() {
    if (this.#modalShown) return;
    const entry = this.#modals.shift();
    if (!entry) return;
    this.#modalShown = true;
    const done = () => {
      this.#modalShown = false;
      this.#nextModal();
    };
    let closed;
    try {
      closed = entry.show();
    } catch (error) {
      done();
      throw error;
    }
    Promise.resolve(closed).then(done, done);
  }

  /** Repositions every anchored overlay. */
  update() {
    for (const mount of this.#mounts) mount.update();
  }

  /** Removes every overlay and the layer element. */
  destroy() {
    this.#tooltips?.destroy();
    this.#tooltips = null;
    this.#popovers?.destroy();
    this.#popovers = null;
    for (const service of this.#services.values()) service?.destroy?.();
    this.#services.clear();
    for (const entry of this.#modals.splice(0)) entry.abandon?.();
    for (const mount of [...this.#mounts]) mount.remove();
    this.#stopWatching?.();
    this.#stopWatching = null;
    this.#element?.remove();
    this.#element = null;
  }

  // Repositions on scroll of any ancestor and on resize of the scope, only
  // while something is mounted.
  #watch() {
    if (this.#mounts.size === 0) {
      this.#stopWatching?.();
      this.#stopWatching = null;
      return;
    }
    if (this.#stopWatching || !this.#element) return;
    const doc = this.#element.ownerDocument;
    const view = doc.defaultView;
    const update = () => this.update();
    doc.addEventListener('scroll', update, { capture: true, passive: true });
    view?.addEventListener('resize', update, { passive: true });
    const observer = typeof view?.ResizeObserver === 'function' ? new view.ResizeObserver(update) : null;
    observer?.observe(this.#element);
    this.#stopWatching = () => {
      doc.removeEventListener('scroll', update, { capture: true });
      view?.removeEventListener('resize', update);
      observer?.disconnect();
    };
  }
}

/**
 * The overlay layer of a document or shadow root: what a component outside
 * any workspace or scope gets. It is appended to the root on first use.
 * @param {Document | ShadowRoot} root
 * @returns {OverlayLayer}
 */
export function overlayForRoot(root) {
  let layer = fallbackLayers.get(root);
  if (!layer) {
    layer = new OverlayLayer({ host: root.nodeType === 9 ? root.body : root, detached: true });
    fallbackLayers.set(root, layer);
  }
  return layer;
}
