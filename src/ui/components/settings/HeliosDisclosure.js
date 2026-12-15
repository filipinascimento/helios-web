import { HeliosElement } from '../../core/HeliosElement.js';
import { watchChildren } from '../../core/children.js';
import { setInternal } from '../../core/properties.js';
import { HeliosSettingMark } from './HeliosSettingMark.js';
import { boundKeysIn } from './HeliosSettingGroup.js';
import { disclosureStyles } from './HeliosDisclosure.styles.js';

/** The settings key under which named disclosures remember whether they are open. */
export const DISCLOSURES_KEY = 'ui.disclosures';

/**
 * A line that opens to show less-used settings, one level below a group. Its
 * content stands in a native `<details>` element, so the browser's
 * find-in-page opens it.
 *
 * The line is a button that says whether the content is shown
 * (`aria-expanded`, `aria-controls`), and the mark stands beside it: a
 * `<summary>` is itself a button, and a mark inside it would be a button in a
 * button. The `<summary>` of the `<details>` is therefore not shown.
 *
 * @public
 * @fires helios-toggle - `{ open }` after it opened or closed
 * @example
 * <helios-disclosure heading="Material & targets" name="scene.material">
 *   <helios-setting key="behaviors.appearance.shadedSpecularStrength"></helios-setting>
 * </helios-disclosure>
 */
export class HeliosDisclosure extends HeliosElement {
  static tag = 'helios-disclosure';

  static styles = [disclosureStyles];

  static properties = {
    /** The text of the line. */
    heading: { type: String, default: '' },
    /** Whether the content is shown. */
    open: { type: Boolean, default: false },
    /**
     * An id unique within the view. With it, and a settings store that has the
     * entry `ui.disclosures`, the open state is remembered there.
     */
    name: { type: String, default: '' },
    /** The keys or prefixes the line's mark covers. Default: the keys of the settings inside. */
    keys: { type: Array, attribute: 'keys', default: null },
  };

  #details;
  #line;
  #summary;
  #title;
  #mark;
  #content;
  #stopWatching = [];
  #settings = null;
  #stopStore = null;
  #remembering = '';
  #keysStale = true;
  #covered = '';

