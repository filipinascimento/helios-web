// The first four strip vertices bound a camera-facing circle. All additional
// head-strip vertices collapse onto its right side. Color and pick passes use
// the same analytic shaft and head coverage in logical screen pixels.
export function loopVertex(wgsl) {
  const f = wgsl ? 'let' : 'float';
  const v = wgsl ? 'let' : 'vec2';
  const v2 = wgsl ? 'vec2<f32>' : 'vec2';
  const v4 = wgsl ? 'vec4<f32>' : 'vec4';
  const cast = wgsl ? 'f32' : 'float';
  return `if (isLoop && a.w > 0.000001) {
      ${f} nodePx = max(0.0, loopNodeRadius * pxA);
      // Consecutive sparse-ID ranks spread by the golden angle. Additional
      // turns grow outward so loops sharing a node remain distinguishable.
      ${f} angle = 2.39996323 * loopRank;
      ${v} axis = ${v2}(sin(angle), cos(angle));
      ${v} right = ${v2}(axis.y, -axis.x);
      ${f} r = max(10.0, nodePx * 1.2) * (1.0 + 0.16 * sqrt(loopRank));
      ${f} w = max(0.0, 0.25 * (widths.x + widths.y) * pxA);
      ${f} head = min(r * 0.4, max(3.5, 3.2 * w) * arrowConfig.x) * ${cast}((style >> 1u) & 1u);
      ${f} extent = r + max(w, head) + 1.0;
      ${v} local = ${v2}(2.0 * min(corner.x, 1.0) - 1.0, corner.y) * extent;
      ${v} offset = axis * (r + local.y) + right * local.x;
      result.clip = ${v4}(a.xy + offset * a.w / halfViewport, a.z, a.w);
      // A negative dash period identifies the loop quad in this specialization.
      result.local = ${v4}(local, ${cast}(style) + 4.0 * arrowConfig.y, -max(12.0, 8.0 * w));
      result.curve = ${v4}(r, w, 2.0 * asin(clamp(0.5 * nodePx / r, 0.0, 1.0)), head);
      result.fraction = clamp(0.5 + 0.5 * local.x / r, 0.0, 1.0);
      return result;
    }`;
}

export function loopCoverage(wgsl) {
  const f = wgsl ? 'let' : 'float';
  return `if (local.w < 0.0) {
      ${f} r = curve.x;
      ${f} gap = curve.z;
      ${f} head = curve.w;
      ${f} headType = floor(local.z / 4.0);
      ${f} headLength = head * ${wgsl ? 'select(2.4, 0.45, headType == 2.0)' : '(headType == 2.0 ? 0.45 : 2.4)'};
      ${f} distanceFromPath = abs(length(local.xy) - r);
      if (curve.y <= 0.0 || distanceFromPath > max(curve.y, head)) { return false; }
      ${f} angle = ${wgsl ? 'atan2' : 'atan'}(-local.x, -local.y);
      ${f} phase = ${wgsl ? 'select(angle, angle + 6.28318531, angle < 0.0)' : '(angle < 0.0 ? angle + 6.28318531 : angle)'};
      ${f} back = (6.28318531 - gap - phase) * r;
      if (phase < gap || back < 0.0) { return false; }
      // Measure the head along the returning arc so its base meets the shaft
      // at every arrow scale and its tip follows the tangent into the node.
      if (headLength > 0.0 && back <= headLength) {
        ${f} t = back / headLength;
        ${f} profile = ${wgsl ? 'select(select(t, 1.0 - abs(2.0*t-1.0), headType == 1.0), 1.0, headType == 2.0)' : '(headType == 2.0 ? 1.0 : (headType == 1.0 ? 1.0 - abs(2.0*t-1.0) : t))'};
        return distanceFromPath <= head * profile;
      }
      if (distanceFromPath > curve.y) { return false; }
      return (${wgsl ? 'u32' : 'uint'}(local.z + 0.5) & 1u) == 0u || fract((phase - gap) * r / -local.w) < 0.625;
    }`;
}
