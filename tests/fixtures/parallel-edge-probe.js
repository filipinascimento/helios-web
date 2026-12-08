// Read visible shaft interiors and clear gaps, then pick those same pixels.
export async function probeParallelEdges(mode) {
  const h = window.__helios;
  h.cameraControls({ autoFit: false });
  h.stopCameraTransition();
  h.edgeRouting(mode).nodeSizeBase(22).edgeWidthBase(2);
  const camera = h.renderer.camera;
  camera.rotation.set([0, 0, 0, 1]);
  camera.zoom = 1.5;
  camera.distance = 450;
  camera.setTarget([0, 0, 0]);
  h.enableAttributeTracking('$index', '$index', { resolutionScale: 1, trackDepth: true });
  const { width, height } = h.layers.canvas.getBoundingClientRect();
  const m = camera.getUniforms().viewProjection;
  const w = m[7] * 60 + m[15];
  const row = (1 - (m[5] * 60 + m[13]) / w) * height / 2;
  const scale = m[5] * height / (2 * w);
  const png = await h.exportFigureBlob({ format: 'png', preset: 'custom', width, height,
    transparentBackground: true, supersampling: 1, includeLabels: false, includeLegends: false });
  const bmp = await createImageBitmap(png);
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  const pixels = ctx.getImageData(0, 0, width, height).data;
  await h.renderAttributeTracking();
  const ids = new Set(), misses = [], gaps = [];
  let maxDistance = 0;
  for (let x = Math.floor(width / 2) - 10; x <= width / 2 + 10; x += 3) {
    const runs = [];
    for (let y = Math.floor(row - 23 * scale); y < row + 23 * scale; y++) {
      const alpha = pixels[(y * width + x) * 4 + 3];
      const ink = alpha > 80;
      if (ink !== runs.at(-1)?.ink) runs.push({ ink, y, length: 0 });
      runs.at(-1).length++;
    }
    for (const run of runs) {
      if (run.length < 2) continue;
      const y = run.y + Math.floor(run.length / 2);
      const { edge } = await h.attributeTracker.pick(x + 0.5, y + 0.5);
      if (run.ink) {
        ids.add(edge);
        if (edge < 0) misses.push([x, y]);
        maxDistance = Math.max(maxDistance, Math.abs(y - row));
      } else if (run.length > 3 && edge >= 0) {
        gaps.push([edge, x, y]);
      }
    }
  }
  return { ids: [...ids].sort(), misses, gaps, maxDistance, backend: h.renderer.device.type };
}
