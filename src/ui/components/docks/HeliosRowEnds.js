/**
 * `<helios-row-ends>`: who has the corner where a row meets a side dock.
 *
 * Specification: docs/ui/spec/07_docks_and_arrangement.md, section 6.
 */
import { HeliosElement } from '../../core/HeliosElement.js';
import { dragSession } from '../../core/pointer.js';
import { rowEndsStyles } from './HeliosRowEnds.styles.js';

const SIDES = Object.freeze(['left', 'right']);

/**
 * The two grips at the ends of a dock row. Where a row meets a side dock,
 * one of them has the corner: the row by default, which then runs past the
 * dock. A press on a grip gives the corner to the other one. A drag sets it
 * by position: the row has it while the pointer is outside the middle of the
 * side dock, towards the edge of the workspace.
 *
 * The element reads and writes the arrangement of the workspace
 * (`rowEnds`, through `setRowEnd`), and shows a grip only where both the row
 * and the side dock have panels, in the desktop layout. It lies over its
 * row. `docks` gives it the two side docks, whose position a drag is judged
 * against.
 *
 * @public
 * @example
 * const ends = createElement(document, HeliosRowEnds, { row: 'bottom', docks: { left, right } });
 */
export class HeliosRowEnds extends HeliosElement {
  static tag = 'helios-row-ends';

  static styles = [rowEndsStyles];

  static properties = {
    /** The row the grips belong to. Also written as `data-row`. */
    row: { type: String, default: 'top', values: ['top', 'bottom'] },
    /** The side docks: `{ left, right }`, each an element. A drag is judged against their position. */
    docks: { type: Object, attribute: false, default: null },
    /** `true`: no grip is shown, and each corner stays with whom it is. A workspace sets it when the user may not arrange panels. */
    disabled: { type: Boolean, default: false },
  };

  #grips = {};
  #stopModel = null;
  #watched = null;
  #releases = [];
  #drag = null;

  render() {
    for (const side of SIDES) {
      const grip = this.el('button', { class: 'helios-row-ends__grip', type: 'button', dataset: { side } },
        this.el('span', { class: 'helios-row-ends__lines' }));
      this.#grips[side] = grip;
      this.append(grip);
    }
  }

  connected() {
    for (const side of SIDES) {
      const grip = this.#grips[side];
      // A press, or Enter and Space, gives the corner to the other one.
      this.listen(grip, 'click', () => this.#set(side, !this.#across(side)));
      dragSession(this, grip, {
        threshold: 4,
        touchAction: 'none',
        start: () => this.#beginDrag(side),
        move: ({ x }) => this.#dragTo(side, x),
        end: ({ cancelled }) => this.#endDrag(side, cancelled),
      });
    }
    this.#watch();
    this.#attachTooltips();
  }

  disconnected() {
    this.#stopModel?.();
    this.#stopModel = null;
    this.#watched = null;
    for (const release of this.#releases.splice(0)) release();
    this.#drag?.release?.();
    this.#drag = null;
  }

  contextChanged(key) {
    if (key === 'arrangement') this.#watch();
    else if (key === 'tooltips') this.#attachTooltips();
    if (key === 'arrangement' || key === 'layout' || key === 'strings') this.requestUpdate();
  }

  update() {
    const { row } = this;
    const arrangement = this.context('arrangement');
    const desktop = this.context('layout')?.mode !== 'phone' && !this.disabled;
    const used = Boolean(arrangement?.keys(row).length);
    this.setAttribute('data-row', row);
    this.toggleAttribute('data-empty', !used || !desktop);
    for (const side of SIDES) {
      const grip = this.#grips[side];
      grip.hidden = !used || !desktop || !arrangement.keys(side).length;
      grip.setAttribute('aria-pressed', String(this.#across(side)));
      grip.setAttribute('aria-label', this.t(`rowEnds.${row}.${side}`));
    }
  }

  /** The grip at a side. @param {'left' | 'right'} side @returns {HTMLButtonElement} */
  gripElement(side) {
    this.prepare();
    return this.#grips[side];
  }

  // Whether the row has the corner at a side: the default.
  #across(side) {
    return this.context('arrangement')?.state.rowEnds?.[this.row]?.[side] !== false;
  }

  #set(side, across) {
    this.context('arrangement')?.setRowEnd(this.row, side, across);
  }

  #watch() {
    const arrangement = this.context('arrangement') ?? null;
    if (arrangement === this.#watched) return;
    this.#stopModel?.();
    this.#watched = arrangement;
    this.#stopModel = arrangement?.subscribe(() => this.requestUpdate()) ?? null;
  }

  #attachTooltips() {
    for (const release of this.#releases.splice(0)) release();
    const tooltips = this.context('tooltips');
    if (!tooltips) return;
    for (const side of SIDES) {
      this.#releases.push(tooltips.attach(this.#grips[side], {
        text: () => this.t('rowEnds.hint', { name: this.t(`rowEnds.${this.row}.${side}`) }),
        kind: 'hint',
      }));
    }
  }

  #beginDrag(side) {
    const dock = this.docks?.[side];
    const arrangement = this.context('arrangement');
    if (!dock || !arrangement) return false;
    const box = dock.getBoundingClientRect();
    this.#drag = {
      across: this.#across(side),
      middle: box.left + box.width / 2,
      // The arrangement is stored once, when the drag ends.
      release: arrangement.hold?.() ?? null,
    };
    this.#grips[side].setAttribute('data-dragging', '');
    return true;
  }

  #dragTo(side, x) {
    const drag = this.#drag;
    if (!drag) return;
    this.#set(side, side === 'left' ? x < drag.middle : x > drag.middle);
  }

  #endDrag(side, cancelled) {
    const drag = this.#drag;
    if (!drag) return;
    this.#drag = null;
    this.#grips[side].removeAttribute('data-dragging');
    if (cancelled) this.#set(side, drag.across);
    drag.release?.();
  }
}
