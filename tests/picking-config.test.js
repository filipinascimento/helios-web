import test from 'node:test';
import assert from 'node:assert/strict';
import { EVENTS, Helios } from '../src/index.js';

function createPickingHarness() {
  const calls = {
    attach: 0,
    detach: 0,
    reset: [],
    configure: [],
    render: 0,
    trackerEnable: [],
    trackerResize: [],
  };
  const helios = Object.create(Helios.prototype);
  helios._picking = {
    node: { enabled: false, hoverEnabled: true },
    edge: { enabled: false, hoverEnabled: true },
    options: {
      resolutionScale: 0.5,
      trackDepth: false,
      maxFps: 30,
      clickRequiresStationary: true,
      clickMoveTolerancePx: 4,
      suppressClickAfterWheelMs: 200,
    },
    hover: { kind: null, index: -1, depth: null },
    pointer: { x: 0, y: 0, clientX: 0, clientY: 0, inside: false },
    suppressHover: false,
    cameraIdleTimer: null,
    hoverThrottleTimer: null,
    gesture: {
      active: false,
      moved: false,
      cameraMoved: false,
      wheelZoomed: false,
      lastWheelAt: -Infinity,
      lastCameraMoveAt: -Infinity,
      lastTouchAt: -Infinity,
      lastTapAt: -Infinity,
      lastTapClientX: 0,
      lastTapClientY: 0,
      suppressNativeClickUntil: -Infinity,
      pointers: new Map(),
    },
    _raf: null,
    _inFlight: false,
    _rerun: false,
    _lastPickTime: -Infinity,
    _hoverRequestVersion: 0,
  };
  helios.renderer = { canvas: null };
  helios.ready = { then() {} };
  helios.size = { width: 100, height: 80 };
  helios.attributeUpdateOptions = { autoUpdate: false, maxFps: null, frameSkip: null };
  helios.indexPickingTracker = {
    enable(nodeAttr, edgeAttr, options) {
      calls.trackerEnable.push({ nodeAttr, edgeAttr, options });
    },
    resize(size) {
      calls.trackerResize.push(size);
    },
  };
  helios.scheduler = {
    configureAttributeUpdates(options) {
      calls.configure.push(options);
    },
    requestRender() {
      calls.render += 1;
    },
  };
  helios._attachPickingListeners = () => {
    calls.attach += 1;
  };
  helios._detachPickingListeners = () => {
    calls.detach += 1;
  };
  helios._resetHover = (reason) => {
    calls.reset.push(reason);
    helios._picking.hover = { kind: null, index: -1, depth: null };
  };
  helios._ensureIndexPickingTargets = async () => {};
  helios.emit = (...args) => {
    calls.emit ??= [];
    calls.emit.push(args);
  };
  return { helios, calls };
}

test('enableNodePicking can specialize node picking down to click-only tracking', () => {
  const { helios, calls } = createPickingHarness();

  Helios.prototype.enableNodePicking.call(helios, {
    resolutionScale: 0.25,
    maxFps: 60,
    hoverEnabled: false,
  });

  assert.equal(helios._picking.node.enabled, true);
  assert.equal(helios._picking.node.hoverEnabled, false);
  assert.deepEqual(calls.trackerEnable, [{
    nodeAttr: '$index',
    edgeAttr: null,
    options: {
      resolutionScale: 0.25,
      trackDepth: false,
      autoRender: true,
    },
  }]);
  assert.deepEqual(calls.trackerResize, [{ width: 100, height: 80 }]);
  assert.deepEqual(calls.configure.at(-1), { autoUpdate: false });
  assert.deepEqual(calls.reset, ['config']);
  assert.equal(calls.render, 1);
});

