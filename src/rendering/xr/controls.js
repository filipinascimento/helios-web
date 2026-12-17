import { mat4LookAt, mat4Multiply } from '../Camera.js';
import { PLACEMENT } from './camera.js';

const difference = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const cross = (a, b) => [a[1]*b[2] - a[2]*b[1], a[2]*b[0] - a[0]*b[2], a[0]*b[1] - a[1]*b[0]];
const midpoint = (a, b) => a.map((v, i) => (v + b[i]) / 2);
const position = m => [m[12], m[13], m[14]];
const column = (m, i) => [m[i], m[i + 1], m[i + 2]];
const transform = (m, v) => [0, 1, 2].map(i => m[i]*v[0] + m[4 + i]*v[1] + m[8 + i]*v[2]);
const multiply = (a, b) => mat4Multiply(new Float32Array(16), a, b);

const normalize = v => {
  const length = Math.hypot(...v);
  return v.map(x => x / length);
};
const TAP_MS = 230;
const DOUBLE_PINCH_MS = 450;

function joint(frame, source, space, name) {
  const jointSpace = source.hand.get(name);
  return jointSpace && frame.getJointPose(jointSpace, space)?.transform.matrix;
}

// Hand targetRaySpace can be a system pointer detached from the hand.
// Aim along the extended index finger and hide the line as it curls.
function fingerRay(frame, source, space, previous, time) {
  const base = joint(frame, source, space, 'index-finger-phalanx-proximal');
  const middle = joint(frame, source, space, 'index-finger-phalanx-intermediate');
  const tip = joint(frame, source, space, 'index-finger-tip');
  if (!base || !middle || !tip) return null;
  const origin = position(tip);
  const upper = difference(position(middle), position(base));
  const lower = difference(origin, position(middle));
  const delta = difference(origin, position(base));
  const length = Math.hypot(...delta);
  if (length < 0.02 || dot(upper, lower) < 0.8 * Math.hypot(...upper) * Math.hypot(...lower)) return null;
  const direction = delta.map(v => v / length);
  if (previous && time > previous.time && time - previous.time < 80) {
    const change = difference(direction, previous.ray.direction);
    const amount = Math.min(1, Math.hypot(...change) / 0.15);
    const weight = 1 - (1 - amount) * Math.exp((previous.time - time) / 32);
    const filtered = previous.ray.direction.map((v, i) => v + weight * change[i]);
    return { origin, direction: normalize(filtered) };
  }
  return { origin, direction };
}

function aimMatrix(ray) {
  if (ray.inverse) return ray.inverse.slice();
  const target = ray.origin.map((v, i) => v + ray.direction[i]);
  return mat4LookAt(new Float32Array(16), ray.origin, target, [0, 1, 0]);
}

function controllerRay(frame, source, space) {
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
    const thumb = joint(frame, source, space, 'thumb-tip');
    const index = joint(frame, source, space, 'index-finger-tip');
    if (!thumb || !index) return null;
    return { point: midpoint(position(thumb), position(index)), orientation: joint(frame, source, space, 'wrist')?.slice() };
  }
  if (source.gripSpace) {
    const grip = frame.getPose(source.gripSpace, space)?.transform.matrix;
    return grip ? { point: position(grip), orientation: grip.slice() } : null;
  }
  return ray && { point: ray.origin };
}

function hasMoved(start, current, hand) {
  if (!current) return true;
  if (Math.hypot(...difference(current.point, start.point)) > (hand ? 0.012 : 0.005)) return true;
  return start.orientation && current.orientation && [0, 4, 8].some(i =>
    dot(column(start.orientation, i), column(current.orientation, i)) < (hand ? 0.985 : 0.999));
}

