// All distances are in billboard-radius units. The boundary is at one to
// preserve the existing circle shader and its outline threshold exactly.
export const NODE_SHAPES = Object.freeze(['circle', 'square', 'diamond', 'triangle', 'cross', 'star', 'wye']);

export function validateNodeShape(shape) {
  if (shape === 'y') return 'wye';
  if (!NODE_SHAPES.includes(shape)) throw new RangeError(`Unknown node shape: ${shape}`);
  return shape;
}

// This expression uses only scalar operations shared by WGSL and GLSL.
// Selecting it when building the shader avoids a per-fragment style switch.
export function nodeContourDistance(shape, p) {
  switch (shape) {
    case 'square': return `max(abs(${p}.x), abs(${p}.y))`;
    case 'diamond': return `(0.5 + 0.86602540378 * abs(${p}.x) + 0.5 * abs(${p}.y))`;
    case 'triangle': return `(0.5 + max(-${p}.y, 0.86602540378 * abs(${p}.x) + 0.5 * ${p}.y))`;
    case 'cross':
    case 'star':
    case 'wye': return `(1.0 + glyphSignedDistance(${p}))`;
    default: return `length(${p})`;
  }
}

// Workbench D3 symbol outlines, normalized to the billboard and expressed in
// camera coordinates (positive y is up). Only the chosen contour is emitted.
const POLYGONS = {
  cross: [
    [-1, 1/3], [-1/3, 1/3], [-1/3, 1], [1/3, 1], [1/3, 1/3], [1, 1/3],
    [1, -1/3], [1/3, -1/3], [1/3, -1], [-1/3, -1], [-1/3, -1/3], [-1, -1/3],
  ],
  star: [
    [0, 1], [0.22451399, 0.30901699], [0.95105652, 0.30901699], [0.36327126, -0.11803399],
    [0.58778525, -0.80901699], [0, -0.38196601], [-0.58778525, -0.80901699],
    [-0.36327126, -0.11803399], [-0.95105652, 0.30901699], [-0.22451399, 0.30901699],
  ],
  wye: [
    [0.3660254, -0.21132487], [0.3660254, -0.94337567], [-0.3660254, -0.94337567],
    [-0.3660254, -0.21132487], [-1, 0.15470054], [-0.6339746, 0.78867513],
    [0, 0.42264973], [0.6339746, 0.78867513], [1, 0.15470054],
  ],
};

export function nodeContourFunction(shape, language) {
  const points = POLYGONS[shape];
  if (!points) return '';
  const wgsl = language === 'wgsl';
  const vector = wgsl ? 'vec2<f32>' : 'vec2';
  const count = points.length;
  const vertices = points.map(([x, y]) => `${vector}(${x.toFixed(8)}, ${y.toFixed(8)})`).join(', ');
  const declare = wgsl ? 'let' : 'vec2';
  // Use the same winding test and closest point on each segment for both
  // renderers. All contour vertices are shader constants.
  return `
${wgsl ? `const glyph = array<vec2<f32>, ${count}>(${vertices});
fn glyphSignedDistance(p: vec2<f32>) -> f32 {
  var closest = 16.0;
  var sign = 1.0;
  var a = glyph[${count - 1}];
  for (var i = 0; i < ${count}; i++) {` : `const vec2 glyph[${count}] = vec2[${count}](${vertices});
float glyphSignedDistance(vec2 p) {
  float closest = 16.0;
  float sign = 1.0;
  vec2 a = glyph[${count - 1}];
  for (int i = 0; i < ${count}; i++) {`}
    ${declare} b = glyph[i];
    ${declare} edge = b - a;
    ${declare} delta = p - a;
    ${declare} offset = delta - edge * clamp(dot(delta, edge) / dot(edge, edge), 0.0, 1.0);
    closest = min(closest, dot(offset, offset));
    if ((a.y > p.y) != (b.y > p.y)) {
      if ((edge.x * delta.y > delta.x * edge.y) == (edge.y > 0.0)) { sign = -sign; }
    }
    a = b;
  }
  return sign * sqrt(closest);
}`;
}
