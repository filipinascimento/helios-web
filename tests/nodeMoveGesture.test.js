import test from 'node:test';
import assert from 'node:assert/strict';
import { Camera } from '../src/rendering/Camera.js';
import { dragAxes, mountNodeMoveGesture } from '../src/editing/nodeMoveGesture.js';

for (const [mode, projection] of [['2d', 'orthographic'], ['3d', 'orthographic'], ['3d', 'perspective']]) {
  test('screen displacement preserves grab offset and plane depth in ' + mode + ' ' + projection, () => {
    const camera = new Camera(null, { mode, projection, zoom: 2, disableControls: true,
      viewport: { width: 800, height: 600 }, distance: 1500 });
    camera.rotation.set([0, Math.sin(0.32), 0, Math.cos(0.32)]);
    camera.setTarget([50, 0, -20]);
    const rect = { width: 520, height: 300 };
    const point = [112, 76, 535];
    const [right, down] = dragAxes(camera, rect, point);
    const project = position => {
      const m = camera.viewProjectionMatrix;
      const row = i => m[i] * position[0] + m[i + 4] * position[1] + m[i + 8] * position[2] + m[i + 12];
      return [rect.width * row(0) / row(3) / 2, -rect.height * row(1) / row(3) / 2, row(2) / row(3)];
    };
    const before = project(point);
    const after = project(point.map((v, i) => v + right[i] * -33 + down[i] * 27));
    for (const [i, expected] of [-33, 27, 0].entries()) {
      assert.ok(Math.abs(after[i] - before[i] - expected) < 0.001);
    }
  });
}

function fixture(t, options = {}) {
  const surface = Object.assign(new EventTarget(), {
    dataset: {}, style: {}, setPointerCapture() {}, hasPointerCapture() { return false; }, remove() {},
  });
  const win = Object.assign(new EventTarget(), {
    requestAnimationFrame: callback => setTimeout(callback, 0), cancelAnimationFrame: clearTimeout,
  });
  const doc = { defaultView: win, createElement: () => surface };
  const rect = { left: 10, top: 10, width: 400, height: 300 };
  const log = [];
  const held = { positions: [-10, -5, 0, 50, 0, 0],
    move: delta => log.push(['move', ...delta]), finish: pinned => log.push(['end', pinned]),
    cancel: () => log.push(['cancel']) };
  const helios = {
    layers: { viewport: { insertBefore() {}, ownerDocument: doc } }, size: rect,
    renderer: { camera: new Camera(null, { mode: '2d', zoom: 1, viewport: rect, disableControls: true }) },
    network: { hasNodeIndex: () => true },
    behaviors: { get: () => ({ state: { selectedNodes: new Set([4, 2]) } }) },
    _getInteractionCanvas: () => ({ getBoundingClientRect: () => rect }),
    _pickInspectorTarget: options.pick ?? (async () => ({ kind: 'node', index: 2 })),
    _beginNodeMove: async ids => { log.push(['begin', ...ids]); return options.begin ? options.begin(held) : held; },
  };
  const gesture = mountNodeMoveGesture(helios);
  const pointer = (type, x, y, alt = false) => surface.dispatchEvent(Object.assign(new Event(type), {
    pointerId: 1, isPrimary: true, pointerType: 'touch', button: 0, clientX: x, clientY: y, altKey: alt,
  }));
  t.after(() => gesture.destroy());
  return { pointer, gesture, log };
}
const settle = () => new Promise(resolve => setImmediate(resolve));

test('tap never acquires locks and a selected touch drag uses the grabbed node as anchor', async t => {
  const { pointer, log } = fixture(t);
  pointer('pointerdown', 35, 45);
  pointer('pointerup', 36, 46);
  await settle();
  assert.deepEqual(log, []);
  pointer('pointerdown', 35, 45);
  pointer('pointermove', 48, 58);
  pointer('pointerup', 55, 65, true);
  pointer('lostpointercapture', 55, 65);
  await settle();
  assert.deepEqual(log, [['begin', 2, 4], ['move', 20, -20, 0], ['end', true]]);
});

test('pointercancel restores the handle and prevents any late release', async t => {
  const { pointer, log } = fixture(t, { pick: async () => ({ kind: 'node', index: 9 }) });
  pointer('pointerdown', 20, 22);
  pointer('pointermove', 36, 24);
  await settle();
  pointer('pointercancel', 36, 24);
  pointer('pointerup', 45, 26);
  assert.deepEqual(log, [['begin', 9], ['move', 16, -2, 0], ['cancel']]);
});

test('an obsolete GPU pick cannot start a drag and a late handle gets cancelled', async t => {
  let resolvePick;
  const a = fixture(t, { pick: () => new Promise(resolve => { resolvePick = resolve; }) });
  a.pointer('pointerdown', 10, 10);
  a.pointer('pointermove', 50, 20);
  a.gesture.cancel();
  resolvePick({ kind: 'node', index: 2 });
  await settle();
  assert.deepEqual(a.log, []);

  let resolveHandle;
  const b = fixture(t, { begin: handle => new Promise(resolve => { resolveHandle = () => resolve(handle); }) });
  b.pointer('pointerdown', 10, 10);
  b.pointer('pointermove', 50, 20);
  await settle();
  b.gesture.cancel();
  resolveHandle();
  await settle();
  assert.deepEqual(b.log, [['begin', 2, 4], ['cancel']]);
});

test('an older readback cleans up its own handle without canceling the newer drag', async t => {
  let resolveOld;
  const events = [];
  let serial = 0;
  const { pointer } = fixture(t, { begin() {
    const id = ++serial;
    const handle = {
      positions: [0, 0, 0],
      move() { events.push('move' + id); },
      finish() { events.push('end' + id); },
      cancel() { events.push('cancel' + id); },
    };
    if (id === 1) return new Promise(resolve => { resolveOld = () => resolve(handle); });
    return handle;
  } });
  pointer('pointerdown', 10, 10);
  pointer('pointermove', 30, 10);
  await settle();
  pointer('pointercancel', 30, 10);
  pointer('pointerdown', 20, 20);
  pointer('pointermove', 40, 20);
  await settle();
  resolveOld();
  await settle();
  pointer('pointerup', 42, 20);
  assert.deepEqual(events, ['move2', 'cancel1', 'move2', 'end2']);
});
