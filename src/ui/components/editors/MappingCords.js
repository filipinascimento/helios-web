/**
 * `MappingCords`: draws the cables of a mapping board into an SVG and lets
 * them hang as short cords that settle.
 *
 * Specification: docs/ui/spec/10_editors.md, section 5.
 *
 * Not an element. The board measures where the ends are, only when something
 * moved, and gives them to `update`; the cords then animate on their own for
 * a second and a half, writing path data and nothing else, and stop.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

/** How many segments a cord is made of. */
export const CORD_SEGMENTS = 14;

/** Integration steps per second. */
export const CORD_RATE = 120;

/** How many steps a change of an end runs: a second and a half. */
export const CORD_SETTLE_STEPS = 180;

/** How long a removed cord takes to shrink into the end that stayed, in milliseconds. */
export const CORD_RETRACT_MS = 145;

/** The class every part of a cord carries a suffix of. */
export const CORD_CLASS = 'helios-mapping-board__cable';

const DAMPING = 0.97;
const PASSES = 8;
const GRAVITY = 1600;

/**
 * @typedef {object} CordEnd
 * @property {number} x - In the coordinates of the SVG.
 * @property {number} y
 * @property {'above' | 'below' | null} [side] - Set when the end is clipped by the edge of its list: the row is scrolled out of view above or below.
 */

/**
 * @typedef {object} CordSpec
 * @property {string} id - The channel id, or `'loose'` for a cable being pulled.
 * @property {string | null} channel - The channel the cord belongs to; `null` for a loose cable.
 * @property {number} rank - The order among the cables, for the sag and the edge offset.
 * @property {CordEnd} a - The attribute end.
 * @property {CordEnd} b - The channel end.
 * @property {string | null} [color] - A CSS colour for the cord (it sets `--helios-ui-cable-color` on the cord); `null` inherits it.
 * @property {{ x: number, y: number } | null} [tip] - Where a loose end is: a plug is drawn there.
 * @property {boolean} [loose] - A cable being pulled.
 * @property {boolean} [sideways] - The lists of the board are stacked: the cord hangs to the right, into the lane beside the connectors, instead of down.
 */

/**
 * @typedef {{ x: number, y: number, oldX: number, oldY: number }} CordPoint
 */

/**
 * The sag of a cord at rest: `min(17, 5 + 0.1 × horizontal distance + 2 × rank)`
 * pixels, upward (negative) for a cord whose two ends are both below the lists.
 *
 * A cord between stacked lists hangs sideways, into the lane at the right of
 * the connectors: its sag is `min(30, 10 + 4 × rank, 4 + 0.2 × vertical distance)`
 * pixels to the right, so that the cords stand apart by their rank and a short
 * one does not loop.
 *
 * @public
 * @param {CordEnd} a - The attribute end.
 * @param {CordEnd} b - The channel end.
 * @param {number} [rank=0] - The order of the cord among the cables.
 * @param {boolean} [sideways=false] - The lists are stacked: the cord hangs to the right.
 * @returns {number} Pixels; positive hangs down, or to the right for a sideways cord.
 */
export function cordSag(a, b, rank = 0, sideways = false) {
  if (sideways) return Math.min(30, 10 + rank * 4, 4 + Math.abs(b.y - a.y) * 0.2);
  const gravity = a.side === 'below' && b.side === 'below' ? -1 : 1;
  return gravity * Math.min(17, 5 + Math.abs(b.x - a.x) * 0.1 + rank * 2);
}

/**
 * The rest shape of a cord: a parabola through both ends with the given sag.
 *
 * @public
 * @param {{ x: number, y: number }} a - The first end.
 * @param {{ x: number, y: number }} b - The last end.
 * @param {number} sag - The depth of the parabola at its middle, in pixels.
 * @param {boolean} [sideways=false] - The sag is along x (to the right when positive), not along y: a cord between stacked lists.
 * @returns {CordPoint[]} `CORD_SEGMENTS + 1` points, each at rest (`oldX`, `oldY` equal to `x`, `y`).
 */
