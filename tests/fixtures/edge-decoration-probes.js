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

// Measure both arrow rows with zero-radius nodes so the tip remains visible.
export async function probeGlobalArrowheads() {
  const h = window.__helios;
  h.cameraControls({ autoFit: false });
  h.stopCameraTransition();
  h.nodeSizeBase(0).nodeSizeScale(0).edgeWidthBase(4).edgeWidthScale(0).edgeWidthClampToNodeDiameter(false);
  const camera = h.renderer.camera;
  camera.rotation.set([0, 0, 0, 1]);
  camera.zoom = 1;
  camera.distance = 600;
  camera.setTarget([0, 0, 0]);
  h.enableAttributeTracking('$index', '$index', { resolutionScale: 1 });
  const { width, height } = h.layers.canvas.getBoundingClientRect();
  const m = camera.getUniforms().viewProjection;
  const targetPixel = (y) => {
    const w = 100 * m[3] + y * m[7] + m[15];
    return [Math.floor(width * (1 + (100 * m[0] + y * m[4] + m[12]) / w) / 2),
      Math.floor(height * (1 - (100 * m[1] + y * m[5] + m[13]) / w) / 2)];
  };
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const rows = [];
  const layer = h.renderer.graphLayer;
  const stateBuffer = () => layer.edgeBuffersGpu?.states?.buffer ?? layer.edgeTextures?.states;
  const original = stateBuffer();
  for (const [head, scale] of [['triangle', 1], ['triangle', 2], ['diamond', 2], ['bar', 2], ['triangle', 0]]) {
    h.edgeArrowHead(head).edgeArrowScale(scale);
    const blob = await h.exportFigureBlob({ format: 'png', preset: 'custom', width, height,
      transparentBackground: true, supersampling: 1, includeLabels: false, includeLegends: false });
    const bitmap = await createImageBitmap(blob);
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const rgba = ctx.getImageData(0, 0, width, height).data;
    const visible = (x, y) => rgba[(y * width + x) * 4 + 3] > 70;
    await h.renderAttributeTracking();
    const heads = [];
    for (const id of [2, 3]) {
      const [tipX, cy] = targetPixel(60 - 40 * id);
      const profile = [];
      const mismatches = [];
      for (let offset = 1; offset <= 40; offset++) {
        const x = tipX - offset;
        let half = 0;
        while (half < 30 && visible(x, cy + half)) half++;
        profile.push(half);
        const y = cy + 5;
        // Exclude antialiasing boundaries when comparing the ID and color passes.
        const inside = visible(x, y);
        if (offset % 2 === 0 && [[1, 0], [-1, 0], [0, -1], [0, 1]].every(([dx, dy]) => visible(x + dx, y + dy) === inside)) {
          const { edge } = await h.attributeTracker.pick(x + 0.5, y + 0.5);
          if (edge !== (inside ? id : -1)) mismatches.push(offset);
        }
      }
      const halfWidth = Math.max(...profile);
      heads.push({ halfWidth, peakOffset: profile.indexOf(halfWidth), wideColumns: profile.filter((n) => n > 4).length, mismatches });
    }
    rows.push({ head, scale, heads });
  }
  return { rows, reused: Boolean(original) && original === stateBuffer() };
}
