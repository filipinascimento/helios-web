// Compare the graph-only export to the ID target at identical CSS coordinates.
export async function probeEdgeDecorations() {
  const h = window.__helios;
  h.cameraControls({ autoFit: false });
  h.stopCameraTransition();
  const camera = h.renderer.camera;
  // Keep the sample rows horizontal in perspective and orthographic views.
  h.nodeSizeBase(24).edgeWidthBase(3);
  camera.zoom = 1;
  camera.distance = 650;
  camera.rotation.set([0, 0, 0, 1]);
  camera.setTarget([0, 0, 0]);
  h.enableAttributeTracking('$index', '$index', { resolutionScale: 1, trackDepth: true });
  const { width, height } = h.layers.canvas.getBoundingClientRect();
  const m = h.renderer.camera.getUniforms().viewProjection;
  const project = (x, y) => {
    const w = m[3] * x + m[7] * y + m[15];
    return [(1 + (m[0] * x + m[4] * y + m[12]) / w) * width / 2,
      (1 - (m[1] * x + m[5] * y + m[13]) / w) * height / 2];
  };
  const png = await h.exportFigureBlob({ format: 'png', preset: 'custom', width, height,
    transparentBackground: true, supersampling: 1, includeLabels: false, includeLegends: false });
  const bitmap = await createImageBitmap(png);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const alpha = (x, y) => pixels[4 * (y * canvas.width + x) + 3];
  await h.renderAttributeTracking();
  const pick = (x, y) => h.attributeTracker.pick(x + 0.5, y + 0.5);
  const rows = [];
  for (let row = 0; row < 4; row++) {
    const [cx, cy] = project(0, 60 - row * 40).map(Math.floor);
    const [tx] = project(100, 60 - row * 40).map(Math.floor);
    const hits = new Set();
    const misses = new Set();
    for (let x = cx; x < cx + 24; x++) {
      // Sample the interiors of dashes and gaps, away from an AA boundary.
      const coverage = [x - 1, x, x + 1].map((u) => alpha(u, cy));
      if (coverage.every((a) => a >= 70)) hits.add((await pick(x, cy)).edge);
      if (coverage.every((a) => a === 0)) misses.add((await pick(x, cy)).edge);
    }
    let wing = null;
    if (row >= 2) {
      let shaftHalf = 0;
      // The dashed shaft can start in a gap. Measure its widest center sample.
      for (let x = cx; x < cx + 20; x++) {
        let y = cy;
        while (y < cy + 20 && alpha(x, y) >= 70) y++;
        shaftHalf = Math.max(shaftHalf, y - cy);
      }
      for (let x = tx - 35; x < tx && wing == null; x++) {
        const y = cy + shaftHalf + 1;
        if (alpha(x, y) < 70) continue;
        const result = await pick(x, y);
        if (result.node === -1 && result.edge === row) wing = result.edge;
      }
    }
    rows.push({ hits: [...hits], misses: [...misses], wing });
  }
  return rows;
}
