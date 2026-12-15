import { HeliosSurface } from '../surfaces/HeliosSurface.js';
import { HeliosButton } from '../controls/HeliosButton.js';
import { HeliosIconButton } from '../controls/HeliosIconButton.js';
import { HeliosTextField } from '../controls/HeliosTextField.js';
import { createElement } from '../../core/HeliosElement.js';
import { contextOf, provide } from '../../core/context.js';
import { OverlayLayer } from '../../core/overlay.js';
import { firstFocusable, returnFocus } from '../../core/focus.js';
import { nextUid } from '../../core/ids.js';
import { resolveString } from '../../core/strings.js';
import { attachScrollHints } from '../surfaces/scrollHints.js';
import { dialogStyles } from './HeliosDialog.styles.js';

/**
 * A modal surface for a short task: a confirmation, a name, a choice. It
 * wraps a native `<dialog>` opened with `showModal()`, so the browser gives
 * the top layer, the focus trap and Escape.
 *
 * A dialog is shown in the overlay layer of its scope. One dialog of a scope
 * is shown at a time: a second one waits until the first has closed.
 *
 * @public
 * @fires helios-open - after the dialog was shown
 * @fires helios-before-close - `{ reason }`, cancellable
 * @fires helios-close - `{ reason, value }` after it closed; `reason` is `'action'`, `'user'`, `'escape'`, `'outside'`, `'api'` or `'removed'`
 * @example
 * const ok = await HeliosDialog.confirm(button, {
 *   heading: 'Restore defaults',
 *   message: 'Restore 12 settings in Shading to their defaults?',
 *   confirmLabel: 'Restore',
 * });
 */
export class HeliosDialog extends HeliosSurface {
  static tag = 'helios-dialog';

  static styles = [dialogStyles];

  static properties = {
    /**
     * The buttons at the end: `{ id, label, variant?, value?, autofocus? }`.
     * Pressing one closes the dialog with its `value` (its `id` when it has none).
     */
    actions: { type: Array, attribute: false, default: null },
    /** Whether Escape, the close button and a press on the backdrop close the dialog. */
    dismissible: { type: Boolean, default: true },
    /** The width, as a CSS length. Default: the token `--helios-ui-dialog-width`. */
    width: { type: String, default: '' },
  };

  /**
   * Shows a dialog with any content.
   * @param {Element} scope - Any element of the workspace or scope the dialog belongs to. The dialog is shown in that scope's overlay layer, with its theme.
   * @param {object} [options]
   * @param {string} [options.heading]
   * @param {Node | string | Array<Node | string>} [options.body] - The content.
   * @param {Array<{ id: string, label: string, variant?: string, value?: unknown, autofocus?: boolean }>} [options.actions]
   * @param {boolean} [options.dismissible=true]
   * @param {string} [options.width] - A CSS length.
   * @param {string} [options.material] - `'auto'`, `'glass'` or `'solid'`.
   * @returns {HeliosDialog} The dialog. It is removed when it closes; `dialog.closed` resolves with its value.
   */
  static open(scope, { heading = '', body = null, actions = null, dismissible = true, width = '', material = 'auto' } = {}) {
    if (!scope?.ownerDocument) throw new TypeError('Helios UI: a dialog needs an element of the scope it is shown in.');
    const dialog = createElement(scope.ownerDocument, this, { heading, actions, dismissible, width, material });
    dialog.scopeElement = scope;
    if (body !== null && body !== undefined) dialog.contentRoot.append(...[body].flat(Infinity).filter((node) => node !== null && node !== undefined && node !== false));
    dialog.open();
    return dialog;
  }

