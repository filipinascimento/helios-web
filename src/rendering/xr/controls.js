const clampScale = (value) => Math.max(0.1, Math.min(10, value));
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// Inverse rigid transform. Keep distance along the ray in graph units until
// the final hit, so the picker follows exactly the same scale as the shader.
export function pick(graph, model, scale, ray) {
  const { vertices, indices } = graph;
  const origin = ray.origin.map((v, i) => v - model[12 + i]);
  const dot = (i, v) => model[i] * v[0] + model[i + 1] * v[1] + model[i + 2] * v[2];
  const [ox, oy, oz] = [0, 4, 8].map(i => dot(i, origin) / scale);
  const [dx, dy, dz] = [0, 4, 8].map(i => dot(i, ray.direction));
  let best = Infinity, hit = null;
  function consider(kind, index, x, y, z, radius) {
    const t = x * dx + y * dy + z * dz;
    if (t <= 0 || t > best + 1e-7) return;
    // Selecting an element can change render order. Break coincident hits by stable ID.
    if (hit && Math.abs(t - best) <= 1e-7 && graph[kind][index] >= graph[kind][hit.index]) return;
    const tolerance = Math.max(radius, t * (kind === 'node' ? 0.009 : 0.005));
    if ((x - dx * t) ** 2 + (y - dy * t) ** 2 + (z - dz * t) ** 2 > tolerance ** 2) return;
    best = t;
    hit = { kind, index, distance: t * scale };
  }
  for (let i = 0; i < vertices.length; i += 4) {
    consider('node', i / 4, vertices[i] - ox, vertices[i + 1] - oy, vertices[i + 2] - oz, vertices[i + 3]);
  }
  // Prefer nodes over incident edges. For a line, find its nearest point
  // after projecting the segment onto the plane perpendicular to the ray.
  if (hit) return hit;
  for (let i = 0; i < indices.length; i += 2) {
    const a = indices[i] * 4, b = indices[i + 1] * 4;
    const x = vertices[a] - ox, y = vertices[a + 1] - oy, z = vertices[a + 2] - oz;
    const u = vertices[b] - vertices[a], v = vertices[b + 1] - vertices[a + 1], w = vertices[b + 2] - vertices[a + 2];
    const along = u * dx + v * dy + w * dz;
    const px = u - along * dx, py = v - along * dy, pz = w - along * dz;
    const length2 = px * px + py * py + pz * pz;
    if (length2 < 1e-12) continue;
    const f = Math.min(1, Math.max(0, -(x * px + y * py + z * pz) / length2));
    consider('edge', i / 2, x + u * f, y + v * f, z + w * f, 0);
  }
  return hit;
}

function readRay(frame, source, space) {
  const m = frame.getPose(source.targetRaySpace, space)?.transform.matrix;
  if (!m) return null;
  return { origin: [m[12], m[13], m[14]], direction: [-m[8], -m[9], -m[10]] };
}

const pointAt = (ray, t) => ray.origin.map((v, i) => v + t * ray.direction[i]);

export function createControls(session, space, graph, signal, fail) {
  let model, lastTime, stretch;
  let scale = 1;
  const held = new Map();
  const listen = (type, handler) => session.addEventListener(type, (event) => {
    try { handler(event); } catch (error) { fail(error); }
  }, { signal });
  listen('selectstart', ({ frame, inputSource }) => {
    if (!model) return;
    const ray = readRay(frame, inputSource, space);
    if (!ray) return;
    const depth = Math.max(0.2, distance(ray.origin, model.subarray(12, 15)));
    const hit = pick(graph, model, scale, ray);
    held.set(inputSource, { hit, depth, point: pointAt(ray, depth), moved: false });
    if (held.size > 1) for (const entry of held.values()) entry.moved = true;
  });
  listen('select', ({ inputSource }) => {
    const entry = held.get(inputSource);
    if (entry?.hit && !entry.moved) graph.toggle(entry.hit);
  });
  listen('selectend', ({ inputSource }) => {
    held.delete(inputSource);
    stretch = null;
  });

  function update(frame, viewer, time) {
    if (!model) {
      model = new Float32Array(viewer.transform.matrix);
      for (let i = 0; i < 3; i++) model[12 + i] -= 1.35 * model[8 + i];
    }
    const dt = Math.min(0.05, (time - (lastTime ?? time)) / 1000);
    lastTime = time;
    const rays = [], hands = [];
    for (const source of session.inputSources) {
      const ray = readRay(frame, source, space);
      if (!ray) continue;
      const entry = held.get(source);
      if (entry) {
        const next = pointAt(ray, entry.depth);
        if (entry.moved || distance(next, entry.point) > 0.02) {
          entry.moved = true;
          for (let k = 0; k < 3; k++) model[12 + k] += (next[k] - entry.point[k]) / held.size;
          entry.point = next;
        }
        // Some hand trackers aim from the eye. Measure the spread at the
        // grips, independently of the pointing direction.
        const grip = source.gripSpace && frame.getPose(source.gripSpace, space);
        hands.push(grip ? grip.transform.matrix.subarray(12, 15) : ray.origin);
        if (!entry.moved) ray.hit = entry.hit;
      }
      const axes = source.gamepad?.axes;
      if (axes?.length >= 2) {
        const x = axes[axes.length - 2], y = axes[axes.length - 1];
        if (Math.abs(x) > 0.15) {
          const angle = x * dt * 1.5;
          const c = Math.cos(angle), s = Math.sin(angle);
          for (let k = 0; k < 3; k++) {
            const right = model[k], back = model[k + 8];
            model[k] = right * c - back * s;
            model[k + 8] = right * s + back * c;
          }
        }
        if (Math.abs(y) > 0.15) scale = clampScale(scale * Math.exp(-y * dt * 1.5));
      }
      rays.push(ray);
    }
    if (hands.length === 2) {
      const span = distance(...hands);
      if (span > 0.04) {
        stretch ??= { span, scale };
        scale = clampScale(stretch.scale * span / stretch.span);
      }
    } else stretch = null;
    return { model, scale, rays };
  }
  return { update };
}
