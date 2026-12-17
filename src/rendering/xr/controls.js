import { mat4Multiply } from '../Camera.js';
import { PLACEMENT } from './camera.js';

// Stick travel can bring the network within reach or move it out to 18 m.
// Grabbing has its own physical scale and never changes this distance.
const distanceFactor = zoom => zoom > 1 ? Math.max(0.2, 1 / zoom) : Math.min(6, 1 / Math.sqrt(zoom));
const difference = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const cross = (a, b) => [a[1]*b[2] - a[2]*b[1], a[2]*b[0] - a[0]*b[2], a[0]*b[1] - a[1]*b[0]];
const midpoint = (a, b) => a.map((v, i) => (v + b[i]) / 2);
const position = m => [m[12], m[13], m[14]];
const column = (m, i) => [m[i], m[i + 1], m[i + 2]];
const transform = (m, v) => [0, 1, 2].map(i => m[i]*v[0] + m[4 + i]*v[1] + m[8 + i]*v[2]);
const multiply = (a, b) => mat4Multiply(new Float32Array(16), a, b);

function readRay(frame, source, space) {
  const pose = frame.getPose(source.targetRaySpace, space)?.transform;
  if (!pose) return null;
  const m = pose.matrix;
  return { origin: position(m), direction: [-m[8], -m[9], -m[10]], inverse: pose.inverse.matrix };
}

// A tracked pinch is between the fingertips. The aiming ray may originate
// far from the fingers, and can change direction even at a stationary pinch.
function contact(frame, source, space, ray, depth) {
  if (depth != null) {
    if (!ray) return null;
    return { point: ray.origin.map((v, i) => v + depth * ray.direction[i]) };
  }
  if (source.hand) {
    const joint = name => frame.getJointPose(source.hand.get(name), space)?.transform.matrix;
    const thumb = joint('thumb-tip'), index = joint('index-finger-tip');
    if (!thumb || !index) return null;
    return { point: midpoint(position(thumb), position(index)), orientation: joint('wrist')?.slice() };
  }
  if (source.gripSpace) {
    const grip = frame.getPose(source.gripSpace, space)?.transform.matrix;
    return grip ? { point: position(grip), orientation: grip.slice() } : null;
  }
  return ray && { point: ray.origin };
}

function axisRotation([x, y, z], c, s) {
  const k = 1 - c;
  return [
    c + k*x*x, k*x*y + s*z, k*x*z - s*y, 0,
    k*y*x - s*z, c + k*y*y, k*y*z + s*x, 0,
    k*z*x + s*y, k*z*y - s*x, c + k*z*z, 0,
    0, 0, 0, 1,
  ];
}

function swing(a, b) {
  const axis = cross(a, b);
  const sine = Math.hypot(...axis);
  const cosine = dot(a, b);
  if (sine > 1e-8) return axisRotation(axis.map(v => v / sine), cosine, sine);
  if (cosine > 0) return axisRotation(a, 1, 0);
  const perpendicular = cross(a, Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]);
  const length = Math.hypot(...perpendicular);
  return axisRotation(perpendicular.map(v => v / length), -1, 0);
}

// Both contacts constrain the hand-to-hand axis. The remaining freedom
// is roll about that axis. Fit it to the tracked wrist rotations, giving
// both hands equal weight without letting either displace a contact.
function handRotation(previous, current, from, to) {
  const turn = swing(from, to);
  let sine = 0, cosine = 0;
  for (let h = 0; h < 2; h++) {
    const a = previous[h].orientation, b = current[h].orientation;
    if (!a || !b) continue;
    for (let i = 0; i < 12; i += 4) {
      const u = transform(turn, column(a, i)), v = column(b, i);
      sine += dot(to, cross(u, v));
      cosine += dot(u, v) - dot(to, u)*dot(to, v);
    }
  }
  const length = Math.hypot(sine, cosine);
  return length < 1e-6 ? turn : multiply(axisRotation(to, cosine / length, sine / length), turn);
}

// Apply one similarity transform to the entire object. Its origin must
// rotate and scale around the same pivot as every other point.
function move(model, before, after, rotation, ratio) {
  const offset = difference(position(model), before);
  const next = rotation ? transform(rotation, offset) : offset;
  if (rotation) model.set(multiply(rotation, model).subarray(0, 12));
  for (let i = 0; i < 3; i++) model[12 + i] = after[i] + ratio * next[i];
}

function manipulate(model, previous, current) {
  const [a, b] = previous, [c, d] = current;
  if (!b) {
    let rotation = null;
    if (a.orientation && c.orientation) {
      const m = a.orientation;
      const inverse = [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, 0, 0, 0, 1];
      rotation = multiply(c.orientation, inverse);
    }
    move(model, a.point, c.point, rotation, 1);
    return 1;
  }
  const from = difference(b.point, a.point), to = difference(d.point, c.point);
  const oldSpan = Math.hypot(...from), newSpan = Math.hypot(...to);
  // Coincident contacts have no stable direction or scale.
  if (Math.min(oldSpan, newSpan) < 0.01) return 1;
  const rotation = handRotation(previous, current, from.map(v => v / oldSpan), to.map(v => v / newSpan));
  const ratio = newSpan / oldSpan;
  move(model, midpoint(a.point, b.point), midpoint(c.point, d.point), rotation, ratio);
  return ratio;
}

