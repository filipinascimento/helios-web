/**
 * Dragging a panel by its header: it lifts into a window that follows the
 * pointer, and is dropped as a window or into the dock the guide shows.
 *
 * Specification: docs/ui/spec/07_docks_and_arrangement.md, section 7.
 */
import { createElement } from '../../core/HeliosElement.js';
import { contextOf } from '../../core/context.js';
import { dragSession } from '../../core/pointer.js';
import { HeliosDockGuide } from './HeliosDockGuide.js';

/**
 * How far the pointer carries a panel past the place where it stops before
 * the panel docks at that side, in pixels. The docks above and below take a
 * firmer push than the side docks.
 */
export const DOCK_PUSH = Object.freeze({ left: 12, right: 12, top: 24, bottom: 24 });

/** How far the pointer moves before a press on a header becomes a drag, in pixels. */
export const DOCK_DRAG_THRESHOLD = 6;

// Where the pointer cannot leave the window, reaching its edge is the push.
const EDGE_REACH = 4;
// This near the left or the right edge of the canvas area, a panel docks there.
const SIDE_REACH = 80;
// The order the sides are asked in: a row before the side dock that shares its corner.
const SIDES = Object.freeze(['top', 'bottom', 'left', 'right']);
const PUSH_ORDER = Object.freeze(['left', 'right', 'top', 'bottom']);

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

/**
 * The drag of panels between the docks of a workspace. A `PanelPresenter`
 * with docks makes one; it is exported for a shell that presents panels in
 * another way.
 *
 * A press on the header of a panel that moved 6 pixels lifts the panel into
 * a window, which follows the pointer inside the workspace. While it moves a
 * `HeliosDockGuide` shows the docks and where the panel would go. The target
 * is, in this order: the side whose label is under the pointer; a dock with
 * panels under the pointer; the top or the bottom edge of the workspace
 * within 4 pixels; the left or the right edge of the canvas area within 80;
 * the side the panel is pushed past (`DOCK_PUSH`); else none, and the panel
 * floats. The release writes one change to the model. Escape, a cancelled
 * pointer, the window losing focus, or another change of the model put the
 * panel back where it was.
 *
 * Nothing is measured or written while no panel is dragged, and a step of a
 * drag is taken at most once per frame.
 *
 * @public
 * @example
 * const drag = new DockDrag({ host: workspace, presenter, area: frame.area, docks: frame.docks });
 * // ... later
 * drag.destroy();
 */
export class DockDrag {
  #host;
  #presenter;
  #area;
  #docks;
  #guideClass;
  #session = null;
  #dropping = false;
  #stopPointer = null;
  #stopModel = null;
  #events = new AbortController();

  /**
   * @param {object} options
   * @param {HTMLElement} options.host - The workspace element: presses arrive there, and a dragged panel stays inside it.
   * @param {object} options.presenter - What shows the panels: `model`, `panel(key)`, `panelToDrag(target)`, `lift(key, at)`, `rowBounds(row, height)` and `refresh()`, as `PanelPresenter` has them.
   * @param {HTMLElement} [options.area] - The canvas area: what is beside the navigation and between the rows. Default: `host`.
   * @param {{ left: HTMLElement, right: HTMLElement, top: HTMLElement, bottom: HTMLElement }} options.docks - The two side docks and the two rows.
   * @param {Function} [options.guideClass] - The class of the guide. Default: `HeliosDockGuide`.
   */
  constructor({ host, presenter, area = host, docks, guideClass = HeliosDockGuide }) {
    this.#host = host;
    this.#presenter = presenter;
    this.#area = area;
    this.#docks = docks;
    this.#guideClass = guideClass;
    this.#arm();
    // A window of a panel is moved here, so that it can be dropped into a dock.
    host.addEventListener('helios-window-move-start', (event) => {
      const panel = event.target?.panel;
      if (panel && presenter.panel(panel.panelId) === panel) event.preventDefault();
    }, { signal: this.#events.signal });
    // The page follows the model: a change that is not the drop ends the drag.
    this.#stopModel = presenter.model.subscribe(() => {
      if (this.#session && !this.#dropping) this.cancel();
    });
  }

  /** Whether a panel is being dragged. @returns {boolean} */
  get active() {
    return this.#session !== null;
  }

  /** The guide of the drag in progress, or `null`. @returns {HeliosDockGuide | null} */
  get guide() {
    return this.#session?.guide ?? null;
  }

  /** Ends a drag in progress: the panel goes back where it was. */
  cancel() {
    if (!this.#session) return;
    this.#stopPointer?.();
    this.#arm();
  }

  /** Ends the helper, and a drag in progress. */
  destroy() {
    this.#stopModel?.();
    this.#stopModel = null;
    this.#events.abort();
  }

  #arm() {
    if (this.#events.signal.aborted) return;
    this.#stopPointer = dragSession(null, this.#host, {
      threshold: DOCK_DRAG_THRESHOLD,
      signal: this.#events.signal,
      start: (info) => this.#start(info),
      move: ({ x, y }) => this.#move(x, y),
      end: (info) => this.#end(info),
    });
  }

