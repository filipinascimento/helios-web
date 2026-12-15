import { firstFocusable } from '../../core/focus.js';
import { HeliosIconButton } from '../controls/HeliosIconButton.js';
import { attachScrollHints } from '../surfaces/scrollHints.js';
import { HeliosPopover } from './HeliosPopover.js';
import { drawerStyles } from './HeliosDrawer.styles.js';

const BESIDE = 7;        // from the trigger's end edge, with a pointer
const ABOVE = 5;         // from the trigger's top, in the phone layout
const INSET = 6;         // from the start edge of the scope, in the phone layout
const EDGE = 5;          // least distance from the top of the scope

/**
 * A larger popover that belongs to a trigger: a list to choose from under a
 * title that stays in place, such as the list of workspaces that opens from
 * the document button of the rail.
 *
 * Pressing the trigger opens the drawer and closes it again. A press outside
 * and Escape close it; `close()` is for the item that was chosen. With a
 * pointer the drawer opens beside its trigger; in the phone layout it opens
 * above it. `side` fixes one of the two.
 *
 * @public
 * @fires helios-open - after the drawer was shown and placed. Draw its content on `helios-before-open`, or just before `open()`.
 * @fires helios-before-open - before the drawer is shown: the moment to draw what it lists
 * @fires helios-close - `{ reason }`: `'user'` for its close button, `'trigger'`, `'outside'`, `'escape'`, `'focus'`, `'anchor'`, `'removed'` or `'api'`
 * @example
 * <button id="document">Research topics</button>
 * <helios-drawer trigger="document" heading="Workspaces"></helios-drawer>
 */
export class HeliosDrawer extends HeliosPopover {
  static tag = 'helios-drawer';

  static styles = [drawerStyles];

  static properties = {
    /**
     * Where the drawer opens: `'end'` (beside the trigger), `'above'` (above
     * it, from the start edge of the scope) or `'auto'`: beside the trigger
     * with a pointer, above it in the phone layout. The `placement` of a
     * popover does not apply to a drawer.
     */
    side: { type: String, default: 'auto', values: ['auto', 'end', 'above'] },
  };

  static get observedAttributes() {
    return [...super.observedAttributes, 'trigger'];
  }

  #heading = null;
  #close = null;
  #list = null;
  #hints = null;
  #watched = null;
  #stopTrigger = null;

  attributeChangedCallback(name, previous, value) {
    if (name === 'trigger') {
      this.anchor = value;
      return;
    }
    super.attributeChangedCallback(name, previous, value);
  }

  /**
   * The element that opens the drawer, or its id. It is the anchor of the
   * popover under the name a drawer uses: it gets `aria-expanded` and
   * `aria-controls`, and a press on it opens and closes the drawer.
   * @type {Element | string | null}
   */
  get trigger() {
    return this.anchor;
  }

  set trigger(value) {
    this.anchor = value;
  }

  renderHeader() {
    this.#heading = this.el('h2', { class: 'helios-drawer__heading', id: this.uid('heading') });
    this.#close = this.el(HeliosIconButton, { class: 'helios-drawer__close', icon: 'close', label: this.t('action.close') });
    // A `div`: a `header` element here would be the banner of the page.
    return this.el('div', { class: 'helios-drawer__header' }, this.#heading, this.#close);
  }

  renderBody() {
    this.#list = this.el('div', { class: 'helios-drawer__body' });
    return this.#list;
  }

  connected() {
    super.connected();
    this.listen(this.#close, 'click', () => this.close('user'));
    this.#watchTrigger();
    // A trigger named by its id may come later in a page that is still being read.
    const doc = this.ownerDocument;
    if (!this.#watched && doc.readyState === 'loading') this.listen(doc, 'DOMContentLoaded', () => this.#watchTrigger(), { once: true });
  }

  disconnected() {
    super.disconnected();
    // The listener on the trigger stays while the drawer is only moved to the overlay layer and back.
    queueMicrotask(() => {
      if (!this.isConnected) this.#unwatchTrigger();
    });
  }

  update(changed) {
    super.update(changed);
    if (changed.has('anchor')) this.#watchTrigger();
    if (changed.has('side') && this.opened) this.reposition();
  }

  applyHeading(heading) {
    this.#heading.textContent = heading;
    this.#heading.hidden = !heading;
    if (heading) this.setAttribute('aria-labelledby', this.#heading.id);
    else this.removeAttribute('aria-labelledby');
    this.#close.label = heading ? this.t('drawer.close', { name: heading.toLocaleLowerCase() }) : this.t('action.close');
  }

  contextChanged(key) {
    super.contextChanged?.(key);
    if (key === 'layout' && this.opened) this.reposition();
  }

  ownsChild(node) {
    return super.ownsChild(node) || (node.nodeType === 1 && node.classList.contains('helios-scroll-hint'));
  }

  /** Focus starts in the list, and on the drawer itself while the list is empty: the close button is not the first thing to act on. */
  focusTargetOnOpen() {
    return firstFocusable(this.#list) ?? this;
  }

  mountOptions() {
    return {
      // The place of the specification: beside the trigger, or above it.
      place: ({ anchor, size, bounds, rtl }) => {
        const mode = this.side === 'auto'
          ? (this.context('layout')?.mode === 'phone' ? 'above' : 'end')
          : this.side;
        const fit = (value, low, high) => Math.max(low, Math.min(value, Math.max(low, high)));
        if (mode === 'above') {
          const x = rtl ? bounds.right - INSET - size.width : bounds.left + INSET;
          const y = anchor.top - ABOVE - size.height;
          return { x: fit(x, bounds.left + INSET, bounds.right - INSET - size.width), y: fit(y, bounds.top + EDGE, bounds.bottom - EDGE - size.height), placement: 'above' };
        }
        const x = rtl ? anchor.left - BESIDE - size.width : anchor.right + BESIDE;
        return {
          x: fit(x, bounds.left + INSET, bounds.right - INSET - size.width),
          y: fit(anchor.top, bounds.top + EDGE, bounds.bottom - EDGE - size.height),
          placement: 'end',
        };
      },
    };
  }

  /**
   * Shows the drawer: called by `open()`.
   * @param {object} [options] - What `open()` was given.
   * @returns {Promise<void>}
   */
  showSurface(options) {
    // What the drawer lists is drawn when it opens, not kept up to date while it is closed.
    if (this.anchorElement?.isConnected) this.emit('helios-before-open');
    const shown = super.showSurface(options);
    this.#hints = attachScrollHints(this.#list, {
      host: this,
      container: this,
      axes: ['y'],
      label: (edge) => this.t(`scroll.${edge}`),
      tooltips: this.context('tooltips') ?? null,
    });
    return shown;
  }

  /**
   * Hides the surface: called when it closes.
   * @param {string} reason - Why it closes.
   * @param {boolean} [wasShown] - `false` when the surface was still waiting to be shown.
   */
  hideSurface(reason, wasShown) {
    this.#hints?.release();
    this.#hints = null;
    super.hideSurface(reason, wasShown);
  }

  // A press on the trigger opens the drawer, and closes it again.
  #watchTrigger() {
    const trigger = this.anchorElement;
    if (trigger === this.#watched) return;
    this.#unwatchTrigger();
    if (!trigger) return;
    const stop = new AbortController();
    trigger.addEventListener('click', () => this.toggle(), { signal: stop.signal });
    this.#watched = trigger;
    this.#stopTrigger = stop;
  }

  #unwatchTrigger() {
    this.#stopTrigger?.abort();
    this.#stopTrigger = null;
    this.#watched = null;
  }
}
