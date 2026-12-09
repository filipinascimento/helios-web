// Projected device depth is linear along an edge's screen-space chord. Routing
// displaces the shaft normal to that chord, so the same depth cuts also work for
// offset lanes, curves, dashes and arrowheads.
function upperBound(sorted, value) {
  let low = 0,
    high = sorted.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (sorted[middle] <= value) low = middle + 1;
    else high = middle;
  }
  return low;
}

export function figureNodeDepths(nodeElements) {
  return [...new Set(nodeElements.map((node) => node.z))].sort((a, b) => a - b);
}

const coord = (value) => Number(value.toFixed(5));

// Keep each original edge as one editable object. When its depth varies,
// paint clipped references to that object at their respective depths. This
// preserves path editing, dash phase, gradients and the single arrowhead.
export function appendDepthOrderedEdge(edges, defs, id, xml, a, b, rect, depths, multipleEdges) {
  const average = (a.z + b.z) / 2;
  const span = Math.hypot(b.x - a.x, b.y - a.y);
  if (a.z === b.z || span < 1) {
    edges.push({ z: average, xml });
    return;
  }

  const ux = (b.x - a.x) / span,
    uy = (b.y - a.y) / span;
  const cx = rect.x + rect.width / 2 - a.x,
    cy = rect.y + rect.height / 2 - a.y;
  const center = cx * ux + cy * uy,
    normal = -cx * uy + cy * ux;
  const along = (Math.abs(ux) * rect.width + Math.abs(uy) * rect.height) / 2 + 1;
  const across = (Math.abs(uy) * rect.width + Math.abs(ux) * rect.height) / 2 + 1;
  const left = Math.max(0, center - along),
    right = Math.min(span, center + along);
  if (right <= left) {
    edges.push({ z: average, xml });
    return;
  }

  const depthAt = (x) => a.z + (b.z - a.z) * (x / span);
  const startZ = depthAt(left),
    endZ = depthAt(right);
  const first = upperBound(depths, Math.min(startZ, endZ));
  let last = upperBound(depths, Math.max(startZ, endZ));
  if (last > first && depths[last - 1] === Math.max(startZ, endZ)) last--;

  // Split at node planes so an edge can pass behind one node and in front
  // of another. Bound work for dense forced-vector exports. Between planes,
  // use short strips to approximate edge/edge crossings.
  const sections = Math.min(16, Math.ceil((right - left) / 32));
  const planes = Math.min(last - first, sections);
  const cuts = [];
  for (let i = 0; i < planes; i++) {
    const index = first + Math.floor(((i + 0.5) * (last - first)) / planes);
    const cut = ((depths[index] - a.z) / (b.z - a.z)) * span;
    if (cut > left + 0.05 && cut < right - 0.05) cuts.push(cut);
  }
  cuts.sort((x, y) => x - y);
  cuts.push(right);
  const stops = [left];
  const maxGap = Math.max(32, (right - left) / sections);
  for (const cut of cuts) {
    const previous = stops[stops.length - 1];
    if (cut !== right && cut - previous < 0.05) continue;
    const pieces = multipleEdges ? Math.ceil((cut - previous) / maxGap) : 1;
    for (let i = 1; i < pieces; i++) stops.push(previous + ((cut - previous) * i) / pieces);
    stops.push(cut);
  }
  if (stops.length === 2) {
    edges.push({ z: (startZ + endZ) / 2, xml });
    return;
  }
  defs.push(xml);
  const lo = normal - across, hi = normal + across;
  const point = (u, v) => `${coord(a.x + u * ux - v * uy)},${coord(a.y + u * uy + v * ux)}`;
  for (let i = 1; i < stops.length; i++) {
    const x = i === 1 ? center - along : stops[i - 1];
    const end = i === stops.length - 1 ? center + along : stops[i];
    const polygon = [point(x, lo), point(end, lo), point(end, hi), point(x, hi)].join(' ');
    const clip = `edge-depth-${id}-${i}`;
    defs.push(`<clipPath id="${clip}"><polygon points="${polygon}" shape-rendering="crispEdges"/></clipPath>`);
    edges.push({
      z: depthAt((stops[i - 1] + stops[i]) / 2),
      xml: `<use href="#edge-${id}" xlink:href="#edge-${id}" clip-path="url(#${clip})"/>`,
    });
  }
}
