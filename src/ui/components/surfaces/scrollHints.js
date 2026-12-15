/**
 * Scroll hints: at each edge of a scrolling region that hides more content, a
 * small arrow on a soft scrim. The arrow scrolls most of a page when pressed.
 *
 * Specification: docs/ui/spec/05_panels.md, section 5.
 */
import { ICON_PATHS } from '../../core/icons.js';
import { adoptSheets } from '../../core/styles.js';
import { scrollHintStyles } from './scrollHints.styles.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const EDGES = Object.freeze({ y: Object.freeze(['up', 'down']), x: Object.freeze(['left', 'right']) });
/** The attribute a region carries while it has hints, so that it is not given a second set. */
const MARK = 'data-helios-scroll-hints';

/**
 * @typedef {object} ScrollHintOptions
 * @property {Element} [host] - A positioned element that does not scroll with the scroller: the hints are placed in its coordinates. Default: the scroller's parent.
 * @property {Element | ShadowRoot} [container] - Where the hint elements are appended. Default: `host`.
 * @property {Array<'y' | 'x'>} [axes] - Default: `['y']`.
 * @property {() => Element[]} [content] - The elements whose size sets the scroll range. Default: the scroller's children.
 * @property {(edge: 'up' | 'down' | 'left' | 'right') => string} [label] - The text of a chip's tooltip ("Scroll down").
 * @property {{ attach(element: Element, options: object): () => void } | null} [tooltips] - The tooltip service that shows the label.
 */

/**
 * Gives a scrolling element hints. The hints are siblings of the scroller, so
 * they do not scroll away, and they lie on its client area: a scrollbar that
 * takes space is never covered. They are hidden from assistive technology,
 * which can scroll already.
 *
 * Nothing is measured while the region is at rest: the hints are recomputed
 * at most once per frame, after a scroll event or after a size change of the
 * scroller, the host or the content.
 *
 * @public
 * @param {Element} scroller - The element that scrolls.
 * @param {ScrollHintOptions} [options]
 * @returns {{ refresh(): void, release(): void }} `refresh` observes the content again, after the list of content elements changed. `release` removes the hints.
 * @example
 * const hints = attachScrollHints(list, { host: card, axes: ['y'] });
 * // later
 * hints.release();
 */
export function attachScrollHints(scroller, options = {}) {
  const { refresh, release } = createHints(scroller, options);
  return { refresh, release };
}

