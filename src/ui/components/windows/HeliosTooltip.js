import { HeliosElement } from '../../core/HeliosElement.js';

/**
 * The tooltip of an element, written in the page beside it or inside it. The
 * element itself is never shown: the tooltip service of the scope shows its
 * text, in the one tooltip of the scope, when the pointer rests on the anchor
 * or the keyboard brings focus to it.
 *
 * A `hint` explains the anchor and becomes its description
 * (`aria-describedby`). A `name` names an anchor that shows only an icon, and
 * becomes its name (`aria-labelledby`) unless the anchor has one.
 *
 * A component reaches the same service with `this.context('tooltips')`, and
 * any element under a scope can carry `data-helios-tooltip`; this element is
 * for markup, and for a text that is longer than an attribute should hold.
 *
 * @public
 * @example
 * <button id="fit"><svg class="helios-icon">…</svg></button>
 * <helios-tooltip anchor="fit" kind="name">Fit network</helios-tooltip>
 */
export class HeliosTooltip extends HeliosElement {
  static tag = 'helios-tooltip';

  static properties = {
    /** The element the tooltip belongs to, or its id. Default: the parent element. */
    anchor: { type: Object, attribute: 'anchor', default: null },
    /** The text. Default: the text written in the element. */
    text: { type: String, default: '' },
    /** `'hint'` explains the anchor; `'name'` names an anchor that shows only an icon. */
    kind: { type: String, default: 'hint', values: ['hint', 'name'] },
    /** The side the tooltip opens on: `'top'`, `'bottom'`, `'left'`, `'right'`, with `-start` or `-end`. Default: below for a name, above for a hint. */
    placement: { type: String, default: '' },
    /** No tooltip while set. */
    disabled: { type: Boolean, default: false },
  };

  #release = null;
  #attached = null;
  #content = null;

  render() {
    // The text waits here; the tooltip of the scope shows it.
    this.hidden = true;
  }

  connected() {
    this.#attach();
    // The text written in the element is the text of the tooltip: one that is shown follows it when it is rewritten.
    const Observer = this.ownerDocument.defaultView?.MutationObserver;
    if (Observer) {
      this.#content = new Observer(() => this.#follow());
      this.#content.observe(this, { childList: true, characterData: true, subtree: true });
    }
  }

  disconnected() {
    this.#content?.disconnect();
    this.#content = null;
    this.#detach();
  }

  update(changed) {
    if (changed.has('text') && this.text) this.textContent = this.text;
    this.#attach();
    if (changed.has('text')) this.#follow();
  }

  contextChanged(key) {
    if (key === 'tooltips' && this.isConnected) this.#attach();
  }

  /** The anchor as an element: the one given, the one with the given id in the same document or shadow tree, or the parent element. @returns {Element | null} */
  get anchorElement() {
    const anchor = this.anchor;
    if (!anchor) return this.parentElement;
    if (typeof anchor !== 'string') return anchor;
    return this.getRootNode().getElementById?.(anchor) ?? this.ownerDocument.getElementById(anchor);
  }

  /** Shows the tooltip now, whatever the pointer and the keyboard do. */
  show() {
    const anchor = this.anchorElement;
    if (anchor && !this.disabled) this.context('tooltips')?.show(anchor, this.#options());
  }

  /** Hides the tooltip, when it is the one shown. */
  hide() {
    const tooltips = this.context('tooltips');
    if (tooltips && tooltips.anchor === this.anchorElement) tooltips.hide();
  }

  // A tooltip that is shown for the anchor reads its text again.
  #follow() {
    this.#attached?.tooltips.refresh(this.#attached.anchor);
  }

  #options() {
    const options = { text: () => this.text || this.textContent.trim(), kind: this.kind };
    if (this.placement) options.placement = this.placement;
    return options;
  }

  #attach() {
    if (!this.isConnected) return;
    const anchor = this.disabled ? null : this.anchorElement;
    const tooltips = anchor ? this.context('tooltips') : null;
    const state = tooltips ? `${this.kind}|${this.placement}` : '';
    // Nothing changed: the listeners stay.
    if (this.#attached && this.#attached.anchor === anchor && this.#attached.tooltips === tooltips && this.#attached.state === state) return;
    this.#detach();
    if (!tooltips) return;
    const stop = tooltips.attach(anchor, this.#options());
    if (!this.id) this.id = this.uid('tooltip');
    const id = this.id;
    // The anchor is described, or named, by the text that waits here.
    let attribute = '';
    if (this.kind === 'hint') attribute = 'aria-describedby';
    else if (!anchor.hasAttribute('aria-label') && !anchor.hasAttribute('aria-labelledby')) attribute = 'aria-labelledby';
    if (attribute) {
      const ids = (anchor.getAttribute(attribute) ?? '').split(/\s+/).filter(Boolean);
      if (!ids.includes(id)) anchor.setAttribute(attribute, [...ids, id].join(' '));
    }
    this.#attached = { anchor, tooltips, state };
    this.#release = () => {
      stop();
      if (tooltips.anchor === anchor) tooltips.hide();
      if (!attribute) return;
      const left = (anchor.getAttribute(attribute) ?? '').split(/\s+/).filter((entry) => entry && entry !== id);
      if (left.length) anchor.setAttribute(attribute, left.join(' '));
      else anchor.removeAttribute(attribute);
    };
  }

  #detach() {
    const release = this.#release;
    this.#release = null;
    this.#attached = null;
    release?.();
  }
}
