/**
 * `<helios-dock>`: a column of panels at one side of the canvas area.
 *
 * Specification: docs/ui/spec/07_docks_and_arrangement.md, section 3.
 */
import { PANEL_DEFAULT_WIDTH, PANEL_WIDTH_RANGE, clampPanelWidth } from '../../core/panelSpec.js';
import { HeliosDockContainer } from './HeliosDockContainer.js';
import { dockStyles } from './HeliosDock.styles.js';

/**
 * A column of panels at the left or the right of the graph. Each panel takes
 * the height it needs and the column scrolls as one, with hints at the edge
 * that hides more. All panels have the width of the dock. A dock without
 * panels is not displayed.
 *
 * In a workspace the arrangement fills the docks. A host can also use one by
 * itself, with panels as its children.
 *
 * The workspace writes two attributes: `data-corner-top` and
 * `data-corner-bottom`, when the dock has the corner it shares with the row
 * above or below and runs over the height of that row.
 *
 * @public
 * @example
 * <helios-dock side="right" width="360">
 *   <helios-panel view="scene"></helios-panel>
 *   <helios-panel view="layout"></helios-panel>
 * </helios-dock>
 */
export class HeliosDock extends HeliosDockContainer {
  static tag = 'helios-dock';

  static styles = [dockStyles];

  static axis = 'y';

  static trackClass = 'helios-dock__column';

  static panelClass = 'helios-dock__panel';

  static properties = {
    /** The side of the canvas area the dock is at. Also written as `data-side`. */
    side: { type: String, default: 'left', values: ['left', 'right'] },
    /** The width of the dock and of each panel in it, 240 to 650 pixels. Zero: the width of the first panel. */
    width: { type: Number, default: 0, convert: (value) => (value > 0 ? clampPanelWidth(value) : 0) },
  };

  update(changed) {
    super.update(changed);
    this.setAttribute('aria-label', this.t(`dock.${this.side}`));
    this.toggleAttribute('data-narrow', Boolean(this.context('layout')?.narrow));
    this.#applyWidth();
  }

  contextChanged(key) {
    super.contextChanged(key);
    if (key === 'layout' || key === 'strings') this.requestUpdate();
  }

  panelsChanged() {
    this.#applyWidth();
  }

  /** The smallest and the largest width a dock takes, in pixels. @returns {[number, number]} */
  get limits() {
    return [PANEL_WIDTH_RANGE.min, PANEL_WIDTH_RANGE.max];
  }

  /** The width the dock has in the page now, in pixels. Zero while it is not displayed. @returns {number} */
  get size() {
    return this.getBoundingClientRect().width;
  }

  #applyWidth() {
    const first = this.width ? null : this.panels[0];
    const width = this.width || (first ? first.width || clampPanelWidth(first.spec?.width ?? PANEL_DEFAULT_WIDTH) : 0);
    if (width) this.style.setProperty('--helios-ui-dock-width', `${width}px`);
    else this.style.removeProperty('--helios-ui-dock-width');
  }
}
