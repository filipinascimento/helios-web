import { contextOf } from '../../core/context.js';
import { createElement } from '../../core/HeliosElement.js';
import { activeElementOf, firstFocusable } from '../../core/focus.js';
import { HeliosSurface } from '../surfaces/HeliosSurface.js';
import { popoverStyles } from './HeliosPopover.styles.js';

/** Where a popover may open, as the property `placement` takes it. */
export const POPOVER_PLACEMENTS = Object.freeze(['bottom-start', 'bottom', 'bottom-end', 'top-start', 'top', 'top-end', 'start', 'end']);

/**
 * A small surface that belongs to an element, its anchor: a colour picker, a
 * list to choose from, a short form. It opens beside the anchor, on the side
 * `placement` names, on the opposite side when there is no room, and never
 * outside its scope. The menu and the drawer are popovers.
 *
 * A popover is shown in the overlay layer of the scope its anchor is in, so
 * it has the theme of that scope and lies above its panels. One written in
 * the page waits where it was written, hidden, and returns there when it
 * closes; one made with `HeliosPopover.open()` leaves the page when it closes.
 *
 * A press outside, Escape, focus that moves elsewhere and an anchor that
 * scrolls out of view close it (unless `dismissal` is `'manual'`). A popover
 * opened from inside another one stays open with it, and Escape closes the
 * innermost only.
 *
 * @public
 * @fires helios-open - after the popover was shown and placed
 * @fires helios-before-close - `{ reason }`, cancellable
 * @fires helios-close - `{ reason }`: `'outside'`, `'escape'`, `'focus'`, `'anchor'` (the anchor left the view), `'trigger'`, `'parent'`, `'removed'`, `'user'` or `'api'`
 * @example
 * const popover = HeliosPopover.open(button, form, { placement: 'bottom-end', heading: 'Label' });
 * popover.addEventListener('helios-close', () => save(form));
 */
export class HeliosPopover extends HeliosSurface {
  static tag = 'helios-popover';

  static styles = [popoverStyles];

  static properties = {
    /** The element the popover belongs to, or its id. Required to open. */
    anchor: { type: Object, attribute: 'anchor', default: null },
    /** The preferred side: `'bottom-start'`, `'bottom'`, `'bottom-end'`, `'top-start'`, `'top'`, `'top-end'`, `'start'` or `'end'`. The opposite side is taken when there is no room. */
    placement: { type: String, default: 'bottom-start', values: ['bottom-start', 'bottom', 'bottom-end', 'top-start', 'top', 'top-end', 'start', 'end'] },
    /** The gap to the anchor, in pixels. */
    offset: { type: Number, default: 4 },
    /** `'auto'`: a press outside, Escape, focus that moves elsewhere and an anchor that scrolls out of view close the popover. `'manual'`: only `close()` does, and the removal of the anchor. */
    dismissal: { type: String, default: 'auto', values: ['auto', 'manual'] },
    /** At least as wide as the anchor, for a list that opens from a field. */
    matchWidth: { type: Boolean, attribute: 'match-width', default: false },
    /** Whether focus moves into the popover when it opens. */
    focusOnOpen: { type: Boolean, attribute: false, default: true },
  };

  /**
   * Creates a popover for an anchor and opens it. The popover leaves the page
   * when it closes.
   * @param {Element} anchor
   * @param {Node | string | Array<Node | string> | null} [content]
   * @param {object} [options] - Properties of the popover: `placement`, `offset`, `heading`, `dismissal`, `matchWidth` and those of a subclass.
   * @returns {HeliosPopover} The popover, of the class this is called on.
   */
  static open(anchor, content = null, options = {}) {
    const popover = createElement(anchor.ownerDocument, this, { ...options, anchor }, [content].flat());
    popover.#transient = true;
    popover.open();
    return popover;
  }

  #transient = false;
  #origin = null;             // where a popover written in the page waits
  #mount = null;
  #stack = null;
  #leaveStack = null;
  #bound = null;              // the anchor that shows the state
  #announced = null;          // what this popover wrote as the `aria-haspopup` of that anchor; `null` when it wrote none
  #namedBy = null;            // the id of the anchor, while the anchor names the popover
  #observers = [];
  #focusBack = null;

  /** The role of the popover unless the host sets one. A subclass names another. @protected */
  static role = 'dialog';

  /** What the anchor announces with `aria-haspopup`. @protected */
  static popupKind = 'dialog';

  /**
   * What the anchor announces with `aria-haspopup` now: the `popupKind` of
   * the class. A subclass whose kind follows what it holds answers here, and
   * calls `announceToAnchor()` when the answer changes. Empty: the anchor
   * announces no popup. It is then a button that shows and hides what it
   * controls, which `aria-expanded` and `aria-controls` say.
   * @protected
   * @returns {string}
   */
  get anchorPopup() {
    return this.constructor.popupKind;
  }

