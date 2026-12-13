import { contextOf } from '../../core/context.js';
import { HeliosElement } from '../../core/HeliosElement.js';
import { HeliosButton } from '../controls/HeliosButton.js';
import { HeliosIconButton } from '../controls/HeliosIconButton.js';
import { NoticeService } from './NoticeService.js';
import { noticeStyles } from './HeliosNotice.styles.js';

const DURATION = 3200;
const DURATION_ACTION = 8000;
const DURATION_ERROR = 6000;

/**
 * A line of text that reports what just happened: "Saved", "Imported 3
 * attributes", an error message. It stays for a few seconds, waits while the
 * pointer is over it or focus is on its action, and is announced to
 * assistive technology (at once when it is an error).
 *
 * Notices are shown through the service of their scope, one at a time,
 * centred near the bottom edge (near the top in the phone layout, where the
 * sheet covers the bottom). A notice written in the page stays where it was
 * written.
 *
 * A notice that stays until it is closed (`duration: 0`) has a button
 * "Dismiss", since nothing else would take it away.
 *
 * @public
 * @fires helios-close - `{ reason }`: `'timeout'`, `'action'`, `'dismiss'`, `'replaced'`, `'removed'` or `'api'`
 * @example
 * HeliosNotice.show(scope, 'Imported 3 attributes');
 * HeliosNotice.show(scope, 'Removed 12 nodes', { action: { label: 'Undo', run: () => helios.undo() } });
 */
export class HeliosNotice extends HeliosElement {
  static tag = 'helios-notice';

  static styles = [noticeStyles];

  static properties = {
    /** The text: one line, cut with an ellipsis when it is too long. */
    text: { type: String, default: '' },
    /** `'info'`, `'success'`, `'warning'` or `'error'`: the colour of the border. An error has the role `alert`. */
    kind: { type: String, default: 'info', values: ['info', 'success', 'warning', 'error'] },
    /** One button: `{ label, run }`. It runs once and closes the notice. With an action the notice takes the pointer. */
    action: { type: Object, attribute: false, default: null },
    /** How long the notice stays, in milliseconds; `0` to stay until it is closed. A negative number (the default) is 3200, 8000 with an action and 6000 for an error. */
    duration: { type: Number, default: -1 },
  };

  /**
   * The notice service of a workspace or scope: the one the workspace
   * provides as the context `notices`, else one that belongs to the overlay
   * layer of the element's scope and is created on first use.
   * @param {Element} element - Any element of the workspace or scope.
   * @returns {NoticeService}
   */
  static serviceFor(element) {
    if (!element?.ownerDocument) throw new TypeError('Helios UI: a notice needs an element of the scope it is shown in.');
    return contextOf(element, 'notices') ?? this.layerServiceFor(element);
  }

  /**
   * The notice service that belongs to the overlay layer of an element's
   * scope, created on first use: what a scope without a workspace has as its
   * context `notices`.
   * @param {Element} element - Any element of the scope.
   * @returns {NoticeService}
   */
  static layerServiceFor(element) {
    return contextOf(element, 'overlay').service('notices', (overlay) => new NoticeService({ overlay, noticeClass: this }));
  }

  /**
   * Shows a notice in the scope of an element.
   * @param {Element} scope - Any element of the workspace or scope.
   * @param {string} message
   * @param {object} [options] - `kind`, `duration`, `action` and `id`, as for `NoticeService.show`.
   * @returns {HeliosNotice} A notice of the class this is called on.
   */
  static show(scope, message, options) {
    return this.serviceFor(scope).show(message, { ...options, noticeClass: this });
  }

  #text = null;
  #button = null;
  #dismiss = null;
  #timer = 0;
  #deadline = 0;
  #remaining = 0;
  #hover = false;
  #focus = false;
  #closed = false;
  #ran = false;

