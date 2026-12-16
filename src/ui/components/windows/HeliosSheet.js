import { watchChildren } from '../../core/children.js';
import { dragSession } from '../../core/pointer.js';
import { clearExplicit, isExplicit, setInternal } from '../../core/properties.js';
import { frameThrottle } from '../../core/timing.js';
import { HeliosPanel } from '../surfaces/HeliosPanel.js';
import { HeliosSurface } from '../surfaces/HeliosSurface.js';
import { sheetStyles } from './HeliosSheet.styles.js';

/** The sizes the size button goes through, in order. */
export const SHEET_SIZES = Object.freeze(['peek', 'half', 'tall']);

// The title row and this much more is the least height.
const PEEK_MARGIN = 4;
// A header without a panel to measure.
const BARE_ROW = 36;
// Below the header and this much more, a sheet shows no usable content.
const CONTENT_MARGIN = 28;
// A release this near the ceiling is the tall size.
const CEILING_SNAP = 12;
// A pull up from the title row of more than this opens the fitted sheet.
const REOPEN_PULL = 24;
// Arrow keys resize by this much; with Shift by one pixel.
const KEY_STEP = 16;

const clamp = (value, least, most) => Math.max(least, Math.min(most, value));

/**
 * On a phone the focused panel is shown as a sheet that rises from the
 * bottom edge. The sheet is a row at the end of a column: the graph above it
 * gets the rest.
 *
 * It has four sizes. `peek` shows the title row; `half` is as tall as the
 * content, up to a share of the space (`--helios-ui-sheet-half`, 46%);
 * `tall` is a height (`--helios-ui-sheet-tall`, 76%), so a short panel grows
 * too; `custom` is a height the user dragged. The shares are of the nearest
 * size container, which a workspace is, else of the viewport.
 *
 * The grip on its top edge and the title row of the panel resize it; the
 * size button of the panel header goes through the sizes.
 *
 * A sheet holds any number of panels and shows one: `panel`. The others stay
 * as they are, out of view (the sheet marks them `data-away`).
 *
 * @public
 * @fires helios-sheet-resize - `{ size, height }` after the user changed the size; `height` is the dragged height in pixels, `null` for the other sizes
 * @fires helios-open - after the sheet was shown
 * @fires helios-before-close - `{ reason }`, cancellable
 * @fires helios-close - `{ reason }`
 * @example
 * <div style="display: flex; flex-direction: column; block-size: 100dvh">
 *   <div id="graph" style="flex: 1 1 auto; min-block-size: 0"></div>
 *   <helios-sheet>
 *     <helios-panel view="scene"></helios-panel>
 *   </helios-sheet>
 * </div>
 */
export class HeliosSheet extends HeliosSurface {
  static tag = 'helios-sheet';

  static styles = [sheetStyles];

  static properties = {
    /** `'peek'`, `'half'`, `'tall'` or `'custom'`. Also written as `data-size`. */
    size: { type: String, default: 'half', values: ['peek', 'half', 'tall', 'custom'] },
    /** The height in pixels when `size` is `'custom'`. */
    height: { type: Number, attribute: false, default: 0, convert: (value) => (value > 0 ? Math.round(value) : 0) },
    /** The panel shown. Setting it moves the panel into the sheet. Without one, the sheet shows the last of its panels that is open. */
    panel: { type: Object, attribute: false, default: null },
    /**
     * Stands beside the content at full height, in a column, where a sheet
     * would lie below it: the form for a shallow landscape phone. A sheet
     * beside the content has no grip and no sizes, and its panel has no size
     * button. Also written as `data-beside`. A workspace sets it from its layout.
     */
    beside: { type: Boolean, default: false },
  };

  #grip = null;
  #probe = null;
  #halfProbe = null;
  #body = null;
  #known = new Set();         // the panels that are children of the sheet
  #shown = undefined;         // the panel in view; undefined before the first look
  #closed = false;            // hidden by close()
  #drag = null;
  #releaseTooltip = null;
  #stopBody = null;
  #describeSoon = frameThrottle(() => this.#describe());

