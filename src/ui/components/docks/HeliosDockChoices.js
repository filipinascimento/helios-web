/**
 * `<helios-dock-choices>`: the places a panel can be in, as a grid of choices.
 *
 * Specification: docs/ui/spec/07_docks_and_arrangement.md, section 8.
 */
import { HeliosControl } from '../controls/HeliosControl.js';
import { dockChoicesStyles } from './HeliosDockChoices.styles.js';

/** The places a panel can be moved to, in the order the choices are shown. */
export const DOCK_PLACES = Object.freeze(['left', 'right', 'top', 'bottom', 'float']);

/**
 * A control whose value is a place of a panel: `'left'`, `'right'`, `'top'`,
 * `'bottom'` or `'float'`. Each choice shows a small picture of the workspace
 * with that place filled, and its name. The arrange dialog of a panel uses
 * it; a host that builds its own dialog can too.
 *
 * It is a radio group with one tab stop. The arrow keys move the focus from
 * one choice to the next, and Space, Enter or a press chooses: a choice that
 * moves a panel is not made by passing over it. `helios-choose` reports every
 * choice, also of the place that was chosen already.
 *
 * @public
 * @fires input - `{ value, key }`
 * @fires change - `{ value, previous, key }` when another place was chosen
 * @fires helios-choose - `{ value }` when a place was chosen, the current one included
 * @example
 * <helios-dock-choices label="Place" value="right" options='["left","right","float"]'></helios-dock-choices>
 */
export class HeliosDockChoices extends HeliosControl {
  static tag = 'helios-dock-choices';

  static styles = [dockChoicesStyles];

  static properties = {
    /** The places offered, in the order of `DOCK_PLACES`. `null`: all five. A layout without rows gives `['left', 'right', 'float']`. */
    options: { type: Array, attribute: 'options', default: null },
    /** The place that is chosen. */
    value: { type: String, attribute: 'value', default: '' },
  };

  #places = [];
  #choices = new Map();   // place → its element

  renderControl() {
    this.setAttribute('role', 'radiogroup');
    // Every choice is made once; the ones that are not offered are hidden.
    for (const place of DOCK_PLACES) {
      const choice = this.el('span', { class: 'helios-dock-choices__option', role: 'radio', dataset: { place } },
        this.el('span', { class: 'helios-dock-choices__diagram', 'aria-hidden': 'true' },
          this.el('span', { class: 'helios-dock-choices__fill', dataset: { place } })),
        this.el('span', { class: 'helios-dock-choices__label' }, this.t(`dock.choice.${place}`)));
      this.#choices.set(place, choice);
    }
    this.append(...this.#choices.values());
  }

  connected() {
    this.listen(this, 'click', (event) => {
      const choice = event.target.closest?.('.helios-dock-choices__option');
      if (choice && this.contains(choice)) this.#choose(choice.dataset.place);
    });
    this.listen(this, 'keydown', (event) => {
      const places = this.#places;
      const focused = event.target.closest?.('.helios-dock-choices__option')?.dataset.place;
      const at = places.indexOf(focused);
      if (at < 0) return;
      const rtl = getComputedStyle(this).direction === 'rtl';
      const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
      const backward = rtl ? 'ArrowRight' : 'ArrowLeft';
      let next = -1;
      if (event.key === forward) next = (at + 1) % places.length;
      else if (event.key === backward) next = (at - 1 + places.length) % places.length;
      // Two columns: down and up go to the choice below and above.
      else if (event.key === 'ArrowDown') next = Math.min(places.length - 1, at + 2);
      else if (event.key === 'ArrowUp') next = Math.max(0, at - 2);
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = places.length - 1;
      else if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        this.#choose(focused);
        return;
      } else return;
      event.preventDefault();
      this.#choices.get(places[next])?.focus();
    });
  }

  /** The group is the control; the chosen place takes the focus. */
  get focusTarget() {
    return this.#choices.get(this.#places.includes(this.value) ? this.value : this.#places[0]) ?? this;
  }

  /** The group carries the name; a choice is named by its own text. */
  get nameTarget() {
    return this;
  }

  get accessibleLabel() {
    return super.accessibleLabel || this.t('dock.choices');
  }

  /**
   * The element of a place, for a test or a subclass.
   * @param {string} place
   * @returns {HTMLElement | null}
   */
  choiceElement(place) {
    this.prepare();
    return this.#choices.get(place) ?? null;
  }

  updateControl() {
    const offered = Array.isArray(this.options) && this.options.length ? this.options : DOCK_PLACES;
    this.#places = DOCK_PLACES.filter((place) => offered.includes(place));
    const blocked = this.blocked;
    const stop = this.#places.includes(this.value) ? this.value : this.#places[0];
    for (const [place, choice] of this.#choices) {
      const shown = this.#places.includes(place);
      choice.hidden = !shown;
      choice.setAttribute('aria-checked', String(shown && place === this.value));
      choice.setAttribute('aria-disabled', String(blocked));
      // One tab stop: the chosen place, or the first when none is.
      choice.tabIndex = shown && !blocked && place === stop ? 0 : -1;
    }
  }

  normalizeValue(value) {
    return DOCK_PLACES.includes(value) ? value : '';
  }

  #choose(place) {
    if (!this.#places.includes(place) || this.blocked || this.readOnly) return;
    this.commit(place);
    this.#choices.get(place)?.focus();
    this.emit('helios-choose', { value: place });
  }
}