  render() {
    this.#text = this.el('span', { class: 'helios-notice__text' });
    this.append(this.#text);
  }

  connected() {
    // It waits while the pointer is over it or focus is on its action.
    this.listen(this, 'pointerenter', () => this.#hold('hover', true));
    this.listen(this, 'pointerleave', () => this.#hold('hover', false));
    this.listen(this, 'focusin', () => this.#hold('focus', true));
    this.listen(this, 'focusout', () => this.#hold('focus', false));
  }

  disconnected() {
    this.#stop();
    this.#hover = false;
    this.#focus = false;
  }

  update(changed) {
    this.#text.textContent = this.text;
    this.setAttribute('role', this.kind === 'error' ? 'alert' : 'status');
    this.setAttribute('data-kind', this.kind);
    this.#syncAction();
    this.#syncDismiss();
    this.#syncPlace();
    if (['text', 'kind', 'action', 'duration'].some((name) => changed.has(name))) this.restart();
  }

  contextChanged(key) {
    if (key === 'layout' && this.isConnected) this.#syncPlace();
  }

  /** How long the notice stays, in milliseconds: `duration`, or the default for its kind. `0`: until it is closed. @returns {number} */
  get timeout() {
    if (this.duration >= 0) return this.duration;
    if (this.action) return DURATION_ACTION;
    return this.kind === 'error' ? DURATION_ERROR : DURATION;
  }

  /** The button of the action, when there is one. @returns {HTMLElement | null} */
  get actionElement() {
    return this.#button;
  }

  /** The button "Dismiss" of a notice that stays until it is closed, else `null`. @returns {HTMLElement | null} */
  get dismissElement() {
    return this.#dismiss;
  }

  /** Shows a closed notice again, and starts its time again. */
  restart() {
    this.#closed = false;
    this.#ran = false;
    this.hidden = false;
    this.#stop();
    this.#remaining = this.timeout;
    if (this.isConnected && !this.#hover && !this.#focus) this.#arm();
  }

  /**
   * Closes the notice. One shown by the service leaves the page; one written
   * in the page is hidden.
   * @param {string} [reason='api']
   */
  close(reason = 'api') {
    if (this.#closed) return;
    this.#closed = true;
    this.#stop();
    this.hidden = true;
    this.emit('helios-close', { reason });
  }

  #syncAction() {
    const action = this.action;
    this.toggleAttribute('data-action', Boolean(action));
    if (!action) {
      this.#button?.remove();
      this.#button = null;
      return;
    }
    if (!this.#button) {
      this.#button = this.el(HeliosButton, { class: 'helios-notice__action', variant: 'quiet' });
      this.#button.addEventListener('click', () => this.#run());
      this.append(this.#button);
    }
    this.#button.label = action.label ?? '';
  }

  // A notice that no time takes away is taken away by the person. The button is last, after the action.
  #syncDismiss() {
    const stays = this.timeout === 0;
    this.toggleAttribute('data-stays', stays);
    if (!stays) {
      this.#dismiss?.remove();
      this.#dismiss = null;
      return;
    }
    if (!this.#dismiss) {
      this.#dismiss = this.el(HeliosIconButton, { class: 'helios-notice__dismiss', icon: 'close', size: 'control' });
      this.#dismiss.addEventListener('click', () => this.close('dismiss'));
    }
    this.#dismiss.label = this.t('notice.dismiss');
    if (this.lastElementChild !== this.#dismiss) this.append(this.#dismiss);
  }

  // Shown by the service: near the bottom edge, and near the top in the phone layout.
  #syncPlace() {
    if (!this.hasAttribute('data-layer')) {
      this.removeAttribute('data-place');
      return;
    }
    this.setAttribute('data-place', this.context('layout')?.mode === 'phone' ? 'top' : 'bottom');
  }

  #run() {
    if (this.#ran || this.#closed) return;
    this.#ran = true;
    const action = this.action;
    // The service is asked while the notice is still in its scope.
    const notices = this.context('notices');
    this.close('action');
    if (!notices) {
      action?.run?.();
      return;
    }
    // An action that fails says so.
    try {
      const result = action?.run?.();
      if (typeof result?.then === 'function') result.then(null, (error) => notices.report(error));
    } catch (error) {
      notices.report(error);
    }
  }

  #hold(source, held) {
    if (source === 'hover') this.#hover = held;
    else this.#focus = held;
    if (this.#closed) return;
    if (this.#hover || this.#focus) {
      if (!this.#timer) return;
      this.#remaining = Math.max(0, this.#deadline - this.#now());
      this.#stop();
    } else if (!this.#timer) {
      this.#arm();
    }
  }

  #arm() {
    if (this.#remaining <= 0) return;
    const view = this.ownerDocument.defaultView;
    this.#deadline = this.#now() + this.#remaining;
    this.#timer = view.setTimeout(() => {
      this.#timer = 0;
      this.close('timeout');
    }, this.#remaining);
  }

  #stop() {
    if (!this.#timer) return;
    this.ownerDocument.defaultView.clearTimeout(this.#timer);
    this.#timer = 0;
  }

  #now() {
    return this.ownerDocument.defaultView.performance.now();
  }
}
