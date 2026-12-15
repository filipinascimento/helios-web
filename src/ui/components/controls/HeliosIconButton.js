import { DEV } from '../../core/dev.js';
import { HeliosButton } from './HeliosButton.js';
import { iconButtonStyles } from './HeliosIconButton.styles.js';

/**
 * A square button that shows only an icon, or a short text such as "2D".
 * `label` is its accessible name and, unless `hint` is set, its tooltip.
 *
 * @public
 * @fires helios-press - `{ pressed }` on activation
 * @example
 * <helios-icon-button icon="close" label="Close panel"></helios-icon-button>
 * <helios-icon-button text="3D" label="Switch to three dimensions" size="tool"></helios-icon-button>
 */
export class HeliosIconButton extends HeliosButton {
  static tag = 'helios-icon-button';

  static styles = [iconButtonStyles];

  static properties = {
    /** Up to three characters shown instead of an icon. */
    text: { type: String, default: '' },
    /** `'header'` (27 pixels), `'tool'` (the canvas tool size), `'rail'` (a row of the navigation rail) or `'control'` (29 by 25 with the border of a button: one among the controls of a settings row). */
    size: { type: String, default: 'header', values: ['header', 'tool', 'rail', 'control'] },
    /** When set (`true` or `false`), reflects `aria-expanded`, for a button that opens a menu. `null` otherwise. */
    expanded: { type: Object, attribute: false, default: null },
    /** The tooltip, when it should differ from the name: "Keep panel open" for a button named "Keep Scene open". Default: the label. */
    hint: { type: String, default: '' },
  };

  static get observedAttributes() {
    return [...super.observedAttributes, 'expanded'];
  }

  #text = null;
  #releaseTooltip = null;

  attributeChangedCallback(name, previous, value) {
    if (name === 'expanded') {
      this.expanded = value === null ? null : value !== 'false';
      return;
    }
    super.attributeChangedCallback(name, previous, value);
  }

  // An icon button never uses its children as content: `label` is its name.
  hasOwnContent() {
    return false;
  }

  renderContent() {
    this.replaceChildren();
    this.#text = this.el('span', { class: 'helios-icon-button__text', 'aria-hidden': 'true' });
    this.append(this.#text);
  }

  connected() {
    super.connected();
    if (DEV && !this.label) throw new TypeError(`Helios UI: <${this.constructor.tag}> needs a label: it is the button's name.`);
    this.#attachTooltip();
  }

  disconnected() {
    super.disconnected();
    this.#releaseTooltip?.();
    this.#releaseTooltip = null;
  }

  contextChanged(key) {
    super.contextChanged(key);
    if (key === 'tooltips') this.#attachTooltip();
  }

  update(changed) {
    super.update(changed);
    this.setAttribute('data-size', this.size);
    this.#text.textContent = this.text.slice(0, 3);
    // Written when the property changes only: a popover that is anchored to the button keeps the attribute up to date itself.
    if (changed.has('expanded')) {
      if (this.expanded === null || this.expanded === undefined) this.removeAttribute('aria-expanded');
      else this.setAttribute('aria-expanded', String(Boolean(this.expanded)));
    }
    // A tooltip that is shown follows the name, or the hint, that changed.
    this.context('tooltips')?.refresh(this);
  }

  updateName() {
    if (this.label) this.setAttribute('aria-label', this.label);
    else this.removeAttribute('aria-label');
  }

  #attachTooltip() {
    this.#releaseTooltip?.();
    this.#releaseTooltip = this.context('tooltips')?.attach(this, { text: () => this.hint || this.label, kind: 'name' }) ?? null;
  }
}