test('hover hit resolution ignores click-only node picking and keeps edge hover active', () => {
  const { helios } = createPickingHarness();
  helios._picking.node.enabled = true;
  helios._picking.node.hoverEnabled = false;
  helios._picking.edge.enabled = true;
  helios._picking.edge.hoverEnabled = true;

  const hit = Helios.prototype._resolveHoverHit.call(helios, {
    node: 12,
    edge: 7,
    nodeDepth: 0.1,
    edgeDepth: 0.4,
  });

  assert.deepEqual(hit, { kind: 'edge', index: 7, depth: 0.4 });
});

test('hover transitions expose stable combined and split event names', () => {
  assert.equal(EVENTS.NODE_HOVER, 'node:hover');
  assert.equal(EVENTS.NODE_HOVER_IN, 'node:hover:in');
  assert.equal(EVENTS.NODE_HOVER_OUT, 'node:hover:out');
  assert.equal(EVENTS.EDGE_HOVER, 'edge:hover');
  assert.equal(EVENTS.EDGE_HOVER_IN, 'edge:hover:in');
  assert.equal(EVENTS.EDGE_HOVER_OUT, 'edge:hover:out');
});

test('hover picking emits combined and split transition events for nodes and edges', async () => {
  const { helios, calls } = createPickingHarness();
  helios._picking.node.enabled = true;
  helios._picking.edge.enabled = true;
  helios._picking.options.maxFps = 0;
  helios._picking.pointer = { x: 40, y: 30, clientX: 42, clientY: 32, inside: true };
  const hits = [
    { node: 7, edge: -1, nodeDepth: 0.2, edgeDepth: null },
    { node: -1, edge: 3, nodeDepth: null, edgeDepth: 0.4 },
  ];
  helios.indexPickingTracker = {
    async pick() {
      return hits.shift();
    },
  };

  await Helios.prototype._runHoverPick.call(helios);
  await Helios.prototype._runHoverPick.call(helios);

  assert.deepEqual(calls.emit.map(([type]) => type), [
    EVENTS.NODE_HOVER,
    EVENTS.NODE_HOVER_IN,
    EVENTS.NODE_HOVER,
    EVENTS.NODE_HOVER_OUT,
    EVENTS.EDGE_HOVER,
    EVENTS.EDGE_HOVER_IN,
  ]);
  assert.deepEqual(calls.emit.map(([, detail]) => [detail.state, detail.index]), [
    ['in', 7],
    ['in', 7],
    ['out', 7],
    ['out', 7],
    ['in', 3],
    ['in', 3],
  ]);
});

test('hover reset emits the matching split out event with the reset reason', () => {
  const { helios, calls } = createPickingHarness();
  helios._picking.hover = { kind: 'node', index: 5, depth: 0.25 };
  helios._picking.pointer = { x: 10, y: 11, clientX: 12, clientY: 13, inside: false };

  Helios.prototype._resetHover.call(helios, 'outside');

  assert.deepEqual(calls.emit.map(([type]) => type), [
    EVENTS.NODE_HOVER,
    EVENTS.NODE_HOVER_OUT,
  ]);
  assert.deepEqual(calls.emit.map(([, detail]) => detail), [
    {
      index: 5,
      depth: 0.25,
      reason: 'outside',
      x: 10,
      y: 11,
      clientX: 12,
      clientY: 13,
      state: 'out',
    },
    {
      index: 5,
      depth: 0.25,
      reason: 'outside',
      x: 10,
      y: 11,
      clientX: 12,
      clientY: 13,
      state: 'out',
    },
  ]);
});