// The hints of one region. Besides what `attachScrollHints` returns: the two halves of placing them, `measure`
// (reads the page) and `place` (writes it), for a caller that places the hints of several regions at once and reads
// them all before it writes.
function createHints(scroller, {
  host = scroller.parentElement,
  container = host,
  axes = ['y'],
  content = () => [...scroller.children],
  label = null,
  tooltips = null,
} = {}) {
  const doc = scroller.ownerDocument;
  const view = doc.defaultView;
  const hints = new Map();
  const releases = [];
  const events = new AbortController();
  const sizes = new view.ResizeObserver(schedule);
  const reducedMotion = view.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null;
  let frame = 0;
  let released = false;

  adoptSheets(container.getRootNode?.() ?? doc, [scrollHintStyles]);
  scroller.setAttribute(MARK, '');

  function hint(edge) {
    if (hints.has(edge)) return hints.get(edge);
    const vertical = edge === 'up' || edge === 'down';
    const sign = edge === 'up' || edge === 'left' ? -1 : 1;
    const element = doc.createElement('div');
    element.className = 'helios-scroll-hint';
    element.dataset.edge = edge;
    element.hidden = true;
    // Scrolling is already available to the keyboard and to assistive technology.
    element.setAttribute('aria-hidden', 'true');
    const chip = doc.createElement('span');
    chip.className = 'helios-scroll-hint__chip';
    chip.dataset.axis = vertical ? 'y' : 'x';
    const svg = doc.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'helios-scroll-hint__arrow');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.dataset.edge = edge;
    const path = doc.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', ICON_PATHS['chevron-down']);
    svg.append(path);
    chip.append(svg);
    element.append(chip);
    const signal = events.signal;
    // The press leaves focus where it is, for example in a field inside the region.
    chip.addEventListener('mousedown', (event) => event.preventDefault(), { signal });
    chip.addEventListener('click', () => {
      const page = Math.max(40, (vertical ? scroller.clientHeight : scroller.clientWidth) * 0.8);
      scroller.scrollBy({ [vertical ? 'top' : 'left']: sign * page, behavior: reducedMotion?.matches ? 'auto' : 'smooth' });
    }, { signal });
    // The chip lies outside the scroller: a wheel over it is passed on.
    chip.addEventListener('wheel', (event) => scroller.scrollBy(event.deltaX, event.deltaY), { passive: true, signal });
    if (label && tooltips) releases.push(tooltips.attach(chip, { text: () => label(edge), kind: 'name', placement: vertical ? (edge === 'up' ? 'bottom' : 'top') : 'top' }));
    container.append(element);
    hints.set(edge, element);
    return element;
  }

  // What the page says now: which edges hide content, and where the client area lies in the host. Nothing is written.
  function measure() {
    // A closed <details> can still report its list's full layout. Its arrows live
    // outside the disclosure, where they would show and extend the parent's scroll range.
    if (scroller.closest('details:not([open])')) return null;
    const { scrollTop, scrollLeft, clientWidth, clientHeight, scrollWidth, scrollHeight } = scroller;
    const shown = clientWidth > 0 && clientHeight > 0;
    const before = Math.abs(scrollLeft) > 1;
    const after = Math.abs(scrollLeft) + clientWidth < scrollWidth - 1;
    // From right to left, scrolling starts at the right edge and goes left.
    const rtl = (before || after) && axes.includes('x') && view.getComputedStyle(scroller).direction === 'rtl';
    const more = {
      up: scrollTop > 1,
      down: scrollTop + clientHeight < scrollHeight - 1,
      left: rtl ? after : before,
      right: rtl ? before : after,
    };
    const edges = [];
    let box = null;
    for (const axis of axes) {
      for (const edge of EDGES[axis]) {
        const visible = shown && more[edge];
        if (!visible && !hints.has(edge)) continue;
        edges.push([axis, edge, visible]);
        if (!visible || box) continue;
        const frameBox = scroller.getBoundingClientRect();
        const hostBox = host.getBoundingClientRect();
        box = {
          left: frameBox.left + scroller.clientLeft - hostBox.left - host.clientLeft,
          top: frameBox.top + scroller.clientTop - hostBox.top - host.clientTop,
          // A region says what a sticky header covers with scroll-padding.
          covered: parseFloat(view.getComputedStyle(scroller).scrollPaddingTop) || 0,
        };
      }
    }
    return { edges, box, clientWidth, clientHeight };
  }

  // Shows and places the hints as measured. Nothing is read.
  function place(measured) {
    if (!measured) {
      for (const element of hints.values()) element.hidden = true;
      return;
    }
    const { edges, box, clientWidth, clientHeight } = measured;
    for (const [axis, edge, visible] of edges) {
      const element = hint(edge);
      element.hidden = !visible;
      if (!visible) continue;
      const { left, top, covered } = box;
      const style = element.style;
      style.left = `${edge === 'right' ? left + clientWidth : left}px`;
      style.top = `${edge === 'down' ? top + clientHeight : edge === 'up' ? top + covered : top}px`;
      if (axis === 'y') style.width = `${clientWidth}px`;
      else style.height = `${clientHeight}px`;
    }
  }

  function update() {
    frame = 0;
    if (released) return;
    place(measure());
  }

  function schedule() {
    if (!frame && !released) frame = view.requestAnimationFrame(update);
  }

  // Observes the frame, its coordinate space and the content that sets the scroll range.
  function refresh() {
    if (released) return;
    sizes.disconnect();
    sizes.observe(scroller);
    if (host) sizes.observe(host);
    for (const element of content()) sizes.observe(element);
    schedule();
  }

  scroller.addEventListener('scroll', schedule, { passive: true, signal: events.signal });
  refresh();

  return {
    refresh,
    measure: () => (released ? null : measure()),
    place(measured) {
      if (!released) place(measured);
    },
    release() {
      if (released) return;
      released = true;
      sizes.disconnect();
      events.abort();
      if (frame) view.cancelAnimationFrame(frame);
      frame = 0;
      for (const release of releases) release();
      for (const element of hints.values()) element.remove();
      hints.clear();
      scroller.removeAttribute(MARK);
    },
  };
}

const scrolls = (value) => value === 'auto' || value === 'scroll';

