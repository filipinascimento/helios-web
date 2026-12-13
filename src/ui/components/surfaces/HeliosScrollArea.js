import { HeliosElement } from '../../core/HeliosElement.js';
import { watchChildren } from '../../core/children.js';
import { attachInnerScrollHints, attachScrollHints } from './scrollHints.js';
import { scrollAreaStyles } from './HeliosScrollArea.styles.js';

/**
 * A region that scrolls and shows, at each edge that hides more content, a
 * small arrow on a soft scrim. The arrow scrolls most of a page when pressed.
 *
 * The element itself does not scroll: it is the frame the hints are placed
 * in. Its content lies in `scroller`, which scrolls. Give the element a
 * height (or put it in a flex column that limits it); as tall as its content
 * it has nothing to scroll and shows no hint.
 *
 * @public
 * @example
 * <helios-scroll-area style="block-size: 220px">
 *   <p>Long content</p>
 * </helios-scroll-area>
 */
export class HeliosScrollArea extends HeliosElement {
  static tag = 'helios-scroll-area';

  static styles = [scrollAreaStyles];

  static properties = {
    /** The axes that scroll: `'y'`, `'x'` or `'both'`. */
    axes: { type: String, default: 'y', values: ['y', 'x', 'both'] },
    /** Also gives hints to every region that scrolls inside this one. */
    scan: { type: Boolean, default: false },
    /** `'stable'` keeps room for a scrollbar that takes space, so that the content does not move when one appears. */
    gutter: { type: String, default: 'auto', values: ['auto', 'stable'] },
    /**
     * Lets a scroll that reaches an end of this region go on in the region
     * around it. Without it the scroll stops here, so that a page behind a
     * panel does not move. A panel in a side dock sets it: there the column
     * of the dock scrolls, not the panel.
     */
    chain: { type: Boolean, default: false },
  };

  #viewport = null;
  #hints = null;
  #inner = null;
  #stopWatching = null;
  #stopContent = null;

  render() {
    const own = [...this.childNodes];
    this.#viewport = this.el('div', { class: 'helios-scroll-area__viewport' });
    this.append(this.#viewport);
    if (own.length) this.#viewport.append(...own);
  }

  connected() {
    // Content given after the area was built goes to the part that scrolls.
    this.#stopWatching = watchChildren(this, () => this.#collect());
    this.#collect();
    // What scrolls is known to the hints through the children of the viewport.
    this.#stopContent = watchChildren(this.#viewport, () => this.#hints?.refresh());
    this.#attach();
  }

  disconnected() {
    this.#stopWatching?.();
    this.#stopWatching = null;
    this.#stopContent?.();
    this.#stopContent = null;
    this.#release();
  }

  update(changed) {
    this.#viewport.setAttribute('data-axes', this.axes);
    this.#viewport.setAttribute('data-gutter', this.gutter);
    this.#viewport.toggleAttribute('data-chain', this.chain);
    if (changed.has('axes') && changed.get('axes') !== undefined) this.#attach();
    if (changed.has('scan')) this.#attachInner();
  }

  contextChanged(key) {
    if (key === 'tooltips' && this.isConnected) this.#attach();
  }

  /** The element that scrolls and holds the content. @returns {HTMLElement} */
  get scroller() {
    this.prepare();
    return this.#viewport;
  }

  /** Where children given to the area go: the part that scrolls. @returns {HTMLElement} */
  get contentRoot() {
    this.prepare();
    return this.#viewport;
  }

  /**
   * The hint elements shown now, by edge. For tests and for a host that wants
   * to know whether more content lies beyond an edge.
   * @returns {Array<'up' | 'down' | 'left' | 'right'>}
   */
  get hintedEdges() {
    return [...this.querySelectorAll(':scope > .helios-scroll-hint')].filter((hint) => !hint.hidden).map((hint) => hint.dataset.edge);
  }

  /**
   * Recomputes the hints at the next frame. They follow scrolling and size
   * changes by themselves; call this after a change they cannot see, such as
   * a style change that alters the scroll range.
   */
  refreshHints() {
    this.#hints?.refresh();
    this.#inner?.refresh();
  }

  #options() {
    return { label: (edge) => this.t(`scroll.${edge}`), tooltips: this.context('tooltips') ?? null };
  }

  #attach() {
    this.#hints?.release();
    const axes = this.axes === 'both' ? ['y', 'x'] : [this.axes];
    this.#hints = attachScrollHints(this.#viewport, { host: this, container: this, axes, ...this.#options() });
    this.#attachInner();
  }

  #attachInner() {
    this.#inner?.release();
    this.#inner = this.scan && this.isConnected ? attachInnerScrollHints(this.#viewport, this.#options()) : null;
  }

  #release() {
    this.#hints?.release();
    this.#hints = null;
    this.#inner?.release();
    this.#inner = null;
  }

  #collect() {
    const moved = [];
    for (const node of this.childNodes) {
      if (node === this.#viewport) continue;
      if (node.nodeType === 1 && node.classList.contains('helios-scroll-hint')) continue;
      moved.push(node);
    }
    if (moved.length) this.#viewport.append(...moved);
  }
}
