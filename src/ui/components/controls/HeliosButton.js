import { HeliosElement } from '../../core/HeliosElement.js';
import { icon, setIcon } from '../../core/icons.js';
import { buttonStyles } from './HeliosButton.styles.js';

/**
 * A button. It has no value: it runs an action, or toggles when `pressed` is set.
 *
 * The text is `label`, or the element's own children when it has any.
 *
 * @public
 * @fires helios-press - `{ pressed }` on activation by pointer, Enter or Space. A native `click` fires too.
 * @example
 * <helios-button icon="play" variant="primary" label="Run force layout"></helios-button>
 * <helios-button command="workspace.save">Save</helios-button>
 * <helios-button variant="row" label="Reset arrangement" caption="Restore the default panel positions and widths"></helios-button>
 */
export class HeliosButton extends HeliosElement {
  static tag = 'helios-button';

  static styles = [buttonStyles];

  static properties = {
    /** The text. Light-DOM children are used instead when present. */
    label: { type: String, default: '' },
    /** An icon name, shown before the text. */
    icon: { type: String, default: '' },
    /** `'default'`, `'primary'`, `'quiet'`, `'danger'`, or `'row'`: a line of a list, as wide as its container, with the text at the start and `caption` at the end. */
    variant: { type: String, default: 'default', values: ['default', 'primary', 'quiet', 'danger', 'row'] },
    /** A short note after the text: what the action does, or the state of what it names. It describes the button; it is not part of its name. Not shown for a button with children of its own. */
    caption: { type: String, default: '' },
    /** When set (`true` or `false`), the button is a toggle and reflects `aria-pressed`. `null` for an ordinary button. */
    pressed: { type: Object, attribute: false, default: null },
    /** Blocks activation and removes the button from the tab order. */
    disabled: { type: Boolean, default: false },
    /** Set by the host while an action runs; blocks activation. */
    busy: { type: Boolean, default: false },
    /** A command id. Activation runs it, and the enabled state follows the command's. */
    command: { type: String, default: '' },
  };

  static get observedAttributes() {
    return [...super.observedAttributes, 'pressed'];
  }

  #icon = null;
  #label = null;
  #caption = null;
  #ownContent = false;
  #stopCommand = null;
  #commandEnabled = true;
  #blocked = null;

  attributeChangedCallback(name, previous, value) {
    if (name === 'pressed') {
      // `pressed` and `pressed="true"` are on; `pressed="false"` is off; no attribute is "not a toggle".
      this.pressed = value === null ? null : value !== 'false';
      return;
    }
    super.attributeChangedCallback(name, previous, value);
  }

  render() {
    this.classList.add('helios-button');
    // The 0.12 class name, kept for host style sheets until 1.0 (14, section 10).
    this.classList.add('helios-ui-button');
    this.setAttribute('role', 'button');
    this.#ownContent = this.hasOwnContent();
    this.renderContent();
  }