  #start({ x, y, event }) {
    const presenter = this.#presenter;
    const panel = presenter.panelToDrag(event.target);
    if (!panel) return false;
    const key = panel.panelId;
    const host = this.#host.getBoundingClientRect();
    // A panel that floats is moved with its window; a docked one leaves its dock at the place it has.
    const floating = panel.dock === 'float' && panel.parentElement ? panel.parentElement : panel;
    const box = floating.getBoundingClientRect();
    const handle = panel.headerElement ?? panel;
    const held = handle.getBoundingClientRect();
    const frame = presenter.lift(key, { x: Math.round(box.left - host.left), y: Math.round(box.top - host.top) });
    if (!frame) return false;
    const area = this.#area.getBoundingClientRect();
    const guide = createElement(this.#host.ownerDocument, this.#guideClass, { graphLeft: Math.round(area.left - host.left) });
    const mount = contextOf(this.#host, 'overlay').mount(guide, { layer: 'guide' });
    this.#session = {
      key,
      frame,
      guide,
      mount,
      area,
      // The point of the header that was pressed. Where the header lies in the window is measured at the
      // first step: a window that was just made takes its panel in after this task.
      handle,
      held: { x: x - held.left, y: y - held.top },
      header: 36,
      offset: null,
      // How far each edge of the panel lay outside when it was lifted: that is not a push.
      outside: { left: Infinity, right: Infinity, top: Infinity, bottom: Infinity },
      target: null,
      before: null,
      left: 0,
      top: 0,
    };
    return true;
  }