  /**
   * Writes on the anchor what it opens (`anchorPopup`). The word of the
   * class (`popupKind`) and what this popover wrote are a popover's to
   * change: a menu that opened from the anchor before may have left the
   * word. An anchor that says another word keeps it.
   * @protected
   */
  announceToAnchor() {
    const anchor = this.#bound;
    if (!anchor) return;
    const kind = this.anchorPopup;
    const said = anchor.getAttribute('aria-haspopup');
    if (said !== null && !this.#wrote(said)) return;
    if (kind && said !== kind) anchor.setAttribute('aria-haspopup', kind);
    else if (!kind && said !== null) anchor.removeAttribute('aria-haspopup');
    this.#announced = kind || null;
  }

  // Whether an `aria-haspopup` is a word a popover of this class writes, and not the anchor's own.
  #wrote(said) {
    return said === this.#announced || said === this.constructor.popupKind;
  }

  render() {
    super.render();
    if (!this.hasAttribute('role')) this.setAttribute('role', this.constructor.role);
    if (!this.hasAttribute('tabindex')) this.tabIndex = -1;
    // Closed until it is opened.
    this.hidden = true;
  }

  renderBody() {
    return this.el('div', { class: 'helios-popover__body' });
  }

  connected() {
    this.#bind(this.anchorElement);
  }

  disconnected() {
    // A move to the overlay layer and back attaches the popover again at once.
    queueMicrotask(() => {
      if (!this.isConnected) this.dismiss('removed');
    });
  }

  applyHeading(heading) {
    super.applyHeading(heading);
    this.#nameByAnchor();
  }

  update(changed) {
    super.update(changed);
    if (changed.has('anchor')) this.#bind(this.anchorElement);
    if (this.opened && ['anchor', 'placement', 'offset', 'matchWidth'].some((name) => changed.has(name))) this.#remount();
  }

  /** The anchor as an element: the one given, or the one with the given id in the same document or shadow tree. @returns {Element | null} */
  get anchorElement() {
    const anchor = this.anchor;
    if (!anchor) return null;
    if (typeof anchor !== 'string') return anchor;
    const root = this.#origin?.root ?? this.getRootNode();
    return root.getElementById?.(anchor) ?? this.ownerDocument.getElementById(anchor);
  }

  /** Where the popover lies now, as the overlay layer placed it: a side and an alignment, such as `'top-start'`; `null` while it is closed. @returns {string | null} */
  get placed() {
    return this.#mount?.placement ?? null;
  }

  /** Opens a closed popover and closes an open one (with the reason `'trigger'`). */
  toggle() {
    if (this.opened || this.opening) this.close('trigger');
    else this.open();
  }

  /** Places the popover again. It does so itself when something scrolls, when the scope is resized and when the anchor or the popover changes size. */
  reposition() {
    this.#mount?.update();
  }

  /**
   * Where focus goes when the popover opens: the first element in it that
   * takes focus, else the popover itself. A subclass chooses another.
   * @protected
   * @returns {HTMLElement}
   */
  focusTargetOnOpen() {
    return firstFocusable(this) ?? this;
  }

  /**
   * The placement the overlay layer is asked for: a side (`top`, `bottom`,
   * `left`, `right`) and an alignment. A subclass computes its own.
   * @protected
   * @param {boolean} rtl
   * @returns {{ placement?: string, offset?: number, margin?: number, place?: Function }} Options of `OverlayLayer.mount`.
   */
  mountOptions(rtl) {
    const side = { start: rtl ? 'right-start' : 'left-start', end: rtl ? 'left-start' : 'right-start' };
    return { placement: side[this.placement] ?? this.placement, offset: this.offset, margin: 8 };
  }

