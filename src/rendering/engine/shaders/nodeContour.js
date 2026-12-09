import { NODE_SHAPE_MASK } from '../../../pipeline/constants.js';
import { NodeShape } from '../../../apiValues.js';

// All distances are in billboard-radius units. The boundary is at one to
// preserve the existing circle shader and its outline threshold exactly.
/** The array index is the stored shape code. Append new variants to preserve existing codes. */
export const NODE_SHAPES = Object.freeze(Object.values(NodeShape).filter(shape => shape !== NodeShape.ById));

export function usesShapeIndex(shape) {
  return shape === 'by-id' || shape === 'mapped';
}

function shapeIndexExpression(shape, nodeId) {
  return shape === 'mapped' ? `mappedNodeShape(${nodeId})` : `${nodeId} % ${NODE_SHAPES.length}u`;
}

// Bake the per-glyph scale into both the fixed and mapped vertex shaders.
export function nodeVertexRadius(shape, size, nodeId, wgsl) {
  const declaration = wgsl ? 'let' : 'float';
  const base = `${size} * 0.5`;
  if (!usesShapeIndex(shape)) {
    const scale = SHAPE_SCALES[shape];
    return `${declaration} radius = ${base}${scale && scale !== 1 ? ' * ' + scale : ''};`;
  }
  const scales = NODE_SHAPES.map(key => SHAPE_SCALES[key].toFixed(9)).join(', ');
  const values = wgsl ? `array<f32, 7>(${scales})` : `float[7](${scales})`;
  return `${wgsl ? 'let' : 'uint'} glyphIndex = ${shapeIndexExpression(shape, nodeId)};
    ${declaration} radius = ${base} * ${values}[glyphIndex];`;
}

export function nodeRenderStyleDeclaration(shape, wgsl) {
  if (shape !== 'mapped') return '';
  return wgsl ? `@group(1) @binding(0) var<storage, read> nodeRenderStyle: array<u32>;
fn mappedNodeShape(id: u32) -> u32 {
  let glyph = nodeRenderStyle[id] & ${NODE_SHAPE_MASK}u;
  return select(0u, glyph, glyph < ${NODE_SHAPES.length}u);
}` : `uniform highp usampler2D u_nodeRenderStyle;
uint mappedNodeShape(uint id) {
  uint width = uint(textureSize(u_nodeRenderStyle, 0).x);
  uint glyph = texelFetch(u_nodeRenderStyle, ivec2(id % width, id / width), 0).x & ${NODE_SHAPE_MASK}u;
  return glyph < ${NODE_SHAPES.length}u ? glyph : 0u;
}`;
}

export function assignNodeShapeIndex(shape, target) {
  return usesShapeIndex(shape) ? `${target} = glyphIndex;` : '';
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
export const POLYGONS = {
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

function polygonArea(points) {
  let twiceArea = 0;
  for (const [i, [x, y]] of points.entries()) {
    const [nextX, nextY] = points[(i + 1) % points.length];
    twiceArea += x * nextY - nextX * y;
  }
  return Math.abs(twiceArea) / 2;
}

const areas = { circle: Math.PI, square: 4, diamond: 2 / Math.sqrt(3), triangle: 3 * Math.sqrt(3) / 4 };
for (const [shape, points] of Object.entries(POLYGONS)) areas[shape] = polygonArea(points);
export const SHAPE_SCALES = Object.fromEntries(Object.entries(areas).map(([shape, area]) => [shape, Math.sqrt(Math.PI / area)]));
// Pull the five long tips inward by 15% relative to the equal-area star.
SHAPE_SCALES.star *= 0.85;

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
