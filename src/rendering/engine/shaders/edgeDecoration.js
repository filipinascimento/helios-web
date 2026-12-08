import { loopVertex, loopCoverage } from './selfLoop.js';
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

// Lanes are signed floats stored two per RG32UI texel after the endpoint pairs.
export function edgeRoutingArguments(routing, wgsl, id, radii, base, loopMode) {
  if (!usesEdgeLanes(routing) && !loopMode) return '';
  const lane = wgsl ? `bitcast<f32>(edgeEndpoints.data[${base} + (${id} >> 1u)][${id} & 1u])`
    : `uintBitsToFloat(texelFetch(u_edgeEndpoints, textureCoord(u_edgeEndpoints, u_edgeLaneBase + (${id} >> 1u)), 0)[${id} & 1u])`;
  const routeArgs = usesEdgeLanes(routing) ? (routing === 'clockwise-lanes' ? `, ${lane}` : `, ${lane}, ${radii}`) : '';
  const loopArgs = loopMode ? `, sourceId == targetId, (${radii}).x, ${loopMode === 'ranked' ? lane : '0.0'}` : '';
  return routeArgs + loopArgs;
}

// "clockwise-lanes" specializes the same public mode for graphs with parallel pairs.
export function usesCurveCoverage(routing) {
  return routing === 'curved' || routing === 'clockwise' || routing === 'clockwise-lanes';
}

export function usesEdgeLanes(routing) {
  return routing === 'offset' || routing === 'curved' || routing === 'clockwise-lanes';
}

export function edgeCoverageFunction(wgsl, routing = 'off', loopMode = '') {
  const curved = usesCurveCoverage(routing);
  const f = wgsl ? 'let' : 'float';
  const signature = wgsl
    ? `fn edgeCovered(local: vec4<f32>${curved || loopMode ? ', curve: vec4<f32>' : ''}) -> bool`
    : `bool edgeCovered(vec4 local${curved || loopMode ? ', vec4 curve' : ''})`;
  return `${signature} {${loopMode ? '\n    ' + loopCoverage(wgsl) : ''}
    ${(routing === 'clockwise' || routing === 'clockwise-lanes') ? `// Quadratic shaft in source-to-target screen coordinates. curve.w is the
    // height at the arrow base; the terminal tangent points at the target.
    if (local.x < local.y) {
      ${f} t = clamp(local.x / max(local.y, 1e-8), 0.0, 1.0);
      ${f} a = (4.0 * curve.y + curve.w) / max(local.y, 1e-8);
      ${f} b = -8.0 * curve.y / max(local.y, 1e-8);
      ${f} slope = a + b * t;
      ${f} center = t * (4.0 * curve.y * (1.0 - t) + curve.w);
      if (abs(curve.x - center) > curve.z * sqrt(1.0 + slope * slope)) { return false; }
      if (local.z == 0.0) { return true; }
      ${f} along = local.x * (1.0 + 0.5 * (a*a + a*b*t + b*b*t*t/3.0));
      return fract(along / local.w) < 0.625;
    }` : curved ? `// A smooth arch with horizontal tangents joins the solid head at its base.
    // All four varyings have the same perspective factor, which cancels in ratios.
    if (curve.y != 0.0 && local.x < local.y) {
      ${f} t = clamp(local.x / max(local.y, 1e-8), 0.0, 1.0);
      ${f} phase = 3.14159265 * t;
      ${f} k = 3.14159265 * curve.y / max(local.y, 1e-8);
      ${f} slope = k * sin(2.0 * phase);
      ${f} sine = sin(phase);
      if (abs(curve.x - curve.y * sine * sine) > curve.z * sqrt(1.0 + slope * slope)) { return false; }
      if (local.z == 0.0) { return true; }
      // Integral of 1 + slope²/2 along the arch. Bounding |k| to 0.72
      // keeps the projected dash spacing close to true arc length.
      ${f} along = local.x + 0.25 * k * k * local.y * (t - sin(4.0 * phase) / 12.5663706);
      return fract(along / local.w) < 0.625;
    }` : ''}
    return local.z == 0.0 || local.x >= local.y || fract(local.x / local.w) < 0.625;
  }`;
}

