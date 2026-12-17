import assert from 'node:assert/strict';
import test from 'node:test';
import { createControls } from '../src/rendering/xr/controls.js';
import { captureFraming, graphCamera, initialFraming, PLACEMENT } from '../src/rendering/xr/camera.js';
import { mat4Multiply, mat4Perspective } from '../src/rendering/Camera.js';

const identity = () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
const close = (a, b) => assert.ok(Math.abs(a - b) < 0.0001, a + ' differs from ' + b);

test('at matching lens and pose the XR camera projects the same node centers and diameters as Helios', () => {
  const view = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 13, -7, -520, 1]);
  const viewport = { width: 900, height: 900 };
  const camera = { distance: 500, getUniforms: () => ({ mode: '3d', view, viewport }) };
  const frame = captureFraming(camera);
  const model = identity();
  model[14] = -PLACEMENT;
  const lens = mat4Perspective(identity(), Math.PI / 3, 1, 0.02, 50);
  const original = mat4Perspective(identity(), Math.PI / 3, 1, 0.02 / frame.unit, 50 / frame.unit);
  const desktop = mat4Multiply(identity(), original, view);
  for (const webgpu of [false, true]) {
    const uniforms = graphCamera(frame, { model, scale: 1 }, identity(), lens, viewport, webgpu).getUniforms();
    for (let i = 0; i < 16; i++) {
      const z = webgpu && i % 4 === 2;
      close(uniforms.viewProjection[i], z ? (desktop[i] + desktop[i + 1]) / 2 : desktop[i]);
    }
    close(uniforms.position[0], 520);
    assert.deepEqual(uniforms.right, [0, 0, -1]);
  }
  assert.equal(view[14], -520);
});

test('2D framing keeps semantic zoom, pan and the flat plane during rotation', () => {
  const view = identity();
  view[0] = view[5] = 4;
  view[12] = 32;
  const viewport = { width: 800, height: 400 };
  const frame = captureFraming({ getUniforms: () => ({ mode: '2d', viewport, view }) });
  const model = new Float32Array([0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 0, 0, -PLACEMENT, 1]);
  const lens = mat4Perspective(identity(), Math.PI / 2, 1, 0.02, 50);
  const { viewProjection, view: semantic } = graphCamera(frame, { model, scale: 1 }, identity(), lens, viewport, false).getUniforms();
  assert.equal(semantic[0], 4);
  assert.equal(viewProjection[13], 8);
  assert.deepEqual([...viewProjection.slice(8, 12)], [0, 0, 0, 0]);
});

function inputs() {
  const session = new EventTarget();
  const transform = () => ({ matrix: identity(), inverse: { matrix: identity() } });
  const source = () => ({ targetRaySpace: transform(), gamepad: { axes: [0, 0, 0, 0] } });
  const left = source(), right = source();
  session.inputSources = [left, right];
  const frame = { getPose: transform => ({ transform }) };
  const viewer = { transform: transform() };
  const controller = new AbortController();
  const hits = [];
  const controls = createControls(session, {}, async inverse => hits.push(inverse), controller.signal, assert.fail);
  const step = (time = 0) => controls.update(frame, viewer, time);
  const send = (type, inputSource) => session.dispatchEvent(Object.assign(new Event(type), { frame, inputSource }));
  const release = (input) => { send('select', input); send('selectend', input); };
  step();
  return { left, right, step, send, release, controller, hits, frame, session };
}

test('two distant rays turn and resize about the contacts at the original depth', () => {
  const { left, right, step, send, release, hits } = inputs();
  left.targetRaySpace.matrix[12] = -0.25;
  right.targetRaySpace.matrix[12] = 0.25;
  send('selectstart', left);
  send('selectstart', right);
  step();
  left.targetRaySpace.matrix.set([0, 0, 0.5], 12);
  right.targetRaySpace.matrix.set([0, 0, -0.5], 12);
  const { model, scale } = step();
  close(model[0], 0);
  close(model[2], -1);
  close(model[14], -PLACEMENT);
  assert.equal(scale, 2);
  release(right);
  release(left);
  assert.deepEqual(hits, []);
});