/**
 * Gives hints to every region that scrolls inside `root`: a table, a list of
 * fields, a palette list. Regions are found by their computed overflow, so a
 * view needs no registration. Native fields keep their own scrolling, and a
 * region that already has hints is left alone.
 *
 * The first look reads the whole of `root`. After that only what was added is
 * read, at most once per frame, and rows drawn inside a region already known
 * are not read at all.
 *
 * A region can move without changing its size, when something around it
 * grows, shrinks, appears or goes: a list that opens under a field, a section
 * that is hidden. The elements beside each region and beside each of its
 * ancestors up to `root` are watched for size, and a change places the hints
 * of every region again in the frame of the change, before it is painted: all
 * regions are read first, then all hints are written.
 *
 * @public
 * @param {Element} root - Usually the element that scrolls: the layer of the hints is appended to it and scrolls with it.
 * @param {{ label?: ScrollHintOptions['label'], tooltips?: ScrollHintOptions['tooltips'] }} [options]
 * @returns {{ refresh(): void, release(): void, readonly scans: number }} `refresh` looks at the whole of `root` again. `scans` counts the looks, for tests.
 */
export function attachInnerScrollHints(root, { label = null, tooltips = null } = {}) {
  const doc = root.ownerDocument;
  const view = doc.defaultView;
  const layer = doc.createElement('div');
  layer.className = 'helios-scroll-hints-layer';
  const mounted = new Map();
  const added = new Set();
  let frame = 0;
  let all = true;
  let scans = 0;
  let released = false;

  adoptSheets(root.getRootNode(), [scrollHintStyles]);

  function look(element) {
    if (mounted.has(element) || element.hasAttribute(MARK) || layer.contains(element) || element.matches('textarea, select, input')) return;
    const style = view.getComputedStyle(element);
    const axes = [scrolls(style.overflowY) && 'y', scrolls(style.overflowX) && 'x'].filter(Boolean);
    if (axes.length) mounted.set(element, createHints(element, { host: layer, axes, label, tooltips }));
  }

  // The hints of every region, placed now. The observer calls this after the page is laid out and before it is
  // painted, so a region that moved is never painted with its hints where it was.
  function placeAll() {
    if (released) return;
    const measured = [];
    for (const hints of mounted.values()) measured.push([hints, hints.measure()]);
    for (const [hints, state] of measured) hints.place(state);
  }

  // What moves a region: the size of an element beside it, or beside one of its ancestors up to the root. The layer
  // of the hints lies after the content, so what follows a region counts as much as what precedes it.
  const shifts = new view.ResizeObserver(placeAll);
  function watchShifts() {
    shifts.disconnect();
    if (!mounted.size) return;
    shifts.observe(root);
    for (const scroller of mounted.keys()) {
      for (let at = scroller; at && at !== root; at = at.parentElement) {
        for (const beside of at.parentElement?.children ?? []) {
          if (beside !== layer) shifts.observe(beside);
        }
      }
    }
  }

  function scan() {
    frame = 0;
    if (released) return;
    scans += 1;
    for (const [scroller, hints] of mounted) {
      if (root.contains(scroller)) continue;
      hints.release();
      mounted.delete(scroller);
    }
    if (layer.parentNode !== root) root.append(layer);
    const roots = all ? [root] : [...added].filter((element) => root.contains(element));
    all = false;
    added.clear();
    for (const start of roots) {
      if (start !== root) look(start);
      for (const element of start.querySelectorAll('*')) look(element);
    }
    // A look follows a change of the elements: what lies beside each region is listed again. Each element that is
    // watched reports once, which places the hints in this frame.
    watchShifts();
  }

  function schedule() {
    if (!frame && !released) frame = view.requestAnimationFrame(scan);
  }

  // Rows drawn inside a known region, and the hints themselves, add no region.
  function outside(node) {
    for (let at = node; at && at !== root; at = at.parentNode) {
      if (at === layer || mounted.has(at)) return false;
    }
    return true;
  }

  const changes = new view.MutationObserver((records) => {
    let found = false;
    for (const record of records) {
      if (!outside(record.target)) continue;
      // A removed region is let go at the next look.
      if (record.removedNodes.length) found = true;
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1 || node === layer) continue;
        added.add(node);
        found = true;
      }
    }
    if (found) schedule();
  });
  changes.observe(root, { childList: true, subtree: true });
  // A disclosure can toggle without changing the size of a constrained parent.
  root.addEventListener('toggle', placeAll, true);
  schedule();

  return {
    get scans() { return scans; },
    refresh() {
      all = true;
      schedule();
    },
    release() {
      if (released) return;
      released = true;
      root.removeEventListener('toggle', placeAll, true);
      changes.disconnect();
      shifts.disconnect();
      if (frame) view.cancelAnimationFrame(frame);
      for (const hints of mounted.values()) hints.release();
      mounted.clear();
      layer.remove();
    },
  };
}