  /**
   * Asks a yes-or-no question.
   * @param {Element} scope - Any element of the workspace or scope the dialog belongs to.
   * @param {object} [options]
   * @param {string} [options.heading]
   * @param {string} [options.message]
   * @param {string} [options.confirmLabel] - Default: "OK".
   * @param {string} [options.cancelLabel] - Default: "Cancel".
   * @param {boolean} [options.danger=false] - For a confirmation that destroys: the confirming action is drawn as dangerous and focus starts on Cancel. The dialog has the role `alertdialog`, so a screen reader says it with its message at once.
   * @returns {Promise<boolean>} `true` for the confirming action; `false` for Cancel, Escape, the close button, a press outside, and when the scope is removed.
   */
  static confirm(scope, { heading = '', message = '', confirmLabel = '', cancelLabel = '', danger = false } = {}) {
    const strings = contextOf(scope, 'strings');
    const text = message ? createElement(scope.ownerDocument, 'p', { class: 'helios-dialog__message', text: message, attrs: { id: nextUid('helios-dialog-message') } }) : null;
    const dialog = this.open(scope, {
      heading,
      body: text,
      actions: [
        { id: 'cancel', label: cancelLabel || resolveString(strings, 'action.cancel'), value: false, autofocus: danger },
        { id: 'confirm', label: confirmLabel || resolveString(strings, 'action.ok'), value: true, variant: danger ? 'danger' : 'primary', autofocus: !danger },
      ],
    });
    // The message is the description; a confirmation that destroys interrupts as an alert dialog.
    if (text) dialog.dialogElement.setAttribute('aria-describedby', text.id);
    if (danger) dialog.dialogElement.setAttribute('role', 'alertdialog');
    return dialog.closed.then((value) => value === true);
  }

