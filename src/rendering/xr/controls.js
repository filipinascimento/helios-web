import { mat4Multiply } from '../Camera.js';
import { PLACEMENT } from './camera.js';

// Split zoom-out between moving the graph away and shrinking it. Beyond
// 18 metres keep shrinking so the far clip plane never stops the gesture.
const distanceFactor = zoom => Math.min(6, Math.max(1, 1 / Math.sqrt(zoom)));
const clampZoom = value => Math.max(1e-5, Math.min(10, value));
const difference = (a, b) => a.map((v, i) => v - b[i]);
const pointAt = (ray, t) => ray.origin.map((v, i) => v + t * ray.direction[i]);

function readRay(frame, source, space) {
  const transform = frame.getPose(source.targetRaySpace, space)?.transform;
  if (!transform) return null;
  const m = transform.matrix;
  return {
    origin: [m[12], m[13], m[14]], direction: [-m[8], -m[9], -m[10]],
    inverse: transform.inverse.matrix,
  };
}

// Apply a rotation in tracking space about the graph centre. Translation
// stays independent so the graph never orbits the user's head.
function rotate(model, rotation) {
  const result = mat4Multiply(new Float32Array(16), rotation, model);
  model.set(result.subarray(0, 12));
}

// Shortest rotation taking the previous line between the hands to the new
// one. Incremental updates allow full turns without an angle discontinuity.
function turnHands(model, a, b) {
  const x = a[1] * b[2] - a[2] * b[1];
  const y = a[2] * b[0] - a[0] * b[2];
  const z = a[0] * b[1] - a[1] * b[0];
  const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  if (dot < -0.9999) return;
  const k = 1 / (1 + dot);
  rotate(model, [
    dot + k*x*x, k*x*y + z, k*x*z - y, 0,
    k*y*x - z, dot + k*y*y, k*y*z + x, 0,
    k*z*x + y, k*z*y - x, dot + k*z*z, 0,
    0, 0, 0, 1,
  ]);
}

export function createControls(session, space, select, signal, fail) {
  let model, lastTime, stretch, grip;
  let zoom = 1, scale = 1, forward;
  const held = new Map();
  const listen = (type, handler) => session.addEventListener(type, (event) => {
    try { handler(event); } catch (error) { fail(error); }
  }, { signal });
  listen('selectstart', ({ frame, inputSource }) => {
    if (!model) return;
    const ray = readRay(frame, inputSource, space);
    if (!ray) return;
    const depth = Math.max(0.2, Math.hypot(...difference(ray.origin, model.subarray(12, 15))));
    held.set(inputSource, { inverse: new Float32Array(ray.inverse), depth, point: pointAt(ray, depth), moved: false });
    if (held.size > 1) for (const entry of held.values()) entry.moved = true;
  });
  listen('select', ({ inputSource }) => {
    const entry = held.get(inputSource);
    if (entry && !entry.moved) select(entry.inverse, { model, scale }).catch(fail);
  });
  listen('selectend', ({ inputSource }) => {
    held.delete(inputSource);
    stretch = null;
  });
  listen('squeezestart', ({ inputSource }) => {
    if (inputSource.gripSpace) grip = { source: inputSource };
  });
  listen('squeezeend', ({ inputSource }) => {
    if (grip?.source === inputSource) grip = null;
  });
  listen('inputsourceschange', ({ removed }) => {
    for (const source of removed) {
      held.delete(source);
      if (grip?.source === source) grip = null;
    }
    stretch = null;
  });

  function update(frame, viewer, time) {
    if (!model) {
      model = new Float32Array(viewer.transform.matrix);
      forward = [-model[8], -model[9], -model[10]];
      for (let i = 0; i < 3; i++) model[12 + i] += PLACEMENT * forward[i];
    }
    const previousZoom = zoom;
    const dt = Math.min(0.05, (time - (lastTime ?? time)) / 1000);
    lastTime = time;
    const rays = [], hands = [];
    for (const source of session.inputSources) {
      const ray = readRay(frame, source, space);
      if (!ray) continue;
      rays.push(ray);
      const entry = held.get(source);
      const hand = source.gripSpace && frame.getPose(source.gripSpace, space)?.transform;
      if (entry) {
        const next = pointAt(ray, entry.depth);
        if (held.size === 2) {
          hands.push(hand ? Array.from(hand.matrix.subarray(12, 15)) : ray.origin);
          entry.point = next;
        } else if (entry.moved || Math.hypot(...difference(next, entry.point)) > 0.02) {
          entry.moved = true;
          for (let k = 0; k < 3; k++) model[12 + k] += next[k] - entry.point[k];
          entry.point = next;
        }
      }
      if (grip?.source === source && hand && held.size < 2) {
        if (grip.inverse) rotate(model, mat4Multiply(new Float32Array(16), hand.matrix, grip.inverse));
        grip.inverse = new Float32Array(hand.inverse.matrix);
      }
      const axes = source.gamepad?.axes;
      if (axes?.length >= 2) {
        const x = axes[axes.length - 2], y = axes[axes.length - 1];
        if (Math.abs(x) > 0.15) {
          const angle = x * dt * 1.5;
          const c = Math.cos(angle), s = Math.sin(angle);
          rotate(model, [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]);
        }
        if (Math.abs(y) > 0.15) zoom = clampZoom(zoom * Math.exp(-y * dt * 1.5));
      }
    }
    if (hands.length === 2) {
      const delta = difference(hands[1], hands[0]);
      const span = Math.hypot(...delta);
      if (span > 0.04) {
        const axis = delta.map(v => v / span);
        const center = hands[0].map((v, i) => v + delta[i] / 2);
        if (stretch) {
          turnHands(model, stretch.axis, axis);
          for (let k = 0; k < 3; k++) model[12 + k] += center[k] - stretch.center[k];
          zoom = clampZoom(stretch.zoom * span / stretch.span);
        }
        stretch = { axis, center, span, zoom };
      } else stretch = null;
    } else stretch = null;
    if (zoom !== previousZoom) {
      const factor = distanceFactor(zoom);
      const travel = PLACEMENT * (factor - distanceFactor(previousZoom));
      for (let i = 0; i < 3; i++) model[12 + i] += travel * forward[i];
      scale = zoom * factor;
    }
    return { model, scale, rays };
  }
  return { update };
}
