import { NodeShape } from '../../../apiValues.js';

// All distances are in billboard-radius units. The boundary is at one to
// preserve the existing circle shader and its outline threshold exactly.
/** Ordered list of the seven fixed node contours used by the by-id shape cycle. */
export const NODE_SHAPES = Object.freeze(Object.values(NodeShape).filter(shape => shape !== NodeShape.ById));

export function usesShapeIndex(shape) {
  return shape === 'by-id' || shape === 'mapped';
}

function shapeIndexExpression(shape, nodeId) {
  return shape === 'mapped' ? `mappedNodeShape(${nodeId})` : `${nodeId} % ${NODE_SHAPES.length}u`;
}

// Compute this once per vertex. The flat varying keeps the fragment and
// picking passes independent of draw order and of the tracked attribute.
export function assignNodeShapeIndex(shape, target, nodeId) {
  return usesShapeIndex(shape) ? `${target} = ${shapeIndexExpression(shape, nodeId)};` : '';
}

export function validateNodeShape(shape) {
  if (shape === 'y') return 'wye';
  if (shape !== 'by-id' && !NODE_SHAPES.includes(shape)) throw new RangeError(`Unknown node shape: ${shape}`);
  return shape;
}

// This expression uses only scalar operations shared by WGSL and GLSL.
// Selecting it when building the shader avoids a per-fragment style switch.
export function nodeContourDistance(shape, p, shapeIndex) {
  switch (shape) {
    case 'mapped':
    case 'by-id': return `mixedContour(${p}, ${shapeIndex})`;
    case 'square': return `max(abs(${p}.x), abs(${p}.y))`;
    case 'diamond': return `(0.5 + 0.86602540378 * abs(${p}.x) + 0.5 * abs(${p}.y))`;
    case 'triangle': return `(0.5 + max(-${p}.y, 0.86602540378 * abs(${p}.x) + 0.5 * ${p}.y))`;
    case 'cross':
    case 'star':
    case 'wye': return `(1.0 + ${shape}SignedDistance(${p}))`;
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
  if (usesShapeIndex(shape)) {
    const wgsl = language === 'wgsl';
    const helpers = Object.keys(POLYGONS).map((glyph) => nodeContourFunction(glyph, language));
    const signature = wgsl
      ? 'fn mixedContour(p: vec2<f32>, shapeIndex: u32) -> f32'
      : 'float mixedContour(vec2 p, highp uint shapeIndex)';
    const cases = NODE_SHAPES.slice(1).map((glyph, i) =>
      `case ${i + 1}u: { return ${nodeContourDistance(glyph, 'p')}; }`);
    return `${helpers.join('\n')}
${signature} {
  switch (shapeIndex) {
    ${cases.join('\n    ')}
    default: { return length(p); }
  }
}`;
  }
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
${wgsl ? `const ${shape}Vertices = array<vec2<f32>, ${count}>(${vertices});
fn ${shape}SignedDistance(p: vec2<f32>) -> f32 {
  var closest = 16.0;
  var sign = 1.0;
  var a = ${shape}Vertices[${count - 1}];
  for (var i = 0; i < ${count}; i++) {` : `const vec2 ${shape}Vertices[${count}] = vec2[${count}](${vertices});
float ${shape}SignedDistance(vec2 p) {
  float closest = 16.0;
  float sign = 1.0;
  vec2 a = ${shape}Vertices[${count - 1}];
  for (int i = 0; i < ${count}; i++) {`}
    ${declare} b = ${shape}Vertices[i];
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

// Distance from the center to the outermost intersection with a ray. The
// projected direction is in billboard coordinates (positive y points up).
export function nodeRayFunction(shape, wgsl) {
  const v = wgsl ? 'vec2<f32>' : 'vec2';
  const signatures = (name) => wgsl
    ? `fn ${name}(d: vec2<f32>, id: u32) -> f32` : `float ${name}(vec2 d, highp uint id)`;
  function radial(glyph, name) {
    const points = POLYGONS[glyph];
    if (points) {
      const coords = points.map(([x, y]) => `${v}(${x.toFixed(8)}, ${y.toFixed(8)})`).join(', ');
      return `${signatures(name)} {
        ${wgsl ? `let points = array<${v}, ${points.length}>(${coords}); var radius = 0.0;` : `const vec2 points[${points.length}] = vec2[${points.length}](${coords}); float radius = 0.0;`}
        ${wgsl ? 'var' : 'vec2'} a = points[${points.length - 1}];
        for (${wgsl ? 'var' : 'int'} i = 0; i < ${points.length}; i++) {
          ${wgsl ? 'let' : 'vec2'} edge = points[i] - a;
          ${wgsl ? 'let' : 'float'} det = d.x * edge.y - d.y * edge.x;
          if (abs(det) > 1e-6) {
            ${wgsl ? 'let' : 'float'} t = (a.x * d.y - a.y * d.x) / det;
            if (t >= 0.0 && t <= 1.0) { radius = max(radius, (a.x * edge.y - a.y * edge.x) / det); }
          }
          a = points[i];
        }
        return radius;
      }`;
    }
    const expr = {
      circle: '1.0', square: '1.0 / max(max(abs(d.x), abs(d.y)), 1e-6)',
      diamond: '0.5 / max(0.86602540378 * abs(d.x) + 0.5 * abs(d.y), 1e-6)',
      triangle: '0.5 / max(max(-d.y, 0.86602540378 * abs(d.x) + 0.5 * d.y), 1e-6)',
    };
    return `${signatures(name)} { return ${expr[glyph]}; }`;
  }
  if (!usesShapeIndex(shape)) return radial(shape ?? 'circle', 'nodeRay');
  return NODE_SHAPES.map((glyph) => radial(glyph, glyph + 'Ray')).join('\n') +
    `\n${signatures('nodeRay')} {
      switch (${shapeIndexExpression(shape, 'id')}) {
        ${NODE_SHAPES.slice(1).map((glyph, i) => `case ${i + 1}u: { return ${glyph}Ray(d, id); }`).join('\n')}
        default: { return 1.0; }
      }
    }`;
}