test('grip rotates with the controller and releasing stops rotation', () => {
  const { left, step, send } = inputs();
  left.gripSpace = left.targetRaySpace;
  send('squeezestart', left);
  step();
  left.gripSpace.matrix.set([0, 1, 0, 0, -1, 0, 0, 0], 0);
  const { model } = step();
  close(model[1], 1);
  close(model[14], -PLACEMENT);
  send('squeezeend', left);
  left.gripSpace.matrix = identity();
  close(step().model[1], 1);
});

test('drag suppresses taps, thumbsticks turn and zoom, cancellation releases input', () => {
  const { left, right, step, send, release, hits, controller } = inputs();
  send('selectstart', left);
  left.targetRaySpace.matrix[12] = -0.25;
  assert.equal(step().model[12], -0.25);
  release(left);
  assert.deepEqual(hits, []);
  send('selectstart', right);
  release(right);
  assert.equal(hits.length, 1);
  right.gamepad.axes[2] = right.gamepad.axes[3] = 1;
  for (let i = 1; i <= 60; i++) step(i * 50);
  assert.notEqual(step(3000).model[0], 1);
  const far = step(3050);
  assert.ok(far.scale * PLACEMENT / -far.model[14] < 0.02);
  controller.abort();
  send('selectstart', left);
  release(left);
  assert.equal(hits.length, 1);
});

test('entry fits a large off-centre graph using a bounded sample of live positions', async () => {
  const view = identity();
  view[14] = -2;
  const camera = { mode: '3d', distance: 2, getUniforms: () => ({ mode: '3d', view }) };
  const network = { nodeIndices: Uint32Array.from({ length: 50000 }, (_, i) => i * 2) };
  const framing = await initialFraming({
    renderer: { camera },
    _getRenderNetwork: () => network,
    _withRenderNetworkBufferAccess: (_, fn) => fn(),
    async snapshotNodePositions(ids) {
      assert.equal(ids.length, 1024);
      assert.equal(ids[0], 0);
      assert.equal(ids.at(-1), 99998);
      const positions = new Float32Array(ids.length * 3);
      ids.forEach((id, i) => positions.set([id, -250, 6000], i * 3));
      return { positions };
    },
  });
  assert.deepEqual([...framing.basis.slice(12, 15)], [-49999, 250, -6000]);
  close(49999 * framing.unit, 0.45 * PLACEMENT);
  assert.equal(view[14], -2);
});

test('zoom-out reduces stereo disparity with measured eye spacing and asymmetric lenses', () => {
  const { left, step } = inputs();
  const view = identity();
  view[14] = -500;
  const framing = captureFraming({ distance: 500, getUniforms: () => ({ mode: '3d', view }) });
  const disparity = (pose, webgpu) => {
    const projected = [1, -1].map(sign => {
      const inverse = identity();
      inverse[12] = sign * 0.032;
      const lens = mat4Perspective(identity(), Math.PI / 2, 1, 0.02, 50);
      lens[8] = sign * 0.13;
      const matrix = graphCamera(framing, pose, inverse, lens, {}, webgpu).viewProjectionMatrix;
      return matrix[12] / matrix[15] + lens[8];
    });
    return projected[0] - projected[1];
  };
  for (const webgpu of [false, true]) close(disparity(step(), webgpu), 0.064 / PLACEMENT);
  left.gamepad.axes[3] = 1;
  for (let i = 1; i <= 100; i++) step(i * 50);
  const far = step(5000);
  close(far.model[14], -18);
  assert.ok(far.scale * PLACEMENT / -far.model[14] < 0.001);
  for (const webgpu of [false, true]) close(disparity(far, webgpu), 0.064 / 18);
  left.gamepad.axes[3] = -1;
  for (let i = 101; i <= 200; i++) step(i * 50);
  const home = step(10000);
  close(home.model[14], -PLACEMENT);
  close(home.scale, 1);
});

