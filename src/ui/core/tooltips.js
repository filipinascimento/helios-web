/**
 * Tooltips: one tooltip element per overlay layer, shown for the element under
 * the pointer or with keyboard focus.
 *
 * Specification: docs/ui/spec/06_windows_and_overlays.md, section 8.
 */

const HOVER_DELAY = 500;
const WARM_WINDOW = 300;
const LONG_PRESS = 500;

function parseTime(text, fallback) {
  const match = /^\s*(-?\d*\.?\d+)(ms|s)\s*$/i.exec(text ?? '');
  if (!match) return fallback;
  return Number(match[1]) * (match[2].toLowerCase() === 's' ? 1000 : 1);
}

function focusIsVisible(element) {
  try {
    return element.matches(':focus-visible');
  } catch {
    return true;
  }
}

/**
 * @typedef {object} TooltipOptions
 * @property {string | (() => string)} text - The text, or a function that returns it. It is read when the tooltip opens, and again when the anchor's text changed while the tooltip is shown (`attributes`, `refresh()`).
 * @property {'name' | 'hint'} [kind='hint'] - `'name'` repeats the name of a control that shows only an icon; `'hint'` explains a setting.
 * @property {string} [placement] - Default: `'bottom'` for a name, `'top'` for a hint.
 * @property {string[]} [attributes] - The attributes of the element that `text` reads, for example `['aria-label']`. While the tooltip is shown, a change of one of them reads the text again. An owner whose text comes from somewhere else calls `refresh(element)` when it changed.
 */

// What a tooltip of a kind is placed with.
const placing = (options, kind) => ({ placement: options.placement ?? (kind === 'name' ? 'bottom' : 'top'), offset: kind === 'name' ? 4 : 8 });
const textOf = (options) => (typeof options.text === 'function' ? options.text() : options.text);

/**
 * Shows one tooltip at a time in an overlay layer. A component gets the
 * service with `this.context('tooltips')`.
 *
 * The service does not change the anchor's ARIA attributes: the owner of the
 * anchor already gives it the same text as its name or description.
 *
 * @public
 */
export class TooltipService {
  #overlay;
  #element = null;
  #mount = null;
  #anchor = null;
  // The options the shown tooltip was opened with: where its text is read again.
  #options = null;
  #observer = null;
  // Whether the tooltip is there because the pointer came over the anchor (and not the keyboard focus, or a long press).
  #hovered = false;
  #pending = null;
  #timer = 0;
  #lastHidden = -Infinity;
  #stopGlobal = null;
  #releases = new Set();

  /**
   * @param {import('./overlay.js').OverlayLayer} overlay - The layer the tooltip is mounted in.
   */
  constructor(overlay) {
    this.#overlay = overlay;
  }

