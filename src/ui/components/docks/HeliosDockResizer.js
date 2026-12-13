/**
 * `<helios-dock-resizer>`: the divider between a dock and the graph.
 *
 * Specification: docs/ui/spec/07_docks_and_arrangement.md, section 5.
 */
import { HeliosElement } from '../../core/HeliosElement.js';
import { dragSession } from '../../core/pointer.js';
import { PANEL_WIDTH_RANGE } from '../../core/panelSpec.js';
import { ROW_HEIGHT_MIN } from './ArrangementModel.js';
import { dockResizerStyles } from './HeliosDockResizer.styles.js';

const STEP = 16;

const isRow = (side) => side === 'top' || side === 'bottom';

/**
 * The divider between a dock and the graph. Dragging it changes the width of
 * a side dock or the height of a row; the arrow keys move it 16 pixels the
 * way they point (1 pixel with Shift), and Home and End give the smallest
 * and the largest size. Escape during a drag returns the size the drag
 * started with.
 *
 * The divider lies in a layer of its own, not in the dock: it places itself
 * along the edge of `target`, and follows it. It is hidden while its target
 * shows nothing and in the phone layout.
 *
 * Each size is announced as `helios-dock-resize`. Unless a listener cancels
 * that event, the size is given to the arrangement of the workspace
 * (`resizeSide` or `resizeRow`), which stores it once when a drag ends.
 *
 * @public
 * @fires helios-dock-resize - `{ side, size, phase }`, cancellable. `size` is in pixels, `null` for a row that returns to the height of its content. `phase` is `'move'` during a drag, `'end'` at its release, `'cancel'` when it was abandoned (the size is then the one at the start), and `'key'` for a key.
 * @example
 * const resizer = createElement(document, HeliosDockResizer, { side: 'right', target: dock });
 * layer.append(resizer);
 */
export class HeliosDockResizer extends HeliosElement {
  static tag = 'helios-dock-resizer';

  static styles = [dockResizerStyles];

  static properties = {
    /** The side of the graph the dock is at. Also written as `data-side`. */
    side: { type: String, default: 'left', values: ['left', 'right', 'top', 'bottom'] },
    /** The dock or the row the divider resizes: the element it is placed along. */
    target: { type: Object, attribute: false, default: null },
    /** `true`: the divider is not shown, and the dock keeps its size. A workspace sets it when the user may not arrange panels. */
    disabled: { type: Boolean, default: false },
  };

  #line = null;
  #sizes = null;
  #frame = 0;
  #drag = null;

  render() {
    this.#line = this.el('span', { class: 'helios-dock-resizer__line' });
    this.append(this.#line);
  }

  connected() {
    this.tabIndex = 0;
    this.setAttribute('role', 'separator');
    this.#sizes = new ResizeObserver(() => this.#placeSoon());
    this.#observe();
    this.listen(this, 'keydown', (event) => this.#onKeydown(event));
    this.listen(this, 'pointerdown', () => this.focus({ preventScroll: true }));
    dragSession(this, this, {
      threshold: 1,
      start: () => this.#beginDrag(),
      move: ({ dx, dy }) => this.#dragBy(isRow(this.side) ? dy : dx),
      end: ({ dx, dy, cancelled }) => this.#endDrag(isRow(this.side) ? dy : dx, cancelled),
    });
    this.#placeSoon();
  }

  disconnected() {
    this.#sizes?.disconnect();
    this.#sizes = null;
    if (this.#frame) cancelAnimationFrame(this.#frame);
    this.#frame = 0;
    this.#drag?.release?.();
    this.#drag = null;
  }

  contextChanged(key) {
    if (key === 'layout' || key === 'arrangement') this.#placeSoon();
    else if (key === 'strings') this.requestUpdate();
  }

  update(changed) {
    const { side } = this;
    const orientation = isRow(side) ? 'horizontal' : 'vertical';
    this.setAttribute('data-side', side);
    this.setAttribute('aria-orientation', orientation);
    this.setAttribute('aria-label', this.t(`dock.resize.${side}`));
    this.#line.setAttribute('data-orientation', orientation);
    if (changed.has('target')) this.#observe();
    if (changed.has('side')) {
      // A divider that changed its side is placed from nothing.
      for (const name of ['left', 'top', 'width', 'height']) this.style.removeProperty(name);
    }
    this.#placeSoon();
  }

  /** The smallest and the largest size the divider gives, in pixels: those of its target, else those of a dock at that side. @returns {[number, number]} */
  get limits() {
    const limits = this.target?.limits;
    if (Array.isArray(limits) && limits.length === 2) return [Number(limits[0]), Number(limits[1])];
    return isRow(this.side) ? [ROW_HEIGHT_MIN, Number.MAX_SAFE_INTEGER] : [PANEL_WIDTH_RANGE.min, PANEL_WIDTH_RANGE.max];
  }

  /**
   * Places the divider along the edge of its target now, and updates the
   * values it announces. It does so by itself after each change of a size;
   * call this after a change it cannot see.
   */
  place() {
    if (!this.isConnected) return;
    const target = this.target;
    const box = target?.isConnected ? target.getBoundingClientRect() : null;
    const hidden = this.disabled || !box || !box.width || !box.height || this.context('layout')?.mode === 'phone';
    this.hidden = hidden;
    if (hidden) return;
    const { side } = this;
    const row = isRow(side);
    const frame = this.parentElement.getBoundingClientRect();
    const left = (side === 'left' ? box.right : box.left) - frame.left;
    const top = (side === 'top' ? box.bottom : box.top) - frame.top;
    this.style.left = `${left}px`;
    this.style.top = `${top}px`;
    if (row) this.style.width = `${box.width}px`;
    else this.style.height = `${box.height}px`;
    const [least, most] = this.limits;
    this.setAttribute('aria-valuemin', String(least));
    this.setAttribute('aria-valuemax', String(most));
    this.setAttribute('aria-valuenow', String(Math.round(row ? box.height : box.width)));
    if (target.id) this.setAttribute('aria-controls', target.id);
    else this.removeAttribute('aria-controls');
  }

  #observe() {
    const sizes = this.#sizes;
    if (!sizes) return;
    sizes.disconnect();
    if (this.target instanceof Element) sizes.observe(this.target);
    if (this.parentElement) sizes.observe(this.parentElement);
  }

  #placeSoon() {
    if (this.#frame || !this.isConnected) return;
    this.#frame = requestAnimationFrame(() => {
      this.#frame = 0;
      this.place();
    });
  }