export function createControls(session, space, select, signal, fail) {
  let model, lastTime, forward;
  let zoom = 1, scale = 1;
  const held = new Map();
  const listen = (type, handler) => session.addEventListener(type, (event) => {
    try { handler(event); } catch (error) { fail(error); }
  }, { signal });

  function begin({ frame, inputSource: source }, button) {
    if (!model) return;
    const active = held.get(source);
    if (active) {
      active[button] = true;
      active.moved = true;
      return;
    }
    if (held.size >= 2) return;
    const ray = readRay(frame, source, space);
    const hand = contact(frame, source, space, ray);
    if (!hand) return;
    const offset = difference(position(model), hand.point);
    const remote = Math.hypot(...offset) > Math.max(0.8, PLACEMENT * 0.5 * scale);
    // At a distance, keep each laser contact at its original reach. Choose
    // once on press so moving across the reach boundary cannot cause a jump.
    const depth = remote && ray && button === 'trigger'
      ? Math.max(0, dot(difference(position(model), ray.origin), ray.direction)) : null;
    const start = depth == null ? hand : contact(frame, source, space, ray, depth);
    held.set(source, {
      [button]: true, depth, start, previous: start, inverse: ray?.inverse.slice(),
      moved: button === 'grip',
    });
    if (held.size === 2) for (const entry of held.values()) entry.moved = true;
  }

  function end({ inputSource }, button) {
    const entry = held.get(inputSource);
    if (!entry) return;
    entry[button] = false;
    if (!entry.trigger && !entry.grip) held.delete(inputSource);
  }
  listen('selectstart', event => begin(event, 'trigger'));
  listen('squeezestart', event => begin(event, 'grip'));
  listen('select', ({ inputSource }) => {
    const entry = held.get(inputSource);
    if (entry?.inverse && !entry.moved) select(entry.inverse, { model, scale }).catch(fail);
  });
  listen('selectend', event => end(event, 'trigger'));
  listen('squeezeend', event => end(event, 'grip'));
  listen('inputsourceschange', ({ removed }) => {
    for (const source of removed) held.delete(source);
  });

  function update(frame, viewer, time) {
    if (!model) {
      model = new Float32Array(viewer.transform.matrix);
      forward = [-model[8], -model[9], -model[10]];
      for (let i = 0; i < 3; i++) model[12 + i] += PLACEMENT * forward[i];
    }
    const dt = Math.min(0.05, (time - (lastTime ?? time)) / 1000);
    lastTime = time;
    const rays = [];
    for (const source of session.inputSources) {
      const ray = readRay(frame, source, space);
      if (ray) rays.push(ray);
      const entry = held.get(source);
      if (entry) entry.current = contact(frame, source, space, ray, entry.depth);
      if (held.size) continue;
      const axes = source.gamepad?.axes;
      if (axes?.length >= 2) {
        const x = axes[axes.length - 2], y = axes[axes.length - 1];
        if (Math.abs(x) > 0.15) {
          const angle = x * dt * 1.5;
          const turn = axisRotation([0, 1, 0], Math.cos(angle), Math.sin(angle));
          model.set(multiply(turn, model).subarray(0, 12));
        }
        if (Math.abs(y) > 0.15) {
          const next = Math.max(1e-5, Math.min(10, zoom * Math.exp(-y * dt * 1.5)));
          const factor = distanceFactor(next), previous = distanceFactor(zoom);
          for (let i = 0; i < 3; i++) model[12 + i] += PLACEMENT * (factor - previous) * forward[i];
          scale *= (next * factor) / (zoom * previous);
          zoom = next;
        }
      }
    }
    if (held.size) {
      // Map order is stable even when the runtime reorders inputSources.
      const entries = [...held.values()];
      const previous = entries.map(entry => entry.previous);
      const current = entries.map(entry => entry.current);
      if (current.every(Boolean) && previous.every(Boolean)) {
        for (const entry of entries) {
          if (entry.moved) continue;
          const a = entry.start, b = entry.current;
          const turned = a.orientation && b.orientation && [0, 4, 8].some(i =>
            dot(column(a.orientation, i), column(b.orientation, i)) < 0.995);
          if (turned || Math.hypot(...difference(b.point, a.point)) > 0.01) entry.moved = true;
        }
        scale *= manipulate(model, previous, current);
      }
      for (const entry of entries) {
        entry.previous = entry.current;
        entry.current = null;
      }
    }
    return { model, scale, rays };
  }
  return { update };
}
