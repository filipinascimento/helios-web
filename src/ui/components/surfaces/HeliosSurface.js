import { HeliosElement } from '../../core/HeliosElement.js';
import { watchChildren } from '../../core/children.js';
import { setInternal } from '../../core/properties.js';
import { surfaceStyles } from './HeliosSurface.styles.js';

/**
 * A sheet of material above the canvas. The panel, the window, the phone
 * sheet, the drawer, the dialog, the popover and the menu extend this class:
 * it gives them one material, one set of regions (header, body, footer) and
 * one way to open and close.
 *
 * A subclass says how it is shown and hidden by overriding `showSurface` and
 * `hideSurface`, and what its regions hold by overriding `renderHeader`,
 * `renderBody` and `renderFooter`.
 *
 * @public
 * @abstract
 * @fires helios-open - after the surface opened and was laid out
 * @fires helios-before-close - `{ reason }`, cancellable: cancelling keeps the surface open
 * @fires helios-close - `{ reason }` after it closed
 * @example
 * class LabCard extends HeliosSurface {
 *   static tag = 'lab-card';
 *   renderHeader() { return this.el('header', { class: 'lab-card__header' }); }
 * }
 */
export class HeliosSurface extends HeliosElement {
  static abstract = true;

  static styles = [surfaceStyles];

  static properties = {
    /** The title. Also the accessible name of the surface. */
    heading: { type: String, default: '' },
    /** An icon name from the registry. */
    icon: { type: String, default: '' },
    /**
     * `'auto'`, `'glass'` or `'solid'`. With `auto` the surface has the
     * material of where it is: the one its workspace, scope or container
     * sets. A chosen material is written as `data-material`.
     */
    material: { type: String, default: 'auto', values: ['auto', 'glass', 'solid'] },
    /** Whether the surface is shown. Reflected as `data-open`. */
    opened: { type: Boolean, attribute: 'data-open', default: false },
  };

  #surface = null;
  #header = null;
  #body = null;
  #footer = null;
  #state = 'closed';        // 'closed', 'opening' or 'open'
  #opening = null;
  #announced = false;
  #ownMaterial = false;
  #stopWatching = null;

