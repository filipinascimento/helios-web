import { HeliosElement } from '../../core/HeliosElement.js';
import { watchChildren } from '../../core/children.js';
import { isExplicit, setInternal } from '../../core/properties.js';
import { HeliosSettingMark } from './HeliosSettingMark.js';
import { settingRowStyles } from './HeliosSettingRow.styles.js';

const LAYOUTS = Object.freeze(['columns', 'spread', 'stacked', 'bare']);

// Plain elements that take a name from the label.
const NAMEABLE = 'input, select, textarea, button, meter, progress, [role], [tabindex]';
// What is named by its own text: the row's label does not replace "Pin all" or "Browse".
const SELF_NAMED = 'button, a[href], [role="button"], [role="link"]';
const namesItself = (node) => node.matches(SELF_NAMED) && (node.textContent.trim() !== '' || (typeof node.label === 'string' && node.label !== ''));

// Whether an element is a Helios control: it can be named, has a status and can be reset.
const isControl = (node) => node?.nodeType === 1 && 'labelledBy' in node && typeof node.reset === 'function';

/**
 * The layout of one settings row: a label, a place for the mark, and a
 * control. The control is the row's child. The row names it, focuses it when
 * the label is pressed, and shows a mark for it when it can be reset.
 *
 * @public
 * @example
 * <helios-setting-row label="Opacity">
 *   <helios-value-control min="0" max="1" step="0.01" value="1" default-value="1"></helios-value-control>
 * </helios-setting-row>
 */
export class HeliosSettingRow extends HeliosElement {
  static tag = 'helios-setting-row';

  static styles = [settingRowStyles];

  static properties = {
    /** The label text. */
    label: { type: String, default: '' },
    /** The tooltip of the label. */
    hint: { type: String, default: '' },
    /** `'columns'`, `'spread'`, `'stacked'` or `'bare'`. */
    layout: { type: String, default: 'columns', values: LAYOUTS },
    /** The control the label names: an element, or an id. Default: the first control among the children. */
    for: { type: Object, attribute: 'for', default: null },
    /**
     * The settings key the row's mark follows, for a row whose control is not bound to the key it shows (a
     * control that applies its value through a command, a button that opens an editor). Default: the key of
     * the row's control.
     */
    markFor: { type: String, attribute: 'mark-for', default: '' },
  };

  #label;
  #text;
  #control;
  #accessory = null;
  #mark = null;
  #named = null;
  #stopWatching = [];
  #releaseTip = null;
  #hintShown = '';