  connected() {
    this.listen(this, 'click', (event) => this.#onClick(event), { capture: true });
    this.listen(this, 'keydown', (event) => {
      if (event.key !== ' ' && event.key !== 'Enter') return;
      event.preventDefault();
      if (event.repeat) return;
      this.click();
    });
    this.#watchCommand();
  }

  disconnected() {
    this.#stopCommand?.();
    this.#stopCommand = null;
  }

  contextChanged(key) {
    if (key === 'commands') this.#watchCommand();
  }

  update(changed) {
    if (changed.has('command')) this.#watchCommand();
    const blocked = this.blocked;
    this.setAttribute('data-variant', this.variant);
    this.setAttribute('aria-disabled', String(blocked));
    // Written when it changes only: a bar that holds the button moves the tab stop between its items.
    if (blocked !== this.#blocked) {
      this.#blocked = blocked;
      this.tabIndex = blocked ? -1 : 0;
    }
    if (this.busy) this.setAttribute('aria-busy', 'true');
    else this.removeAttribute('aria-busy');
    if (this.pressed === null || this.pressed === undefined) this.removeAttribute('aria-pressed');
    else this.setAttribute('aria-pressed', String(Boolean(this.pressed)));
    if (changed.has('icon') || !this.#icon === Boolean(this.icon)) this.#syncIcon();
    if (this.#label) this.#label.textContent = this.label;
    if (changed.has('caption') || !this.#caption === Boolean(this.caption)) this.#syncCaption();
    this.updateName();
  }

  /** Whether activation is blocked: the button is disabled, or its command is. @returns {boolean} */
  get blocked() {
    return this.disabled || !this.#commandEnabled;
  }

  /**
   * Sets the accessible name. With children of its own the name is their
   * text; otherwise it is `label`.
   * @protected
   */
  updateName() {
    if (this.#ownContent || !this.label) this.removeAttribute('aria-label');
    else this.setAttribute('aria-label', this.label);
  }

  /**
   * Builds the content: an icon holder and the text. Runs once. Override to
   * add a badge or a shortcut hint.
   * @protected
   */
  renderContent() {
    if (this.#ownContent) return;
    this.#label = this.el('span', { class: 'helios-button__label' });
    this.append(this.#label);
  }

  /**
   * Whether the element's own children are its content. Runs once, before
   * `renderContent()`.
   * @protected
   * @returns {boolean}
   */
  hasOwnContent() {
    return [...this.childNodes].some((node) => node.nodeType === 1 || node.textContent.trim() !== '');
  }

  /**
   * Runs on activation, before `helios-press` is dispatched. Return `false`
   * to stop the default: the toggle, the command and the event.
   * @protected
   * @param {Event} event - The click.
   * @returns {boolean | void}
   */
  // eslint-disable-next-line no-unused-vars
  activate(event) {}

  // The caption is the last child while there is one, and describes the button.
  #syncCaption() {
    if (this.#ownContent) return;
    if (!this.caption) {
      this.#caption?.remove();
      this.#caption = null;
      this.removeAttribute('aria-describedby');
      return;
    }
    if (!this.#caption) {
      this.#caption = this.el('span', { class: 'helios-button__caption', id: this.uid('caption') });
      this.append(this.#caption);
      this.setAttribute('aria-describedby', this.#caption.id);
    }
    this.#caption.textContent = this.caption;
  }

  // The icon is the first child while `icon` names one, and absent otherwise.
  #syncIcon() {
    if (!this.icon) {
      this.#icon?.remove();
      this.#icon = null;
      return;
    }
    const icons = this.context('registry')?.icons ?? null;
    if (this.#icon) setIcon(this.#icon, this.icon, { icons });
    else this.#icon = icon(this.icon, { icons, document: this.ownerDocument });
    if (this.firstChild !== this.#icon) this.prepend(this.#icon);
  }

  #onClick(event) {
    if (this.blocked || this.busy) {
      // A blocked button swallows the click, so that a listener on it never runs.
      event.stopImmediatePropagation();
      event.preventDefault();
      return;
    }
    if (this.activate(event) === false) return;
    if (this.pressed !== null && this.pressed !== undefined) this.pressed = !this.pressed;
    if (this.command) {
      // A command that fails is reported where the commands are; the press itself has nothing to add.
      const running = this.context('commands')?.run?.(this.command, { source: this });
      running?.catch?.(() => {});
    }
    this.emit('helios-press', { pressed: this.pressed ?? null });
  }

  #watchCommand() {
    this.#stopCommand?.();
    this.#stopCommand = null;
    this.#commandEnabled = true;
    if (!this.isConnected || !this.command) {
      if (this.rendered) this.requestUpdate('commandState');
      return;
    }
    const commands = this.context('commands');
    const read = () => {
      const enabled = typeof commands?.enabled === 'function' ? commands.enabled(this.command) !== false : true;
      if (enabled === this.#commandEnabled) return;
      this.#commandEnabled = enabled;
      this.requestUpdate('commandState');
    };
    read();
    this.#stopCommand = commands?.subscribe?.(read) ?? null;
    this.requestUpdate('commandState');
  }
}
