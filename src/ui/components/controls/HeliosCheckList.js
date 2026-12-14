import { HeliosButton } from './HeliosButton.js';
import { HeliosControl } from './HeliosControl.js';
import { checkListStyles } from './HeliosCheckList.styles.js';
import { optionalNumber } from './numeric.js';
import { normalizeOptions, optionIndex, orderByOptions } from '../../core/options.js';

// The text of a count at the end of a row: an integer in the reader's locale, or nothing.
const countText = (count) => (typeof count === 'number' && Number.isFinite(count) ? Math.round(count).toLocaleString() : '');

/**
 * Several independent choices: which columns a table shows, which attributes
 * an export includes. The value lists the checked values in option order.
 *
 * With `counts`, each row ends with a number: how many elements have that
 * choice (the rule builder shows the count of each category). With
 * `summary`, a line above the rows says how many are checked ("3 of 12
 * selected", "All 12 selected") and has the buttons All and None; the line
 * is a polite live region (role `status`), so a screen reader says the new
 * count after a box is checked. A change of the counts patches the rows whose
 * count changed.
 *
 * @public
 * @fires input - `{ value, key }`
 * @fires change - `{ value, previous, key }`
 * @example
 * <helios-check-list label="Columns" options='["Name","Degree","Community"]' value='["Name"]' all-label="All columns"></helios-check-list>
 * @example
 * // Categories with the number of nodes in each, and the line "N of M selected" with All and None.
 * list.options = ['Physics', 'Biology', 'Chemistry'];
 * list.counts = [120, 87, 3];
 * list.summary = true;
 */
export class HeliosCheckList extends HeliosControl {
  static tag = 'helios-check-list';

  static styles = [checkListStyles];

  static properties = {
    /** The choices: `{ value, label, hint?, disabled? }` objects, `[value, label]` pairs or plain strings. */
    options: { type: Array, attribute: 'options', default: null },
    /** The checked values, in option order. */
    value: { type: Array, attribute: 'value', reflect: false, default: null },
    /** The fewest that may be checked. */
    min: { type: Number, default: 0 },
    /** The most that may be checked. Empty for no limit. */
    max: { type: Number },
    /** When set, a first row with this text checks or clears all. */
    allLabel: { type: String, attribute: 'all-label', default: '' },
    /**
     * A number per option, in option order, shown at the end of its row: how
     * many elements have that choice. An entry that is not a finite number
     * shows nothing; `null` shows no counts.
     */
    counts: { type: Array, attribute: 'counts', default: null },
    /** Shows a line above the rows with "N of M selected" ("All M selected" when all are) and the buttons All and None. */
    summary: { type: Boolean, default: false },
  };

  /**
   * The value after one option is checked or cleared: the checked values in
   * option order, whatever order they were pressed in.
   * @param {unknown} options
   * @param {unknown[]} value - The checked values before.
   * @param {unknown} changed - The option's value.
   * @param {boolean} checked
   * @returns {unknown[]}
   */
  static toggle(options, value, changed, checked) {
    const list = normalizeOptions(options);
    const current = Array.isArray(value) ? value : [];
    const without = current.filter((entry) => optionIndex([{ value: entry }], changed) < 0);
    return orderByOptions(list, checked ? [...without, changed] : without);
  }

  #options = [];
  #boxes = [];
  #counts = [];               // the count element of each row
  #all = null;
  #head = null;
  #summaryText = null;
  #selectAll = null;
  #selectNone = null;