  render() {
    const own = [...this.childNodes];
    this.#title = this.el('span', { class: 'helios-disclosure__title' });
    this.#mark = this.el(HeliosSettingMark, { keys: [] });
    this.#content = this.el('div', { class: 'helios-disclosure__content', id: this.uid('content') });
    this.#summary = this.el('button', { class: 'helios-disclosure__summary', type: 'button', 'aria-expanded': 'false', 'aria-controls': this.#content.id });
    this.renderSummary(this.#summary, this.#title);
    // The mark follows the button in the line, and in the Tab order, before the content. It cannot do so from
    // outside the summary of a <details>: all that follows a summary there is hidden while the details is closed.
    this.#line = this.el('div', { class: 'helios-disclosure__line' }, this.#summary, this.#mark);
    // The details keeps the content, for the browser's find-in-page. Its own summary gives way to the line.
    this.#details = this.el('details', { class: 'helios-disclosure__details' }, this.el('summary', { hidden: true }), this.#content);
    this.#mark.returnFocusTo = this.#summary;
    this.append(this.#line, this.#details);
    this.#content.append(...own);
  }

  connected() {
    this.#stopWatching = [
      // Content given after the disclosure was built goes inside it.
      watchChildren(this, () => this.#collect()),
      watchChildren(this.#content, () => this.#keysChanged()),
    ];
    this.#collect();
    this.listen(this.#content, 'helios-status', () => this.#keysChanged());
    // A press anywhere on the line is a press on its button. The mark keeps its own presses.
    this.listen(this.#line, 'click', () => {
      this.#details.open = !this.#details.open;
      this.#say();
    });
    this.listen(this.#details, 'toggle', () => this.#toggled());
  }

  disconnected() {
    for (const stop of this.#stopWatching) stop();
    this.#stopWatching = [];
    this.#stopStore?.();
    this.#stopStore = null;
    this.#settings = null;
    this.#remembering = '';
  }

  contextChanged(key) {
    if (key === 'settings') this.requestUpdate();
  }

  update(changed) {
    this.#remember();
    if (this.#title.textContent !== this.heading) this.#title.textContent = this.heading;
    this.#mark.name = this.heading;
    // Written when `open` was set: the browser says a moment later that the user opened or closed the line, and
    // an update in between must not undo what they did.
    if (changed.has('open') && this.#details.open !== this.open) this.#details.open = this.open;
    this.#say();
    if (this.#keysStale || changed.has('keys')) this.#cover();
  }

  /**
   * Whether the content is shown now. `open` says the same, except for the
   * moment between a press on the line and the browser's report of it.
   * @returns {boolean}
   */
  get isOpen() {
    return this.rendered ? this.#details.open : this.open;
  }

  /** The content: where the rows go. @returns {HTMLElement} */
  get contentRoot() {
    this.prepare();
    return this.#content;
  }

  /** The button of the line: it opens and closes the disclosure, and says which with `aria-expanded`. @returns {HTMLButtonElement} */
  get summaryElement() {
    this.prepare();
    return this.#summary;
  }

  /** The line: the row that holds the button and, after it, the mark. A press anywhere on it opens and closes. @returns {HTMLElement} */
  get lineElement() {
    this.prepare();
    return this.#line;
  }

  /** The mark of the line, beside its button. @returns {HeliosSettingMark} */
  get markElement() {
    this.prepare();
    return this.#mark;
  }

  /**
   * Fills the button of the line. The default places the box and the title.
   * What it holds is the name of the button: text and pictures, and nothing
   * that can be pressed. The mark is not placed here: it follows the button
   * in the line.
   * @protected
   * @param {HTMLButtonElement} summary - The button of the line.
   * @param {HTMLElement} title - The element that holds the heading text.
   */
  renderSummary(summary, title) {
    summary.append(this.el('span', { class: 'helios-disclosure__box', 'aria-hidden': 'true' }), title);
  }

  // The button says whether the content is shown.
  #say() {
    const open = String(this.#details.open);
    if (this.#summary.getAttribute('aria-expanded') !== open) this.#summary.setAttribute('aria-expanded', open);
  }

  #collect() {
    const moved = [];
    for (const node of [...this.childNodes]) {
      if (node !== this.#details && node !== this.#line) moved.push(node);
    }
    if (moved.length) this.#content.append(...moved);
    this.#keysChanged();
  }

  #keysChanged() {
    if (Array.isArray(this.keys)) return;
    this.#keysStale = true;
    this.requestUpdate();
  }

  #cover() {
    this.#keysStale = false;
    const keys = Array.isArray(this.keys) ? [...this.keys] : boundKeysIn(this.#content);
    const signature = keys.join('\n');
    if (signature === this.#covered) return;
    this.#covered = signature;
    this.#mark.keys = keys;
  }

  // The browser opened or closed the details: by a press, the keyboard, or find-in-page.
  #toggled() {
    const open = this.#details.open;
    this.#say();
    if (open !== this.open) {
      setInternal(this, 'open', open);
      const settings = this.#settings;
      if (settings && this.name) {
        const stored = settings.get(DISCLOSURES_KEY);
        const map = stored && typeof stored === 'object' ? stored : {};
        if (Boolean(map[this.name]) !== open || !(this.name in map)) {
          settings.set(DISCLOSURES_KEY, { ...map, [this.name]: open }, { source: 'ui' });
        }
      }
    }
    this.emit('helios-toggle', { open });
  }

  // Follows the remembered state of a named disclosure.
  #remember() {
    const name = this.name;
    const store = name ? this.context('settings') ?? null : null;
    const settings = store?.entry(DISCLOSURES_KEY) ? store : null;
    if (settings === this.#settings && name === this.#remembering) return;
    this.#stopStore?.();
    this.#stopStore = null;
    this.#settings = settings;
    this.#remembering = name;
    if (!settings) return;
    const apply = () => {
      const stored = settings.get(DISCLOSURES_KEY);
      if (stored && typeof stored === 'object' && this.name in stored) setInternal(this, 'open', Boolean(stored[this.name]));
    };
    this.#stopStore = settings.subscribe(DISCLOSURES_KEY, apply);
    apply();
  }
}