  render() {
    const own = [...this.childNodes];
    this.#surface = this.renderSurface();
    this.#surface.classList.add('helios-surface');
    this.#header = this.renderHeader();
    this.#body = this.renderBody();
    this.#footer = this.renderFooter();
    for (const region of [this.#header, this.#body, this.#footer]) {
      if (region && !region.parentNode) this.#surface.append(region);
    }
    if (this.#body && own.length) this.#body.append(...own);
  }

  connectedCallback() {
    super.connectedCallback();
    // Content given after the surface was built goes to its body.
    this.#stopWatching = watchChildren(this, () => {
      this.#collect();
      this.childrenChanged();
    });
    this.#collect();
    // A wheel over a surface does not reach what lies behind it.
    this.listen(this.#surface, 'wheel', (event) => event.stopPropagation(), { passive: true });
  }

  disconnectedCallback() {
    this.#stopWatching?.();
    this.#stopWatching = null;
    super.disconnectedCallback();
  }

  update(changed) {
    if (changed.has('material')) this.#applyMaterial();
    if (changed.has('heading')) this.applyHeading(this.heading);
    if (changed.has('opened')) {
      // The property was set from outside: follow it. A surface that waits to be shown is left to wait.
      if (this.opened && this.#state === 'closed') this.open();
      else if (!this.opened && this.#state === 'open') this.dismiss('api');
    }
  }

  /** The element that carries the material. Default: the host. @returns {HTMLElement} */
  get surfaceElement() {
    this.prepare();
    return this.#surface;
  }

  /** The header region, or `null` when the surface has none. @returns {HTMLElement | null} */
  get headerElement() {
    this.prepare();
    return this.#header;
  }

  /** The body region: where content goes. @returns {HTMLElement | null} */
  get bodyElement() {
    this.prepare();
    return this.#body;
  }

  /** The footer region, or `null` when the surface has none. @returns {HTMLElement | null} */
  get footerElement() {
    this.prepare();
    return this.#footer;
  }

  /** Where children given to the surface go: its body. @returns {HTMLElement} */
  get contentRoot() {
    this.prepare();
    return this.#body ?? this;
  }

  /** Whether the surface was asked to open and is waiting to be shown. @returns {boolean} */
  get opening() { return this.#state === 'opening'; }

  /**
   * Shows the surface.
   * @param {object} [options] - Passed to `showSurface`.
   * @returns {Promise<void>} Resolves when the surface is shown and laid out, or when it was closed before it was shown.
   */
  open(options = {}) {
    if (this.#state !== 'closed') return this.#opening ?? Promise.resolve();
    this.#state = 'opening';
    const shown = (result) => {
      if (this.#state !== 'opening') return undefined;   // closed while it waited
      if (result === false) {
        this.#state = 'closed';
        setInternal(this, 'opened', false);
        return undefined;
      }
      this.#state = 'open';
      setInternal(this, 'opened', true);
      return this.#announce();
    };
    let result;
    try {
      result = this.showSurface(options);
    } catch (error) {
      // A surface that could not be shown is closed, not left waiting.
      this.#state = 'closed';
      throw error;
    }
    this.#opening = typeof result?.then === 'function' ? result.then(shown) : Promise.resolve(shown(result));
    return this.#opening;
  }

  /**
   * Hides the surface, unless a listener of `helios-before-close` cancels.
   * @param {string} [reason='api'] - `'user'`, `'escape'`, `'outside'`, `'replace'` or `'api'`. Passed to the events.
   * @returns {boolean} Whether the surface is closed now.
   */
  close(reason = 'api') {
    if (this.#state === 'open' && !this.emit('helios-before-close', { reason }, { cancelable: true })) return false;
    this.dismiss(reason);
    return true;
  }

  /**
   * Hides the surface without asking: `helios-before-close` is not
   * dispatched. For a surface whose place is gone, and for subclasses.
   * @protected
   * @param {string} [reason='api']
   */
  dismiss(reason = 'api') {
    if (this.#state === 'closed') return;
    const wasOpen = this.#state === 'open';
    this.#state = 'closed';
    this.#opening = null;
    this.#announced = false;
    this.hideSurface(reason, wasOpen);
    setInternal(this, 'opened', false);
    if (wasOpen) this.emit('helios-close', { reason });
  }

  /**
   * Creates the element that carries the material, when it is not the host.
   * A subclass that draws its material on an inner element (a native
   * `<dialog>`) creates and attaches that element here.
   * @protected
   * @returns {HTMLElement}
   */
  renderSurface() {
    return this;
  }

  /**
   * Creates the header region. The default surface has none.
   * @protected
   * @returns {HTMLElement | null}
   */
  renderHeader() {
    return null;
  }

  /**
   * Creates the body region.
   * @protected
   * @returns {HTMLElement | null}
   */
  renderBody() {
    return this.el('div', { class: 'helios-surface__body' });
  }

  /**
   * Creates the footer region. The default surface has none.
   * @protected
   * @returns {HTMLElement | null}
   */
  renderFooter() {
    return null;
  }

  /**
   * Shows the surface: called by `open()`. The default does nothing, for a
   * surface that is in view while it is in the document.
   * @protected
   * @param {object} options - What `open()` was given.
   * @returns {void | boolean | Promise<void | boolean>} A promise for a surface that is shown later. `false` when it was not shown.
   */
  // eslint-disable-next-line no-unused-vars
  showSurface(options) {}

  /**
   * Hides the surface: called when it closes.
   * @protected
   * @param {string} reason
   * @param {boolean} wasShown - `false` when the surface was still waiting to be shown.
   */
  // eslint-disable-next-line no-unused-vars
  hideSurface(reason, wasShown) {}

  /**
   * Shows the title and names the surface. The default names the surface
   * with `aria-label`; a subclass with a visible title writes it there.
   * @protected
   * @param {string} heading
   */
  applyHeading(heading) {
    if (heading) this.#surface.setAttribute('aria-label', heading);
    else this.#surface.removeAttribute('aria-label');
  }

  /**
   * Whether a child of the host is a part of the surface. Any other child is
   * content, and is moved to the body. A subclass that keeps more parts on
   * the host (a resize grip) says so here.
   * @protected
   * @param {Node} node - A direct child of the host.
   * @returns {boolean}
   */
  ownsChild(node) {
    return node === this.#surface || node === this.#header || node === this.#body || node === this.#footer;
  }

  /**
   * Called after children were added to or removed from the host, once the
   * content among them was moved to the body. Not called for the children
   * the surface starts with.
   * @protected
   */
  childrenChanged() {}

  async #announce() {
    await this.updateComplete;
    if (this.#state !== 'open' || this.#announced) return;
    this.#announced = true;
    this.emit('helios-open');
  }

  #applyMaterial() {
    const chosen = this.material === 'glass' || this.material === 'solid';
    if (chosen) {
      this.#surface.setAttribute('data-material', this.material);
      this.#ownMaterial = true;
    } else if (this.#ownMaterial) {
      // Back to the material of where the surface is.
      this.#surface.removeAttribute('data-material');
      this.#ownMaterial = false;
    }
  }

  #collect() {
    if (!this.#body) return;
    const moved = [];
    for (const node of this.childNodes) {
      if (!this.ownsChild(node)) moved.push(node);
    }
    if (moved.length) this.#body.append(...moved);
  }
}