  render() {
    this.classList.add('helios-setting-row');
    const own = [...this.childNodes];
    this.#text = this.el('span', { class: 'helios-setting-row__text', id: this.uid('label') });
    this.#label = this.el('span', { class: 'helios-setting-row__label' });
    this.#control = this.el('div', { class: 'helios-setting-row__control' });
    // The 0.12 class names of a row, its label cell and its label text, kept for host style sheets until 1.0 (14, section 10).
    this.classList.add('helios-ui-row');
    this.#label.classList.add('helios-ui-label');
    this.#text.classList.add('helios-ui-label__title');
    this.renderLabel(this.#label, this.#text);
    this.append(this.#label, this.#control);
    this.#control.append(...own);
    const accessory = this.renderAccessory();
    if (accessory) {
      this.#accessory = this.el('div', { class: 'helios-setting-row__accessory' }, accessory);
      this.append(this.#accessory);
      this.setAttribute('data-accessory', '');
    }
  }

  connected() {
    // Content given after the row was built goes to the control cell.
    this.#stopWatching = [
      watchChildren(this, () => this.#collect()),
      watchChildren(this.#control, () => this.#name()),
    ];
    this.#collect();
    this.listen(this.#label, 'click', (event) => {
      // A press on the mark is the mark's, and a selection of the text is not a press.
      if (event.defaultPrevented || this.#mark?.contains(event.target)) return;
      const control = this.controlElement;
      if (typeof control?.labelPressed === 'function') control.labelPressed();
      else control?.focus?.();
    });
    this.listen(this.#control, 'helios-status', (event) => {
      if (event.target === this.#named) this.#followStatus();
    });
    this.listen(this.#label, 'helios-reset', (event) => {
      // A mark without a key has no store: the control restores its own default.
      if (event.target === this.#mark && !this.#mark.key) this.#named?.reset?.();
    });
  }

  disconnected() {
    for (const stop of this.#stopWatching) stop();
    this.#stopWatching = [];
    this.#releaseTip?.();
    this.#releaseTip = null;
  }

  update(changed) {
    const text = this.labelText;
    if (this.#text.textContent !== text) this.#text.textContent = text;
    const hint = this.hintText;
    if (hint !== this.#hintShown) {
      // A tooltip that is shown follows a hint that changes; the tooltip is attached while there is a hint.
      if (hint && this.#releaseTip) {
        this.#hintShown = hint;
        this.context('tooltips')?.refresh(this.#label);
      } else {
        this.#attachHint();
      }
    }
    this.#name();
  }

  contextChanged(key) {
    if (key === 'tooltips') this.#attachHint();
  }

  /** The control cell: where the row's content goes. @returns {HTMLElement} */
  get contentRoot() {
    this.prepare();
    return this.#control;
  }

  /** The label cell. @returns {HTMLElement} */
  get labelElement() {
    this.prepare();
    return this.#label;
  }

  /** The row's mark, when its control can be reset. @returns {HeliosSettingMark | null} */
  get markElement() {
    return this.#mark;
  }

  /**
   * The control the label names: `for`, else the first Helios control in the
   * control cell, else its first element.
   * @returns {HTMLElement | null}
   */
  get controlElement() {
    this.prepare();
    const target = this.for;
    if (target && typeof target === 'object') return target;
    if (typeof target === 'string' && target) {
      // Ids resolve in the tree of the row: its shadow root, in an interface made with `isolate: true`.
      return this.#control.querySelector(`#${CSS.escape(target)}`) ?? this.getRootNode().getElementById?.(target) ?? this.ownerDocument.getElementById(target);
    }
    for (const child of this.#control.children) if (isControl(child)) return child;
    return this.#control.firstElementChild;
  }

  /** The text shown as the label. A subclass may derive it. @returns {string} */
  get labelText() {
    return this.label;
  }

  /** The text of the label's tooltip. @returns {string} */
  get hintText() {
    return this.hint;
  }

  /**
   * The key the row's mark follows: `markFor` when it is set, else the key
   * of the row's control, so a row shows a mark for any bound control.
   * @protected
   * @returns {string}
   */
  get markKey() {
    if (this.markFor) return this.markFor;
    const control = this.controlElement;
    return isControl(control) ? (control.bindingKey ?? control.key ?? '') : '';
  }

  /**
   * Fills the label cell. The default appends the text element; the mark
   * follows it. Override to put an icon before the text or a unit after it.
   * @protected
   * @param {HTMLElement} label - The label cell.
   * @param {HTMLElement} text - The element that holds the label text and names the control.
   */
  renderLabel(label, text) {
    label.append(text);
  }

  /**
   * Returns content for the end of the row, after the control: a lock, a
   * link, a keyframe button. The default returns nothing.
   * @protected
   * @returns {Node | null}
   */
  renderAccessory() {
    return null;
  }

  /**
   * Looks at the row's content again: which control it names and whether a
   * mark is due. The row does this itself when its children change; call it
   * after changing `key` or `defaultValue` of a control that is already in
   * the row.
   */
  refresh() {
    this.#named = null;
    this.#name();
  }

  #collect() {
    const moved = [];
    for (const node of [...this.childNodes]) {
      if (node === this.#label || node === this.#control || node === this.#accessory) continue;
      moved.push(node);
    }
    if (moved.length) this.#control.append(...moved);
    this.#name();
  }

  // Gives the control its name, and the row its mark.
  #name() {
    const control = this.controlElement;
    const text = this.labelText;
    // An editor that spans the row (a direction globe, a table) says so on its class.
    const wanted = control?.constructor?.rowLayout;
    if (wanted && LAYOUTS.includes(wanted) && this.layout !== wanted && !isExplicit(this, 'layout')) setInternal(this, 'layout', wanted);
    // A bare row shows no label to carry the hint: the control carries it.
    if (this.layout === 'bare' && isControl(control) && !isExplicit(control, 'hint')) {
      const hint = this.hintText;
      if (control.hint !== hint) setInternal(control, 'hint', hint);
    }
    if (control && text) {
      if (isControl(control)) {
        if (control.label !== text) control.label = text;
        if (control.labelledBy !== this.#text.id) control.labelledBy = this.#text.id;
      } else if (control.matches(NAMEABLE) && !namesItself(control) && !control.hasAttribute('aria-label') && control.getAttribute('aria-labelledby') !== this.#text.id) {
        control.setAttribute('aria-labelledby', this.#text.id);
      }
    }
    const key = this.markKey;
    // The mark is named with the row's label: "Restore the default of Node size".
    if (this.#mark && this.#mark.name !== text) this.#mark.name = text;
    if (control === this.#named && key === (this.#mark?.key ?? '')) return;
    this.#named = control;
    const resettable = isControl(control);
    if (!resettable && !key) {
      this.#mark?.remove();
      this.#mark = null;
      return;
    }
    if (!this.#mark) {
      this.#mark = this.el(HeliosSettingMark, { name: text });
      this.#text.after(this.#mark);
    }
    this.#mark.key = key;
    this.#mark.returnFocusTo = control;
    if (!key) this.#followStatus();
  }

  #followStatus() {
    if (!this.#mark || this.#mark.key) return;
    const status = this.#named?.status;
    this.#mark.state = status === 'changed' || status === 'partial' ? status : 'default';
  }

  #attachHint() {
    this.#releaseTip?.();
    this.#releaseTip = null;
    this.#hintShown = this.hintText;
    if (!this.isConnected || !this.#hintShown) return;
    this.#releaseTip = this.context('tooltips')?.attach(this.#label, { text: () => this.hintText, kind: 'hint' }) ?? null;
  }
}