  // The side the pointer has carried the panel past the place where it stops, by more than the push of that side.
  #pushed(session, x, y, width, host) {
    const wanted = x - session.offset.x;
    const lifted = y - session.offset.y;
    const past = {
      left: session.area.left - wanted,
      right: wanted + width - host.right,
      top: host.top - lifted,
      bottom: lifted - (host.bottom - session.header),
    };
    let side = null;
    let beyond = 0;
    for (const name of PUSH_ORDER) {
      session.outside[name] = Math.min(session.outside[name], Math.max(0, past[name]));
      const over = past[name] - session.outside[name] - DOCK_PUSH[name];
      if (over >= beyond) {
        side = name;
        beyond = over;
      }
    }
    return side;
  }

  // The pointer keeps the point of the header it pressed, and stays inside the window when that is narrower than the dock was.
  #grip(session) {
    const lifted = session.frame.getBoundingClientRect();
    const inside = session.handle.getBoundingClientRect();
    session.header = Math.round(inside.bottom - lifted.top) || 36;
    session.offset = {
      x: Math.min(session.held.x + inside.left - lifted.left, lifted.width - 12),
      y: session.held.y + inside.top - lifted.top,
    };
  }

  #move(x, y) {
    const session = this.#session;
    if (!session) return;
    if (!session.offset) this.#grip(session);
    const { frame, guide, offset } = session;
    const docks = this.#docks;
    const host = this.#host.getBoundingClientRect();
    const width = frame.offsetWidth;
    // The window stays in the workspace: sideways all of it, downwards its header.
    session.left = Math.round(clamp(x - offset.x, host.left, host.right - width) - host.left);
    session.top = Math.round(clamp(y - offset.y, host.top, host.bottom - session.header) - host.top);
    frame.carry(session.left, session.top);

    const over = guide.sideAt(x, y) ?? SIDES.find((name) => {
      const box = docks[name].getBoundingClientRect();
      return box.width > 0 && x >= box.left - 6 && x <= box.right + 6 && y >= box.top - 6 && y <= box.bottom + 10;
    }) ?? null;
    const pushed = this.#pushed(session, x, y, width, host);
    let side = over;
    if (!side) {
      if (y >= host.bottom - EDGE_REACH) side = 'bottom';
      else if (y <= host.top + EDGE_REACH) side = 'top';
      else if (x < session.area.left + SIDE_REACH) side = 'left';
      else if (x > session.area.right - SIDE_REACH) side = 'right';
      else side = pushed;
    }
    session.target = side;
    session.before = null;
    for (const name of SIDES) docks[name].toggleAttribute('data-receiving', name === side);
    guide.target = side ?? '';
    if (!side) {
      guide.showPreview(null);
      guide.showHint(guide.labelOf(''), Math.min(host.width - 108, x - host.left + 14), clamp(y - host.top + 17, 4, host.height - 29));
      return;
    }

    // The panel goes before the first panel whose middle is after the pointer, else last.
    const dock = docks[side];
    const horizontal = side === 'top' || side === 'bottom';
    const panels = dock.panels;
    const boxes = panels.map((panel) => panel.getBoundingClientRect());
    const index = boxes.findIndex((box) => (horizontal ? x < box.left + box.width / 2 : y < box.top + box.height / 2));
    const next = index >= 0 ? boxes[index] : null;
    const last = boxes.at(-1) ?? null;
    session.before = index >= 0 ? panels[index].panelId : null;

    const model = this.#presenter.model;
    const dockBox = dock.getBoundingClientRect();
    const available = this.#area.getBoundingClientRect();
    const height = horizontal
      ? dockBox.height || Math.min(frame.scrollHeight, model.state.rowHeights[side] || host.height * 0.34, host.height * 0.5)
      : Math.min(frame.offsetHeight, available.height);
    const row = horizontal ? this.#presenter.rowBounds(side, height) : null;
    const own = model.panel(session.key)?.width ?? width;
    const size = horizontal ? row.width : Math.min(own, available.width * 0.42, host.width <= 1180 ? host.width * 0.29 : Infinity);
    // An empty dock shows the room the panel will take; a dock with panels the seam it is inserted at.
    let left;
    let top;
    if (horizontal) {
      left = next?.left ?? (last ? last.right - 4 : row.left);
      top = side === 'top' ? host.top : host.bottom - height;
    } else {
      left = last ? dockBox.left : (side === 'left' ? available.left : available.right - size);
      top = next?.top ?? (last ? Math.min(last.bottom, available.bottom - 4) : available.top);
    }
    guide.showPreview({
      left: left - host.left,
      top: top - host.top,
      width: horizontal && last ? 4 : (last?.width || size),
      height: !horizontal && last ? 4 : height,
    }, last ? 'bar' : 'panel');
    guide.showHint(
      guide.labelOf(side),
      clamp(left + 12, available.left + 4, available.right - 115) - host.left,
      clamp(top - host.top + 7, 4, host.height - 32),
    );
  }

  #end({ x, y, cancelled }) {
    // A drop is where the pointer was released, also when no frame came since.
    if (this.#session && !cancelled) this.#move(x, y);
    const session = this.#session;
    if (!session) return;
    this.#session = null;
    for (const name of SIDES) this.#docks[name].removeAttribute('data-receiving');
    session.mount.remove();
    const presenter = this.#presenter;
    let changed = false;
    if (!cancelled) {
      // One change of the model: the panel is in a dock, before a neighbour, or floats where it was dropped.
      this.#dropping = true;
      try {
        changed = session.target
          ? presenter.model.move(session.key, session.target, { before: session.before, pin: true })
          : presenter.model.move(session.key, 'float', { x: session.left, y: session.top, pin: true });
      } finally {
        this.#dropping = false;
      }
    }
    // Nothing changed: the page is brought back to the model, the panel to its dock and its place there.
    if (!changed) presenter.refresh();
    // The window is fitted to its space again, where the model has it. One that lost its panel closed.
    session.frame.release();
  }
}
