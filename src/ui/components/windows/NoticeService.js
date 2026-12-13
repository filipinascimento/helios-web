import { createElement } from '../../core/HeliosElement.js';

/**
 * Shows the notices of one workspace or scope: a line of text that reports
 * what just happened. One notice is shown at a time; a new one replaces it.
 *
 * A component reaches the service with `this.context('notices')`; other code
 * with `HeliosNotice.serviceFor(element)`. A workspace provides its own as
 * the context `notices`.
 *
 * @public
 * @example
 * const notices = HeliosNotice.serviceFor(document.querySelector('helios-scope'));
 * notices.show('Imported 3 attributes');
 * notices.show('Removed 12 nodes', { action: { label: 'Undo', run: () => helios.undo() } });
 */
export class NoticeService {
  #overlay;
  #noticeClass;
  #element = null;
  #mount = null;
  #id = null;

  /**
   * @param {object} options
   * @param {import('../../core/overlay.js').OverlayLayer} options.overlay - The overlay layer the notices are shown in.
   * @param {Function} options.noticeClass - The class `show()` creates: `HeliosNotice` or a subclass.
   */
  constructor({ overlay, noticeClass }) {
    if (!overlay || !noticeClass) throw new TypeError('Helios UI: a notice service needs an overlay layer and the class of its notices.');
    this.#overlay = overlay;
    this.#noticeClass = noticeClass;
  }

  /** The notice that is shown, or `null`. @returns {HTMLElement | null} */
  get current() {
    return this.#element;
  }

  /**
   * Shows a notice. The one that is shown is replaced.
   * @param {string} message - One line of text.
   * @param {object} [options]
   * @param {'info' | 'success' | 'warning' | 'error'} [options.kind='info'] - Sets the colour of the border. An error is announced at once.
   * @param {number} [options.duration] - How long it stays, in milliseconds; `0` to stay until it is closed, with a button "Dismiss". Default: 3200, 8000 with an action, 6000 for an error.
   * @param {{ label: string, run: () => unknown }} [options.action] - One button. It runs once and closes the notice.
   * @param {string} [options.id] - A notice with the id of the one that is shown changes that one in place, instead of taking its place as a new notice.
   * @param {Function} [options.noticeClass] - The class to create, when it is not the one of the service: a subclass of `HeliosNotice`.
   * @returns {HTMLElement} The notice, a `HeliosNotice`. It fires `helios-close` with the reason: `'timeout'`, `'action'`, `'dismiss'` (the button of a notice that stays), `'replaced'` or `'api'`.
   */
  show(message, { kind = 'info', duration = -1, action = null, id = null, noticeClass = null } = {}) {
    const props = { text: String(message ?? ''), kind, action, duration };
    if (this.#element && id !== null && id === this.#id) {
      Object.assign(this.#element, props);
      this.#element.restart();
      return this.#element;
    }
    this.#element?.close('replaced');
    const host = this.#overlay.element;
    const notice = createElement(host.ownerDocument, noticeClass ?? this.#noticeClass, props);
    this.#element = notice;
    this.#id = id;
    this.#mount = this.#overlay.mount(notice, { layer: 'notice' });
    const mount = this.#mount;
    notice.addEventListener('helios-close', (event) => {
      if (event.target !== notice) return;
      mount.remove();
      if (this.#element !== notice) return;
      this.#element = null;
      this.#mount = null;
      this.#id = null;
    });
    return notice;
  }

  /**
   * Reports what went wrong: shows the message of the error as an error
   * notice, and logs the error. The code that runs a command or a tool calls
   * it, so that an action that fails says so and the workspace keeps working.
   * @param {unknown} error
   * @param {object} [options] - As for `show`.
   * @returns {HTMLElement} The notice.
   */
  report(error, options = {}) {
    // eslint-disable-next-line no-console
    console.error(error);
    return this.show(error?.message || String(error), { kind: 'error', ...options });
  }

  /** Closes the notice that is shown. */
  clear() {
    this.#element?.close('api');
  }

  /** Removes the notice. Called when the overlay layer goes away. */
  destroy() {
    this.#element?.close('removed');
  }
}