  renderControl() {
    this.setAttribute('role', 'group');
    // A polite live region: a box checked with Space, All or None changes the count away from the focus.
    this.#summaryText = this.el('span', { class: 'helios-check-list__summary', role: 'status' });
    this.#selectAll = this.el(HeliosButton, { class: 'helios-check-list__bulk', variant: 'quiet' });
    this.#selectNone = this.el(HeliosButton, { class: 'helios-check-list__bulk', variant: 'quiet' });
    this.#head = this.el('div', { class: 'helios-check-list__head' },
      this.#summaryText,
      this.el('span', { class: 'helios-check-list__actions' }, this.#selectAll, this.#selectNone));
  }

  connected() {
    this.listen(this, 'change', (event) => {
      const box = event.target;
      if (!box.classList?.contains('helios-check-list__box')) return;
      event.stopPropagation();
      if (box === this.#all) this.#toggleAll();
      else this.commit(HeliosCheckList.toggle(this.#options, this.value, this.#options[this.#boxes.indexOf(box)].value, box.checked));
      // The boxes show the value the control holds, also when the change was refused.
      this.requestUpdate('boxes');
    });
    this.listen(this, 'input', (event) => {
      if (event.target.classList?.contains('helios-check-list__box')) event.stopPropagation();
    });
    this.listen(this.#selectAll, 'click', () => this.#bulk(true));
    this.listen(this.#selectNone, 'click', () => this.#bulk(false));
  }

  contextChanged(key) {
    super.contextChanged(key);
    if (key === 'strings') this.requestUpdate('strings');
  }

  /** The button All of the summary line. @returns {HeliosButton} */
  get selectAllElement() {
    this.prepare();
    return this.#selectAll;
  }

  /** The button None of the summary line. @returns {HeliosButton} */
  get selectNoneElement() {
    this.prepare();
    return this.#selectNone;
  }

  /** The text of the summary line, for example "3 of 12 selected". Empty without `summary`. @returns {string} */
  get summaryText() {
    this.prepare();
    return this.summary ? this.#summaryText.textContent : '';
  }

  get focusTarget() {
    return this.#all ?? this.#boxes[0] ?? this;
  }

  /** The group carries the name; each box is named by its own text. */
  get nameTarget() {
    return this;
  }

  update(changed) {
    const rebuilt = changed.has('options') || changed.has('allLabel') || (this.#boxes.length === 0 && this.options);
    if (rebuilt) this.#rebuild();
    if (rebuilt || changed.has('counts') || changed.has('strings')) this.#patchCounts(changed.has('strings'));
    super.update(changed);
  }

  updateControl() {
    this.removeAttribute('tabindex');
    const checked = this.#checked();
    const count = checked.length;
    const least = Math.max(0, optionalNumber(this.min) ?? 0);
    const most = optionalNumber(this.max) ?? Infinity;
    const blocked = this.blocked || this.readOnly;
    this.#boxes.forEach((box, index) => {
      const option = this.#options[index];
      const on = optionIndex(checked.map((value) => ({ value })), option.value) >= 0;
      box.checked = on;
      // At a limit, the boxes that would break it are disabled.
      const disabled = blocked || Boolean(option.disabled) || (on ? count <= least : count >= most);
      box.disabled = disabled;
      box.parentElement.toggleAttribute('data-disabled', disabled);
    });
    if (this.#all) {
      const available = this.#options.filter((option) => !option.disabled).length;
      const mixed = count > 0 && count < available;
      this.#all.checked = available > 0 && count >= available;
      this.#all.indeterminate = mixed;
      if (mixed) this.#all.setAttribute('aria-checked', 'mixed');
      else this.#all.removeAttribute('aria-checked');
      this.#all.disabled = blocked;
      this.#all.parentElement.toggleAttribute('data-disabled', blocked);
    }
    this.#patchSummary(count, blocked);
  }

  normalizeValue(value) {
    const options = this.#options.length ? this.#options : normalizeOptions(this.options);
    return orderByOptions(options, Array.isArray(value) ? value : []);
  }

  #checked() {
    return this.normalizeValue(this.value);
  }

  #toggleAll() {
    const checked = this.#checked();
    const allOn = this.#options.filter((option) => !option.disabled)
      .every((option) => optionIndex(checked.map((value) => ({ value })), option.value) >= 0);
    this.#setAll(!allOn);
  }

  // Checks every option that may be (up to `max`), or clears every one that may be (down to `min`).
  #setAll(on) {
    const selectable = this.#options.filter((option) => !option.disabled);
    const checked = this.#checked();
    const least = Math.max(0, optionalNumber(this.min) ?? 0);
    const most = optionalNumber(this.max) ?? Infinity;
    // Disabled options keep their state either way.
    const fixed = checked.filter((value) => this.#options[optionIndex(this.#options, value)]?.disabled);
    const wanted = on ? selectable.slice(0, Math.max(0, most - fixed.length)) : selectable.slice(0, Math.max(0, least - fixed.length));
    this.commit(orderByOptions(this.#options, [...fixed, ...wanted.map((option) => option.value)]));
  }

  // The buttons All and None.
  #bulk(on) {
    if (this.blocked || this.readOnly) return;
    this.#setAll(on);
    this.requestUpdate('boxes');
  }

  // The summary line: how many are checked, and the buttons, disabled with the list or when every option is.
  #patchSummary(count, blocked) {
    // The line is in the list only with `summary`: every child of the list is a row of choices otherwise.
    const shown = Boolean(this.summary);
    if (!shown) {
      if (this.#head.parentNode === this) this.#head.remove();
      return;
    }
    if (this.#head.parentNode !== this) this.prepend(this.#head);
    const total = this.#options.length;
    const text = total === 0 ? this.t('checklist.summaryEmpty')
      : count >= total ? this.t('checklist.summaryAll', { total })
        : this.t('checklist.summary', { count, total });
    if (this.#summaryText.textContent !== text) this.#summaryText.textContent = text;
    const allLabel = this.t('checklist.all');
    const noneLabel = this.t('checklist.none');
    if (this.#selectAll.label !== allLabel) this.#selectAll.label = allLabel;
    if (this.#selectNone.label !== noneLabel) this.#selectNone.label = noneLabel;
    const available = this.#options.filter((option) => !option.disabled).length;
    const allDisabled = blocked || available === 0;
    if (this.#selectAll.disabled !== allDisabled) this.#selectAll.disabled = allDisabled;
    if (this.#selectNone.disabled !== allDisabled) this.#selectNone.disabled = allDisabled;
  }

  // The count at the end of each row, and the description of its box. Only the rows whose count changed are
  // written, unless the texts of the scope changed (`all`).
  #patchCounts(all = false) {
    const counts = Array.isArray(this.counts) ? this.counts : null;
    this.#boxes.forEach((box, index) => {
      const element = this.#counts[index];
      const count = counts ? counts[index] : null;
      const text = countText(count);
      if (!all && element.textContent === text && element.dataset.count === String(count ?? '')) return;
      element.textContent = text;
      element.dataset.count = String(count ?? '');
      element.hidden = !text;
      const hint = this.#options[index].hint ?? '';
      const said = text ? this.t('checklist.count', { count: Math.round(count), number: text }) : '';
      const description = [hint, said].filter(Boolean).join(' · ');
      if (description) box.setAttribute('aria-description', description);
      else box.removeAttribute('aria-description');
    });
  }

  #row(text, all) {
    const box = this.el('input', { class: 'helios-check-list__box', attrs: { type: 'checkbox' } });
    const row = this.el('label', { class: 'helios-check-list__item' }, box, this.el('span', { class: 'helios-check-list__text', text }));
    row.toggleAttribute('data-all', all);
    return [row, box];
  }

  #rebuild() {
    this.#options = normalizeOptions(this.options);
    const rows = [];
    this.#all = null;
    if (this.allLabel) {
      const [row, box] = this.#row(this.allLabel, true);
      this.#all = box;
      rows.push(row);
    }
    this.#counts = [];
    this.#boxes = this.#options.map((option) => {
      const [row, box] = this.#row(option.label, false);
      if (option.hint) {
        row.setAttribute('data-helios-tooltip', option.hint);
        row.setAttribute('data-helios-tooltip-kind', 'hint');
        box.setAttribute('aria-description', option.hint);
      }
      // The box is described by the count; the number itself is not read twice.
      const count = this.el('span', { class: 'helios-check-list__count', 'aria-hidden': 'true' });
      count.hidden = true;
      row.append(count);
      this.#counts.push(count);
      rows.push(row);
      return box;
    });
    this.replaceChildren(...(this.summary ? [this.#head] : []), ...rows);
  }
}
