/**
 * `<helios-dock-row>`: a row of panels above or below the graph.
 *
 * Specification: docs/ui/spec/07_docks_and_arrangement.md, section 4.
 */
import { HeliosDockContainer } from './HeliosDockContainer.js';
import { ROW_HEIGHT_MIN } from './ArrangementModel.js';
import { dockRowStyles } from './HeliosDockRow.styles.js';

const DEFAULT_FRACTION = 0.5;

/**
 * A row of panels above or below the graph. The panels share the width
 * equally, and the row scrolls sideways when they do not fit at 235 pixels
 * each. Expanded panels have one height: `height` when one was chosen, else the
 * height the content had when the first panel came into the row. Switching a
 * tab does not change it. The row is at most a share of the height of the
 * workspace: the custom property `--helios-ui-dock-row-fraction`, 0.5 by default.
 *
 * The workspace writes two attributes: `data-inset-left` and
 * `data-inset-right`, when the side dock there has the corner and the row
 * ends at the dock.
 *
 * @public
 * @example
 * <helios-dock-row side="bottom" height="240">
 *   <helios-panel view="data"></helios-panel>
 * </helios-dock-row>
 */
export class HeliosDockRow extends HeliosDockContainer {
  static tag = 'helios-dock-row';

  static styles = [dockRowStyles];

  static axis = 'x';

  static trackClass = 'helios-dock-row__track';

  static panelClass = 'helios-dock-row__panel';

  static properties = {
    /** Whether the row is above or below the graph. Also written as `data-side`. */
    side: { type: String, default: 'bottom', values: ['top', 'bottom'] },
    /** The height the user chose, in pixels, at least 96. `null`: the height the content had when the first panel came. */
    height: { type: Number, default: null, convert: (value) => (value > 0 ? Math.max(ROW_HEIGHT_MIN, Math.round(value)) : null) },
  };

  #members = new Set();   // the panels the measured height belongs to
  #measured = false;
  #sizes = null;
  #frame = 0;

  connected() {
    super.connected();
    // The first height is measured when the content of the first panel is there.
    this.#sizes = new ResizeObserver(() => this.#measureSoon());
    this.#sizes.observe(this.scroller);
  }

  disconnected() {
    super.disconnected();
    this.#sizes?.disconnect();
    this.#sizes = null;
    if (this.#frame) this.ownerDocument.defaultView.cancelAnimationFrame(this.#frame);
    this.#frame = 0;
  }

  update(changed) {
    super.update(changed);
    this.setAttribute('aria-label', this.t(`dock.${this.side}`));
    if (this.height) this.style.setProperty('--helios-ui-dock-row-height', `${this.height}px`);
    else this.style.removeProperty('--helios-ui-dock-row-height');
  }

  contextChanged(key) {
    super.contextChanged(key);
    if (key === 'strings') this.requestUpdate();
  }

  panelsChanged(panels) {
    // The height is measured again only when every panel that was in the row has left.
    if (this.#measured && !panels.some((panel) => this.#members.has(panel))) {
      this.#measured = false;
      this.style.removeProperty('--helios-ui-dock-row-initial-height');
    }
    this.#members = new Set(panels);
    this.#measureSoon();
  }

  // At the next frame: a panel that just came is told its dock first, and draws its header for it.
  // Never in the pass that reported a size: the measurement changes sizes itself.
  #measureSoon() {
    if (this.#measured || this.#frame || !this.#members.size || !this.isConnected) return;
    this.#frame = this.ownerDocument.defaultView.requestAnimationFrame(() => {
      this.#frame = 0;
      this.#measure();
    });
  }

  /** The smallest and the largest height the row takes, in pixels. @returns {[number, number]} */
  get limits() {
    const style = getComputedStyle(this);
    const fraction = Number.parseFloat(style.getPropertyValue('--helios-ui-dock-row-fraction'));
    const share = Number.isFinite(fraction) && fraction > 0 ? fraction : DEFAULT_FRACTION;
    // The space the share is taken of: the box the row is laid out in.
    const space = this.parentElement?.getBoundingClientRect().height ?? 0;
    const most = Math.max(ROW_HEIGHT_MIN, Math.floor(space * share));
    const least = Math.max(ROW_HEIGHT_MIN, Math.ceil(Number.parseFloat(style.minBlockSize) || 0));
    return [Math.min(least, most), most];
  }

  /** The height the row has in the page now, in pixels. Zero while it is not displayed. @returns {number} */
  get size() {
    return this.getBoundingClientRect().height;
  }

  #measure() {
    if (this.#measured || !this.#members.size || !this.isConnected) return;
    // A panel whose content was not drawn yet says nothing about the height it needs.
    const drawn = [...this.#members].some((panel) => !panel.collapsed && panel.bodyElement?.hasChildNodes());
    if (!drawn) return;
    // A panel that came from a window or a side dock has the header it had there until its next fit:
    // with its tabs on a line of their own it would make the row taller than it will be.
    for (const panel of this.#members) panel.headerElement?.fit?.();
    const height = this.getBoundingClientRect().height;
    if (!(height > 0)) return;
    this.#measured = true;
    this.style.setProperty('--helios-ui-dock-row-initial-height', `${Math.ceil(height)}px`);
  }
}