  showSurface() {
    const anchor = this.anchorElement;
    if (!anchor?.isConnected) throw new Error(`Helios UI: <${this.localName}> needs an anchor that is in the page to open.`);
    const overlay = contextOf(anchor, 'overlay');
    // A popover written in the page returns to where it was written.
    if (this.isConnected && !this.#transient && this.parentNode !== overlay.element) {
      this.#origin = { parent: this.parentNode, next: this.nextSibling, root: this.getRootNode() };
    }
    if (!this.id) this.id = this.uid('popover');
    this.#bind(anchor);
    this.#nameByAnchor();
    const doc = anchor.ownerDocument;
    const active = activeElementOf(anchor);
    this.#focusBack = active && active !== doc.body ? active : null;
    // Shown before it is placed: a hidden element has no size.
    this.hidden = false;
    this.#place(overlay, anchor);
    anchor.setAttribute('aria-expanded', 'true');
    anchor.setAttribute('aria-controls', this.id);
    this.#stack = overlay.popovers;
    this.#leaveStack = this.#stack.add({
      element: this,
      anchor: () => this.anchorElement,
      light: () => this.dismissal === 'auto',
      close: (reason) => {
        // The scope ends, or the popover it was opened from closed: nothing is asked.
        if (reason === 'removed' || reason === 'parent') this.dismiss(reason);
        else this.close(reason);
      },
    });
    this.#observe(anchor);
    // Placed again once what it holds was drawn, and only then does focus move in.
    return Promise.resolve(this.updateComplete).then(() => {
      if (!this.#mount) return;
      this.#mount.update();
      if (this.focusOnOpen) this.focusTargetOnOpen().focus({ preventScroll: true });
    });
  }

  hideSurface(reason) {
    const anchor = this.#bound;
    const active = activeElementOf(this);
    // Focus that was in the popover, or in one opened from it, goes back to the
    // anchor. A press elsewhere then moves it on to what was pressed.
    const inside = this.contains(active) || Boolean(this.#stack?.owns(this, active));
    this.#stack = null;
    for (const observer of this.#observers.splice(0)) observer.disconnect();
    const leave = this.#leaveStack;
    this.#leaveStack = null;
    leave?.();
    this.#mount?.remove();
    this.#mount = null;
    this.hidden = true;
    if (anchor) {
      anchor.setAttribute('aria-expanded', 'false');
      anchor.removeAttribute('aria-controls');
    }
    const origin = this.#origin;
    this.#origin = null;
    if (origin && reason !== 'removed' && origin.parent.isConnected) {
      origin.parent.insertBefore(this, origin.next?.parentNode === origin.parent ? origin.next : null);
    }
    const back = this.#focusBack;
    this.#focusBack = null;
    if (inside && reason !== 'focus') {
      // To the anchor; to what had focus before when the anchor does not take focus.
      if (anchor?.isConnected) anchor.focus?.({ preventScroll: true });
      if (activeElementOf(anchor) !== anchor && back?.isConnected) back.focus({ preventScroll: true });
    }
  }

  #place(overlay, anchor) {
    const view = anchor.ownerDocument.defaultView;
    const rtl = view.getComputedStyle(anchor).direction === 'rtl';
    this.#mount = overlay.mount(this, { anchor, layer: 'popover', matchWidth: this.matchWidth, ...this.mountOptions(rtl) });
  }

  // The anchor, the placement or the gap changed while the popover is open.
  #remount() {
    const anchor = this.anchorElement;
    if (!anchor?.isConnected || !this.#mount) return;
    for (const observer of this.#observers.splice(0)) observer.disconnect();
    this.#bind(anchor);
    anchor.setAttribute('aria-expanded', 'true');
    anchor.setAttribute('aria-controls', this.id);
    const view = anchor.ownerDocument.defaultView;
    const rtl = view.getComputedStyle(anchor).direction === 'rtl';
    // The same element stays in the layer: only how it is placed changes.
    if (contextOf(anchor, 'overlay').element !== this.parentNode) return;
    this.#mount.replace({ anchor, matchWidth: this.matchWidth, place: null, ...this.mountOptions(rtl) });
    this.#observe(anchor);
  }

  // The anchor says that it opens something, and whether that is open.
  #bind(anchor) {
    if (anchor === this.#bound) return;
    const previous = this.#bound;
    if (previous) {
      previous.removeAttribute('aria-expanded');
      previous.removeAttribute('aria-controls');
      const said = previous.getAttribute('aria-haspopup');
      if (said !== null && this.#wrote(said)) previous.removeAttribute('aria-haspopup');
    }
    this.#bound = anchor ?? null;
    this.#announced = null;
    if (!anchor) return;
    this.announceToAnchor();
    if (!anchor.hasAttribute('aria-expanded')) anchor.setAttribute('aria-expanded', 'false');
  }

  // A dialog needs a name. A popover without a heading, and without a name its host gave, is named by its anchor,
  // as a menu is by the button that opens it. A subclass with another role names itself.
  #nameByAnchor() {
    if (this.#namedBy !== null && this.getAttribute('aria-labelledby') === this.#namedBy) this.removeAttribute('aria-labelledby');
    this.#namedBy = null;
    const anchor = this.#bound;
    if (!anchor || this.getAttribute('role') !== 'dialog') return;
    if (this.heading || this.hasAttribute('aria-label') || this.hasAttribute('aria-labelledby')) return;
    if (!anchor.id) anchor.id = this.uid('anchor');
    this.setAttribute('aria-labelledby', anchor.id);
    this.#namedBy = anchor.id;
  }

  // Follows the anchor: placed again when it or the popover changes size, closed when it leaves the view.
  #observe(anchor) {
    const view = anchor.ownerDocument.defaultView;
    if (typeof view.ResizeObserver === 'function') {
      // The first report comes before the first paint: a popover whose content was drawn late is placed right from the start.
      const resize = new view.ResizeObserver(() => this.reposition());
      resize.observe(anchor);
      resize.observe(this);
      this.#observers.push(resize);
    }
    if (typeof view.IntersectionObserver === 'function') {
      // Closed when the anchor leaves the view: one that was never in view has not left it.
      // A manual popover stays until its anchor leaves the page.
      let inView = false;
      const watcher = new view.IntersectionObserver((entries) => {
        if (entries.at(-1).isIntersecting) inView = true;
        else if (this.opened && (!anchor.isConnected || (inView && this.dismissal === 'auto'))) this.close('anchor');
      });
      watcher.observe(anchor);
      this.#observers.push(watcher);
    }
  }
}
