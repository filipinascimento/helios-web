import assert from 'node:assert/strict';
import test from 'node:test';
import { createControls } from '../src/rendering/xr/controls.js';
import { captureFraming, graphCamera, PLACEMENT } from '../src/rendering/xr/camera.js';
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
  return { left, right, step, send, release, controller, hits };
}

test('turning two held hands rotates about the graph center while spreading scales it', () => {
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
  assert.equal(step(3050).scale, 0.1);
  controller.abort();
  send('selectstart', left);
  release(left);
  assert.equal(hits.length, 1);
});