test('passive camera motion keeps hover live and schedules a capped repick', () => {
  const { helios, calls } = createPickingHarness();
  helios._picking.node.enabled = true;
  helios._picking.pointer = { x: 40, y: 30, clientX: 40, clientY: 30, inside: true };
  helios._picking.hover = { kind: 'node', index: 5, depth: 0.2 };
  helios.renderer.camera = {
    mode: '3d',
    projection: 'perspective',
    zoom: 1,
    distance: 2,
    viewport: { width: 100, height: 80 },
  };
  let frameCallback = null;
  let hoverPicks = 0;
  let idlePicks = 0;
  helios._scheduleFrame = (callback) => {
    frameCallback = callback;
    return 17;
  };
  helios._scheduleHoverPick = () => { hoverPicks += 1; };
  helios._scheduleCameraIdleHoverPick = () => { idlePicks += 1; };

  Helios.prototype._scheduleCameraMove.call(helios, { origin: 'auto-fit' });
  assert.equal(typeof frameCallback, 'function');
  frameCallback(100);

  assert.equal(helios._picking.suppressHover, false);
  assert.deepEqual(helios._picking.hover, { kind: 'node', index: 5, depth: 0.2 });
  assert.deepEqual(calls.reset, []);
  assert.equal(hoverPicks, 1);
  assert.equal(idlePicks, 0);
});

test('a coalesced camera event after drag release cannot unlock suppressed hover', () => {
  const { helios, calls } = createPickingHarness();
  helios._picking.node.enabled = true;
  helios._picking.pointer = { x: 40, y: 30, clientX: 40, clientY: 30, inside: true };
  helios._picking.suppressHover = true;
  helios.renderer.camera = {
    mode: '3d',
    projection: 'perspective',
    zoom: 1,
    distance: 2,
    viewport: { width: 100, height: 80 },
  };
  let frameCallback = null;
  let hoverPicks = 0;
  helios._scheduleFrame = (callback) => {
    frameCallback = callback;
    return 18;
  };
  helios._scheduleHoverPick = () => { hoverPicks += 1; };

  Helios.prototype._scheduleCameraMove.call(helios, { origin: 'pointer' });
  frameCallback(100);

  assert.equal(helios._picking.suppressHover, true);
  assert.equal(hoverPicks, 0);
  assert.deepEqual(calls.reset, []);
});

test('drag release resumes hover after the gesture settles without another pointer move', async () => {
  const { helios, calls } = createPickingHarness();
  helios._picking.node.enabled = true;
  helios._getInteractionCanvas = () => ({
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 100, height: 80 };
    },
  });
  let resume;
  helios._scheduleTimeout = callback => { resume = callback; return 1; };
  let hoverPicks = 0;
  helios._scheduleHoverPick = () => { hoverPicks += 1; };
  helios._clearScheduledTimeout = () => {};

  Helios.prototype._handlePointerDown.call(helios, {
    pointerId: 4,
    pointerType: 'mouse',
    clientX: 10,
    clientY: 10,
  });
  Helios.prototype._handlePointerMove.call(helios, {
    pointerId: 4,
    pointerType: 'mouse',
    clientX: 40,
    clientY: 20,
    buttons: 1,
  });
  await Helios.prototype._handlePointerUp.call(helios, {
    type: 'pointerup',
    pointerId: 4,
    pointerType: 'mouse',
  });

  assert.equal(helios._picking.suppressHover, true);
  assert.equal(hoverPicks, 0);
  assert.deepEqual(calls.reset, ['camera']);

  resume();
  assert.equal(helios._picking.suppressHover, false);
  assert.equal(hoverPicks, 1);
});