// Filter small tracking errors at the contact, before calculating span,
// roll and scale. Large motions pass through immediately. Head poses and
// eye separation are never filtered.
function stabilize(previous, current, dt, hand) {
  if (!previous || !current || dt <= 0) return current;
  const delta = difference(current.point, previous.point);
  const slow = 1 - Math.exp(-dt / (hand ? 0.04 : 0.016));
  const weight = Math.min(1, slow + (1 - slow) * Math.hypot(...delta) / (hand ? 0.025 : 0.006));
  if (weight < 1) current.point = previous.point.map((v, i) => v + weight * delta[i]);
  const a = previous.orientation, b = current.orientation;
  if (a && b && hand) {
    const change = Math.max(...[0, 4, 8].map(i => Math.hypot(...difference(column(a, i), column(b, i)))));
    const alpha = slow + (1 - slow) * change / 0.18;
    if (alpha < 1) {
      const blend = i => column(a, i).map((v, j) => v + alpha * (b[i + j] - v));
      const x = normalize(blend(0)), z = normalize(cross(x, blend(4)));
      b.set(x, 0);
      b.set(cross(z, x), 4);
      b.set(z, 8);
    }
  }
  return current;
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
  let model, lastTime, stick, pinch;
  let scale = 1;
  const aims = new WeakMap();
  const now = () => Math.max(lastTime ?? 0, performance.now());
  const held = new Map();
  const listen = (type, handler) => session.addEventListener(type, (event) => {
    try { handler(event); } catch (error) { fail(error); }
  }, { signal });

  // Rebase on the actual viewer-to-object distance after a grab or walk.
  // Otherwise the first stick movement can drive a hand-sized graph through
  // the viewer by applying a delta calculated for the initial 3 m distance.
  function zoomAt(viewer, change) {
    const offset = difference(position(model), position(viewer.transform.matrix));
    const distance = Math.hypot(...offset);
    if (distance < 0.001) return;
    if (!stick || Math.abs(stick.distance - distance) > 0.02) {
      stick = { base: distance, distance, zoom: 1 };
    }
    const zoom = Math.max(1e-5, Math.min(10, stick.zoom * change));
    const target = zoom > 1
      ? Math.max(Math.min(0.6, stick.base), stick.base / zoom)
      : Math.min(Math.max(18, stick.base), stick.base / Math.sqrt(zoom));
    const ratio = target / stick.distance;
    for (let i = 0; i < 3; i++) model[12 + i] += offset[i] * (ratio - 1);
    scale *= ratio * zoom / stick.zoom;
    stick.zoom = zoom;
    stick.distance = target;
  }

  function sample(frame, source, ray, entry, hand) {
    const value = hand && entry.depth == null ? hand : contact(frame, source, space, ray, entry.depth);
    if (value && entry.reach) {
      value.point = value.point.map((v, i) => v + entry.reach[i]);
      value.orientation = null;
    }
    return value;
  }

  function begin({ frame, inputSource: source }, button) {
    if (!model) return;
    const active = held.get(source);
    if (active) {
      active[button] = true;
      active.moved = true;
      pinch = null;
      return;
    }
    if (held.size >= 2) return;
    const time = now();
    const aim = aims.get(source);
    const ray = source.hand
      ? (aim && time - aim.time < 300 ? aim.ray : null)
      : controllerRay(frame, source, space);
    const hand = contact(frame, source, space, ray);
    if (!hand) return;
    const offset = difference(position(model), hand.point);
    const remote = Math.hypot(...offset) > Math.max(0.12, PLACEMENT * 0.5 * scale);
    const entry = {
      [button]: true, time, moved: button === 'grip', inverse: ray && aimMatrix(ray),
    };
    if (remote && button === 'trigger' && ray) {
      const depth = Math.max(0, dot(difference(position(model), ray.origin), ray.direction));
      if (source.hand) {
        // Keep the contact at its original reach as the pointing finger
        // curls into a pinch. Never steer a grab with the curled finger.
        const target = ray.origin.map((v, i) => v + depth * ray.direction[i]);
        entry.reach = difference(target, hand.point);
      } else entry.depth = depth;
    }
    entry.start = entry.previous = sample(frame, source, ray, entry, hand);
    held.set(source, entry);
    aims.delete(source);
    if (held.size === 2) for (const other of held.values()) other.moved = true;
    if (entry.moved || pinch?.source !== source) pinch = null;
  }

  function end({ inputSource }, button) {
    const entry = held.get(inputSource);
    if (!entry) return;
    entry[button] = false;
    if (!entry.trigger && !entry.grip) {
      if (entry.moved || !entry.completed) pinch = null;
      held.delete(inputSource);
    }
  }
  listen('selectstart', event => begin(event, 'trigger'));
  listen('squeezestart', event => begin(event, 'grip'));
  listen('select', ({ frame, inputSource: source }) => {
    const entry = held.get(source);
    if (!entry || entry.completed) return;
    entry.completed = true;
    const time = now();
    // A press can start and finish between two animation frames.
    const ray = source.hand ? null : controllerRay(frame, source, space);
    if (entry.moved || time - entry.time > TAP_MS ||
        hasMoved(entry.start, sample(frame, source, ray, entry), source.hand)) {
      pinch = null;
      return;
    }
    if (source.hand) {
      if (pinch?.source !== source || time - pinch.time > DOUBLE_PINCH_MS) {
        pinch = entry.inverse ? { source, time, inverse: entry.inverse } : null;
        return;
      }
      entry.inverse = pinch.inverse;
      pinch = null;
    }
    if (entry.inverse) select(entry.inverse, { model, scale }).catch(fail);
  });
  listen('selectend', event => end(event, 'trigger'));
  listen('squeezeend', event => end(event, 'grip'));
  listen('inputsourceschange', ({ removed }) => {
    for (const source of removed) {
      held.delete(source);
      aims.delete(source);
      if (pinch?.source === source) pinch = null;
    }
  });

  function update(frame, viewer, time) {
    if (!model) {
      model = new Float32Array(viewer.transform.matrix);
      for (let i = 0; i < 3; i++) model[12 + i] -= PLACEMENT * model[8 + i];
    }
    const dt = Math.min(0.05, (time - (lastTime ?? time)) / 1000);
    lastTime = time;
    const rays = [];
    for (const source of session.inputSources) {
      const entry = held.get(source);
      const ray = source.hand
        ? (entry ? null : fingerRay(frame, source, space, aims.get(source), time))
        : controllerRay(frame, source, space);
      if (ray) {
        rays.push(ray);
        if (source.hand) aims.set(source, { ray, time });
      }
      if (entry) {
        const input = sample(frame, source, ray, entry);
        if (time - entry.time > TAP_MS || hasMoved(entry.start, input, source.hand)) entry.moved = true;
        entry.current = stabilize(entry.previous, input, dt, source.hand);
      }
      if (held.size) continue;
      const axes = source.gamepad?.axes;
      if (axes?.length >= 2) {
        const x = axes[axes.length - 2], y = axes[axes.length - 1];
        if (Math.abs(x) > 0.15) {
          const angle = x * dt * 1.5;
          const turn = axisRotation([0, 1, 0], Math.cos(angle), Math.sin(angle));
          model.set(multiply(turn, model).subarray(0, 12));
        }
        if (Math.abs(y) > 0.15) zoomAt(viewer, Math.exp(-y * dt * 1.5));
      }
    }
    if (held.size) {
      // Map order is stable even when the runtime reorders inputSources.
      const entries = [...held.values()];
      const previous = entries.map(entry => entry.previous);
      const current = entries.map(entry => entry.current);
      if (entries.some(entry => entry.moved) && current.every(Boolean) && previous.every(Boolean)) {
        stick = null;
        scale *= manipulate(model, previous, current);
      }
      for (const entry of entries) {
        if (entry.moved) entry.previous = entry.current;
        entry.current = null;
      }
    }
    return { model, scale, rays };
  }
  return { update };
}