  render() {
    super.render();
    this.#grip = this.renderGrip();
    this.#grip.classList.add('helios-sheet__grip');
    this.prepend(this.#grip);
    this.#halfProbe = this.el('span', { class: 'helios-sheet__probe-half' });
    this.#probe = this.el('span', { class: 'helios-sheet__probe', 'aria-hidden': 'true' }, this.#halfProbe);
    this.append(this.#probe);
  }

  renderBody() {
    this.#body = this.el('div', { class: 'helios-sheet__body' });
    return this.#body;
  }

  /**
   * Creates the grip. A subclass returns another element, or changes the one
   * `super.renderGrip()` gives.
   * @protected
   * @returns {HTMLElement} The sheet gives it its role, its name, its values and its place.
   */
  renderGrip() {
    return this.el('div', { tabIndex: 0 }, this.el('span', { class: 'helios-sheet__pill' }));
  }

  ownsChild(node) {
    return node === this.#grip || node === this.#probe || node instanceof HeliosPanel || super.ownsChild(node);
  }

  childrenChanged() {
    this.#syncContent();
  }

  connected() {
    const grip = this.#grip;
    grip.setAttribute('role', 'separator');
    grip.setAttribute('aria-orientation', 'horizontal');
    this.listen(grip, 'pointerdown', () => grip.focus({ preventScroll: true }));
    this.listen(grip, 'keydown', (event) => this.#onKeydown(event));
    this.listen(grip, 'focus', () => this.#describe());
    // The grip, and the title row of the panel outside its buttons and tabs, resize the sheet.
    dragSession(this, this, {
      threshold: 4,
      start: ({ target }) => (this.#isHandle(target) ? this.#beginDrag() : false),
      move: ({ dy }) => this.#dragBy(dy),
      end: ({ cancelled }) => this.#endDrag(cancelled),
    });
    this.listen(this, 'helios-collapse-change', (event) => {
      if (event.target === this.#shown) this.requestUpdate();
    });
    // The size button of the panel header.
    this.listen(this, 'helios-sheet-size-request', (event) => {
      if (event.target === this.#shown) this.#byUser(() => this.cycle());
    });
    // A panel of the sheet closed, or opened again: another one may be the one to show.
    for (const type of ['helios-close', 'helios-open']) {
      this.listen(this, type, (event) => {
        if (event.target !== this && this.#known.has(event.target)) this.#syncContent();
      });
    }
    this.#attachTooltip();
    // A panel that was given as content comes out of the body.
    this.#stopBody = watchChildren(this.#body, () => this.#syncContent());
    this.#syncContent();
    // A sheet shows itself while it is in the document, unless it was closed.
    if (!this.opened && !this.opening && !this.#closed) this.open();
  }

  disconnected() {
    this.#releaseTooltip?.();
    this.#releaseTooltip = null;
    this.#stopBody?.();
    this.#stopBody = null;
    this.#describeSoon.cancel();
    this.#drag = null;
    // A move attaches the sheet again at once. Only a sheet that stays out of the document ends.
    queueMicrotask(() => {
      if (!this.isConnected) this.dismiss('removed');
    });
  }

  contextChanged(key) {
    if (key === 'tooltips' && this.isConnected) this.#attachTooltip();
  }

  update(changed) {
    super.update(changed);
    if (changed.has('panel')) this.#syncContent();
    const beside = this.beside;
    const size = this.#effectiveSize();
    this.toggleAttribute('data-beside', beside);
    this.toggleAttribute('data-collapsed', Boolean(this.#shown?.collapsed));
    this.#grip.hidden = beside;
    // Beside the content the sheet has the height of its container: the sizes wait until it lies below again.
    if (beside) this.removeAttribute('data-size');
    else this.setAttribute('data-size', size);
    if (size === 'custom' && !beside) this.style.setProperty('--helios-ui-sheet-height', `${this.height}px`);
    else this.style.removeProperty('--helios-ui-sheet-height');
    for (const panel of this.#known) panel.sheetSize = this.#panelSize();
    this.#grip.setAttribute('aria-label', this.t('sheet.resize'));
    this.#describeSoon();
  }

  showSurface() {
    this.#closed = false;
    this.hidden = false;
  }

  hideSurface(reason) {
    this.#drag = null;
    this.#grip.removeAttribute('data-dragging');
    if (reason !== 'removed') {
      this.hidden = true;
      this.#closed = true;
    }
  }

  /** The grip that resizes the sheet. @returns {HTMLElement} */
  get gripElement() {
    this.prepare();
    return this.#grip;
  }

  /**
   * The least and the greatest height in pixels: the title row, and the
   * ceiling `--helios-ui-sheet-tall`. Reading it measures the sheet.
   * @returns {[number, number]}
   */
  get limits() {
    const header = this.#shown?.headerElement ?? null;
    const row = header && !header.hidden ? header.titleRowHeight : BARE_ROW;
    const least = row + PEEK_MARGIN;
    return [least, Math.max(least, this.#probe.offsetHeight)];
  }

  /**
   * The most a sheet at `half` is high, in pixels: `--helios-ui-sheet-half`.
   * A workspace gives the graph no less room than this, however tall the
   * sheet is. Reading it measures the sheet.
   * @returns {number}
   */
  get halfLimit() {
    this.prepare();
    return this.#halfProbe.offsetHeight;
  }

  /**
   * Chooses a size.
   * @param {'peek' | 'half' | 'tall' | 'custom'} size
   * @param {number} [height] - For `'custom'`: the height in pixels, kept within `limits`. Default: the height shown now.
   */
  setSize(size, height) {
    if (size === 'custom') {
      const [least, most] = this.limits;
      this.height = clamp(height ?? this.getBoundingClientRect().height, least, most);
    }
    this.size = size;
  }

  /** Goes to the next size: peek, half, tall, and around. A dragged height goes to peek. */
  cycle() {
    this.size = SHEET_SIZES[(SHEET_SIZES.indexOf(this.#effectiveSize()) + 1) % SHEET_SIZES.length];
  }

  // A custom size without a height is the fitted sheet.
  #effectiveSize() {
    if (this.#shown?.collapsed) return 'peek';
    return this.size === 'custom' && !(this.height > 0) ? 'half' : this.size;
  }

  // What a panel is told: its size in the sheet, or nothing while the sheet stands beside the content.
  #panelSize() {
    return this.beside ? '' : this.#effectiveSize();
  }

  // Finds the panels among the children, and the one to show.
  #syncContent() {
    for (const child of [...this.#body.children]) {
      if (child instanceof HeliosPanel) this.insertBefore(child, this.#probe);
    }
    const panels = [...this.children].filter((child) => child instanceof HeliosPanel);
    for (const panel of this.#known) {
      if (panels.includes(panel)) continue;
      // The panel left, to a dock or a window: it is no longer a sheet's panel.
      this.#known.delete(panel);
      panel.classList.remove('helios-sheet__panel');
      panel.removeAttribute('data-away');
      panel.sheetSize = '';
    }
    // The panel the host asked for; a panel the sheet chose itself is not a wish.
    const asked = isExplicit(this, 'panel') ? this.panel : null;
    if (asked instanceof HeliosPanel && !panels.includes(asked)) {
      // The panel that was asked for comes into the sheet.
      this.insertBefore(asked, this.#probe);
      panels.push(asked);
    }
    for (const panel of panels) {
      if (this.#known.has(panel)) continue;
      this.#known.add(panel);
      panel.classList.add('helios-sheet__panel');
      panel.dock = 'sheet';
      panel.sheetSize = this.#panelSize();
    }
    let shown = asked instanceof HeliosPanel && !asked.hidden ? asked : null;
    if (!shown) {
      for (const panel of panels) {
        if (!panel.hidden) shown = panel;
      }
    }
    for (const panel of panels) panel.toggleAttribute('data-away', panel !== shown);
    const previous = this.#shown;
    this.#shown = shown;
    if (previous !== shown) this.requestUpdate();
    if (shown !== this.panel) {
      // The panel that was asked for is closed or gone: the sheet chooses from here on.
      clearExplicit(this, 'panel');
      setInternal(this, 'panel', shown);
    }
    this.toggleAttribute('data-empty', !shown && !this.#body.hasChildNodes());
    // The probe is the last child, the grip the first.
    if (this.lastElementChild !== this.#probe) this.append(this.#probe);
    // Another panel was opened while the sheet showed a title row only: it grows to show it.
    if (previous !== undefined && shown && shown !== previous && this.size === 'peek' && !this.beside) {
      this.#byUser(() => { this.size = 'half'; });
    }
    this.#describeSoon();
  }

  #attachTooltip() {
    this.#releaseTooltip?.();
    this.#releaseTooltip = this.context('tooltips')?.attach(this.#grip, { text: () => this.t('sheet.resizeHint'), kind: 'hint' }) ?? null;
  }

  // The values a separator announces, in pixels.
  #describe() {
    if (!this.isConnected || this.hidden || !this.#shown || this.beside) return;
    const [least, most] = this.limits;
    this.#grip.setAttribute('aria-valuemin', String(least));
    this.#grip.setAttribute('aria-valuemax', String(most));
    this.#grip.setAttribute('aria-valuenow', String(Math.round(this.getBoundingClientRect().height)));
  }

  // Runs a change the user made, and announces it when the size is another one.
  #byUser(change) {
    const before = `${this.#effectiveSize()}|${this.height}`;
    if (this.#shown?.collapsed) {
      this.#shown.collapsed = false;
      this.size = 'peek';
    }
    change();
    const size = this.#effectiveSize();
    if (`${size}|${this.height}` === before) return;
    this.emit('helios-sheet-resize', { size, height: size === 'custom' ? this.height : null });
  }

  #isHandle(target) {
    if (!target?.closest || this.beside) return false;
    if (this.#grip.contains(target)) return true;
    return Boolean(this.#shown?.headerElement?.canDragFrom(target));
  }

  // Below this height the sheet shows its header and no usable content.
  #contentFloor(least) {
    const header = this.#shown?.headerElement ?? null;
    const height = header && !header.hidden ? header.getBoundingClientRect().height : 0;
    return Math.max(least, height) + CONTENT_MARGIN;
  }

  // A height without usable content is the title row, the ceiling is the tall
  // size, and anything between keeps the height.
  #settle(height) {
    const [least, most] = this.limits;
    if (height < this.#contentFloor(least)) this.size = 'peek';
    else if (height >= most - CEILING_SNAP) this.size = 'tall';
    else {
      this.height = height;
      this.size = 'custom';
    }
  }

  #beginDrag() {
    if (!this.#shown) return false;
    const [least, most] = this.limits;
    this.#drag = {
      first: this.getBoundingClientRect().height,
      least,
      most,
      height: null,
      before: { size: this.size, height: this.height, collapsed: this.#shown.collapsed },
    };
    this.#grip.setAttribute('data-dragging', '');
    return true;
  }

  #dragBy(dy) {
    const drag = this.#drag;
    if (!drag) return;
    if (this.#shown?.collapsed) this.#shown.collapsed = false;
    drag.height = clamp(drag.first - dy, drag.least, drag.most);
    // The sheet follows the pointer; nothing is announced before the release.
    setInternal(this, 'height', drag.height);
    setInternal(this, 'size', 'custom');
  }

  #endDrag(cancelled) {
    const drag = this.#drag;
    this.#drag = null;
    this.#grip.removeAttribute('data-dragging');
    if (!drag || drag.height === null) return;
    const { before } = drag;
    if (cancelled) {
      if (before.collapsed && this.#shown) this.#shown.collapsed = true;
      setInternal(this, 'height', before.height);
      setInternal(this, 'size', before.size);
      return;
    }
    const mark = `${before.size === 'custom' && !(before.height > 0) ? 'half' : before.size}|${before.height}`;
    // A short pull up from the title row opens the fitted sheet.
    if ((before.collapsed || before.size === 'peek') && drag.height - drag.first > REOPEN_PULL && drag.height < this.#contentFloor(drag.least)) this.size = 'half';
    else this.#settle(drag.height);
    const size = this.#effectiveSize();
    if (`${size}|${this.height}` !== mark) this.emit('helios-sheet-resize', { size, height: size === 'custom' ? this.height : null });
  }

  #onKeydown(event) {
    if (!this.#shown || event.altKey || event.ctrlKey || event.metaKey) return;
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    this.#byUser(() => {
      if (event.key === 'Home') this.size = 'peek';
      else if (event.key === 'End') this.size = 'tall';
      else if (this.#effectiveSize() === 'peek') {
        // Leaving the title row with the keyboard opens the fitted sheet first.
        if (event.key === 'ArrowUp') this.size = 'half';
      } else {
        const [least, most] = this.limits;
        const step = (event.key === 'ArrowUp' ? 1 : -1) * (event.shiftKey ? 1 : KEY_STEP);
        this.#settle(clamp(Math.round(this.getBoundingClientRect().height) + step, least, most));
      }
    });
  }
}