test('ordinary motion delivers the sampled hit and coalesces moves to the latest point', async () => {
  const { helios, calls } = createPickingHarness();
  helios._picking.node.enabled = true;
  helios._picking.options.maxFps = 0;
  helios._getInteractionCanvas = () => ({
    getBoundingClientRect: () => ({ left: 10, top: 0, width: 100, height: 80 }),
  });
  const move = clientX => helios._handlePointerMove({ pointerId: 1, clientX, clientY: 10, buttons: 0 });
  const frames = [];
  helios._scheduleFrame = callback => { frames.push(callback); return frames.length; };
  let finishTargets, finishRead;
  helios._ensureIndexPickingTargets = () => new Promise(resolve => { finishTargets = resolve; });
  const samples = [];
  helios.indexPickingTracker.pick = (x, y) => {
    samples.push([x, y]);
    return new Promise(resolve => { finishRead = resolve; });
  };

  move(20);
  frames.shift()();
  move(30); // Target preparation is pending; sample this newer point.
  finishTargets();
  await new Promise(setImmediate);
  assert.deepEqual(samples, [[20, 10]]);
  move(40);
  move(50);
  frames.shift()(); // The first pixel read is still in flight.
  assert.equal(samples.length, 1);
  finishRead({ node: 7, edge: -1 });
  await new Promise(setImmediate);
  assert.equal(helios._picking.hover.index, 7);
  assert.equal(frames.length, 1);

  frames.shift()();
  finishTargets();
  await new Promise(setImmediate);
  assert.deepEqual(samples, [[20, 10], [40, 10]]);
  finishRead({ node: 9, edge: -1 });
  await new Promise(setImmediate);
  const entered = calls.emit.filter(([type]) => type === EVENTS.NODE_HOVER_IN);
  assert.deepEqual(entered.map(([, hit]) => [hit.index, hit.x, hit.clientX]), [[7, 20, 30], [9, 40, 50]]);
  assert.equal(helios._picking.hover.index, 9);
  assert.equal(frames.length, 0);
});

test('an in-flight hover pick cannot resurrect a label after pointer leave', async () => {
  const { helios, calls } = createPickingHarness();
  helios._picking.node.enabled = true;
  helios._picking.options.maxFps = 0;
  helios._picking.pointer = { x: 40, y: 30, clientX: 40, clientY: 30, inside: true };
  helios._resetHover = Helios.prototype._resetHover;
  let resolvePick;
  helios.indexPickingTracker = {
    pick() {
      return new Promise((resolve) => { resolvePick = resolve; });
    },
  };

  const pending = Helios.prototype._runHoverPick.call(helios);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(typeof resolvePick, 'function');

  Helios.prototype._handlePointerLeave.call(helios);
  resolvePick({ node: 7, edge: -1, nodeDepth: 0.2, edgeDepth: null });
  await pending;

  assert.deepEqual(helios._picking.hover, { kind: null, index: -1, depth: null });
  assert.equal(
    (calls.emit ?? []).some(([type, detail]) => type === 'node:hover' && detail?.state === 'in'),
    false,
  );
});

test('replacing the tracker invalidates an in-flight hover result and schedules a fresh pick', async () => {
  const { helios, calls } = createPickingHarness();
  helios._picking.node.enabled = true;
  helios._picking.options.maxFps = 0;
  helios._picking.pointer = { x: 40, y: 30, clientX: 40, clientY: 30, inside: true };
  let finish, reruns = 0;
  helios._scheduleHoverPick = () => { reruns++; };
  helios.indexPickingTracker = { _lastSignature: 'old',
    pick: () => new Promise((resolve) => { finish = resolve; }) };
  const pending = Helios.prototype._runHoverPick.call(helios);
  await new Promise(setImmediate);
  helios.indexPickingTracker = { _lastSignature: 'new' };
  finish({ node: 7, edge: -1, nodeDepth: 0.2 });
  await pending;
  assert.equal(reruns, 1);
  assert.deepEqual(helios._picking.hover, { kind: null, index: -1, depth: null });
  assert.equal((calls.emit ?? []).length, 0);
});

test('continuous layout tracking does not starve an unchanged hover request', async () => {
  const { helios, calls } = createPickingHarness();
  helios._picking.node.enabled = true;
  helios._picking.options.maxFps = 0;
  helios._picking.pointer = { x: 40, y: 30, clientX: 40, clientY: 30, inside: true };
  let finish, reruns = 0;
  helios._scheduleHoverPick = () => { reruns++; };
  helios.indexPickingTracker = { _lastSignature: 'layout-frame-1',
    pick: () => new Promise((resolve) => { finish = resolve; }) };
  const pending = Helios.prototype._runHoverPick.call(helios);
  await new Promise(setImmediate);
  helios.indexPickingTracker._lastSignature = 'layout-frame-2';
  finish({ node: 7, edge: -1, nodeDepth: 0.2 });
  await pending;
  assert.equal(reruns, 0);
  assert.equal(helios._picking.hover.index, 7);
  assert.equal(calls.emit.filter(([type]) => type === EVENTS.NODE_HOVER_IN).length, 1);
});

