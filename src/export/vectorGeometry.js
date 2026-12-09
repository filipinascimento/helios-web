// Figure-space geometry. Coordinates use logical pixels (SVG y points down).
// Paths belong to the original edge even when a taper needs several filled dash sections.
const number = (value) => Number(value.toFixed(4));
const point = (p) => p.map(number).join(',');
const move = (origin, delta, amount) => [origin[0] + delta[0] * amount, origin[1] + delta[1] * amount];
const polygon = (points) => 'M' + points.map(point).join(' L') + ' Z';

function headPath(base, tip, halfWidth, shape) {
  const length = Math.hypot(tip[0] - base[0], tip[1] - base[1]);
  if (!length || !halfWidth) return '';
  const normal = [(tip[1] - base[1]) / length, (base[0] - tip[0]) / length];
  if (shape === 'bar')
    return polygon([
      move(base, normal, halfWidth),
      move(tip, normal, halfWidth),
      move(tip, normal, -halfWidth),
      move(base, normal, -halfWidth),
    ]);
  if (shape === 'diamond') {
    const middle = [(base[0] + tip[0]) / 2, (base[1] + tip[1]) / 2];
    return polygon([base, move(middle, normal, halfWidth), tip, move(middle, normal, -halfWidth)]);
  }
  return polygon([move(base, normal, halfWidth), tip, move(base, normal, -halfWidth)]);
}

function loopRoute(node, rank, radius, width, arrow, layer) {
  const angle = 2.39996323 * rank;
  const r = Math.max(10, radius * 1.2) * (1 + 0.16 * Math.sqrt(rank));
  const center = [node.x + Math.sin(angle) * r, node.y - Math.cos(angle) * r];
  const gap = 2 * Math.asin(Math.min(1, (0.5 * radius) / r));
  const start = angle + Math.PI / 2 + gap;
  const stop = angle + Math.PI / 2 + 2 * Math.PI - gap;
  const hw = arrow ? Math.min(r * 0.4, Math.max(3.5, 1.6 * width) * layer.edgeArrowScale) : 0;
  const base = stop - (hw * (layer.edgeArrowHead === 'bar' ? 0.45 : 2.4)) / r;
  const circle = (t) => [center[0] + r * Math.cos(t), center[1] + r * Math.sin(t)];
  const at = (t) => circle(start + (base - start) * t);
  return {
    at,
    curved: true,
    d:
      'M' +
      point(at(0)) +
      ' A' +
      number(r) +
      ',' +
      number(r) +
      ' 0 ' +
      Number(base - start > Math.PI) +
      ',1 ' +
      point(at(1)),
    head: headPath(at(1), circle(stop), hw, layer.edgeArrowHead),
  };
}

export function edgeRoute(a, b, radii, widths, lane, loop, arrow, layer) {
  if (loop)
    return layer.activeLoopMode
      ? loopRoute(a, Math.abs(lane), radii[0], (widths[0] + widths[1]) / 2, arrow, layer)
      : null;
  const span = Math.hypot(b.x - a.x, b.y - a.y);
  if (!span) return null;
  const dir = [(b.x - a.x) / span, (b.y - a.y) / span];
  const normal = [dir[1], -dir[0]];
  const route = layer.activeEdgeRouting;
  const radius = Math.min(...radii);
  const shift = lane * radius * (route === 'offset' ? 0.8 : route === 'curved' ? 0.35 : 0);
  const inset = (rad, trim) => Math.sqrt(Math.max(0, (rad * trim) ** 2 - shift ** 2));
  const startInset = inset(radii[0], layer.edgeEndpointTrim);
  const shaft = span - startInset - inset(radii[1], arrow ? 1 : layer.edgeEndpointTrim);
  if (shaft <= 0.001) return null;
  const hw = arrow ? Math.min(Math.max(3.5, 1.6 * widths[1]) * layer.edgeArrowScale, shaft * 0.16) : 0;
  const hl = Math.min(hw * (layer.edgeArrowHead === 'bar' ? 0.45 : 2.4), shaft * 0.4);
  const length = shaft - hl;
  const xy = (x, y) => move(move([a.x, a.y], dir, startInset + x), normal, shift + y);
  const clockwise = route === 'clockwise' || route === 'clockwise-lanes';
  const bend = clockwise
    ? Math.min(length * 0.18, 36) * (0.62 + (route === 'clockwise-lanes' ? 0.38 * lane : 0))
    : route === 'curved'
      ? lane * Math.min(length * 0.23, Math.max(14, 1.3 * radius))
      : 0;
  const endHeight = clockwise ? (4 * bend * hl) / shaft : 0;
  const at = (t) =>
    xy(length * t, clockwise ? 4 * bend * t * (1 - t) + endHeight * t : bend * Math.sin(Math.PI * t) ** 2);
  let d = 'M' + point(at(0));
  if (!bend) d += ' L' + point(at(1));
  else if (clockwise) d += ' Q' + point(xy(length / 2, 2 * bend + endHeight / 2)) + ' ' + point(at(1));
  else {
    // Hermite segments match the shader's sin² arch and its endpoint tangents.
    for (let i = 0; i < 4; i++) {
      const t = i / 4,
        u = (i + 1) / 4;
      const control = (s, offset) =>
        xy(length * (s + offset), bend * (Math.sin(Math.PI * s) ** 2 + offset * Math.PI * Math.sin(2 * Math.PI * s)));
      d += ' C' + [control(t, 1 / 12), control(u, -1 / 12), at(u)].map(point).join(' ');
    }
  }
  return { at, curved: Boolean(bend), d, head: headPath(at(1), xy(shaft, 0), hw, layer.edgeArrowHead) };
}

export function edgeShaft(route, widths, paint, dashed) {
  const period = Math.max(12, 2 * (widths[0] + widths[1]));
  if (Math.abs(widths[0] - widths[1]) < 0.001) {
    const dash = dashed ? ` stroke-dasharray="${number(period * 0.625)} ${number(period * 0.375)}"` : '';
    return `<path d="${route.d}" fill="none" stroke="${paint.color}" stroke-opacity="${paint.opacity}" stroke-width="${number(widths[0])}"${dash}/>`;
  }
  // SVG strokes have constant width. Trace the two boundaries of each visible interval.
  const count = route.curved ? 64 : 1;
  let last = route.at(0),
    distance = 0,
    left = [],
    right = [];
  const paths = [];
  const finish = () => {
    if (left.length > 1) paths.push(polygon([...left, ...right.reverse()]));
    left = [];
    right = [];
  };
  for (let i = 1; i <= count; i++) {
    const next = route.at(i / count);
    const len = Math.hypot(next[0] - last[0], next[1] - last[1]);
    if (!len) continue;
    const n = [(next[1] - last[1]) / len, (last[0] - next[0]) / len];
    const add = (s) => {
      const t = s / len;
      const p = [last[0] * (1 - t) + next[0] * t, last[1] * (1 - t) + next[1] * t];
      const w = (widths[0] + ((widths[1] - widths[0]) * (i - 1 + t)) / count) / 2;
      left.push(move(p, n, w));
      right.push(move(p, n, -w));
    };
    let s = 0;
    while (s < len) {
      const phase = (distance + s) % period;
      const on = !dashed || phase < period * 0.625;
      const end = dashed ? Math.min(len, s + Math.max(1e-6, (on ? period * 0.625 : period) - phase)) : len;
      if (on) {
        add(s);
        add(end);
      } else finish();
      s = end;
    }
    distance += len;
    last = next;
  }
  finish();
  return `<path d="${paths.join(' ')}" fill="${paint.color}" fill-opacity="${paint.opacity}"/>`;
}
