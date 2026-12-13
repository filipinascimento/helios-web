/**
 * Focus helpers: roving focus inside a composite, returning focus to a
 * trigger, and finding where focus goes when a surface opens.
 *
 * Specification: docs/ui/spec/01_architecture.md, section 11.
 */

const FOCUSABLE = [
  'a[href]', 'button', 'input:not([type="hidden"])', 'select', 'textarea',
  '[tabindex]', '[contenteditable]:not([contenteditable="false"])', 'summary',
].join(',');

function usable(element) {
  if (element.disabled || element.hidden || element.getAttribute('aria-disabled') === 'true') return false;
  if (element.closest('[hidden], [inert]')) return false;
  return true;
}

function visible(element) {
  if (typeof element.checkVisibility === 'function') return element.checkVisibility();
  return element.getClientRects().length > 0;
}

/**
 * The element focus goes to when a surface opens: the one marked `autofocus`,
 * or the first that can take focus.
 * @param {Element | ShadowRoot} root
 * @returns {HTMLElement | null}
 */
export function firstFocusable(root) {
  const candidates = [...root.querySelectorAll(FOCUSABLE)].filter((element) => usable(element) && element.tabIndex >= 0 && visible(element));
  return candidates.find((element) => element.hasAttribute('autofocus')) ?? candidates[0] ?? null;
}

/**
 * The elements inside `root` that can take focus now, in document order.
 * @param {Element | ShadowRoot} root
 * @returns {HTMLElement[]}
 */
export function focusableElements(root) {
  return [...root.querySelectorAll(FOCUSABLE)].filter((element) => usable(element) && element.tabIndex >= 0 && visible(element));
}

/**
 * The element that has focus in the tree a node lives in: the active element
 * of its document, or of its shadow root when it lives in one (an interface
 * made with `isolate: true`). The document's own active element is then the
 * host of that shadow root, which no element of the interface contains.
 * @param {Node | null | undefined} node - Any node of the tree.
 * @returns {Element | null} The focused element of the node's tree; `null` when focus is outside it, or for a node that is in no document.
 * @example
 * const hadFocus = this.contains(activeElementOf(this));
 */
export function activeElementOf(node) {
  const root = node?.getRootNode?.() ?? null;
  return root && 'activeElement' in root ? (root.activeElement ?? null) : null;
}

/**
 * Remembers what has focus now (or a given trigger) and returns a function
 * that gives focus back to it, if it is still in the document.
 * @param {HTMLElement | null} [trigger] - Default: the element that has focus in the document.
 * @param {Document} [doc]
 * @returns {() => boolean} Restores focus. Returns whether it did.
 */
export function returnFocus(trigger = null, doc = globalThis.document) {
  let target = trigger;
  if (!target) {
    target = doc?.activeElement ?? null;
    while (target?.shadowRoot?.activeElement) target = target.shadowRoot.activeElement;
  }
  return () => {
    if (!target?.isConnected || typeof target.focus !== 'function') return false;
    target.focus({ preventScroll: true });
    return true;
  };
}

const MOVE_KEYS = Object.freeze(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']);

/**
 * Makes one item of a composite tabbable and moves focus between the items
 * with the arrow keys, Home and End. The tab stop follows items that are
 * disabled, hidden or shown again; `update()` is for items that were added
 * or removed.
 *
 * @param {Element} container
 * @param {object} [options]
 * @param {string} [options.selector='button'] - What the items are.
 * @param {'horizontal' | 'vertical' | 'both'} [options.orientation='horizontal']
 * @param {boolean} [options.wrap=true] - Whether the last item leads back to the first.
 * @param {(event: KeyboardEvent, item: HTMLElement, items: HTMLElement[]) => HTMLElement | null | undefined} [options.move] - Says
 *   where an arrow key, Home or End leads from an item, for a composite whose items are not in one line. An item:
 *   focus moves to it. `null`: the key is left alone. `undefined`: the move along the orientation.
 * @param {AbortSignal} [options.signal] - Removes the listeners.
 * @returns {{ update(): void, items(): HTMLElement[], setCurrent(item: HTMLElement | null): void, focus(item?: HTMLElement): void, destroy(): void }}
 */
export function rovingFocus(container, { selector = 'button', orientation = 'horizontal', wrap = true, move = null, signal } = {}) {
  const abort = new AbortController();
  let current = null;

  const items = () => [...container.querySelectorAll(selector)].filter((item) => usable(item) && visible(item));

  const update = () => {
    let list = items();
    // A composite that is not shown yet (inside a closed panel) still gets its
    // tab stop: nothing tells it when it is shown.
    if (!list.length) list = [...container.querySelectorAll(selector)].filter(usable);
    if (!current || !list.includes(current)) {
      current = list.find((item) => item.matches('[aria-selected="true"], [aria-checked="true"], [aria-current="true"], [aria-pressed="true"]')) ?? list[0] ?? null;
    }
    for (const item of container.querySelectorAll(selector)) {
      const wanted = item === current ? 0 : -1;
      if (item.tabIndex !== wanted || !item.hasAttribute('tabindex')) item.tabIndex = wanted;
    }
  };

  const setCurrent = (item) => {
    current = item;
    update();
  };

  const onKey = (event) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const list = items();
    const index = list.indexOf(event.target.closest(selector));
    if (index < 0) return;
    if (move && MOVE_KEYS.includes(event.key)) {
      const target = move(event, list[index], list);
      if (target === null) return;
      if (target !== undefined) {
        event.preventDefault();
        if (target === list[index]) return;
        setCurrent(target);
        target.focus();
        return;
      }
    }
    const rtl = container.ownerDocument.defaultView.getComputedStyle(container).direction === 'rtl';
    const horizontal = orientation !== 'vertical';
    const vertical = orientation !== 'horizontal';
    let next = null;
    switch (event.key) {
      case 'ArrowRight': if (horizontal) next = index + (rtl ? -1 : 1); break;
      case 'ArrowLeft': if (horizontal) next = index + (rtl ? 1 : -1); break;
      case 'ArrowDown': if (vertical) next = index + 1; break;
      case 'ArrowUp': if (vertical) next = index - 1; break;
      case 'Home': next = 0; break;
      case 'End': next = list.length - 1; break;
      default: return;
    }
    if (next === null) return;
    if (next < 0) next = wrap ? list.length - 1 : 0;
    if (next >= list.length) next = wrap ? 0 : list.length - 1;
    event.preventDefault();
    if (next === index) return;
    setCurrent(list[next]);
    list[next].focus();
  };

  const onFocusIn = (event) => {
    const item = event.target.closest?.(selector);
    if (item && container.contains(item) && item !== current && usable(item)) setCurrent(item);
  };

  container.addEventListener('keydown', onKey, { signal: abort.signal });
  container.addEventListener('focusin', onFocusIn, { signal: abort.signal });
  signal?.addEventListener('abort', () => abort.abort(), { once: true });
  // An item that was disabled, hidden, or given a tab stop by its own code:
  // the composite has one tab stop again, without being told.
  const view = container.ownerDocument.defaultView;
  if (view?.MutationObserver) {
    const watcher = new view.MutationObserver(() => update());
    watcher.observe(container, { subtree: true, attributes: true, attributeFilter: ['tabindex', 'aria-disabled', 'disabled', 'hidden'] });
    abort.signal.addEventListener('abort', () => watcher.disconnect(), { once: true });
  }
  update();

  return {
    update,
    items,
    setCurrent,
    focus(item = current) {
      if (item) setCurrent(item);
      (item ?? current)?.focus();
    },
    destroy: () => abort.abort(),
  };
}
