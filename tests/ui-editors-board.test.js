// The pure parts of the mapping board (boardModel.js) and the cable drawing
// (MappingCords.js): docs/ui/spec/10_editors.md, sections 4 and 5.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BOARD_HEIGHT_MAX, BOARD_HEIGHT_MIN, attributeKind, cableEnd, channelColor, clampBoardHeight, clippedSide, connectorColors,
  edgeOffset, matchesQuery, mixedConnector, nearerEnd, rowStates,
} from '../src/ui/components/editors/boardModel.js';
import {
  CORD_SEGMENTS, CORD_SETTLE_STEPS, MappingCords, continuationPath, cordPath, cordSag, createMappingCords, relaxCord, restCurve,
  segmentLength,
} from '../src/ui/components/editors/MappingCords.js';

// --- a small stand-in for an SVG element and its window ----------------------

class FakeStyle {
  #props = new Map();
  setProperty(name, value) { this.#props.set(name, String(value)); }
  removeProperty(name) { this.#props.delete(name); }
  getPropertyValue(name) { return this.#props.get(name) ?? ''; }
}

class FakeElement {
  constructor(doc, tag) {
    this.ownerDocument = doc;
    this.tag = tag;
    this.children = [];
    this.parentNode = null;
    this.attributes = new Map();
    this.dataset = {};
    this.style = new FakeStyle();
    this.animations = [];
  }

  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  removeAttribute(name) { this.attributes.delete(name); }
  append(...nodes) {
    for (const node of nodes) {
      node.remove();
      node.parentNode = this;
      this.children.push(node);
    }
  }

  remove() {
    if (!this.parentNode) return;
    this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1);
    this.parentNode = null;
  }

  get isConnected() {
    let node = this;
    while (node.parentNode) node = node.parentNode;
    return node.root === true;
  }

  animate(frames, options) {
    const animation = { frames, options, onfinish: null, oncancel: null };
    this.animations.push(animation);
    return animation;
  }
}

function fakeWindow({ reduced = false } = {}) {
  const frames = new Map();
  let nextId = 1;
  let now = 0;
  const media = { matches: reduced, listeners: new Set() };
  const view = {
    performance: { now: () => now },
    requestAnimationFrame(callback) {
      const id = nextId++;
      frames.set(id, callback);
      view.requested += 1;
      return id;
    },
    cancelAnimationFrame(id) { frames.delete(id); },
    matchMedia: () => ({
      get matches() { return media.matches; },
      addEventListener: (type, handler) => media.listeners.add(handler),
      removeEventListener: (type, handler) => media.listeners.delete(handler),
    }),
    requested: 0,
    get pending() { return frames.size; },
    // Runs the frames that are due, `ms` later.
    tick(ms = 1000 / 60) {
      now += ms;
      const due = [...frames];
      frames.clear();
      for (const [, callback] of due) callback(now);
    },
    setReduced(value) {
      media.matches = value;
      for (const handler of [...media.listeners]) handler({ matches: value });
    },
    media,
  };
  const doc = { defaultView: view, createElementNS: (ns, tag) => new FakeElement(doc, tag) };
  const svg = new FakeElement(doc, 'svg');
  svg.root = true;
  return { view, svg };
}

const ends = (d) => {
  const numbers = d.match(/-?\d+(?:\.\d+)?/g).map(Number);
  return { start: numbers.slice(0, 2), end: numbers.slice(-2) };
};

const spec = (id, a, b, extra = {}) => ({ id, channel: id, rank: 0, a, b, color: 'var(--helios-ui-channel-size)', ...extra });

// --- boardModel --------------------------------------------------------------

test('attributeKind: text, number, category or vector, and a kind the host gives wins', () => {
  assert.equal(attributeKind({ type: 'String', dimension: 1 }), 'text');
  assert.equal(attributeKind({ type: 'Javascript', dimension: 1 }), 'text');
  assert.equal(attributeKind({ type: 'Category', dimension: 1 }), 'category');
  assert.equal(attributeKind({ type: 'MultiCategory', dimension: 1 }), 'category');
  assert.equal(attributeKind({ type: 'Float', dimension: 1 }), 'number');
  assert.equal(attributeKind({ type: 'Boolean', dimension: 1 }), 'number');
  assert.equal(attributeKind({ type: 'Float', dimension: 3 }), 'vector');
  assert.equal(attributeKind({ name: 'Zone', kind: 'category' }), 'category');
  assert.equal(attributeKind({ name: 'Zone', kind: 'nonsense', type: 'Integer' }), 'number');
});

test('matchesQuery: contains the text, without regard to case or the spaces around it', () => {
  assert.equal(matchesQuery('Degree', ''), true);
  assert.equal(matchesQuery('Degree', '  gre '), true);
  assert.equal(matchesQuery('Degree', 'GRE'), true);
  assert.equal(matchesQuery('Degree', 'score'), false);
});

test('edit-board-10/11: a line gives both connectors the colour of its channel; an attribute that feeds two has both', () => {
  const channels = [{ id: 'color', colorToken: '--helios-ui-channel-color' }, { id: 'size', colorToken: '--helios-ui-channel-size' }, { id: 'fill' }];
  const colors = connectorColors(channels, { color: 'Group', size: 'Group', fill: 'Score' });
  assert.equal(colors.channels.get('color'), 'var(--helios-ui-channel-color, var(--helios-mapping-board-cable))');
  assert.equal(colors.channels.get('fill'), 'var(--helios-mapping-board-cable)', 'a channel without a token takes the cable colour');
  assert.deepEqual(colors.attributes.get('Group'), [channelColor(channels[0]), channelColor(channels[1])]);
  assert.deepEqual(colors.attributes.get('Score'), [channelColor(channels[2])]);
  // A connection to an attribute without a row gives no colour, and a connector without a line has none.
  const hidden = connectorColors(channels, { color: 'Gone', size: null }, (name) => name !== 'Gone');
  assert.equal(hidden.channels.size, 0);
  assert.equal(hidden.attributes.size, 0);
  assert.equal(mixedConnector(['red', 'blue']), 'conic-gradient(red 0% 50%, blue 50% 100%)');
  assert.equal(mixedConnector(['a', 'b', 'c']).split(',').length, 3);
});

test('edit-board-08: a cable to a row scrolled out of view ends at the edge of its list, spread by rank', () => {
  const list = { top: 100, bottom: 200, left: 0, right: 150 };
  const options = { fromAttributes: true, gutter: 60, rank: 0, count: 6 };
  assert.deepEqual(cableEnd({ x: 140, y: 150 }, list, options), { x: 140, y: 150 });
  const above = cableEnd({ x: 140, y: 40 }, list, options);
  assert.equal(above.side, 'above');
  assert.equal(above.y, 101.5);
  assert.ok(above.x > list.right, 'it ends in the gutter');
  const below = cableEnd({ x: 140, y: 260 }, list, { ...options, rank: 3 });
  assert.equal(below.side, 'below');
  assert.equal(below.y, 198.5);
  assert.ok(below.x > above.x, 'a cable of a higher rank ends further into the gutter');
  const channelSide = cableEnd({ x: 300, y: 10 }, { ...list, left: 210, right: 360 }, { ...options, fromAttributes: false });
  assert.ok(channelSide.x < 210, 'from the visuals it ends left of the list');
  assert.equal(clippedSide(101, 100, 200), 'above');
  assert.equal(clippedSide(150, 100, 200), null);
  assert.equal(clippedSide(199, 100, 200), 'below');
  assert.ok(edgeOffset(60, 5, 6) < 60 * 0.4);
});

test('edit-board-18: with the lists stacked the end of a row out of view lies in the lane, to the right of its connector, for both lists', () => {
  // A list as wide as the board; the lane is what lies between the connector and the right edge of the list.
  const list = { top: 100, bottom: 200, left: 0, right: 229 };
  const options = { gutter: 34.5, rank: 0, count: 6, stacked: true };
  assert.deepEqual(cableEnd({ x: 194.5, y: 150 }, list, { ...options, fromAttributes: true }), { x: 194.5, y: 150 }, 'a row in view ends at its connector');
  for (const fromAttributes of [true, false]) {
    const above = cableEnd({ x: 194.5, y: 40 }, list, { ...options, fromAttributes });
    assert.equal(above.side, 'above');
    assert.equal(above.y, 101.5);
    assert.ok(above.x > 194.5 && above.x < list.right, 'it ends in the lane');
    const below = cableEnd({ x: 194.5, y: 260 }, list, { ...options, fromAttributes, rank: 3 });
    assert.equal(below.y, 198.5);
    assert.ok(below.x > above.x && below.x < list.right, 'a cable of a higher rank ends further into the lane');
  }
});

test('nearerEnd, clampBoardHeight, rowStates', () => {
  assert.equal(nearerEnd({ x: 10, y: 0 }, { x: 0, y: 0 }, { x: 100, y: 0 }), 'attribute');
  assert.equal(nearerEnd({ x: 90, y: 0 }, { x: 0, y: 0 }, { x: 100, y: 0 }), 'channel');
  assert.equal(clampBoardHeight(10), BOARD_HEIGHT_MIN);
  assert.equal(clampBoardHeight(9999), BOARD_HEIGHT_MAX);
  assert.equal(clampBoardHeight(200), 200);
  const can = (channel, attribute) => channel !== 'size' || attribute !== 'Group';
  const armedAttribute = rowStates({ attribute: 'Group' }, ['Group', 'Score'], ['color', 'size'], can);
  assert.deepEqual([...armedAttribute.channels], [['color', 'available'], ['size', 'incompatible']]);
  assert.equal(armedAttribute.attributes.size, 0);
  const armedChannel = rowStates({ channel: 'size' }, ['Group', 'Score'], ['color', 'size'], can);
  assert.deepEqual([...armedChannel.attributes], [['Group', 'incompatible'], ['Score', 'available']]);
  const none = rowStates({}, ['Group'], ['color'], can);
  assert.equal(none.attributes.size + none.channels.size, 0);
});

// --- MappingCords --------------------------------------------------------------

test('a cord at rest: a parabola with the sag of the mockup, pinned at both ends', () => {
  assert.equal(cordSag({ x: 0, y: 0 }, { x: 100, y: 0 }, 0), 15);
  assert.equal(cordSag({ x: 0, y: 0 }, { x: 300, y: 0 }, 2), 17, 'at most 17 pixels');
  assert.equal(cordSag({ x: 0, y: 0, side: 'below' }, { x: 100, y: 0, side: 'below' }, 0), -15, 'two ends below the lists hang upward');
  const points = restCurve({ x: 10, y: 20 }, { x: 110, y: 40 }, 15);
  assert.equal(points.length, CORD_SEGMENTS + 1);
  assert.deepEqual([points[0].x, points[0].y], [10, 20]);
  assert.deepEqual([points.at(-1).x, points.at(-1).y], [110, 40]);
  assert.ok(Math.abs(points[7].y - (30 + 15)) < 1e-9, 'the middle sags by 15');
  const length = segmentLength(points);
  const chain = { points: points.map((point) => ({ ...point })), length, gravity: 1 };
  for (let step = 0; step < 400; step += 1) relaxCord(chain);
  assert.deepEqual([chain.points[0].x, chain.points[0].y, chain.points.at(-1).x, chain.points.at(-1).y], [10, 20, 110, 40], 'the ends do not move');
  assert.ok(Math.abs(segmentLength(chain.points) - length) < 0.5, 'the segments keep their length');
});

test('edit-cords-06: a sideways cord, between stacked lists, rests and settles to the right of its two ends', () => {
  const a = { x: 200, y: 20 };
  const b = { x: 200, y: 220 };
  assert.equal(cordSag(a, b, 0, true), 10, '10 pixels for the first cord');
  assert.equal(cordSag(a, b, 2, true), 18, 'and 4 more for each rank');
  assert.equal(cordSag(a, b, 9, true), 30, 'at most 30 pixels');
  assert.equal(cordSag(a, { x: 200, y: 50 }, 3, true), 10, 'a short cord does not loop: 4 and a fifth of the vertical distance at most');
  assert.equal(cordSag({ ...a, side: 'below' }, { ...b, side: 'below' }, 0, true), 10, 'two ends below their lists hang to the right as well');
  const points = restCurve(a, b, 17, true);
  assert.equal(points.length, CORD_SEGMENTS + 1);
  assert.deepEqual([points[0].x, points[0].y, points.at(-1).x, points.at(-1).y], [200, 20, 200, 220]);
  assert.ok(Math.abs(points[7].x - 217) < 1e-9, 'the middle stands 17 to the right');
  assert.ok(Math.abs(points[7].y - 120) < 1e-9, 'and at the height of the middle');
  assert.ok(points.every((point) => point.x >= 200), 'no point is left of the ends');
  const length = segmentLength(points);
  const chain = { points: points.map((point) => ({ ...point })), length, gravity: 1, sideways: true };
  for (let step = 0; step < 400; step += 1) relaxCord(chain);
  assert.deepEqual([chain.points[0].x, chain.points[0].y, chain.points.at(-1).x, chain.points.at(-1).y], [200, 20, 200, 220], 'the ends do not move');
  assert.ok(Math.abs(segmentLength(chain.points) - length) < 0.5, 'the segments keep their length');
  assert.ok(chain.points.slice(1, -1).every((point) => point.x > 200), 'it hangs to the right');
  assert.ok(Math.abs(chain.points[7].y - 120) < 1, 'and does not drop');
  // The drawer: a spec with `sideways` is drawn with that rest curve, and a change of the flag alone draws it again.
  const { svg } = fakeWindow({ reduced: true });
  const cords = new MappingCords(svg);
  cords.update([{ ...spec('size', a, b), sideways: true }]);
  const strand = svg.children[0].children[1];
  assert.equal(strand.getAttribute('d'), cordPath(restCurve(a, b, 10, true)));
  cords.update([spec('size', a, b)]);
  assert.equal(strand.getAttribute('d'), cordPath(restCurve(a, b, cordSag(a, b, 0))));
  cords.dispose();
});

test('edit-cords-01: the path starts and ends exactly on the two ends', () => {
  const path = cordPath(restCurve({ x: 12.5, y: 7 }, { x: 140.25, y: 66 }, 9));
  assert.ok(path.startsWith('M12.50 7.00'));
  assert.ok(path.endsWith('140.25 66.00'));
  assert.equal(path.match(/Q/g).length, CORD_SEGMENTS - 1);
  assert.equal(continuationPath({ x: 10, y: 10 }), '');
  assert.equal(continuationPath({ x: 10, y: 10, side: 'above' }), 'M7.5 12.25 l2.5 -2.25 l2.5 2.25');
  assert.equal(continuationPath({ x: 10, y: 10, side: 'below' }), 'M7.5 7.75 l2.5 2.25 l2.5 -2.25');
});

test('MappingCords draws three paths that share one string, a mark and a plug', () => {
  const { view, svg } = fakeWindow();
  const cords = createMappingCords(svg);
  assert.ok(cords instanceof MappingCords);
  cords.update([spec('size', { x: 10, y: 10 }, { x: 120, y: 50, side: 'above' }), spec('loose', { x: 10, y: 30 }, { x: 90, y: 30 }, { channel: null, loose: true, tip: { x: 90, y: 30 }, color: null })]);
  assert.equal(svg.children.length, 2);
  const [group, loose] = svg.children;
  const [underlay, strand, hit, tails, plug] = group.children;
  assert.deepEqual(group.children.map((child) => child.getAttribute('class')), [
    'helios-mapping-board__cable-underlay', 'helios-mapping-board__cable-strand', 'helios-mapping-board__cable-hit',
    'helios-mapping-board__cable-continuation', 'helios-mapping-board__cable-plug',
  ]);
  assert.equal(underlay.getAttribute('d'), strand.getAttribute('d'));
  assert.equal(hit.getAttribute('d'), strand.getAttribute('d'));
  const { start, end } = ends(strand.getAttribute('d'));
  assert.deepEqual(start, [10, 10]);
  assert.deepEqual(end, [120, 50]);
  assert.notEqual(tails.getAttribute('d'), '', 'the clipped end has a mark');
  assert.equal(plug.style.display, 'none');
  assert.equal(group.dataset.channel, 'size');
  assert.equal(group.dataset.targetEdge, 'above');
  assert.equal(group.style.getPropertyValue('--helios-ui-cable-color'), 'var(--helios-ui-channel-size)');
  assert.equal(loose.dataset.loose, 'true');
  assert.equal(loose.children[4].style.display, '');
  assert.equal(loose.children[4].getAttribute('cx'), '90');
  assert.equal(loose.style.getPropertyValue('--helios-ui-cable-color'), '', 'a cord without a colour inherits it');
  assert.ok(view.pending > 0, 'a new cord settles');
  cords.update([spec('size', { x: 10, y: 10 }, { x: 120, y: 50, side: 'above' })]);
  assert.equal(svg.children.length, 1, 'a cord no longer given is removed');
  cords.dispose();
});

test('edit-cords-02: the animation runs a second and a half after a change, then no frame is pending', () => {
  const { view, svg } = fakeWindow();
  const cords = new MappingCords(svg);
  cords.update([spec('size', { x: 0, y: 0 }, { x: 100, y: 20 })]);
  assert.equal(cords.animating, true);
  const strand = svg.children[0].children[1];
  const first = strand.getAttribute('d');
  let frames = 0;
  while (view.pending && frames < 1000) {
    view.tick(1000 / 60);
    frames += 1;
  }
  assert.equal(view.pending, 0);
  assert.equal(cords.animating, false);
  // 180 steps at 120 per second take 90 frames at 60 frames per second.
  assert.ok(frames >= CORD_SETTLE_STEPS / 2 && frames <= CORD_SETTLE_STEPS / 2 + 2, `${frames} frames`);
  const { start, end } = ends(strand.getAttribute('d'));
  assert.deepEqual([start, end], [[0, 0], [100, 20]], 'the ends stay on the connectors while it settles');
  assert.ok(first.startsWith('M0.00 0.00'));
  // The same ends again start nothing.
  const requested = view.requested;
  cords.update([spec('size', { x: 0, y: 0 }, { x: 100, y: 20 })]);
  assert.equal(view.requested, requested);
  // A moved end does.
  cords.update([spec('size', { x: 0, y: 5 }, { x: 100, y: 20 })]);
  assert.equal(view.pending, 1);
  cords.dispose();
  assert.equal(view.pending, 0);
});

test('edit-cords-03: with reduced motion cords are drawn at rest and never animate', () => {
  const { view, svg } = fakeWindow({ reduced: true });
  const cords = new MappingCords(svg);
  cords.update([spec('size', { x: 0, y: 0 }, { x: 100, y: 20 })]);
  assert.equal(view.requested, 0);
  const strand = svg.children[0].children[1];
  assert.equal(strand.getAttribute('d'), cordPath(restCurve({ x: 0, y: 0 }, { x: 100, y: 20 }, cordSag({ x: 0, y: 0 }, { x: 100, y: 20 }, 0))));
  cords.retract('size', true);
  assert.equal(svg.children.length, 0, 'a retracted cord is removed at once');
  cords.dispose();
});

test('the motion setting is followed while the cords exist', () => {
  const { view, svg } = fakeWindow();
  const cords = new MappingCords(svg);
  cords.update([spec('size', { x: 0, y: 0 }, { x: 100, y: 20 })]);
  view.tick(30);
  view.setReduced(true);
  assert.equal(view.pending, 0, 'reduced motion stops the animation');
  const strand = svg.children[0].children[1];
  assert.equal(strand.getAttribute('d'), cordPath(restCurve({ x: 0, y: 0 }, { x: 100, y: 20 }, 15)), 'and draws the cord at rest');
  cords.dispose();
});

test('retract: a removed cord shrinks toward the end that stayed, then leaves', () => {
  const { svg } = fakeWindow();
  const cords = new MappingCords(svg);
  cords.update([spec('size', { x: 0, y: 0 }, { x: 100, y: 20 })]);
  const group = svg.children[0];
  cords.retract('size', false);
  assert.deepEqual(cords.ids, []);
  assert.equal(group.animations.length, 1);
  assert.equal(group.animations[0].options.duration, 145);
  assert.equal(group.style.transformOrigin, '100px 20px', 'toward the channel end');
  assert.equal(group.style.pointerEvents, 'none');
  assert.equal(svg.children.length, 1, 'it is still drawn while it shrinks');
  group.animations[0].onfinish();
  assert.equal(svg.children.length, 0);
  cords.retract('nothing', true);
  cords.dispose();
});

test('edit-cords-05: dispose removes every group and the media query listener', () => {
  const { view, svg } = fakeWindow();
  const cords = new MappingCords(svg);
  assert.equal(view.media.listeners.size, 1);
  cords.update([spec('a', { x: 0, y: 0 }, { x: 50, y: 5 }), spec('b', { x: 0, y: 10 }, { x: 50, y: 15 })]);
  assert.equal(svg.children.length, 2);
  cords.dispose();
  assert.equal(svg.children.length, 0);
  assert.equal(view.media.listeners.size, 0);
  assert.equal(view.pending, 0);
});
