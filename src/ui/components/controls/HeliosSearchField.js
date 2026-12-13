import { icon } from '../../core/icons.js';
import { debounce } from '../../core/timing.js';
import { searchFieldStyles } from './HeliosSearchField.styles.js';
import { HeliosTextField } from './HeliosTextField.js';

/**
 * A text field for searching: it commits as the user types, after a short
 * pause, and has a clear button. Escape clears it.
 *
 * @public
 * @fires input - `{ value, key }`
 * @fires change - `{ value, previous, key }` after the pause, on Enter and when cleared
 * @example
 * <helios-search-field label="Search attributes" placeholder="Search" count="12 of 340"></helios-search-field>
 */
export class HeliosSearchField extends HeliosTextField {
  static tag = 'helios-search-field';

  static styles = [searchFieldStyles];

  static properties = {
    commitOn: { type: String, attribute: 'commit-on', default: 'input', values: ['change', 'input'] },
    /** Milliseconds to wait after the last keystroke before committing. */
    delay: { type: Number, default: 120 },
    /** A result count shown at the end of the field, for example "12 of 340". */
    count: { type: String, default: '' },
  };

  #count;
  #clear;
  #pending = null;
  #pendingDelay = -1;

  renderControl() {
    this.append(icon('search', { icons: this.context('registry')?.icons, document: this.ownerDocument }));
    super.renderControl();
    this.#count = this.el('span', { class: 'helios-search-field__count', 'aria-hidden': 'true' });
    this.#clear = this.el('button', { class: 'helios-search-field__clear', attrs: { type: 'button' } }, icon('close', { document: this.ownerDocument }));
    this.append(this.#count, this.#clear);
  }

  connected() {
    this.listen(this.#clear, 'click', () => this.clear());
    this.listen(this, 'input', () => this.#showClear(), { capture: true });
  }

  flushPending() {
    this.#pending?.flush();
  }

  updateControl(changed) {
    super.updateControl(changed);
    this.#count.textContent = this.count;
    this.#clear.setAttribute('aria-label', this.t('search.clear'));
    this.#clear.disabled = this.blocked || this.readOnly;
    this.#showClear();
  }

  decorateInput(input) {
    input.classList.add('helios-search-field__input');
    input.setAttribute('role', 'searchbox');
    input.setAttribute('enterkeyhint', 'search');
  }

  /** Empties the field and commits at once. */
  clear() {
    this.#pending?.cancel();
    this.inputElement.value = '';
    this.cancelText();
    this.commit('');
    this.#showClear();
    this.inputElement.focus();
  }

  scheduleCommit(text) {
    const delay = Number(this.delay);
    if (!(delay > 0)) {
      this.commit(text);
      return;
    }
    if (!this.#pending || this.#pendingDelay !== delay) {
      this.#pending?.flush();
      this.#pending = debounce((value) => this.commit(value), delay);
      this.#pendingDelay = delay;
    }
    this.#pending(text);
  }

  commitText() {
    // Enter and blur commit now, ahead of the pause.
    this.#pending?.cancel();
    super.commitText();
  }

  handleKey(event) {
    if (event.key !== 'Escape' || this.inputElement.value === '') return;
    // Escape clears a field that has text; with none it is left for the surface around the field.
    event.stopPropagation();
    event.preventDefault();
    this.clear();
  }

  #showClear() {
    this.#clear.hidden = this.inputElement.value === '';
  }
}