  /** The element the tooltip is shown for, or `null`. @returns {Element | null} */
  get anchor() { return this.#anchor; }

  /** The tooltip element while one is shown, or `null`. @returns {HTMLElement | null} */
  get element() { return this.#anchor ? this.#element : null; }

  /**
   * Gives an element a tooltip.
   * @param {Element} element
   * @param {TooltipOptions} options
   * @returns {() => void} Removes the tooltip from the element.
   */
  attach(element, options) {
    const controller = new AbortController();
    const signal = controller.signal;
    let pressTimer = 0;
    const view = element.ownerDocument.defaultView;
    element.addEventListener('pointerenter', (event) => {
      if (event.pointerType === 'touch') return;
      this.#schedule(element, options);
    }, { signal });
    element.addEventListener('pointerleave', () => this.#leave(element), { signal });
    element.addEventListener('focusin', (event) => {
      if (focusIsVisible(event.target)) this.show(element, options);
    }, { signal });
    element.addEventListener('focusout', () => this.#leave(element), { signal });
    element.addEventListener('pointerdown', (event) => {
      this.#leave(element);
      // On touch, a long press on a control that shows only an icon shows its name until release.
      if (event.pointerType !== 'touch' || (options.kind ?? 'hint') !== 'name') return;
      view.clearTimeout(pressTimer);
      pressTimer = view.setTimeout(() => this.show(element, options), LONG_PRESS);
    }, { signal });
    const endPress = () => {
      view.clearTimeout(pressTimer);
      this.#leave(element);
    };
    element.addEventListener('pointerup', endPress, { signal });
    element.addEventListener('pointercancel', endPress, { signal });
    const release = () => {
      if (signal.aborted) return;
      controller.abort();
      view.clearTimeout(pressTimer);
      this.#leave(element);
      this.#releases.delete(release);
    };
    this.#releases.add(release);
    return release;
  }

  /**
   * Gives a tooltip to every element under `root` that has the attribute
   * `data-helios-tooltip`. The kind is `'name'` unless
   * `data-helios-tooltip-kind="hint"` is set.
   * @param {Element | ShadowRoot} root
   * @returns {() => void} Stops watching the root.
   */
  delegate(root) {
    const controller = new AbortController();
    const signal = controller.signal;
    // A root inside this one (a dialog) shows the tooltips of its own elements.
    const marked = typeof root.setAttribute === 'function';
    if (marked) root.setAttribute('data-helios-tooltips', '');
    const find = (target) => {
      const element = target?.closest?.('[data-helios-tooltip]') ?? null;
      if (!element) return null;
      const owner = element.closest('[data-helios-tooltips]');
      return owner && owner !== root && root.contains(owner) ? null : element;
    };
    // The text and the kind are read from the attributes each time, and the attributes are watched while the tooltip
    // is shown: a button whose name changes when it is pressed does not keep the old one in its tooltip.
    const optionsOf = (element) => ({
      text: () => element.getAttribute('data-helios-tooltip') ?? '',
      get kind() { return element.getAttribute('data-helios-tooltip-kind') === 'hint' ? 'hint' : 'name'; },
      attributes: ['data-helios-tooltip', 'data-helios-tooltip-kind'],
    });
    root.addEventListener('pointerover', (event) => {
      const element = find(event.target);
      if (!element || event.pointerType === 'touch') return;
      if (element === this.#anchor || element === this.#pending) return;
      this.#schedule(element, optionsOf(element));
    }, { signal });
    root.addEventListener('pointerout', (event) => {
      const element = find(event.target);
      if (element && !element.contains(event.relatedTarget)) this.#leave(element);
    }, { signal });
    root.addEventListener('focusin', (event) => {
      const element = find(event.target);
      if (element && focusIsVisible(event.target)) this.show(element, optionsOf(element));
    }, { signal });
    root.addEventListener('focusout', (event) => {
      const element = find(event.target);
      if (element) this.#leave(element);
    }, { signal });
    root.addEventListener('pointerdown', (event) => {
      const element = find(event.target);
      if (element) this.#leave(element);
    }, { signal });
    const release = () => {
      controller.abort();
      if (marked) root.removeAttribute('data-helios-tooltips');
      this.#releases.delete(release);
    };
    this.#releases.add(release);
    return release;
  }

  /**
   * Shows the tooltip for an element now.
   * @param {Element} element
   * @param {TooltipOptions} options
   */
  show(element, options) {
    this.#cancelTimer();
    this.#hovered = false;
    const text = textOf(options);
    if (!text || !element.isConnected) {
      if (this.#anchor === element) this.hide();
      return;
    }
    const kind = options.kind === 'name' ? 'name' : 'hint';
    const doc = element.ownerDocument;
    if (!this.#element) {
      this.#element = doc.createElement('div');
      this.#element.className = 'helios-tooltip';
      this.#element.setAttribute('role', 'tooltip');
    }
    this.#mount?.remove();
    this.#element.textContent = text;
    this.#element.setAttribute('data-kind', kind);
    this.#anchor = element;
    this.#options = options;
    this.#mount = this.#overlay.mount(this.#element, { anchor: element, ...placing(options, kind), margin: 4, layer: 'tooltip' });
    this.#observe(element, options);
    this.#watch(doc);
  }

  /**
   * Reads the text of the tooltip that is shown again, after the text of its
   * anchor changed: the tooltip follows it in place, and closes when there is
   * no text any more. The owner of an anchor calls this when it changed what
   * its `text` function returns. Nothing happens when no tooltip is shown, or
   * when the one shown belongs to another element.
   * @param {Element} [element] - The anchor whose text changed. Default: whichever the tooltip is shown for.
   */
  refresh(element) {
    const anchor = this.#anchor;
    if (!anchor || (element && element !== anchor)) return;
    const options = this.#options;
    const text = textOf(options);
    if (!text || !anchor.isConnected) {
      this.hide();
      return;
    }
    const kind = options.kind === 'name' ? 'name' : 'hint';
    const tip = this.#element;
    if (tip.textContent === text && tip.getAttribute('data-kind') === kind) return;
    tip.textContent = text;
    tip.setAttribute('data-kind', kind);
    // The size of the tooltip changed with its text: it is placed again.
    this.#mount?.replace(placing(options, kind));
  }

  /** Hides the tooltip. */
  hide() {
    this.#cancelTimer();
    if (!this.#anchor) return;
    this.#lastHidden = this.#now();
    this.#anchor = null;
    this.#options = null;
    this.#hovered = false;
    this.#observer?.disconnect();
    this.#observer = null;
    this.#mount?.remove();
    this.#mount = null;
    this.#stopGlobal?.();
    this.#stopGlobal = null;
  }

  /** Hides the tooltip and removes every listener the service added. */
  destroy() {
    this.hide();
    for (const release of [...this.#releases]) release();
    this.#element = null;
  }

  #now() {
    return globalThis.performance?.now?.() ?? Date.now();
  }

  #schedule(element, options) {
    this.#cancelTimer();
    const view = element.ownerDocument.defaultView;
    const warm = this.#anchor !== null || this.#now() - this.#lastHidden < WARM_WINDOW;
    const delay = warm ? 0 : parseTime(view.getComputedStyle(element).getPropertyValue('--helios-ui-tooltip-delay'), HOVER_DELAY);
    this.#pending = element;
    const show = () => {
      this.show(element, options);
      this.#hovered = this.#anchor === element;
    };
    if (delay <= 0) show();
    else this.#timer = view.setTimeout(show, delay);
  }

  #leave(element) {
    if (this.#pending === element) this.#cancelTimer();
    if (this.#anchor === element) this.hide();
  }

  // While a tooltip is shown for an element, the attributes its text is read from are watched.
  #observe(element, options) {
    this.#observer?.disconnect();
    this.#observer = null;
    const names = options.attributes;
    const Observer = element.ownerDocument.defaultView?.MutationObserver;
    if (!Array.isArray(names) || !names.length || !Observer) return;
    this.#observer = new Observer(() => this.refresh(element));
    this.#observer.observe(element, { attributes: true, attributeFilter: [...names] });
  }

  #cancelTimer() {
    if (this.#pending) this.#pending.ownerDocument.defaultView?.clearTimeout(this.#timer);
    this.#pending = null;
    this.#timer = 0;
  }

  // While a tooltip is shown: Escape, a scroll or a press anywhere hides it,
  // and so does the removal of its anchor. A tooltip the pointer brought also
  // hides when the pointer moves somewhere else: a browser does not always say
  // that the pointer left (Chromium sends no `pointerout` after the text under
  // the pointer was replaced), and a tooltip must not stay behind.
  #watch(doc) {
    if (this.#stopGlobal) return;
    const controller = new AbortController();
    const signal = controller.signal;
    doc.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      // Escape closes the topmost overlay only, and the tooltip is the topmost:
      // the key does not also cancel a dialog or leave a field.
      event.stopPropagation();
      event.preventDefault();
      this.hide();
    }, { capture: true, signal });
    doc.addEventListener('scroll', () => this.hide(), { capture: true, passive: true, signal });
    doc.addEventListener('pointerdown', () => this.hide(), { capture: true, signal });
    doc.addEventListener('pointermove', (event) => {
      const anchor = this.#anchor;
      if (!anchor?.isConnected) this.hide();
      else if (this.#hovered && event.pointerType !== 'touch' && !event.composedPath().includes(anchor)) this.hide();
    }, { capture: true, passive: true, signal });
    this.#stopGlobal = () => controller.abort();
  }
}
