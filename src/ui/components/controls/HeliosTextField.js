import { warnOnce } from '../../core/dev.js';
import { HeliosControl } from './HeliosControl.js';
import { textFieldStyles } from './HeliosTextField.styles.js';

const MAX_LINES = 4;

/**
 * A line of text, or a few lines with `multiline`. Typing commits on Enter
 * and on blur, or on every keystroke with `commit-on="input"`.
 *
 * @public
 * @fires input - `{ value, key }`
 * @fires change - `{ value, previous, key }`
 * @example
 * <helios-text-field label="Name" value="Untitled"></helios-text-field>
 * <helios-text-field label="Expression" pattern="[a-z_][a-z0-9_]*" commit-on="input"></helios-text-field>
 */
export class HeliosTextField extends HeliosControl {
  static tag = 'helios-text-field';

  static styles = [textFieldStyles];

  static properties = {
    /** The text. */
    value: { type: String, reflect: false, default: '' },
    /** Shown while the field is empty. */
    placeholder: { type: String, default: '' },
    /** `'change'` commits on Enter and blur; `'input'` commits on every keystroke. */
    commitOn: { type: String, attribute: 'commit-on', default: 'change', values: ['change', 'input'] },
    /** Uses a text area that grows to four lines. Enter then adds a line; Ctrl or Cmd with Enter commits. */
    multiline: { type: Boolean, default: false },
    /** A regular expression the whole value must match. A value that does not match is marked invalid and is not committed. */
    pattern: { type: String, default: '' },
    /** Checks spelling. Off by default: names and expressions are not prose. */
    spellcheck: { type: Boolean, default: false },
  };

  /**
   * Whether a text matches a pattern, as the HTML `pattern` attribute does:
   * the whole text must match. An empty pattern matches everything.
   * @param {string} pattern
   * @param {string} text
   * @returns {boolean}
   */
  static matches(pattern, text) {
    if (!pattern) return true;
    let expression;
    try {
      expression = new RegExp(`^(?:${pattern})$`, 'u');
    } catch {
      warnOnce(`text-pattern:${pattern}`, `Helios UI: the pattern "${pattern}" is not a regular expression; it is ignored.`);
      return true;
    }
    return expression.test(text);
  }

  #input = null;
  #editing = false;

  renderControl() {
    this.classList.add('helios-text-field');
    // The 0.12 class name, kept for host style sheets until 1.0 (14, section 10).
    this.classList.add('helios-ui-text');
    this.#buildInput();
  }

  get focusTarget() {
    return this.#input ?? this;
  }

  /** The native input or text area. @returns {HTMLInputElement | HTMLTextAreaElement} */
  get inputElement() { return this.#input; }

  /** Whether the text differs from the committed value because the user is typing. @returns {boolean} */
  get editing() { return this.#editing; }

  updateControl(changed) {
    if (changed.has('multiline') && (this.#input.localName === 'textarea') !== this.multiline) this.#buildInput();
    const input = this.#input;
    input.disabled = this.blocked;
    input.readOnly = this.readOnly || this.busy;
    input.placeholder = this.placeholder;
    input.spellcheck = this.spellcheck;
    if (!this.#editing) {
      const text = this.formatValue(this.value);
      if (input.value !== text) input.value = text;
      input.removeAttribute('aria-invalid');
    }
    this.#grow();
  }

  normalizeValue(value) {
    return value === null || value === undefined ? '' : String(value);
  }

  /**
   * Commits typed text. A text field commits at once; a search field waits.
   * @protected
   * @param {string} text
   */
  scheduleCommit(text) {
    this.commit(text);
  }

  /**
   * Commits what is in the field now, if it is valid. Called on Enter and on blur.
   * @protected
   */
  commitText() {
    if (!this.#editing) return;
    const text = this.#input.value;
    if (!this.#valid(text)) return;
    this.#editing = false;
    this.commit(this.parseValue(text));
    this.requestUpdate('text');
  }

  /**
   * Leaves the edit and shows the committed value again.
   * @protected
   */
  cancelText() {
    this.#editing = false;
    this.requestUpdate('text');
  }

  /**
   * Handles a key the field itself did not take. Override in a subclass.
   * @protected
   * @param {KeyboardEvent} event
   */
  // eslint-disable-next-line no-unused-vars
  handleKey(event) {}

  #buildInput() {
    const previous = this.#input;
    const input = this.multiline
      ? this.el('textarea', { class: 'helios-text-field__input', attrs: { rows: '1' } })
      : this.el('input', { class: 'helios-text-field__input', attrs: { type: 'text', autocomplete: 'off' } });
    this.decorateInput(input);
    input.addEventListener('input', (event) => {
      event.stopPropagation();
      this.#editing = true;
      this.#grow();
      const text = input.value;
      if (!this.#valid(text)) return;
      if (this.commitOn === 'input') this.scheduleCommit(this.parseValue(text));
    });
    input.addEventListener('change', (event) => event.stopPropagation());
    input.addEventListener('blur', () => {
      this.commitText();
      // Invalid text does not survive leaving the field.
      if (this.#editing) this.cancelText();
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && (!this.multiline || event.ctrlKey || event.metaKey)) {
        if (this.multiline) event.preventDefault();
        this.commitText();
        return;
      }
      if (event.key === 'Escape' && this.#editing && input.value !== this.formatValue(this.value)) {
        // The first Escape cancels the edit; it does not also close the surface around the field.
        event.stopPropagation();
        event.preventDefault();
        this.cancelText();
        return;
      }
      this.handleKey(event);
    });
    if (previous) {
      input.value = previous.value;
      previous.replaceWith(input);
    } else {
      this.append(input);
    }
    this.#input = input;
  }

  /**
   * Sets attributes on a new input: its role, its input mode. Runs each time
   * the input is created.
   * @protected
   * @param {HTMLInputElement | HTMLTextAreaElement} input
   */
  // eslint-disable-next-line no-unused-vars
  decorateInput(input) {}

  #valid(text) {
    const valid = HeliosTextField.matches(this.pattern, text);
    if (valid) this.#input.removeAttribute('aria-invalid');
    else this.#input.setAttribute('aria-invalid', 'true');
    return valid;
  }

  // A text area is as tall as its text, up to four lines.
  #grow() {
    const input = this.#input;
    if (input.localName !== 'textarea' || !this.isConnected) return;
    const style = getComputedStyle(input);
    const line = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.45;
    const extra = input.offsetHeight - input.clientHeight + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    input.style.blockSize = 'auto';
    const wanted = Math.min(input.scrollHeight + (input.offsetHeight - input.clientHeight), Math.ceil(line * MAX_LINES + extra));
    input.style.blockSize = `${wanted}px`;
    input.style.overflowY = input.scrollHeight > input.clientHeight + 1 ? 'auto' : 'hidden';
  }
}