export function restCurve(a, b, sag, sideways = false) {
  return Array.from({ length: CORD_SEGMENTS + 1 }, (_, index) => {
    const t = index / CORD_SEGMENTS;
    const bend = 4 * t * (1 - t) * sag;
    const x = a.x + (b.x - a.x) * t + (sideways ? bend : 0);
    const y = a.y + (b.y - a.y) * t + (sideways ? 0 : bend);
    return { x, y, oldX: x, oldY: y };
  });
}

/**
 * The length one segment keeps: the length of the rest curve divided by the
 * number of segments.
 *
 * @public
 * @param {CordPoint[]} points - A rest curve.
 * @returns {number} Pixels.
 */
export function segmentLength(points) {
  let total = 0;
  for (let index = 1; index < points.length; index += 1) total += Math.hypot(points[index].x - points[index - 1].x, points[index].y - points[index - 1].y);
  return total / (points.length - 1);
}

/**
 * One integration step of a cord: Verlet with damping and gravity for the
 * inner points, then passes of the length constraint that alternate
 * direction. The two ends do not move.
 *
 * @public
 * @param {{ points: CordPoint[], length: number, gravity: number, sideways?: boolean }} chain - The points (changed in place), the length of a segment, `1` or `-1`, and whether the pull is to the right (a cord between stacked lists) instead of down.
 */
