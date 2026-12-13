import { HeliosElement } from '../../core/HeliosElement.js';
import { adoptSheets } from '../../core/styles.js';
import { frameThrottle } from '../../core/timing.js';
import { attachScrollHints } from './scrollHints.js';
import { columnsLayoutStyles, columnsStyles } from './HeliosColumns.styles.js';

/**
 * Lays its children out in columns that scroll separately when there is room
 * for at least two, and stacks them otherwise. Child `i` goes to column
 * `i mod count`.
 *
 * The children never move in the document: a column gained or lost
 * reconnects nothing, and a field keeps its focus and its caret. For that
 * the element has a shadow root, the only one in the library. It holds
 * layout boxes and slots, and nothing else: no text, no control. The
 * children stay in the light DOM, where ARIA references, document queries
 * and every component's styles work as everywhere else.
 *
 * How wide a column must be comes from the token `--helios-ui-column-min`,
 * and applies where an ancestor is a size container named `helios-columns`
 * that is at least 580 pixels wide: a panel in a top or bottom dock. Set
 * `columnMin` to have columns anywhere.
 *
 * @public
 * @fires helios-columns-change - `{ columns, previous }` after the number of columns changed.
 * @example
 * <helios-columns column-min="285px">
 *   <helios-setting-group heading="Nodes"></helios-setting-group>
 *   <helios-setting-group heading="Edges"></helios-setting-group>
 *   <helios-setting-group heading="Labels"></helios-setting-group>
 * </helios-columns>
 */
export class HeliosColumns extends HeliosElement {
  static tag = 'helios-columns';

  static styles = [columnsStyles];

  static properties = {
    /** The narrowest useful column, as a CSS length. Default: empty, which takes the width from where the element is (see above). */
    columnMin: { type: String, attribute: 'column-min', default: '' },
    /** The largest number of columns. `0`: no limit. */
    maxColumns: { type: Number, attribute: 'max-columns', default: 0 },
  };

  #root = null;
  #probe = null;
  #stacked = null;
  #lanes = [];      // { box, slot, hints }
  #columns = 0;
  #sizes = null;
  #children = null;
  #fitSoon = frameThrottle(() => this.fit(false));

  render() {
    this.classList.add('helios-columns');
    const doc = this.ownerDocument;
    this.#root = this.attachShadow({ mode: 'open', slotAssignment: 'manual' });
    adoptSheets(this.#root, [columnsLayoutStyles]);
    this.#probe = doc.createElement('i');
    this.#probe.className = 'helios-columns__probe';
    this.#stacked = doc.createElement('slot');
    this.#root.append(this.#probe, this.#stacked);
  }

  connected() {
    const view = this.ownerDocument.defaultView;
    // The probe changes width when the container query changes, even when the
    // element keeps its own width (a panel moved from a side dock to a row dock).
    this.#sizes = new view.ResizeObserver(() => this.#fitSoon());
    this.#sizes.observe(this);
    this.#sizes.observe(this.#probe);
    this.#children = new view.MutationObserver(() => this.fit());
    this.#children.observe(this, { childList: true });
    this.fit();
  }

  disconnected() {
    this.#sizes?.disconnect();
    this.#sizes = null;
    this.#children?.disconnect();
    this.#children = null;
    this.#fitSoon.cancel();
    // The hints go; the columns and their assignment stay for when the element comes back.
    for (const lane of this.#lanes) {
      lane.hints?.release();
      lane.hints = null;
    }
  }

  update(changed) {
    if (changed.has('columnMin')) {
      if (this.columnMin) this.style.setProperty('--helios-columns-min', this.columnMin);
      else this.style.removeProperty('--helios-columns-min');
    }
    if (this.isConnected && (changed.has('columnMin') || changed.has('maxColumns'))) this.fit(false);
  }

  contextChanged(key) {
    if (key !== 'tooltips' || !this.isConnected) return;
    this.#lanes.forEach((lane, index) => {
      lane.hints?.release();
      lane.hints = index < this.#columns ? this.#hintsFor(lane) : null;
    });
  }

  /** The number of columns now. `0`: the children are stacked. Also the attribute `data-columns`. @returns {number} */
  get columns() {
    return this.#columns;
  }

  /** The boxes that scroll, one per column, in order. Empty while stacked. @returns {HTMLElement[]} */
  get columnElements() {
    return this.#lanes.slice(0, this.#columns).map((lane) => lane.box);
  }

  /**
   * The column a child is in.
   * @param {Element} child
   * @returns {number} The index of the column, or `-1` while stacked or for an element that is not a child.
   */
  columnOf(child) {
    if (!this.#columns || child?.parentNode !== this) return -1;
    return Array.prototype.indexOf.call(this.children, child) % this.#columns;
  }

  /**
   * Decides the number of columns and assigns the children. Runs by itself:
   * at most once per frame when the size of the element or the column
   * minimum changes, and at once when the list of children changes.
   * @param {boolean} [childrenChanged=true] - `false` skips the assignment when the number of columns stays.
   */
  fit(childrenChanged = true) {
    if (!this.#root) return;
    const min = this.#probe.offsetWidth;
    let count = min ? Math.min(this.childElementCount, Math.floor(this.clientWidth / min)) : 0;
    if (this.maxColumns > 0) count = Math.min(count, Math.floor(this.maxColumns));
    if (count < 2) count = 0;
    const previous = this.#columns;
    if (!childrenChanged && count === previous) return;
    const doc = this.ownerDocument;
    while (this.#lanes.length < count) {
      const box = doc.createElement('div');
      box.className = 'helios-columns__column';
      const slot = doc.createElement('slot');
      box.append(slot);
      this.#root.append(box);
      const lane = { box, slot, hints: null };
      // Each column scrolls on its own, so each has its own hints.
      lane.hints = this.#hintsFor(lane);
      this.#lanes.push(lane);
    }
    this.#columns = count;
    if (count) this.setAttribute('data-columns', String(count));
    else this.removeAttribute('data-columns');
    // Every child goes straight from its old slot to its new one: no child is
    // ever without a slot, which would take it out of the rendering.
    if (!count) {
      this.#stacked.assign(...this.childNodes);
    } else {
      const groups = Array.from({ length: count }, () => []);
      Array.prototype.forEach.call(this.children, (child, index) => groups[index % count].push(child));
      groups.forEach((group, index) => this.#lanes[index].slot.assign(...group));
      this.#stacked.assign();
    }
    // A column that is not needed is hidden and kept for the next time. It is
    // not removed: Firefox drops the focus of a field whose slot was, a moment
    // before, inside a box that is then removed. Keeping the box also makes a
    // count that goes back and forth during a resize create nothing.
    this.#lanes.forEach((lane, index) => {
      const used = index < count;
      lane.box.hidden = !used;
      lane.box.toggleAttribute('data-first', used && index === 0);
      lane.box.toggleAttribute('data-last', used && index === count - 1);
      if (used) {
        lane.hints ??= this.#hintsFor(lane);
        lane.hints?.refresh();
      } else if (lane.hints) {
        lane.hints.release();
        lane.hints = null;
      }
    });
    if (count !== previous) this.emit('helios-columns-change', { columns: count, previous });
  }

  #hintsFor(lane) {
    if (!this.isConnected) return null;
    return attachScrollHints(lane.box, {
      host: this,
      container: this.#root,
      axes: ['y'],
      content: () => lane.slot.assignedElements(),
      label: (edge) => this.t(`scroll.${edge}`),
      tooltips: this.context('tooltips') ?? null,
    });
  }
}
