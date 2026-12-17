import assert from 'node:assert/strict';
import test from 'node:test';
import { createControls, pick } from '../src/rendering/xr/controls.js';
import { snapshotGraph } from '../src/rendering/xr/snapshot.js';

const identity = () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
const graph = {
  node: [4, 9], edge: [7, 5], indices: [0, 1, 1, 0],
  vertices: [-0.5, 0, 0, 0.01, 0.5, 0, 0, 0.01],
};

test('XR picking uses graph transforms, node priority and stable edge IDs', () => {
  const model = identity();
  model[12] = 0.25;
  model[14] = -2;
  const aim = (x, y = 0) => pick(graph, model, 2, { origin: [x, y, 0], direction: [0, 0, -1] });
  assert.deepEqual(aim(-0.75), { kind: 'node', index: 0, distance: 2 });
  assert.deepEqual(aim(0), { kind: 'edge', index: 1, distance: 2 });
  assert.equal(aim(0, 0.2), null);
  assert.equal(aim(2), null);
  model[14] = 2;
  assert.equal(aim(0), null);
});

test('XR drag and two-hand scale suppress taps, stick zoom is bounded and cancellation releases input', () => {
  const session = new EventTarget();
  const source = () => ({ targetRaySpace: { matrix: identity() }, gamepad: { axes: [0, 0, 0, 0] } });
  const left = source(), right = source();
  session.inputSources = [left, right];
  const frame = { getPose: transform => ({ transform }) };
  const viewer = { transform: { matrix: identity() } };
  const controller = new AbortController();
  const hits = [];
  const controls = createControls(session, {}, { ...graph, toggle: hit => hits.push(hit) }, controller.signal, assert.fail);
  const step = (time = 0) => controls.update(frame, viewer, time);
  const send = (type, inputSource) => session.dispatchEvent(Object.assign(new Event(type), { frame, inputSource }));
  const release = (input) => { send('select', input); send('selectend', input); };
  step();
  send('selectstart', left);
  left.targetRaySpace.matrix[12] = -0.25;
  assert.equal(step().model[12], -0.25);
  release(left);
  send('selectstart', left);
  right.targetRaySpace.matrix[12] = 0.25;
  send('selectstart', right);
  step();
  left.targetRaySpace.matrix[12] = -0.5;
  right.targetRaySpace.matrix[12] = 0.5;
  assert.equal(step().scale, 2);
  release(right);
  release(left);
  assert.deepEqual(hits, []);
  send('selectstart', right);
  release(right);
  assert.equal(hits[0].kind, 'edge');
  right.gamepad.axes[3] = 1;
  for (let i = 1; i <= 60; i++) step(i * 50);
  assert.equal(step(3050).scale, 0.1);
  controller.abort();
  send('selectstart', left);
  assert.equal(step(3100).model[12], -0.25);
});

test('XR snapshot packs filtered sparse IDs and delegated depth without retaining WASM views', async () => {
  let version = 1, guarded = false;
  const network = {
    nodeCapacity: 10,
    getTopologyVersions: () => ({ node: version, edge: 0 }),
    withBufferAccess(fn) { guarded = true; const value = fn(); guarded = false; return value; },
    getNodeAttributeInfo: () => null,
    get nodeIndices() { assert.ok(guarded); return [4, 9]; },
    get edgeIndices() { assert.ok(guarded); return [1, 2, 3]; },
    get edgesView() { assert.ok(guarded); return [0, 0, 4, 9, 4, 2, 9, 9]; },
  };
  const positions = new Float32Array(30);
  positions.set([1, 2, 3], 12);
  positions.set([1, 2, 5], 27);
  const picks = [];
  const scene = await snapshotGraph({
    _getRenderNetwork: () => network, mode: () => '3d', _positionsConfig: { source: 'delegate' },
    snapshotDelegatePositions: async () => { assert.ok(!guarded); return positions; },
    renderer: { graphLayer: { shouldRenderEdges: () => true } },
    behavior: { selection: { state: {}, toggleSelection: (...args) => picks.push(args) } },
  });
  positions.fill(0);
  assert.equal(scene.vertices[2], -0.5);
  assert.equal(scene.vertices[6], 0.5);
  assert.deepEqual([...scene.indices], [0, 1]);
  scene.toggle({ kind: 'node', index: 1 });
  scene.toggle({ kind: 'edge', index: 0 });
  assert.deepEqual(picks, [['node', 9], ['edge', 1]]);
  version++;
  assert.throws(() => scene.toggle({ kind: 'node', index: 0 }), /network changed/);
});