// Track fixed points on the object in metres, including the origin's
// movement. Checking rotation or scale alone cannot detect a slipping grip.
function checkContact(pose, local, expected) {
  const { model, scale } = pose;
  for (let i = 0; i < 3; i++) {
    close(model[12 + i] + scale * (model[i] * local[0] + model[4 + i] * local[1] + model[8 + i] * local[2]), expected[i]);
  }
}

test('an off-centre grab keeps both points attached through a turn, resize and release', () => {
  const { left, right, step, send, release, hits, session } = inputs();
  left.gripSpace = left.targetRaySpace;
  right.gripSpace = right.targetRaySpace;
  const a = left.gripSpace.matrix, b = right.gripSpace.matrix;
  a.set([-0.3, 0.15, -2.8], 12);
  b.set([0.5, 0.15, -2.8], 12);
  const first = [-0.3, 0.15, 0.2], second = [0.5, 0.15, 0.2];
  send('selectstart', left);
  send('selectstart', right);
  session.inputSources.reverse();
  // The left contact stays still as the right turns 90 degrees and
  // halves the span. A centre-based transform would move both contacts.
  b.set([-0.3, 0.15, -3.2], 12);
  const turned = step();
  close(turned.scale, 0.5);
  checkContact(turned, first, a.slice(12));
  checkContact(turned, second, b.slice(12));
  a.set([0.1, -0.1, -3.2], 12);
  b.set([0.4, 0.5, -2.7], 12);
  const moved = step();
  checkContact(moved, first, a.slice(12));
  checkContact(moved, second, b.slice(12));
  release(right);
  a.set([0, 1, 0, 0, -1, 0, 0, 0], 0);
  a.set([-0.1, 0.3, -2.6], 12);
  const single = step();
  checkContact(single, first, a.slice(12));
  close(single.scale, moved.scale);
  release(left);
  assert.deepEqual(hits, []);
});

test('both grips can roll around their shared axis, and a thumbstick cannot pull them loose', () => {
  const { left, right, step, send } = inputs();
  for (const source of [left, right]) {
    source.gripSpace = source.targetRaySpace;
    source.gripSpace.matrix.set([source === left ? -0.2 : 0.2, 0.1, -0.5], 12);
    send('squeezestart', source);
    source.gripSpace.matrix.set([0, 0, 1, 0, 0, -1, 0, 0], 4);
    source.gamepad.axes[3] = 1;
  }
  const pose = step(50);
  close(pose.model[6], 1);
  close(pose.scale, 1);
  for (const x of [-0.2, 0.2]) checkContact(pose, [x, 0.1, 2.5], [x, 0.1, -0.5]);
  send('squeezeend', left);
  send('squeezeend', right);
});

test('near pinches track fingertip midpoints independently of aiming rays and resume after tracking loss', () => {
  const { left, right, step, send, frame } = inputs();
  left.gamepad.axes[3] = -1;
  for (let i = 1; i <= 24; i++) step(i * 50);
  left.gamepad.axes[3] = 0;
  const start = step(1200);
  const z = start.model[14];
  close(z, -0.6);
  frame.getJointPose = joint => joint.visible ? { transform: joint } : null;
  for (const source of [left, right]) {
    source.hand = new Map();
    for (const name of ['thumb-tip', 'index-finger-tip', 'wrist']) {
      const matrix = identity();
      matrix.set([source === left ? -0.2 : 0.2, name === 'thumb-tip' ? -0.01 : 0.01, z], 12);
      source.hand.set(name, { matrix, visible: true });
    }
    send('selectstart', source);
    source.targetRaySpace.matrix[12] = 10;
  }
  const finger = right.hand.get('index-finger-tip');
  finger.matrix[12] = 0;
  const pose = step(1250);
  close(pose.scale, start.scale * 0.75);
  checkContact(pose, [-0.2 / start.scale, 0, 0], [-0.2, 0, z]);
  checkContact(pose, [0.2 / start.scale, 0, 0], [0.1, 0, z]);
  finger.visible = false;
  step(1300);
  finger.matrix[12] = 0.3;
  finger.visible = true;
  close(step(1350).scale, start.scale * 0.75);
});
