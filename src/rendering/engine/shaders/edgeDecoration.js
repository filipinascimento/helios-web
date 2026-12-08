import { EdgeArrowHead, EdgeDecoration } from '../../../apiValues.js';

// Bits 0 and 1 mean dashed shaft and target arrow, respectively. All four
// cases use one strip per original edge and keep the original pick identity.
/** Ordered fixed edge styles for menus. For per-edge styles use EdgeDecoration.StateBits. */
export const EDGE_DECORATIONS = Object.freeze([EdgeDecoration.Solid, EdgeDecoration.Dashed, EdgeDecoration.Arrow, EdgeDecoration.DashedArrow]);

// These two custom state bits are interpreted as style only when callers
// explicitly select the state-bits palette. Built-in interaction bits are low.
/** Per-edge bits for dashed shafts and arrowheads. Combine DASHED and ARROW with bitwise OR. */
export const EDGE_DECORATION_FLAGS = Object.freeze({ DASHED: 0x10000000, ARROW: 0x20000000 });

export const EDGE_DECORATION_MASK = EDGE_DECORATION_FLAGS.DASHED | EDGE_DECORATION_FLAGS.ARROW;

export function decorationBits(value) {
  const code = typeof value === 'string' ? EDGE_DECORATIONS.indexOf(value) : Number(value);
  return Number.isInteger(code) && code >= 0 && code < 4 ? code * EDGE_DECORATION_FLAGS.DASHED : 0;
}

/** Ordered list of global head shapes: triangle, diamond and bar. */
export const EDGE_ARROW_HEADS = Object.freeze(Object.values(EdgeArrowHead));

export function validateEdgeArrowHead(value) {
  if (!EDGE_ARROW_HEADS.includes(value)) throw new RangeError(`Unknown arrowhead: ${value}`);
  return value;
}

export function validateEdgeArrowScale(value) {
  if (!Number.isFinite(value) || value < 0) throw new RangeError('Arrowhead scale must be a finite nonnegative number');
  return value;
}

export function splitEdgeStyleBits(style, wgsl) {
  if (style !== 'state-bits') return '';
  const shift = Math.log2(EDGE_DECORATION_FLAGS.DASHED);
  const mask = EDGE_DECORATION_FLAGS.DASHED | EDGE_DECORATION_FLAGS.ARROW;
  return `${wgsl ? 'let' : 'uint'} mappedDecoration = (state >> ${shift}u) & 3u;
  state = state & ~${mask}u;`;
}

export function validateEdgeDecoration(value) {
  if (value !== 'by-id' && value !== 'state-bits' && !EDGE_DECORATIONS.includes(value)) {
    throw new RangeError(`Unknown edge decoration: ${value}`);
  }
  return value;
}

export function edgeStyleExpression(style, id) {
  if (style === 'state-bits') return 'mappedDecoration';
  return style === 'by-id' ? `(${id} & 3u)` : `${EDGE_DECORATIONS.indexOf(style)}u`;
}

// The first four vertices are the original shaft quad. The remaining vertices form
// the head in the same strip, with two zero-area triangles at its base.
export const EDGE_STRIP_CORNERS = new Float32Array([0, 1, 0, -1, 1, 1, 1, -1, 2, 1, 2, -1, 3, 1, 3, -1]);

export function edgeStripVertexCount(style, head) {
  if (!style || style === 'solid' || style === 'dashed') return 4;
  return head === 'bar' ? 8 : 7;
}

export function edgeCoverageFunction(wgsl) {
  const signature = wgsl
    ? 'fn edgeCovered(local: vec4<f32>) -> bool'
    : 'bool edgeCovered(vec4 local)';
  return `${signature} {
    return local.z == 0.0 || local.x >= local.y || fract(local.x / local.w) < 0.625;
  }`;
}