test('touch tap emits synthetic click and suppresses ghost native clicks', async () => {
  const { helios, calls } = createPickingHarness();
  helios._picking.node.enabled = true;
  helios._getInteractionCanvas = () => ({
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 100, height: 80 };
    },
  });
  helios.indexPickingTracker = {
    async pick() {
      return { node: 3, edge: -1, nodeDepth: 0.2, edgeDepth: null };
    },
  };

  Helios.prototype._handlePointerDown.call(helios, {
    pointerId: 1,
    pointerType: 'touch',
    clientX: 30,
    clientY: 20,
  });
  await Helios.prototype._handlePointerUp.call(helios, {
    type: 'pointerup',
    pointerId: 1,
    pointerType: 'touch',
    clientX: 30,
    clientY: 20,
    button: 0,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
  });

  const syntheticClickCount = calls.emit.filter(([type]) => type === 'node:click').length;
  assert.equal(syntheticClickCount, 1);

  await Helios.prototype._handlePointerClick.call(helios, {
    clientX: 30,
    clientY: 20,
    button: 0,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
  }, false, { synthetic: false });
  const afterGhostClick = calls.emit.filter(([type]) => type === 'node:click').length;
  assert.equal(afterGhostClick, 1);
});

test('touch drag marks picking gesture as moved for click suppression', () => {
  const { helios } = createPickingHarness();
  helios._getInteractionCanvas = () => ({
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 100, height: 80 };
    },
  });

  Helios.prototype._handlePointerDown.call(helios, {
    pointerId: 7,
    pointerType: 'touch',
    clientX: 10,
    clientY: 10,
  });
  Helios.prototype._handlePointerMove.call(helios, {
    pointerId: 7,
    pointerType: 'touch',
    clientX: 30,
    clientY: 10,
    buttons: 0,
  });

  assert.equal(helios._picking.gesture.moved, true);
  assert.equal(helios._picking.gesture.cameraMoved, true);
});

test('native double-click still emits graph events while previous camera motion is settling', async () => {
  const { helios, calls } = createPickingHarness();
  helios._picking.node.enabled = true;
  helios._getInteractionCanvas = () => ({
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 100, height: 80 };
    },
  });
  helios.indexPickingTracker = {
    async pick() {
      return { node: -1, edge: -1, nodeDepth: null, edgeDepth: null };
    },
  };
  helios._picking.gesture.cameraMoved = true;

  await Helios.prototype._handlePointerClick.call(helios, {
    clientX: 30,
    clientY: 20,
    button: 0,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
  }, false, { synthetic: false });
  assert.equal(calls.emit?.length ?? 0, 0);

  await Helios.prototype._handlePointerClick.call(helios, {
    clientX: 30,
    clientY: 20,
    button: 0,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
  }, true, { synthetic: false });
  const graphDoubleClicks = calls.emit.filter(([type]) => type === 'graph:dblclick');
  assert.equal(graphDoubleClicks.length, 1);
  assert.equal(graphDoubleClicks[0][1].kind, null);
});

