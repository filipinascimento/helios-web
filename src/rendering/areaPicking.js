// Coordinates are pixels of the graph viewport, measured from its top-left.
// A pixel belongs to the gesture when its center lies inside the area.
export function areaPolygon(area) {
  if (area?.rectangle && area?.polygon) throw new TypeError('Provide either a rectangle or a polygon');
  if (Array.isArray(area?.rectangle) && area.rectangle.length === 4 && area.rectangle.every(Number.isFinite)) {
    const [x0, y0, x1, y1] = area.rectangle;
    return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  }
  if (Array.isArray(area?.polygon) && area.polygon.length >= 3 &&
    area.polygon.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))) {
    return area.polygon.map(([x, y]) => [x, y]);
  }
  throw new TypeError('An area requires four finite rectangle coordinates or at least three finite polygon points');
}

export async function readAreaNodeIds(device, target, polygon, scaleX, scaleY) {
  const points = polygon.map(([x, y]) => [x * scaleX, y * scaleY]);
  let left = target.width;
  let right = 0;
  let top = target.height;
  let bottom = 0;
  for (const [x, y] of points) {
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  left = Math.max(0, Math.ceil(left - 0.5));
  top = Math.max(0, Math.ceil(top - 0.5));
  right = Math.min(target.width, Math.ceil(right - 0.5));
  bottom = Math.min(target.height, Math.ceil(bottom - 0.5));
  const width = right - left;
  const height = bottom - top;
  if (width <= 0 || height <= 0) return [];

  // Read only the bounding rectangle once, on commit. Both the r32uint WebGPU
  // target and packed RGBA8 WebGL target encode ID+1 in little-endian bytes.
  const flipY = device.type === 'webgl2';
  const bytes = await device.readPixels(target, { x: left, y: flipY ? target.height - bottom : top, width, height });
  if (bytes?.byteLength !== width * height * 4) throw new Error('Could not read the node picking region');
  const pixels = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const result = new Set();
  const crossings = [];
  for (let y = top; y < bottom; y++) {
    const center = y + 0.5;
    crossings.length = 0;
    // Even-odd scan conversion supports concave and self-intersecting lassos.
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const a = points[j];
      const b = points[i];
      if ((a[1] > center) === (b[1] > center)) continue;
      crossings.push(a[0] + (center - a[1]) * (b[0] - a[0]) / (b[1] - a[1]));
    }
    crossings.sort((a, b) => a - b);
    const row = (flipY ? bottom - 1 - y : y - top) * width;
    for (let i = 0; i + 1 < crossings.length; i += 2) {
      const start = Math.max(left, Math.ceil(crossings[i] - 0.5));
      const end = Math.min(right, Math.ceil(crossings[i + 1] - 0.5));
      for (let x = start; x < end; x++) {
        const code = pixels.getUint32(4 * (row + x - left), true);
        if (code) result.add(code - 1);
      }
    }
  }
  return Array.from(result);
}