// Construct the decorated quad directly in clip space. Multiplying the
// logical-pixel coordinates by clip.w cancels perspective interpolation in
// the coverage test. Depth still interpolates from the original endpoints.
export function edgeQuadFunction(wgsl, routing = 'off', loopMode = '') {
  const routed = routing === 'offset' || routing === 'curved';
  const clockwise = routing === 'clockwise' || routing === 'clockwise-lanes';
  const curved = usesCurveCoverage(routing);
  const f = wgsl ? 'let' : 'float';
  const v2 = wgsl ? 'vec2<f32>' : 'vec2';
  const v4 = wgsl ? 'vec4<f32>' : 'vec4';
  const let2 = wgsl ? 'let' : 'vec2';
  const let4 = wgsl ? 'let' : 'vec4';
  const signature = wgsl ? `
struct DecoratedVertex { clip: vec4<f32>, local: vec4<f32>, fraction: f32 ${curved || loopMode ? ", curve: vec4<f32>" : ""} };
fn decoratedQuad(a: vec4<f32>, b: vec4<f32>, up: vec4<f32>, viewport: vec2<f32>,
                 corner: vec2<f32>, widths: vec2<f32>, trims: vec2<f32>, style: u32, arrowConfig: vec2<f32>${routed ? ", lane: f32, radii: vec2<f32>" : routing === 'clockwise-lanes' ? ", lane: f32" : ""}${loopMode ? ", isLoop: bool, loopNodeRadius: f32, loopRank: f32" : ""}) -> DecoratedVertex` : `
struct DecoratedVertex { vec4 clip; vec4 local; float fraction; ${curved || loopMode ? "vec4 curve;" : ""} };
DecoratedVertex decoratedQuad(vec4 a, vec4 b, vec4 up, vec2 viewport,
                             vec2 corner, vec2 widths, vec2 trims, uint style, vec2 arrowConfig${routed ? ", float lane, vec2 radii" : routing === 'clockwise-lanes' ? ", float lane" : ""}${loopMode ? ", bool isLoop, float loopNodeRadius, float loopRank" : ""})`;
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
    ${f} pxB = length(((b + up).xy / max(b.w + up.w, 1e-6) - end) * halfViewport);${loopMode ? '\n    ' + loopVertex(wgsl) : ''}
    ${routed ? `${let2} projectedRadius = radii * ${v2}(pxA, pxB);
    ${f} laneRadius = min(projectedRadius.x, projectedRadius.y);` : ''}
    ${routed ? `${f} shift = lane * laneRadius * ${curved ? '0.35' : '0.8'};
    ${let2} trimPx = trims * ${v2}(pxA, pxB);
    ${let2} inset = sqrt(max(trimPx * trimPx - ${v2}(shift * shift), ${v2}(0.0)));`
    : `${let2} inset = trims * ${v2}(pxA, pxB);`}
    ${f} shaft = span - inset.x - inset.y;
    if (shaft <= 0.001 || min(a.w, b.w) <= 0.000001) {
      result.clip = ${v4}(2.0, 2.0, 2.0, 1.0);
      result.local = ${v4}(0.0, 0.0, 0.0, 1.0);
      ${curved || loopMode ? `result.curve = ${v4}(0.0);` : ''}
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
    ${clockwise ? `// Positive screen-space normal puts a left-to-right shaft above its chord.
    // The upper bound limits fragment overdraw on long projected edges.
    ${f} bend = min(headBase * 0.18, 36.0) * ${routing === 'clockwise-lanes' ? '(0.62 + 0.38 * lane)' : '0.62'};
    ${f} baseHeight = 4.0 * bend * headLength / shaft;
    ${f} maxSlope = (4.0 * bend + baseHeight) / max(headBase, 1e-6);
    ${f} outer = halfSpan * sqrt(1.0 + maxSlope * maxSlope);
    ${f} top = ${wgsl ? 'select(0.0, bend + baseHeight, corner.y > 0.0)' : '(corner.y > 0.0 ? bend + baseHeight : 0.0)'};
    ${f} headSide = corner.y * halfSpan + 4.0 * bend * (shaft - along) / shaft;
    ${f} side = ${wgsl ? 'select(corner.y * outer + top, headSide, corner.x >= 2.0)' : '(corner.x >= 2.0 ? headSide : corner.y * outer + top)'};
    result.curve = ${v4}(side, bend, halfWidth, baseHeight) * center.w;` : curved ? `${f} bend = lane * min(headBase * 0.23, max(14.0, 1.3 * laneRadius));
    // A tight quad bounds the arch. Nodes on a single lane use the ordinary shaft.
    ${f} maxSlope = 3.14159265 * bend / max(headBase, 1e-6);
    ${f} outer = halfSpan * sqrt(1.0 + maxSlope * maxSlope);
    ${f} side = ${wgsl ? 'select(corner.y * outer + select(min(0.0, bend), max(0.0, bend), corner.y > 0.0), corner.y * halfSpan, corner.x >= 2.0)' : '(corner.x >= 2.0 ? corner.y * halfSpan : corner.y * outer + (corner.y > 0.0 ? max(0.0, bend) : min(0.0, bend)))'};
    result.curve = ${v4}(side, bend, halfWidth, 1.0) * center.w;`
    : `${f} side = corner.y * halfSpan${routing === 'offset' ? ' + shift' : ''};${loopMode ? ` result.curve = ${v4}(0.0);` : ''}`}
    ${let2} xy = center.xy + normal * (side${routing === 'curved' ? ' + shift' : ''}) * center.w / halfViewport;
    result.clip = ${v4}(xy, center.z, center.w);
    result.local = ${v4}(along, headBase, ${wgsl ? 'f32' : 'float'}(style & 1u), dashPeriod) * center.w;
    result.fraction = fraction;
    return result;
  }`;
}