test('second touch tap within the threshold emits synthetic double-click', async () => {
  const { helios, calls } = createPickingHarness();
  helios._picking.node.enabled = true;
  helios._getInteractionCanvas = () => ({
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 100, height: 80 };
    },
  });
  helios.indexPickingTracker = {
    async pick() {
      return { node: 5, edge: -1, nodeDepth: 0.1, edgeDepth: null };
    },
  };
  const tap = {
    type: 'pointerup',
    pointerId: 1,
    pointerType: 'touch',
    clientX: 44,
    clientY: 22,
    button: 0,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
  };

  Helios.prototype._handlePointerDown.call(helios, {
    pointerId: 1,
    pointerType: 'touch',
    clientX: 44,
    clientY: 22,
  });
  await Helios.prototype._handlePointerUp.call(helios, tap);
  Helios.prototype._handlePointerDown.call(helios, {
    pointerId: 1,
    pointerType: 'touch',
    clientX: 44,
    clientY: 22,
  });
  await Helios.prototype._handlePointerUp.call(helios, tap);

  const doubleClicks = calls.emit.filter(([type]) => type === 'node:dblclick').length;
  assert.equal(doubleClicks, 1);
});

test('target updates share one read with pointer moves and skip inactive hover', async () => {
  const { helios } = createPickingHarness();
  const picking = helios._picking;
  const frames = [];
  let preparations = 0;
  let samples = 0;
  helios._scheduleFrame = callback => { frames.push(callback); return frames.length; };
  helios._ensureIndexPickingTargets = async () => { preparations++; };
  helios.indexPickingTracker.pick = async () => { samples++; return { node: -1, edge: -1 }; };
  picking.options.maxFps = 0;
  picking.pointer.inside = true;
  helios._scheduleHoverPick(false); // No hover-enabled elements.
  picking.node.enabled = true;
  picking.pointer.inside = false;
  helios._scheduleHoverPick(false);
  assert.equal(frames.length, 0);

  picking.pointer.inside = true;
  helios._scheduleHoverPick(false);
  helios._scheduleHoverPick(false);
  assert.equal(frames.length, 1);
  frames.shift()();
  await new Promise(setImmediate);
  assert.deepEqual([preparations, samples], [0, 1]);

  helios._scheduleHoverPick(false);
  helios._scheduleHoverPick(); // A pointer event also needs a current target.
  helios._scheduleHoverPick(false);
  assert.equal(frames.length, 1);
  frames.shift()();
  await new Promise(setImmediate);
  assert.deepEqual([preparations, samples], [1, 2]);
  assert.equal(frames.length, 0);
});

test('wheel idle resumes once at rest and pointer leave cancels it', () => {
  const { helios } = createPickingHarness();
  const timers = new Map();
  let sequence = 0;
  let picks = 0;
  helios._scheduleTimeout = callback => { timers.set(++sequence, callback); return sequence; };
  helios._clearScheduledTimeout = id => timers.delete(id);
  helios._scheduleHoverPick = () => { picks++; };
  helios._picking.node.enabled = true;
  helios._picking.pointer.inside = true;
  helios._handleWheel();
  helios._handleWheel();
  assert.equal(timers.size, 1);
  const idle = timers.get(sequence);
  timers.delete(sequence);
  idle();
  assert.equal(picks, 1);
  assert.equal(helios._picking.suppressHover, false);
  helios._handleWheel();
  helios._handlePointerLeave();
  assert.equal(timers.size, 0);
  assert.equal(picks, 1);
});

test('retainInspectorPicking counts holds, releases each once, and names its event', () => {
  const { helios, calls } = createPickingHarness();
  let disposed = 0;
  helios._disposeInspectorTracker = () => { disposed += 1; };
  helios.indexPickingTracker = null;

  const first = Helios.prototype.retainInspectorPicking.call(helios);
  const second = Helios.prototype.retainInspectorPicking.call(helios);
  assert.equal(helios._inspectorPickingUsers, 2);
  assert.equal(calls.attach, 2);

  first();
  first();
  assert.equal(helios._inspectorPickingUsers, 1);
  assert.equal(calls.detach, 0);
  assert.equal(disposed, 0);

  second();
  second();
  assert.equal(helios._inspectorPickingUsers, 0);
  assert.equal(calls.detach, 1);
  assert.equal(disposed, 1);
  assert.equal(EVENTS.INSPECTOR_PICK, 'inspector:pick');
});
