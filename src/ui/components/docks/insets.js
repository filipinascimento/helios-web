/**
 * What the engine is told about the room the interface takes.
 *
 * The graph is drawn under the docks, so the engine must know which part of
 * its canvas is free: to fit the network into it, and to keep labels and
 * legends out from under the panels.
 *
 * Specification: docs/ui/spec/07_docks_and_arrangement.md, section 10.
 */

/**
 * The room at each edge of the canvas that the interface covers, in CSS pixels.
 * @typedef {{ top: number, right: number, bottom: number, left: number }} Insets
 */

/** The room kept free above the graph and beside the column of the canvas toolbar, in pixels. */
export const INSET_GAP = 8;

const EDGES = Object.freeze(['top', 'right', 'bottom', 'left']);

const amount = (value) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.round(number) : 0;
};

/**
 * Insets from any object: whole pixels, never negative, every edge present.
 * @param {Partial<Insets> | null | undefined} value
 * @returns {Insets}
 */
export function normalizeInsets(value) {
  const out = { top: 0, right: 0, bottom: 0, left: 0 };
  if (value && typeof value === 'object') {
    for (const edge of EDGES) out[edge] = amount(value[edge]);
  }
  return out;
}

/** Whether two sets of insets are the same. @param {Insets} a @param {Insets} b @returns {boolean} */
export function sameInsets(a, b) {
  return EDGES.every((edge) => a[edge] === b[edge]);
}

/**
 * The insets of a frame from what was measured. Arithmetic only.
 *
 * @param {object} measured
 * @param {{ top: number, right: number, bottom: number, left: number }} measured.area - The box of the canvas area: the part of the workspace the rows and the rail leave.
 * @param {{ top: number, right: number, bottom: number, left: number }} measured.surface - The box of the element the graph is drawn in.
 * @param {number} [measured.left=0] - The width of the left dock.
 * @param {number} [measured.right=0] - The width of the right dock.
 * @param {number} [measured.tools=0] - The width of the column of the canvas toolbar, which stands beside the right dock.
 * @param {number | null} [measured.bottomLimit=null] - The most the bottom inset is. A phone gives the half height of its sheet: the graph does not fit itself to a sheet that covers most of it.
 * @param {Partial<Insets> | null} [measured.extra=null] - Room the host's own elements cover, added to each edge.
 * @returns {Insets}
 * @example
 * computeInsets({ area: { top: 0, left: 0, right: 1300, bottom: 600 }, surface: { top: 0, left: 0, right: 1300, bottom: 815 }, right: 322 });
 * // { top: 8, right: 330, bottom: 215, left: 0 }
 */
export function computeInsets({ area, surface, left = 0, right = 0, tools = 0, bottomLimit = null, extra = null }) {
  let bottom = surface.bottom - area.bottom;
  if (bottomLimit != null && Number.isFinite(bottomLimit)) bottom = Math.min(bottom, bottomLimit);
  const own = normalizeInsets({
    top: INSET_GAP + area.top - surface.top,
    left: left + area.left - surface.left,
    right: right + surface.right - area.right + tools + INSET_GAP,
    bottom,
  });
  if (!extra) return own;
  const more = normalizeInsets(extra);
  for (const edge of EDGES) own[edge] += more[edge];
  return own;
}

/**
 * Measures the insets of a frame after one of its parts changed size, at most
 * once per frame, and reports them when they are other ones than before.
 *
 * @param {object} options
 * @param {HTMLElement} options.area - The canvas area of the frame.
 * @param {{ left: HTMLElement, right: HTMLElement, top?: HTMLElement, bottom?: HTMLElement }} options.docks - The two side docks, whose widths are measured (a dock that is not displayed has no width), and the two rows when the frame has them: a row is only watched, since a panel that moves from one row to the other moves the area without changing its size.
 * @param {() => (Element | null)} options.surface - Gives the element the graph is drawn in. Called at each measurement, so it may change.
 * @param {() => ({ tools?: number, bottomLimit?: number | null, extra?: Partial<Insets> | null })} [options.read] - What cannot be measured from the parts. Called at each measurement.
 * @param {(insets: Insets, previous: Insets | null) => void} options.report - Called with insets that changed. The first measurement is always reported.
 * @returns {{ readonly insets: Insets | null, refresh(): void, measure(): Insets | null, stop(): void }} `insets` is the last measurement. `refresh()` measures at the next frame; `measure()` measures now; `stop()` ends the watching.
 * @example
 * const watch = watchInsets({
 *   area: frame.area,
 *   docks: frame.docks,
 *   surface: () => helios.layers.canvas,
 *   report: (insets) => helios.overlayInsets(insets),
 * });
 */
export function watchInsets({ area, docks, surface, read = null, report }) {
  const view = area.ownerDocument.defaultView;
  let last = null;
  let frame = 0;
  let watched = null;      // the surface that is observed
  let stopped = false;

  const measure = () => {
    if (stopped) return last;
    const element = surface() ?? null;
    if (element !== watched) {
      if (watched) sizes.unobserve(watched);
      watched = element;
      if (element) sizes.observe(element);
    }
    if (!element || !area.isConnected) return last;
    const more = read?.() ?? {};
    const next = computeInsets({
      area: area.getBoundingClientRect(),
      surface: element.getBoundingClientRect(),
      left: docks.left.getBoundingClientRect().width,
      right: docks.right.getBoundingClientRect().width,
      tools: more.tools ?? 0,
      bottomLimit: more.bottomLimit ?? null,
      extra: more.extra ?? null,
    });
    if (last && sameInsets(last, next)) return last;
    const previous = last;
    last = next;
    report(next, previous);
    return next;
  };
  const refresh = () => {
    if (stopped || frame) return;
    frame = view.requestAnimationFrame(() => {
      frame = 0;
      measure();
    });
  };
  const sizes = new view.ResizeObserver(refresh);
  for (const element of [area, docks.left, docks.right, docks.top, docks.bottom]) {
    if (element) sizes.observe(element);
  }

  return {
    get insets() { return last; },
    refresh,
    measure,
    stop() {
      stopped = true;
      sizes.disconnect();
      if (frame) view.cancelAnimationFrame(frame);
      frame = 0;
    },
  };
}
