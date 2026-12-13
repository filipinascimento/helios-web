/**
 * `<helios-dock-guide>`: what is shown over a workspace while a panel is
 * dragged.
 *
 * Specification: docs/ui/spec/07_docks_and_arrangement.md, section 7.
 */
import { HeliosElement } from '../../core/HeliosElement.js';
import { dockGuideStyles } from './HeliosDockGuide.styles.js';

const SIDES = Object.freeze(['top', 'bottom', 'left', 'right']);

/**
 * @typedef {object} GuideBox
 * A rectangle inside the guide, in pixels from its top left corner.
 * @property {number} left
 * @property {number} top
 * @property {number} width
 * @property {number} height
 */

/**
 * The guide of a panel drag: a label at the middle of each edge that names
 * the dock there, a preview of where the panel will be, and a hint with the
 * name of the target. It fills the element it is in, takes no presses and is
 * hidden from assistive technology: the arrange dialog of a panel reaches
 * every place a drag does.
 *
 * `DockDrag` shows it. It draws once; a drag changes only the place of the
 * preview and of the hint.
 *
 * @public
 * @example
 * const guide = createElement(document, HeliosDockGuide, { graphLeft: 64 });
 * layer.append(guide);
 * guide.target = 'right';
 * guide.showPreview({ left: 900, top: 0, width: 322, height: 400 }, 'panel');
 * guide.showHint(guide.labelOf('right'), 912, 7);
 */
export class HeliosDockGuide extends HeliosElement {
  static tag = 'helios-dock-guide';
  static styles = dockGuideStyles;
  static properties = {
    /** The side that is the target now: `'left'`, `'right'`, `'top'`, `'bottom'`, or `''` for none. Its label is hidden. */
    target: { type: String, default: '', values: ['', 'left', 'right', 'top', 'bottom'] },
    /** Where the graph starts, in pixels from the left edge of the guide: the labels are centred on what is right of it. */
    graphLeft: { type: Number, attribute: 'graph-left', default: 0 },
  };

  #markers = new Map();
  #preview = null;
  #hint = null;

  render() {
    this.classList.add('helios-dock-guide');
    this.setAttribute('aria-hidden', 'true');
    for (const side of SIDES) {
      const marker = this.el('span', { class: 'helios-dock-guide__marker', dataset: { side } },
        this.el('span', { class: 'helios-dock-guide__diagram', dataset: { side } }),
        this.el('span', { class: 'helios-dock-guide__name' }, this.labelOf(side)));
      this.#markers.set(side, marker);
    }
    this.#preview = this.el('div', { class: 'helios-dock-guide__preview', hidden: true });
    this.#hint = this.el('span', { class: 'helios-dock-guide__hint' }, this.labelOf(''));
    this.append(...this.#markers.values(), this.#preview, this.#hint);
  }

  update() {
    for (const [side, marker] of this.#markers) marker.toggleAttribute('data-hot', side === this.target);
    this.style.setProperty('--helios-ui-guide-left', `${Math.max(0, this.graphLeft)}px`);
  }

  /**
   * The name of a target: "Dock left" for `'left'`, and "Float panel" for none.
   * @param {'' | 'left' | 'right' | 'top' | 'bottom'} side
   * @returns {string}
   */
  labelOf(side) {
    return this.t(SIDES.includes(side) ? `dock.guide.${side}` : 'dock.guide.float');
  }

  /**
   * The side whose label lies under a point of the viewport.
   * @param {number} x - `clientX`.
   * @param {number} y - `clientY`.
   * @returns {'left' | 'right' | 'top' | 'bottom' | null}
   */
  sideAt(x, y) {
    this.prepare();
    for (const [side, marker] of this.#markers) {
      const box = marker.getBoundingClientRect();
      if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) return side;
    }
    return null;
  }

  /**
   * Shows where the panel will be, or hides the preview.
   * @param {GuideBox | null} box - `null`: no target.
   * @param {'panel' | 'bar'} [shape='panel'] - `'panel'`: the outline of the panel in an empty dock. `'bar'`: the seam it is inserted at.
   */
  showPreview(box, shape = 'panel') {
    this.prepare();
    const preview = this.#preview;
    preview.hidden = !box;
    if (!box) return;
    preview.setAttribute('data-shape', shape);
    const { style } = preview;
    style.left = `${box.left}px`;
    style.top = `${box.top}px`;
    style.width = `${box.width}px`;
    style.height = `${box.height}px`;
  }

  /**
   * Shows the hint at a point.
   * @param {string} text
   * @param {number} left - From the left edge of the guide, in pixels.
   * @param {number} top
   */
  showHint(text, left, top) {
    this.prepare();
    const hint = this.#hint;
    if (hint.textContent !== text) hint.textContent = text;
    hint.style.left = `${left}px`;
    hint.style.top = `${top}px`;
  }

  /** The parts, for a test or a subclass: `{ markers: Map<side, element>, preview, hint }`. @returns {{ markers: Map<string, HTMLElement>, preview: HTMLElement, hint: HTMLElement }} */
  get parts() {
    this.prepare();
    return { markers: new Map(this.#markers), preview: this.#preview, hint: this.#hint };
  }
}
