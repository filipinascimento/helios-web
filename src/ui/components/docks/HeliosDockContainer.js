/**
 * What a side dock and a dock row share: the panels among their children,
 * the part that scrolls, and its hints.
 *
 * Specification: docs/ui/spec/07_docks_and_arrangement.md, sections 3 and 4.
 */
import { HeliosElement } from '../../core/HeliosElement.js';
import { watchChildren } from '../../core/children.js';
import { HeliosPanel } from '../surfaces/HeliosPanel.js';
import { attachScrollHints } from '../surfaces/scrollHints.js';

/**
 * The base of `HeliosDock` and `HeliosDockRow`: an element that holds panels
 * at one side of the graph. Children given to it go to the part that
 * scrolls. Each panel among them is told which dock it is in, and the element
 * is not displayed while it has nothing to show.
 *
 * A subclass names the side it can be at in `static sides`, the axis it
 * scrolls along in `static axis`, and the classes of its parts in
 * `static trackClass` and `static panelClass`.
 *
 * @public
 * @abstract
 */
export class HeliosDockContainer extends HeliosElement {
  static abstract = true;

  /** The axis the panels are laid out and scroll along: `'y'` or `'x'`. */
  static axis = 'y';

  /** The class of the part that scrolls and holds the panels. */
  static trackClass = '';

  /** The class each panel has while it is in the element. */
  static panelClass = '';

  #track = null;
  #hints = null;
  #stops = [];
  #known = new Set();   // the panels in the track

  render() {
    const own = [...this.childNodes];
    this.#track = this.el('div', { class: this.constructor.trackClass });
    this.append(this.#track);
    if (own.length) this.#track.append(...own);
  }

  connected() {
    this.setAttribute('role', 'group');
    // What is given to the element later goes to the part that scrolls.
    this.#stops.push(watchChildren(this, () => this.#collect()));
    this.#stops.push(watchChildren(this.#track, () => this.#sync()));
    // A panel that closed, or opened again, counts or not.
    for (const type of ['helios-close', 'helios-open']) {
      this.listen(this, type, (event) => {
        if (this.#known.has(event.target)) this.#sync();
      });
    }
    this.#collect();
    this.#sync();
    this.#attachHints();
  }

  disconnected() {
    for (const stop of this.#stops.splice(0)) stop();
    this.#hints?.release();
    this.#hints = null;
  }

  contextChanged(key) {
    if (key === 'tooltips' && this.isConnected) this.#attachHints();
  }

  update(changed) {
    this.setAttribute('data-side', this.side);
    if (changed.has('side')) {
      for (const panel of this.#known) panel.dock = this.side;
    }
  }

  /** Where children given to the element go: the part that scrolls. @returns {HTMLElement} */
  get contentRoot() {
    this.prepare();
    return this.#track;
  }

  /** The element that scrolls. @returns {HTMLElement} */
  get scroller() {
    this.prepare();
    return this.#track;
  }

  /** The panels in the element that are not closed, in order. @returns {HeliosPanel[]} */
  get panels() {
    this.prepare();
    return [...this.#track.children].filter((child) => child instanceof HeliosPanel && !child.hidden);
  }

  /** Whether the element has nothing to show. Also written as `data-empty`. @returns {boolean} */
  get empty() {
    this.prepare();
    return ![...this.#track.children].some((child) => !child.hidden);
  }

  /**
   * Brings a panel of the element into view. In a column that scrolls, a
   * panel that is partly out of view starts at the start of the column;
   * otherwise its header is brought into view with the least movement.
   * @param {Element} panel
   */
  reveal(panel) {
    const track = this.#track;
    if (!panel || panel.parentElement !== track) return;
    const vertical = this.constructor.axis === 'y';
    const frame = panel.getBoundingClientRect();
    const view = track.getBoundingClientRect();
    const scrolls = vertical ? track.scrollHeight > track.clientHeight + 1 : track.scrollWidth > track.clientWidth + 1;
    const cut = vertical
      ? frame.top < view.top - 1 || frame.bottom > view.bottom + 1
      : frame.left < view.left - 1 || frame.right > view.right + 1;
    if (!scrolls || !cut) return;
    // Only the track moves: a page around the workspace stays where it is.
    if (vertical) track.scrollTop += frame.top - view.top;
    else track.scrollLeft += frame.left - view.left;
  }

  /**
   * Called after the panels of the element changed: one entered, left,
   * closed or opened again. For a subclass.
   * @param {HeliosPanel[]} panels - The panels that are not closed.
   */
  panelsChanged(panels) {} // eslint-disable-line no-unused-vars

  #attachHints() {
    this.#hints?.release();
    this.#hints = attachScrollHints(this.#track, {
      host: this,
      container: this,
      axes: [this.constructor.axis],
      label: (edge) => this.t(`scroll.${edge}`),
      tooltips: this.context('tooltips') ?? null,
    });
  }

  #collect() {
    const moved = [];
    for (const node of this.childNodes) {
      if (node === this.#track) continue;
      if (node.nodeType === 1 && node.classList.contains('helios-scroll-hint')) continue;
      moved.push(node);
    }
    if (moved.length) this.#track.append(...moved);
  }

  #sync() {
    const { panelClass } = this.constructor;
    const children = [...this.#track.children];
    for (const panel of this.#known) {
      if (children.includes(panel)) continue;
      // The panel left, to another dock, a window or a sheet.
      this.#known.delete(panel);
      panel.classList.remove(panelClass);
    }
    for (const child of children) {
      if (!(child instanceof HeliosPanel) || this.#known.has(child)) continue;
      this.#known.add(child);
      child.classList.add(panelClass);
      child.dock = this.side;
    }
    this.toggleAttribute('data-empty', !children.some((child) => !child.hidden));
    this.#hints?.refresh();
    this.panelsChanged(children.filter((child) => child instanceof HeliosPanel && !child.hidden));
  }
}