export function relaxCord({ points, length, gravity, sideways = false }) {
  const segments = points.length - 1;
  const pull = (gravity * GRAVITY) / (CORD_RATE * CORD_RATE);
  for (let index = 1; index < segments; index += 1) {
    const point = points[index];
    const vx = (point.x - point.oldX) * DAMPING;
    const vy = (point.y - point.oldY) * DAMPING;
    point.oldX = point.x;
    point.oldY = point.y;
    point.x += vx + (sideways ? pull : 0);
    point.y += vy + (sideways ? 0 : pull);
  }
  for (let pass = 0; pass < PASSES; pass += 1) {
    for (let step = 0; step < segments; step += 1) {
      const index = pass % 2 ? segments - 1 - step : step;
      const a = points[index];
      const b = points[index + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const distance = Math.hypot(dx, dy) || 0.001;
      const factor = (1 - length / distance) * (index === 0 || index === segments - 1 ? 1 : 0.5);
      if (index > 0) {
        a.x += dx * factor;
        a.y += dy * factor;
      }
      if (index < segments - 1) {
        b.x -= dx * factor;
        b.y -= dy * factor;
      }
    }
  }
}

const xy = (x, y) => `${x.toFixed(2)} ${y.toFixed(2)}`;

/**
 * The path data of a cord: quadratic segments through the midpoints of its
 * points, starting and ending exactly on its first and last point.
 *
 * @public
 * @param {{ x: number, y: number }[]} points - At least three points.
 * @returns {string} SVG path data.
 */
export function cordPath(points) {
  const segments = points.length - 1;
  const end = points[segments];
  let path = `M${xy(points[0].x, points[0].y)}`;
  for (let index = 1; index < segments; index += 1) {
    const a = points[index];
    const b = points[index + 1];
    path += ` Q${xy(a.x, a.y)} ${index === segments - 1 ? xy(end.x, end.y) : xy((a.x + b.x) / 2, (a.y + b.y) / 2)}`;
  }
  return path;
}

/**
 * The continuation mark of an end clipped by the edge of its list: a small
 * chevron that points the way the row went.
 *
 * @public
 * @param {CordEnd} point - An end.
 * @returns {string} Path data, empty for an end that is not clipped.
 */
export function continuationPath(point) {
  if (!point?.side) return '';
  const dy = point.side === 'above' ? 2.25 : -2.25;
  return `M${point.x - 2.5} ${point.y + dy} l2.5 ${-dy} l2.5 ${dy}`;
}

/**
 * The cables of a mapping board. Each cord is a group of three paths that
 * share one path string (an underlay in the panel's colour, the strand in the
 * cord's colour, and a wide transparent path that takes the pointer), a
 * continuation mark and a plug for a loose end.
 *
 * With `prefers-reduced-motion: reduce` the cords are drawn at rest and
 * never animate, and a retracted cord is removed at once; the setting is
 * followed while the cords exist.
 *
 * Any object with `update(specs)`, `retract(id, fromSource)` and `dispose()`
 * can stand in for it on a board (`HeliosMappingBoard.cords`).
 *
 * @public
 * @example
 * const cords = new MappingCords(svg);
 * cords.update([{ id: 'size', channel: 'size', rank: 0, a: { x: 10, y: 20 }, b: { x: 90, y: 40 }, color: 'var(--helios-ui-channel-size)' }]);
 * cords.dispose();
 */
export class MappingCords {
  #svg;
  #view;
  #motion;
  #chains = new Map();
  #frame = 0;
  #last = 0;
  #accumulator = 0;
  #remaining = 0;
  #onMotion = () => this.#reduceMotion();

  /**
   * @param {SVGSVGElement} svg - Where the cords are drawn. Its document's window gives the animation frames and the motion setting.
   */
  constructor(svg) {
    this.#svg = svg;
    this.#view = svg.ownerDocument.defaultView;
    this.#motion = this.#view.matchMedia('(prefers-reduced-motion: reduce)');
    this.#motion.addEventListener('change', this.#onMotion);
  }

  /** Whether an animation frame is pending. @returns {boolean} */
  get animating() {
    return this.#frame !== 0;
  }

  /** The ids of the cords that are drawn. @returns {string[]} */
  get ids() {
    return [...this.#chains.keys()];
  }

  /**
   * Draws the cords of `specs`, keeping each cord of the same id, and removes
   * the others. A cord whose ends moved starts to settle.
   * @param {CordSpec[]} specs - Every cord that is to be drawn.
   */
  update(specs) {
    const kept = new Set();
    let changed = false;
    const reduced = this.#motion.matches;
    for (const spec of specs) {
      let chain = this.#chains.get(spec.id);
      if (!chain) {
        chain = this.#makeChain();
        this.#chains.set(spec.id, chain);
      }
      kept.add(spec.id);
      const { group } = chain;
      if (group.parentNode !== this.#svg) this.#svg.append(group);
      // Written only when it changes: a draw of a scrolling list repeats most of what the last one said.
      const said = `${Boolean(spec.loose)}|${spec.channel ?? ''}|${spec.a.side ?? ''}|${spec.b.side ?? ''}|${spec.color ?? ''}|${spec.tip ? 1 : 0}`;
      if (chain.said !== said) {
        chain.said = said;
        group.dataset.loose = String(Boolean(spec.loose));
        group.dataset.channel = spec.channel ?? '';
        group.dataset.sourceEdge = spec.a.side ?? '';
        group.dataset.targetEdge = spec.b.side ?? '';
        if (spec.color) group.style.setProperty('--helios-ui-cable-color', spec.color);
        else group.style.removeProperty('--helios-ui-cable-color');
        chain.plug.style.display = spec.tip ? '' : 'none';
      }
      if (spec.tip) {
        chain.plug.setAttribute('cx', String(spec.tip.x));
        chain.plug.setAttribute('cy', String(spec.tip.y));
      }
      const sideways = Boolean(spec.sideways);
      const key = [spec.a.x, spec.a.y, spec.b.x, spec.b.y, spec.a.side, spec.b.side, spec.rank, sideways].join();
      if (chain.key === key) continue;
      chain.key = key;
      changed = true;
      chain.sideways = sideways;
      chain.gravity = !sideways && spec.a.side === 'below' && spec.b.side === 'below' ? -1 : 1;
      const rest = restCurve(spec.a, spec.b, cordSag(spec.a, spec.b, spec.rank ?? 0, sideways), sideways);
      chain.length = segmentLength(rest);
      chain.rest = rest;
      if (!chain.points || reduced) {
        chain.points = rest.map((point) => ({ ...point }));
      } else {
        chain.points[0] = { ...rest[0] };
        chain.points[CORD_SEGMENTS] = { ...rest[CORD_SEGMENTS] };
      }
      chain.tails.setAttribute('d', continuationPath(spec.a) + continuationPath(spec.b));
      this.#draw(chain);
    }
    for (const [id, chain] of this.#chains) {
      if (kept.has(id)) continue;
      chain.group.remove();
      this.#chains.delete(id);
    }
    if (!this.#chains.size || reduced) {
      this.#stop();
      return;
    }
    if (changed) {
      this.#remaining = CORD_SETTLE_STEPS;
      if (!this.#frame) {
        this.#last = this.#view.performance.now();
        this.#accumulator = 0;
        this.#frame = this.#view.requestAnimationFrame((now) => this.#animate(now));
      }
    }
  }

  /**
   * Removes a cord: it shrinks to nothing toward the end that stayed. With
   * reduced motion it is removed at once.
   * @param {string} id - The cord's id.
   * @param {boolean} fromSource - `true` when the attribute end stayed, `false` when the channel end did.
   */
  retract(id, fromSource) {
    const chain = this.#chains.get(id);
    if (!chain) return;
    this.#chains.delete(id);
    const { group } = chain;
    if (this.#motion.matches) {
      group.remove();
      return;
    }
    const anchor = chain.points[fromSource ? 0 : CORD_SEGMENTS];
    delete group.dataset.loose;
    delete group.dataset.channel;
    group.style.pointerEvents = 'none';
    group.style.transformOrigin = `${anchor.x}px ${anchor.y}px`;
    const animation = group.animate([{ transform: 'scale(1)' }, { transform: 'scale(0)' }], { duration: CORD_RETRACT_MS, easing: 'ease-out', fill: 'forwards' });
    animation.onfinish = () => group.remove();
    animation.oncancel = () => group.remove();
  }

  /** Stops the animation, removes every cord and stops following the motion setting. */
  dispose() {
    this.#stop();
    this.#motion.removeEventListener('change', this.#onMotion);
    for (const chain of this.#chains.values()) chain.group.remove();
    this.#chains.clear();
  }

  #makeChain() {
    const doc = this.#svg.ownerDocument;
    const group = doc.createElementNS(SVG_NS, 'g');
    group.setAttribute('class', CORD_CLASS);
    const paths = ['underlay', 'strand', 'hit'].map((role) => {
      const path = doc.createElementNS(SVG_NS, 'path');
      path.setAttribute('class', `${CORD_CLASS}-${role}`);
      group.append(path);
      return path;
    });
    const tails = doc.createElementNS(SVG_NS, 'path');
    tails.setAttribute('class', `${CORD_CLASS}-continuation`);
    const plug = doc.createElementNS(SVG_NS, 'circle');
    plug.setAttribute('class', `${CORD_CLASS}-plug`);
    plug.setAttribute('r', '3.5');
    group.append(tails, plug);
    return { group, paths, tails, plug, key: null, points: null, rest: null, length: 0, gravity: 1, sideways: false };
  }

  #draw(chain) {
    const path = cordPath(chain.points);
    for (const element of chain.paths) element.setAttribute('d', path);
  }

  #stop() {
    if (this.#frame) this.#view.cancelAnimationFrame(this.#frame);
    this.#frame = 0;
    this.#remaining = 0;
    this.#accumulator = 0;
  }

  #animate(now) {
    this.#frame = 0;
    const first = this.#chains.values().next().value;
    if (!first || !first.group.isConnected) {
      this.#stop();
      return;
    }
    this.#accumulator += Math.min((now - this.#last) / 1000, 0.05);
    this.#last = now;
    while (this.#remaining && this.#accumulator >= 1 / CORD_RATE) {
      for (const chain of this.#chains.values()) relaxCord(chain);
      this.#accumulator -= 1 / CORD_RATE;
      this.#remaining -= 1;
    }
    for (const chain of this.#chains.values()) this.#draw(chain);
    if (this.#remaining) this.#frame = this.#view.requestAnimationFrame((time) => this.#animate(time));
  }

  #reduceMotion() {
    if (!this.#motion.matches) return;
    this.#stop();
    for (const chain of this.#chains.values()) {
      if (!chain.rest) continue;
      chain.points = chain.rest.map((point) => ({ ...point }));
      this.#draw(chain);
    }
  }
}

/**
 * Makes the cords of a board.
 *
 * @public
 * @param {SVGSVGElement} svg - Where the cords are drawn.
 * @returns {MappingCords} An object with `update(specs)`, `retract(id, fromSource)` and `dispose()`.
 */
export function createMappingCords(svg) {
  return new MappingCords(svg);
}