// Construct the decorated quad directly in clip space. Multiplying the
// logical-pixel coordinates by clip.w cancels perspective interpolation in
// the coverage test. Depth still interpolates from the original endpoints.
export function edgeQuadFunction(wgsl) {
  const f = wgsl ? 'let' : 'float';
  const v2 = wgsl ? 'vec2<f32>' : 'vec2';
  const v4 = wgsl ? 'vec4<f32>' : 'vec4';
  const let2 = wgsl ? 'let' : 'vec2';
  const let4 = wgsl ? 'let' : 'vec4';
  const signature = wgsl ? `
struct DecoratedVertex { clip: vec4<f32>, local: vec4<f32>, fraction: f32 };
fn decoratedQuad(a: vec4<f32>, b: vec4<f32>, up: vec4<f32>, viewport: vec2<f32>,
                 corner: vec2<f32>, widths: vec2<f32>, trims: vec2<f32>, style: u32, arrowConfig: vec2<f32>) -> DecoratedVertex` : `
struct DecoratedVertex { vec4 clip; vec4 local; float fraction; };
DecoratedVertex decoratedQuad(vec4 a, vec4 b, vec4 up, vec2 viewport,
                             vec2 corner, vec2 widths, vec2 trims, uint style, vec2 arrowConfig)`;
  return `
${signature} {
    ${wgsl ? 'var result: DecoratedVertex;' : 'DecoratedVertex result;'}
    ${let2} halfViewport = max(viewport * 0.5, ${v2}(0.5));
    ${let2} start = a.xy / max(a.w, 1e-6);
    ${let2} end = b.xy / max(b.w, 1e-6);
    ${let2} delta = (end - start) * halfViewport;
    ${f} span = length(delta);
    ${let2} direction = delta / max(span, 1e-6);
    ${let2} normal = ${v2}(-direction.y, direction.x);
    ${f} pxA = length(((a + up).xy / max(a.w + up.w, 1e-6) - start) * halfViewport);
    ${f} pxB = length(((b + up).xy / max(b.w + up.w, 1e-6) - end) * halfViewport);
    ${let2} inset = trims * ${v2}(pxA, pxB);
    ${f} shaft = span - inset.x - inset.y;
    if (shaft <= 0.001 || min(a.w, b.w) <= 0.000001) {
      result.clip = ${v4}(2.0, 2.0, 2.0, 1.0);
      result.local = ${v4}(0.0, 0.0, 0.0, 1.0);
      result.fraction = 0.0;
      return result;
    }
    ${f} arrow = ${wgsl ? 'f32' : 'float'}((style >> 1u) & 1u);
    // arrowConfig contains the global scale and head index (triangle, diamond, bar).
    ${f} headWidth = min(max(3.5, widths.y * pxB * 1.6) * arrowConfig.x, shaft * 0.16) * arrow;
    ${f} aspect = ${wgsl ? 'select(2.4, 0.45, arrowConfig.y == 2.0)' : '(arrowConfig.y == 2.0 ? 0.45 : 2.4)'};
    ${f} headLength = min(headWidth * aspect, shaft * 0.40);
    ${f} headBase = shaft - headLength;
    ${f} distanceAlong = ${wgsl ? 'select(min(corner.x, 1.0) * headBase, shaft, corner.x == 3.0)' : '(corner.x == 3.0 ? shaft : min(corner.x, 1.0) * headBase)'};
    ${f} diamondOffset = ${wgsl ? 'select(0.0, 0.5 * headLength, corner.x == 2.0 && arrowConfig.y == 1.0)' : '(corner.x == 2.0 && arrowConfig.y == 1.0 ? 0.5 * headLength : 0.0)'};
    ${f} along = distanceAlong + diamondOffset;
    ${f} fraction = along / shaft;
    ${let2} pixelWidths = widths * ${v2}(pxA, pxB);
    ${f} halfWidth = 0.5 * mix(pixelWidths.x, pixelWidths.y, fraction);
    // One period for the whole shaft keeps tapered edges in phase. Use four
    // mean stroke widths per repeat, with a legible floor for thin strokes.
    ${f} dashPeriod = max(12.0, 2.0 * (pixelWidths.x + pixelWidths.y));
    ${f} envelope = ${wgsl ? 'select(halfWidth, headWidth, corner.x >= 2.0)' : '(corner.x >= 2.0 ? headWidth : halfWidth)'};
    ${f} halfSpan = ${wgsl ? 'select(envelope, 0.0, corner.x == 3.0 && arrowConfig.y != 2.0)' : '(corner.x == 3.0 && arrowConfig.y != 2.0 ? 0.0 : envelope)'};
    ${f} t = (inset.x + along) / span;
    // Convert the screen fraction back into the segment's homogeneous parameter.
    ${f} worldT = (t * a.w) / max(mix(b.w, a.w, t), 1e-6);
    ${let4} center = mix(a, b, worldT);
    ${let2} xy = center.xy + normal * (corner.y * halfSpan) * center.w / halfViewport;
    result.clip = ${v4}(xy, center.z, center.w);
    result.local = ${v4}(along, headBase, ${wgsl ? 'f32' : 'float'}(style & 1u), dashPeriod) * center.w;
    result.fraction = fraction;
    return result;
  }`;
}