  /**
   * Asks for a line of text.
   * @param {Element} scope - Any element of the workspace or scope the dialog belongs to.
   * @param {object} [options]
   * @param {string} [options.heading]
   * @param {string} [options.label] - The label of the field.
   * @param {string} [options.value] - The text the field starts with.
   * @param {string} [options.placeholder]
   * @param {string} [options.confirmLabel] - Default: "OK".
   * @param {string} [options.cancelLabel] - Default: "Cancel".
   * @returns {Promise<string | null>} The text, or `null` when cancelled.
   */
  static prompt(scope, { heading = '', label = '', value = '', placeholder = '', confirmLabel = '', cancelLabel = '' } = {}) {
    const doc = scope.ownerDocument;
    const strings = contextOf(scope, 'strings');
    const field = createElement(doc, HeliosTextField, { label: label || heading, value, placeholder, commitOn: 'input' });
    const text = () => field.inputElement?.value ?? field.value ?? '';
    const caption = label ? createElement(doc, 'span', { class: 'helios-dialog__label', text: label, 'aria-hidden': 'true' }) : null;
    const dialog = this.open(scope, {
      heading,
      body: createElement(doc, 'div', { class: 'helios-dialog__field' }, [caption, field]),
      actions: [
        { id: 'cancel', label: cancelLabel || resolveString(strings, 'action.cancel'), value: null },
        { id: 'confirm', label: confirmLabel || resolveString(strings, 'action.ok'), value: text, variant: 'primary' },
      ],
    });
    // Enter in the field confirms.
    field.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      dialog.finish('confirm');
    });
    dialog.addEventListener('helios-open', () => field.inputElement?.select?.(), { once: true });
    return dialog.closed.then((result) => (typeof result === 'string' ? result : null));
  }

  /**
   * An element of the scope the dialog is shown in, for a dialog that is not
   * in the document. Default: the dialog itself.
   * @type {Element | null}
   */
  scopeElement = null;

  #box = null;
  #title = null;
  #heading = null;
  #closeButton = null;
  #body = null;
  #actions = null;
  #buttons = new Map();
  #shownActions = null;
  #mount = null;
  #showing = false;
  #leaveQueue = null;
  #releaseTurn = null;
  #restoreFocus = null;
  #value = undefined;
  #closed = null;
  #settle = null;
  #pressedOutside = false;
  #layer = null;
  #hints = null;

  /** The value of the action that closed the dialog; `undefined` when it was dismissed or is open. @returns {unknown} */
  get returnValue() { return this.#value; }

  /**
   * A promise for the value the dialog closes with: the value of the action,
   * or `undefined` when it was dismissed. A new promise is made each time the dialog opens.
   * @returns {Promise<unknown>}
   */
  get closed() {
    return this.#closed ?? this.#promise();
  }

  /** The native dialog element. @returns {HTMLDialogElement} */
  get dialogElement() {
    this.prepare();
    return this.#box;
  }

  /**
   * Creates the native dialog element, which carries the material.
   * @protected
   * @returns {HTMLDialogElement}
   */
  renderSurface() {
    this.classList.add('helios-dialog');   // also on the host of a subclass
    this.#box = this.el('dialog', { class: 'helios-dialog__box helios-ui-dialog' });
    // What the content opens (a menu, a tooltip) lies in a layer of the dialog's
    // own, shown above it: outside a modal dialog nothing can be pressed.
    this.#layer = new OverlayLayer({ host: this.#box, topLayer: true });
    provide(this.#box, 'overlay', this.#layer);
    provide(this.#box, 'tooltips', this.#layer.tooltips);
    this.#layer.tooltips.delegate(this.#box);
    this.append(this.#box);
    return this.#box;
  }

  renderHeader() {
    this.#heading = this.el('h2', { class: 'helios-dialog__heading', id: this.uid('title') });
    this.#closeButton = this.el(HeliosIconButton, { class: 'helios-dialog__close', icon: 'close', label: this.t('dialog.close') });
    // A `div`: a `header` element here would be the banner of the page, and a `footer` its content information.
    this.#title = this.el('div', { class: 'helios-dialog__title helios-ui-dialog__title' }, this.#heading, this.#closeButton);
    return this.#title;
  }

  renderBody() {
    this.#body = this.el('div', { class: 'helios-dialog__body helios-ui-dialog__body' });
    return this.#body;
  }

  renderFooter() {
    this.#actions = this.el('div', { class: 'helios-dialog__actions helios-ui-dialog__actions', hidden: true });
    return this.#actions;
  }

  connected() {
    this.listen(this.#closeButton, 'click', () => this.close('user'));
    // Escape: the browser asks before it closes the dialog.
    this.listen(this.#box, 'cancel', (event) => {
      event.preventDefault();
      if (event.target === this.#box && this.dismissible) this.close('escape');
    });
    // Closed by the browser (a form inside, or a second Escape): follow it.
    this.listen(this.#box, 'close', (event) => {
      if (event.target === this.#box && this.opened) this.dismiss('escape');
    });
    // A press that starts and ends on the backdrop closes the dialog.
    this.listen(this.#box, 'pointerdown', (event) => { this.#pressedOutside = this.#isOutside(event); });
    this.listen(this.#box, 'click', (event) => {
      const outside = this.#pressedOutside && this.#isOutside(event);
      this.#pressedOutside = false;
      if (outside && this.dismissible) this.close('outside');
    });
    this.listen(this.#actions, 'click', (event) => {
      for (const [id, button] of this.#buttons) {
        if (button.contains(event.target)) {
          this.finish(id);
          return;
        }
      }
    });
  }

  disconnected() {
    // The scope or its overlay layer was removed under an open dialog.
    if (this.opened) this.dismiss('removed');
    this.#layer.popovers.closeAll('removed');
    this.#layer.tooltips.hide();
  }

  update(changed) {
    super.update(changed);
    if (changed.has('dismissible')) this.#closeButton.hidden = !this.dismissible;
    if (changed.has('width')) {
      if (this.width) this.#box.style.setProperty('--helios-ui-dialog-width', this.width);
      else this.#box.style.removeProperty('--helios-ui-dialog-width');
    }
    if (changed.has('actions') && this.actions !== this.#shownActions) this.#renderActions();
  }

  applyHeading(heading) {
    this.#heading.textContent = heading;
    this.#heading.hidden = !heading;
    if (heading) {
      this.#box.setAttribute('aria-labelledby', this.#heading.id);
      this.#box.removeAttribute('aria-label');
    } else {
      this.#box.removeAttribute('aria-labelledby');
    }
  }

  /**
   * Closes the dialog with the value of one of its actions, as a press on
   * that action's button does.
   * @param {string} id - The id of an action.
   * @returns {boolean} Whether the dialog closed.
   */
  finish(id) {
    const action = (this.actions ?? []).find((candidate) => candidate.id === id);
    if (!action) return false;
    const given = 'value' in action ? action.value : action.id;
    const value = typeof given === 'function' ? given() : given;
    if (this.opened && !this.emit('helios-before-close', { reason: 'action', action: id, value }, { cancelable: true })) return false;
    this.#value = value;
    this.dismiss('action');
    return true;
  }

  showSurface() {
    const anchor = this.scopeElement ?? (this.isConnected ? this : null);
    if (!anchor) throw new Error('Helios UI: a dialog that is not in the document needs a scope. Use HeliosDialog.open(scope, ...) or set dialog.scopeElement.');
    const overlay = contextOf(anchor, 'overlay');
    this.#value = undefined;
    if (!this.#settle) this.#promise();   // the promise of this showing
    let shownNow = false;
    let later = null;
    const leave = overlay.enqueueModal(
      // The turn of this dialog: it lasts until the dialog has closed.
      () => new Promise((release) => {
        this.#leaveQueue = null;
        this.#releaseTurn = release;
        this.#show(overlay, anchor);
        shownNow = true;
        later?.(true);
      }),
      // The layer went away while the dialog waited.
      () => {
        this.#leaveQueue = null;
        this.dismiss('removed');
        later?.(false);
      },
    );
    if (shownNow) return true;
    this.#leaveQueue = leave;
    return new Promise((resolve) => { later = resolve; });
  }

  // eslint-disable-next-line no-unused-vars
  hideSurface(reason, wasShown) {
    this.#leaveQueue?.();
    this.#leaveQueue = null;
    // What was opened from the dialog closes with it.
    this.#layer?.popovers.closeAll('parent');
    this.#layer?.tooltips.hide();
    this.#hints?.release();
    this.#hints = null;
    if (this.#showing) {
      this.#showing = false;
      if (this.#box.open) this.#box.close();
      // A dialog that open() put in the overlay layer leaves the page with it.
      this.#mount?.remove();
      this.#mount = null;
      if (reason !== 'removed') this.#restoreFocus?.();
    }
    this.#restoreFocus = null;
    const settle = this.#settle;
    this.#settle = null;
    settle?.(this.#value);
    const release = this.#releaseTurn;
    this.#releaseTurn = null;
    release?.();
  }

  #promise() {
    this.#closed = new Promise((resolve) => { this.#settle = resolve; });
    return this.#closed;
  }

  #show(overlay, anchor) {
    this.#showing = true;
    this.#restoreFocus = returnFocus(null, anchor.ownerDocument);
    // A dialog written in the page stays where it is; one that is not in the page goes to the overlay layer.
    if (!this.isConnected) this.#mount = overlay.mount(this, { layer: 'popover' });
    this.prepare();
    this.#box.showModal();
    // A body that scrolls says so at the edge that hides content.
    this.#hints = attachScrollHints(this.#body, {
      host: this.#box,
      container: this.#box,
      axes: ['y'],
      label: (edge) => this.t(`scroll.${edge}`),
      tooltips: this.#layer.tooltips,
    });
    this.updateComplete.then(() => {
      if (this.#showing && this.#box.open) this.#focusFirst();
    });
  }

  // Focus on opening: the action marked autofocus, else what is marked in the
  // content, else the first field, else the first action, else the close button.
  #focusFirst() {
    const marked = (this.actions ?? []).find((action) => action.autofocus);
    const target = (marked && this.#buttons.get(marked.id))
      || firstFocusable(this.#body)
      || firstFocusable(this.#actions)
      || (this.dismissible ? this.#closeButton : null)
      || this.#box;
    target.focus({ preventScroll: true });
  }

  #renderActions() {
    const actions = Array.isArray(this.actions) ? this.actions : [];
    this.#shownActions = this.actions;
    this.#buttons.clear();
    const buttons = actions.map((action) => {
      const button = this.el(HeliosButton, { label: action.label ?? action.id, variant: action.variant ?? 'default' });
      button.setAttribute('data-action', action.id);
      this.#buttons.set(action.id, button);
      return button;
    });
    this.#actions.replaceChildren(...buttons);
    this.#actions.hidden = buttons.length === 0;
  }

  // Whether a pointer event on the box fell on the backdrop.
  #isOutside(event) {
    if (event.target !== this.#box) return false;
    const box = this.#box.getBoundingClientRect();
    return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
  }
}