  #measured() {
    const box = this.target?.getBoundingClientRect();
    return box ? (isRow(this.side) ? box.height : box.width) : 0;
  }

  // The divider moves with the pointer: for the right and the bottom dock a move towards the graph makes the dock larger.
  #sign() {
    return this.side === 'right' || this.side === 'bottom' ? -1 : 1;
  }

  #bounded(size) {
    const [least, most] = this.limits;
    return Math.round(Math.min(most, Math.max(least, size)));
  }

  // What the arrangement holds as the size: for a row without a chosen height, nothing.
  #stored() {
    const state = this.context('arrangement')?.state;
    if (!state) return undefined;
    return isRow(this.side) ? state.rowHeights?.[this.side] : state.sideWidths?.[this.side];
  }

  #give(size, phase) {
    const { side } = this;
    if (!this.emit('helios-dock-resize', { side, size, phase }, { cancelable: true })) return;
    const arrangement = this.context('arrangement');
    if (!arrangement) return;
    if (isRow(side)) arrangement.resizeRow(side, size ?? undefined);
    else if (size != null) arrangement.resizeSide(side, size);
  }

  #beginDrag() {
    if (!this.target) return false;
    const arrangement = this.context('arrangement');
    this.#drag = {
      first: this.#measured(),
      original: this.#stored(),
      changed: false,
      // The arrangement is stored once, when the drag ends.
      release: arrangement?.hold?.() ?? null,
    };
    this.setAttribute('data-dragging', '');
    return true;
  }

  #dragBy(delta) {
    const drag = this.#drag;
    if (!drag) return;
    const size = this.#bounded(drag.first + this.#sign() * delta);
    // A press that did not move the divider changes nothing.
    if (!drag.changed && size === Math.round(drag.first)) return;
    drag.changed = true;
    this.#give(size, 'move');
    this.place();
  }

  #endDrag(delta, cancelled) {
    const drag = this.#drag;
    if (!drag) return;
    this.#drag = null;
    this.removeAttribute('data-dragging');
    if (cancelled) {
      if (drag.changed) this.#give(drag.original ?? (isRow(this.side) ? null : Math.round(drag.first)), 'cancel');
    } else {
      const size = this.#bounded(drag.first + this.#sign() * delta);
      if (drag.changed || size !== Math.round(drag.first)) this.#give(size, 'end');
    }
    drag.release?.();
    this.place();
  }

  #onKeydown(event) {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const row = isRow(this.side);
    const [back, forward] = row ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
    const [least, most] = this.limits;
    let size;
    if (event.key === back || event.key === forward) {
      const step = (event.key === forward ? 1 : -1) * (event.shiftKey ? 1 : STEP);
      size = this.#bounded(this.#measured() + this.#sign() * step);
    } else if (event.key === 'Home') {
      size = least;
    } else if (event.key === 'End') {
      size = most;
    } else {
      return;
    }
    event.preventDefault();
    this.#give(size, 'key');
    this.place();
  }
}
