/**
 * Layout mode: desktop or phone, decided from the size of the workspace
 * element and not from the viewport, so that an embed gets the right layout.
 *
 * Specification: docs/ui/spec/01_architecture.md, section 12.
 */

/**
 * @typedef {object} LayoutState
 * @property {'desktop' | 'phone'} mode
 * @property {boolean} narrow - Desktop and at most 1180 pixels wide.
 * @property {boolean} landscape - Phone, wider than tall and at least 560 pixels wide.
 * @property {boolean} touch - A coarse pointer, or the phone mode.
 * @property {number} width
 * @property {number} height
 */

/**
 * Computes the layout state for a size in CSS pixels.
 * @param {number} width
 * @param {number} height
 * @param {{ coarse?: boolean, force?: 'desktop' | 'phone' | null }} [options]
 * @returns {LayoutState}
 */
export function computeLayoutMode(width, height, { coarse = false, force = null } = {}) {
  const desktop = force ? force === 'desktop' : ((width >= 801 && height >= 501) || width >= 1001);
  return {
    mode: desktop ? 'desktop' : 'phone',
    narrow: desktop && width <= 1180,
    landscape: !desktop && width > height && width >= 560,
    touch: coarse || !desktop,
    width,
    height,
  };
}

function sameState(a, b) {
  return a.mode === b.mode && a.narrow === b.narrow && a.landscape === b.landscape && a.touch === b.touch
    && a.width === b.width && a.height === b.height;
}

/**
 * Observes an element's size and keeps its layout attributes current:
 * `data-layout`, `data-narrow`, `data-landscape` and `data-touch`.
 *
 * @param {HTMLElement} element - The workspace element.
 * @param {object} [options]
 * @param {'desktop' | 'phone' | null} [options.force] - A mode the host forces.
 * @param {(state: LayoutState, previous: LayoutState | null) => void} [options.onChange] - Called when the state changes, including a change of size alone.
 * @param {AbortSignal} [options.signal]
 * @returns {{ readonly state: LayoutState, setForced(mode: 'desktop' | 'phone' | null): void, measure(): LayoutState, destroy(): void }}
 */
export function observeLayoutMode(element, { force = null, onChange, signal } = {}) {
  const view = element.ownerDocument.defaultView;
  const coarseQuery = view.matchMedia?.('(pointer: coarse)') ?? null;
  let forced = force;
  let state = null;

  const apply = (width, height) => {
    const next = computeLayoutMode(Math.round(width), Math.round(height), { coarse: Boolean(coarseQuery?.matches), force: forced });
    if (state && sameState(state, next)) return state;
    const previous = state;
    state = next;
    element.setAttribute('data-layout', next.mode);
    element.toggleAttribute('data-narrow', next.narrow);
    element.toggleAttribute('data-landscape', next.landscape);
    element.toggleAttribute('data-touch', next.touch);
    onChange?.(next, previous);
    return next;
  };

  const measure = () => {
    const rect = element.getBoundingClientRect();
    return apply(rect.width, rect.height);
  };

  const observer = typeof view.ResizeObserver === 'function'
    ? new view.ResizeObserver((entries) => {
      const box = entries.at(-1)?.contentRect;
      if (box) apply(box.width, box.height);
    })
    : null;
  observer?.observe(element);
  const onPointerChange = () => measure();
  coarseQuery?.addEventListener?.('change', onPointerChange);
  measure();

  const destroy = () => {
    observer?.disconnect();
    coarseQuery?.removeEventListener?.('change', onPointerChange);
  };
  signal?.addEventListener('abort', destroy, { once: true });

  return {
    get state() { return state; },
    setForced(mode) {
      forced = mode ?? null;
      measure();
    },
    measure,
    destroy,
  };
}
